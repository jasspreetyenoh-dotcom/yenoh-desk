"use client";

import { useState } from "react";
import { PRIORITIES, suggestPerson } from "@/lib/taskRules";

// The boxes every "new task" form shares. What the client bought comes first, and Desk fills in who fits best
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

// The boxes in the page "New task" that depend on each other.
export function TaskWho({ data, client, person }) {
  const [clientId, setClient] = useState(data.clients.some((c) => c.id === client) ? client : data.clients.length === 1 ? data.clients[0].id : 0);
  const [serviceId, setService] = useState(0);
  const [picked, setPicked] = useState(data.people.some((p) => p.id === person) ? person : 0);
  const bought = data.clients.find((c) => c.id === clientId)?.services ?? [];
  const service = serviceId || (bought.length === 1 ? bought[0] : 0); // only one thing bought: it is that
  return (
    <>
      <div className="fld">
        <label htmlFor="client_id">Client</label>
        <select id="client_id" name="client_id" required value={clientId || ""} onChange={(e) => setClient(Number(e.target.value))}>
          <option value="">Choose a client</option>
          {data.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      <div className="fld">
        <label htmlFor="service_id">Service</label>
        <ServicePick id="service_id" name="service_id" services={data.services} bought={bought} value={service} onChange={setService} />
      </div>
      <div className="fld">
        <label htmlFor="assignee_id">Who does it</label>
        <PersonPick id="assignee_id" name="assignee_id" people={data.people} service={data.services.find((s) => s.id === service)} clientId={clientId} picked={picked} onPick={setPicked} />
      </div>
    </>
  );
}
