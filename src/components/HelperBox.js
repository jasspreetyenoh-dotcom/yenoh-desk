"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { saveDraft } from "@/app/helper-actions";
import { DueChip, PriorityChip, STATUS } from "./ui";
import { PersonPick, PriorityPick, ServicePick, personFor } from "./TaskPick";
import { PRIORITIES } from "@/lib/taskRules";
import { FINDS, MOST_TEXT, pageIn } from "@/lib/helperRules";
import { fmtDate } from "@/lib/time";
import "./helper.css";

// The box that opens from the corner Y. You type, Desk shows what it understood, and "Do it" saves it.
// It stays filled while you walk through Desk, and is empty again after a reload: nothing typed here is kept.
export default function HelperBox({ open, examples, links, pages, onClose }) {
  const router = useRouter();
  const [log, setLog] = useState([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef(null);
  const box = useRef(null);
  const next = useRef(1);

  useEffect(() => {
    // On a phone the keyboard would cover the examples, so there it waits for a tap.
    if (open && matchMedia("(hover: hover)").matches) input.current?.focus();
  }, [open]);
  // A new answer is read from its top. Not while someone changes a draft: that would move it under their hands.
  useEffect(() => {
    const el = box.current, turn = [...(el?.querySelectorAll(".helper-turn") ?? [])].at(-1);
    if (open && turn) el.scrollTop = busy ? el.scrollHeight : turn.offsetTop - el.offsetTop - 12;
  }, [log.length, busy, open]);

  const change = (key, what) => setLog((l) => l.map((x) => (x.key === key ? { ...x, ...what } : x)));

  const send = async (words) => {
    words = words.trim();
    if (!words || busy) return;
    const page = pageIn(words, pages);
    if (page) {
      setLog((l) => [...l, { key: next.current++, text: words, say: `Opened: ${page[1]}.` }]);
      setText("");
      router.push(page[0]);
      onClose();
      return;
    }
    const before = log.filter((x) => x.raw).map((x) => ({ text: x.text, raw: x.raw, state: x.state }));
    const key = next.current++;
    setLog((l) => [...l, { key, text: words }]);
    setText("");
    setBusy(true);
    let answer;
    try {
      const res = await fetch("/api/helper", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: words, before: before.slice(-3) }) });
      answer = await res.json();
    } catch {
      answer = { error: "No answer. Check your internet and try again." };
    }
    // The answer replaces a draft that is still waiting: "make it Monday" gives a new one. When it went wrong, the draft stays.
    setLog((l) => l.map((x) => (x.key === key ? { ...x, ...answer, state: "open" } : !answer.error && x.draft && x.state === "open" ? { ...x, state: "old" } : x)));
    if (answer.error) setText((t) => t || words); // so nobody has to type it again
    setBusy(false);
  };

  return (
    <section className="helper" hidden={!open} role="dialog" aria-label="Ask Desk" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <header>
        <h2>Ask Desk</h2>
        {log.length > 0 && <button type="button" className="linkbtn" onClick={() => setLog([])} disabled={busy}>Start again</button>}
        <button type="button" className="helper-x" onClick={onClose} aria-label="Close">×</button>
      </header>

      <div className="helper-log" aria-live="polite" ref={box}>
        {log.length === 0 && (
          <div className="helper-start">
            <p>Type what you want, in your own words. Desk shows what it understood first.</p>
            {examples.map((e) => <button type="button" key={e} className="helper-try" onClick={() => { setText(e); input.current?.focus(); }}>{e}</button>)}
            <nav className="helper-links" aria-label="Quick actions">
              {links.map(([href, label]) => <Link key={href} href={href} className="chip" onClick={onClose}>{label}</Link>)}
            </nav>
          </div>
        )}
        {log.map((x) => (
          <div key={x.key} className="helper-turn">
            <p className="helper-me">{x.text}</p>
            {x.error && <p className="msg err" role="alert">{x.error}</p>}
            {x.say && <p className="helper-say">{x.say}</p>}
            {x.found && <Found found={x.found} onGo={onClose} />}
            {x.draft && (x.state === "open" || x.state === "done") && <Draft turn={x} wait={busy} onState={(what) => change(x.key, what)} onGo={onClose} />}
            {x.draft && x.state === "dropped" && <p className="muted">Cancelled. Nothing was saved.</p>}
          </div>
        ))}
        {busy && <p className="helper-say helper-busy" role="status">Reading it<i>.</i><i>.</i><i>.</i></p>}
      </div>

      <form onSubmit={(e) => { e.preventDefault(); send(text); }}>
        <textarea
          ref={input} value={text} rows={2} maxLength={MOST_TEXT} aria-label="What do you want to do?" placeholder="Type what you want"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            send(text);
          }}
        />
        <button className="btn-sm" disabled={busy || !text.trim()}>Send</button>
      </form>
      <p className="helper-foot">Answered by Google&apos;s AI. It can be wrong, so check before Do it. Google may read this: nothing private here.</p>
    </section>
  );
}

function Found({ found, onGo }) {
  const more = found.total - found.rows.length;
  if (found.what === "people")
    return (
      <ul className="helper-list">
        {found.rows.map((p) => <li key={p.id}><b>{p.name}</b><span className="muted">{p.away ? "on leave today" : `${p.open} open ${p.open === 1 ? "task" : "tasks"}`}</span></li>)}
      </ul>
    );
  if (found.total === 0) return <p className="muted">No tasks found ({FINDS[found.state]}).</p>;
  return (
    <>
      <ul className="helper-list">
        {found.rows.map((t) => (
          <li key={t.id}>
            <Link href={`/tasks/${t.id}`} onClick={onGo}><b>{t.title}</b><span className="muted">{t.assignee} · {t.client} · {STATUS[t.status]}</span></Link>
            <span className="chips"><PriorityChip task={t} /><DueChip task={t} /></span>
          </li>
        ))}
      </ul>
      {more > 0 && <p className="muted">And {more} more.</p>}
    </>
  );
}

const LACKS = { title: "a title", client: "a client", service: "a service", person: "a person", due: "a due date" };

// What Desk understood. Every line can be changed or taken out. What nobody said yet is asked for right away.
// wait: a new message is on its way, which may replace this one.
function Draft({ turn, wait, onState, onGo }) {
  const { work } = turn;
  const router = useRouter();
  const [client, setClient] = useState(turn.draft.client);
  const [tasks, setTasks] = useState(() => turn.draft.tasks.map((t, i) => ({ ...t, key: i, picked: t.person })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(() => new Set());
  const [asked, setAsked] = useState({}); // what was missing at first stays on screen, also while it is being filled in
  const change = (key, what) => setTasks((l) => l.map((t) => (t.key === key ? { ...t, ...what } : t)));

  // What was changed by hand goes along with the next message, so "make it Monday" does not undo it.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) first.current = false;
    else onState({ raw: JSON.stringify({ say: "", client, tasks: tasks.map(({ key, picked, ...t }) => ({ ...t, person: picked || null, client: t.client || null, service: t.service || null, due: t.due || null })), find: null }) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, tasks]);

  if (turn.state === "done")
    return <p className="msg ok helper-done">{turn.done} {turn.link && <Link href={turn.link} onClick={onGo}>Open</Link>}</p>;

  // Work given in an earlier line counts too, so three design tasks do not all go to the same free person.
  const extra = {};
  const rows = tasks.map((t) => {
    const service = work.services.find((s) => s.id === t.service);
    const people = work.people.map((p) => ({ ...p, open: p.open + (extra[p.id] ?? 0) }));
    const clientId = client ? 0 : t.client;
    const who = personFor({ people, service, clientId, picked: t.picked });
    if (who) extra[who] = (extra[who] ?? 0) + 1;
    const missing = [!t.title.trim() && "title", !client && !t.client && "client", !service && "service", !who && "person", !t.due && "due"].filter(Boolean);
    return { ...t, service, people, clientId, who, missing };
  });
  if (rows.some((r) => !asked[r.key])) setAsked(Object.fromEntries(rows.map((r) => [r.key, asked[r.key] ?? r.missing])));
  const lacks = [...new Set([client && !client.name.trim() && "a client name", ...rows.flatMap((r) => r.missing.map((m) => LACKS[m]))])].filter(Boolean);

  const doIt = async () => {
    setBusy(true);
    setError("");
    let r;
    try {
      r = await saveDraft(turn.id, {
        client: client && { ...client },
        tasks: rows.map((t) => ({ title: t.title, details: t.details, client: t.clientId, service: t.service?.id ?? 0, person: t.who, due: t.due, priority: t.priority })),
      });
    } catch {
      r = { error: "That did not arrive. Check your internet, and look in Desk before you try again." };
    }
    setBusy(false);
    if (r?.done) {
      onState({ state: "done", done: r.done, link: r.link });
      router.refresh();
    } else setError(r?.error ?? "Something went wrong. Nothing was saved.");
  };

  const toggle = (key) => setOpen((o) => { const n = new Set(o); if (!n.delete(key)) n.add(key); return n; });
  const id = `h${turn.key}`;
  return (
    <div className="helper-draft">
      {client && (
        <div className="helper-item">
          <div className="helper-top">
            <span className="helper-kind">New client</span>
            <button type="button" className="linkbtn" aria-expanded={open.has("client")} onClick={() => toggle("client")}>{open.has("client") ? "Close" : "Change"}</button>
          </div>
          {open.has("client") || !turn.draft.client.name ? (
            <>
              <div className="fld"><label htmlFor={`${id}n`}>Name</label><input id={`${id}n`} type="text" maxLength={120} value={client.name} onChange={(e) => setClient({ ...client, name: e.target.value })} /></div>
              <div className="fld"><label htmlFor={`${id}c`}>Contact (person, phone)</label><input id={`${id}c`} type="text" maxLength={200} value={client.contact} onChange={(e) => setClient({ ...client, contact: e.target.value })} /></div>
              <div className="fld"><label htmlFor={`${id}e`}>Email</label><input id={`${id}e`} type="email" maxLength={254} value={client.email} onChange={(e) => setClient({ ...client, email: e.target.value })} /></div>
            </>
          ) : (
            <>
              <b>{client.name || "No name"}</b>
              <p className="helper-facts">{[client.contact, client.email].filter(Boolean).join(" · ") || "No contact yet"}</p>
            </>
          )}
          {client.services.length > 0 && (
            <div className="chips">
              {client.services.map((s) => {
                const name = work.services.find((x) => x.id === s)?.name;
                return <button type="button" key={s} className="chip soft" aria-label={`Take out ${name}`} onClick={() => setClient({ ...client, services: client.services.filter((x) => x !== s) })}>{name} ×</button>;
              })}
            </div>
          )}
        </div>
      )}
      {rows.map((t, i) => {
        const k = `${id}-${t.key}`, wide = open.has(t.key);
        const shows = (field) => wide || t.missing.includes(field) || asked[t.key]?.includes(field);
        const who = work.people.find((p) => p.id === t.who);
        return (
          <div className="helper-item" key={t.key}>
            <div className="helper-top">
              <span className="helper-kind">Task{rows.length > 1 ? ` ${i + 1}` : ""}</span>
              <button type="button" className="linkbtn" aria-expanded={wide} onClick={() => toggle(t.key)}>{wide ? "Close" : "Change"}</button>
              {(rows.length > 1 || client) && <button type="button" className="linkbtn" onClick={() => setTasks((l) => l.filter((x) => x.key !== t.key))} aria-label={`Take out task ${i + 1}`}>Take out</button>}
            </div>
            {!wide && (
              <>
                <b>{t.title}</b>
                {t.details && <p className="muted">{t.details}</p>}
                <p className="helper-facts">
                  {[
                    who && who.name + (who.away ? " (on leave today)" : ""), !client && work.clients.find((c) => c.id === t.client)?.name, t.service?.name,
                    t.due && fmtDate(t.due, { weekday: "short", day: "numeric", month: "short" }),
                  ].filter(Boolean).join(" · ")}
                  {t.priority > 0 && <> <span className={`chip ${t.priority === 2 ? "red" : "yellow"}`}>{PRIORITIES[t.priority]}</span></>}
                </p>
              </>
            )}
            {t.missing.length > 0 && <p className="helper-need">Still needs {t.missing.map((m) => LACKS[m]).join(" and ")}.</p>}
            {shows("title") && <div className="fld"><label htmlFor={`${k}t`}>What needs to be done?</label><input id={`${k}t`} type="text" maxLength={160} value={t.title} onChange={(e) => change(t.key, { title: e.target.value })} /></div>}
            {wide && <div className="fld"><label htmlFor={`${k}d`}>Details</label><textarea id={`${k}d`} rows={2} maxLength={1000} value={t.details} onChange={(e) => change(t.key, { details: e.target.value })} /></div>}
            {!client && shows("client") && (
              <div className="fld">
                <label htmlFor={`${k}c`}>Client</label>
                <select id={`${k}c`} value={t.client || ""} onChange={(e) => change(t.key, { client: Number(e.target.value) })}>
                  <option value="">Choose a client</option>
                  {work.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
            )}
            {shows("service") && <div className="fld"><label htmlFor={`${k}s`}>Service</label><ServicePick id={`${k}s`} services={work.services} bought={work.clients.find((c) => c.id === t.clientId)?.services} value={t.service?.id} onChange={(service) => change(t.key, { service })} /></div>}
            {shows("person") && <div className="fld"><label htmlFor={`${k}p`}>Who does it</label><PersonPick id={`${k}p`} people={t.people} service={t.service} clientId={t.clientId} picked={t.picked} onPick={(picked) => change(t.key, { picked })} /></div>}
            {shows("due") && (
              <div className="grid2">
                <div className="fld"><label htmlFor={`${k}u`}>Due date</label><input id={`${k}u`} type="date" value={t.due} onChange={(e) => change(t.key, { due: e.target.value })} /></div>
                <div className="fld"><label htmlFor={`${k}h`}>Priority</label><PriorityPick id={`${k}h`} value={t.priority} onChange={(e) => change(t.key, { priority: Number(e.target.value) })} /></div>
              </div>
            )}
          </div>
        );
      })}
      {error && <p className="msg err" role="alert">{error}</p>}
      <div className="acts">
        <button type="button" className="btn-sm" disabled={busy || wait || lacks.length > 0 || (!client && rows.length === 0)} onClick={doIt}>{busy ? "Saving…" : "Do it"}</button>
        <button type="button" className="linkbtn" disabled={busy || wait} onClick={() => onState({ state: "dropped" })}>Cancel</button>
        {lacks.length ? <span className="helper-need">Still needs {lacks.join(" and ")}</span> : <span className="muted">Nothing is saved yet.</span>}
      </div>
    </div>
  );
}
