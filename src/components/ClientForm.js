"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "@/app/actions";
import { PersonPick, PriorityPick, ServicePick, personFor } from "./TaskPick";
import "./work.css";

const MOST = 10; // the same number as FIRST_TASKS in actions.js

// "Add a client", and the first tasks for them in the same go. work is null for someone who cannot give out tasks.
export default function ClientForm({ services, work, due }) {
  const [answer, send, busy] = useActionState(createClient, {});
  const [bought, setBought] = useState([]);
  const [lines, setLines] = useState([]);
  const next = useRef(1);
  const error = useRef(null);
  useEffect(() => {
    window.dispatchEvent(new Event("desk:answered")); // stops the loading bar (NavProgress.js)
    if (answer.error) error.current?.scrollIntoView({ block: "center" });
  }, [answer]);

  const add = () => setLines((l) => [...l, { key: next.current++, service: 0, picked: 0 }]);
  const change = (key, what) => setLines((l) => l.map((x) => (x.key === key ? { ...x, ...what } : x)));
  const drop = (key) => setLines((l) => l.filter((x) => x.key !== key));

  // Work given in an earlier line counts too, so three design tasks do not all go to the same free person.
  const extra = {};
  const rows = lines.map((line) => {
    const service = services.find((s) => s.id === (line.service || (bought.length === 1 ? bought[0] : 0)));
    const people = work.map((p) => ({ ...p, open: p.open + (extra[p.id] ?? 0) }));
    const who = personFor({ people, service, picked: line.picked });
    if (who) extra[who] = (extra[who] ?? 0) + 1;
    return { ...line, service, people };
  });

  return (
    <form
      action={send}
      onSubmit={(e) => {
        // Sent by hand, because React empties a form after sending it, also when the answer is "something is wrong".
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => send(fd));
      }}
    >
      {answer.error && (
        <div className="msg err" role="alert" ref={error}>
          {answer.error} {answer.same && <Link href={`/clients/${answer.same}`} style={{ textDecoration: "underline" }}>Open that client</Link>}
        </div>
      )}
      <div className="card">
        <div className="grid2">
          <div className="fld">
            <label htmlFor="name">Client name</label>
            <input id="name" name="name" type="text" required maxLength={120} placeholder="e.g. Sharma Dental" autoComplete="off" />
          </div>
          <div className="fld">
            <label htmlFor="contact">Contact (person, phone)</label>
            <input id="contact" name="contact" type="text" maxLength={200} placeholder="e.g. Raj, 98765 43210" autoComplete="off" />
          </div>
        </div>
        <div className="fld">
          <label htmlFor="email">Email (optional, used when Desk emails them)</label>
          <input id="email" name="email" type="email" maxLength={254} autoComplete="off" />
        </div>
        <span className="lbl">Services they have bought</span>
        <div className="checks" style={{ marginBottom: 0 }}>
          {services.map((s) => (
            <label key={s.id}>
              <input
                type="checkbox" name="services" value={s.id} checked={bought.includes(s.id)}
                onChange={(e) => setBought((b) => (e.target.checked ? [...b, s.id] : b.filter((x) => x !== s.id)))}
              /> {s.name}
            </label>
          ))}
        </div>
      </div>

      {work && (
        <div className="card first-tasks">
          <h2>First tasks <span className="muted">(optional)</span></h2>
          {rows.length === 0 && <p className="muted" style={{ marginBottom: 12 }}>Give the team their first work now, or do it later from the client&apos;s page.</p>}
          {rows.map((r, i) => (
            <fieldset className="first-task" key={r.key}>
              <legend>Task {i + 1}</legend>
              <button type="button" className="linkbtn" onClick={() => drop(r.key)} aria-label={`Remove task ${i + 1}`}>Remove</button>
              <div className="fld">
                <label htmlFor={`t${r.key}`}>What needs to be done?</label>
                <input id={`t${r.key}`} name="task_title" type="text" required maxLength={160} autoFocus autoComplete="off" placeholder="e.g. Design 5 posts for the opening week" />
              </div>
              <div className="grid2">
                <div className="fld">
                  <label htmlFor={`s${r.key}`}>Service</label>
                  <ServicePick id={`s${r.key}`} name="task_service" services={services} bought={bought} value={r.service?.id} onChange={(service) => change(r.key, { service })} />
                </div>
                <div className="fld">
                  <label htmlFor={`p${r.key}`}>Who does it</label>
                  <PersonPick id={`p${r.key}`} name="task_person" people={r.people} service={r.service} picked={r.picked} onPick={(picked) => change(r.key, { picked })} />
                </div>
                <div className="fld">
                  <label htmlFor={`d${r.key}`}>Due date</label>
                  <input id={`d${r.key}`} name="task_due" type="date" required defaultValue={due} />
                </div>
                <div className="fld">
                  <label htmlFor={`h${r.key}`}>Priority</label>
                  <PriorityPick id={`h${r.key}`} name="task_priority" />
                </div>
              </div>
            </fieldset>
          ))}
          {rows.length < MOST && <button type="button" className="btn-sm btn-white" onClick={add}>{rows.length ? "+ Another task" : "+ Add a first task"}</button>}
        </div>
      )}

      <div className="acts" style={{ marginTop: 20 }}>
        <button className="btn" disabled={busy}>{busy ? "Adding…" : lines.length ? `Add client and ${lines.length} ${lines.length === 1 ? "task" : "tasks"}` : "Add client"}</button>
        <Link href="/clients" className="linkbtn">Cancel</Link>
      </div>
    </form>
  );
}
