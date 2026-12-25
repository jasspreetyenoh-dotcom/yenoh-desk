"use client";

import { useState } from "react";
import { FEATURES, GIVEN, ROLES, accessFor, can, includedIn } from "@/lib/roles";
import "./roles.css";

// Picks a role and says what it can do. With `person` it also shows a switch for every feature: choosing a role
// sets them the usual way for that role, and the owner can then change single ones for this person.
export default function RoleAccess({ person, role: first = "member" }) {
  const [role, setRole] = useState(person?.role ?? first);
  const [on, setOn] = useState(() => new Set(Object.keys(FEATURES).filter((f) => person && can(person, f))));
  const usual = ROLES[role].can;
  const isOn = (f) => on.has(f) || (includedIn(f) !== undefined && on.has(includedIn(f)));
  const flip = (f) =>
    setOn((now) => {
      const next = new Set(now);
      if (!next.delete(f)) next.add(f);
      return next;
    });
  const changed = person && accessFor(role, on) !== "";

  return (
    <>
      <div className="fld">
        <label htmlFor="role">Role in Desk</label>
        <select
          id="role" name="role" value={role}
          onChange={(e) => {
            setRole(e.target.value);
            setOn(new Set(ROLES[e.target.value].can));
          }}
        >
          {GIVEN.map((r) => <option key={r} value={r}>{ROLES[r].name}</option>)}
        </select>
        <p className="muted" style={{ marginTop: 6 }}>{ROLES[role].about}{person ? "" : " You can switch single things on or off later, on their page."}</p>
      </div>
      {person && (
        <>
          <span className="lbl">What {person.name.split(" ")[0]} can open</span>
          <div className="access">
            {Object.entries(FEATURES).map(([f, [name, about]]) => {
              const big = includedIn(f);
              const included = big !== undefined && on.has(big);
              const extra = isOn(f) !== usual.includes(f);
              return (
                <label key={f} className={included ? "included" : undefined}>
                  <input type="checkbox" name="can" value={f} checked={isOn(f)} disabled={included} onChange={() => flip(f)} />
                  <span>
                    <b>{name}</b> {extra && <span className={`chip ${isOn(f) ? "yellow" : "grey"}`}>{isOn(f) ? "Extra" : "Taken away"}</span>}
                    <span className="muted">{included ? `Part of "${FEATURES[big][0]}"` : about}</span>
                  </span>
                </label>
              );
            })}
          </div>
          {changed && <p style={{ marginBottom: 12 }}><button type="button" className="linkbtn" onClick={() => setOn(new Set(usual))}>Back to the usual for {ROLES[role].name}</button></p>}
        </>
      )}
    </>
  );
}
