"use client";

import { useState } from "react";
import { MOST_NEEDS, readyPlan } from "@/lib/jobRules";
import { GIVEN, roleName } from "@/lib/roles";
import StepRows, { TIMES, newKey } from "./StepRows";
import "./jobs.css";

const rows = (plan) => plan.steps.map((s) => ({ ...s, key: newKey() }));

// The steps every new job of this service starts with, and what the client has to send for it. It is a part of the
// form of the service: the boxes only fill one hidden field, and the normal Save button saves it.
export default function PlanEdit({ id, name, plan, own }) {
  const [steps, setSteps] = useState(() => rows(plan));
  const [needs, setNeeds] = useState(plan.needs.join("\n"));
  const value = { steps: steps.map(({ name, kind, role, minutes }) => ({ name, kind, role: role ?? "", minutes })), needs: needs.split("\n").map((n) => n.trim()).filter(Boolean) };
  return (
    <div className="plan-edit">
      <input type="hidden" name="plan" value={JSON.stringify(value)} />
      <span className="lbl">The steps of a job like this</span>
      <StepRows
        steps={steps} onChange={setSteps}
        who={(s, i, change) => s.kind === "work" && (
          <>
            <select aria-label={`Who usually does ${s.name || `step ${i + 1}`}`} value={s.role ?? ""} onChange={(e) => change({ role: e.target.value })}>
              <option value="">Whoever fits best</option>
              {GIVEN.filter((r) => r !== "member").map((r) => <option key={r} value={r}>{roleName(r)}</option>)}
            </select>
            <select aria-label={`Time for ${s.name || `step ${i + 1}`}`} value={s.minutes} onChange={(e) => change({ minutes: Number(e.target.value) })}>{TIMES(s.minutes)}</select>
          </>
        )}
      />
      <div className="fld" style={{ marginTop: 16 }}>
        <label htmlFor={`needs-${id}`}>What the client has to send (one per line, at most {MOST_NEEDS})</label>
        <textarea id={`needs-${id}`} value={needs} onChange={(e) => setNeeds(e.target.value)} placeholder="e.g. Offer text" />
      </div>
      {own && <p className="hint" style={{ marginBottom: 14 }}>You changed this plan. <button type="button" className="linkbtn" onClick={() => { const p = readyPlan(name); setSteps(rows(p)); setNeeds(p.needs.join("\n")); }}>Put the ready one back</button></p>}
    </div>
  );
}
