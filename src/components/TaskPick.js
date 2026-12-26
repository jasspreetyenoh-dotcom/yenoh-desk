"use client";

import { PRIORITIES, suggestPerson } from "@/lib/taskRules";

// The boxes every form for new work shares. What the client bought comes first, and Desk fills in who fits best
// until someone picks a person themselves.

export function ServicePick({ services, bought = [], value, onChange, ...rest }) {
  const has = services.filter((s) => bought.includes(s.id)), other = services.filter((s) => !bought.includes(s.id));
  const option = (s) => <option key={s.id} value={s.id}>{s.name}</option>;
  return (
    <select required value={value || ""} onChange={(e) => onChange(Number(e.target.value))} {...rest}>
      <option value="">Choose a service</option>
      {has.length > 0 && other.length > 0
        ? <><optgroup label="They have bought">{has.map(option)}</optgroup><optgroup label="Other services">{other.map(option)}</optgroup></>
        : services.map(option)}
    </select>
  );
}

export const personFor = ({ people, service, clientId, picked }) => picked || suggestPerson(people, service, clientId)?.person.id || 0;

export function PersonPick({ people, service, clientId, picked, onPick, ...rest }) {
  const best = suggestPerson(people, service, clientId);
  const value = picked || best?.person.id || "";
  return (
    <>
      <select required value={value} onChange={(e) => onPick(Number(e.target.value))} {...rest}>
        <option value="">Choose a person</option>
        {people.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.away ? "on leave today" : `${p.open} open`})</option>)}
      </select>
      {best && (value === best.person.id
        ? <p className="hint">Desk suggests {best.person.name}: {best.why}.</p>
        : <p className="hint">Desk suggests {best.person.name}: {best.why}. <button type="button" className="linkbtn" onClick={() => onPick(0)}>Use {best.person.name.split(" ")[0]}</button></p>)}
    </>
  );
}

export const PriorityPick = (props) => (
  <select {...props}>{PRIORITIES.map((label, i) => <option key={i} value={i}>{label}</option>)}</select>
);
