"use client";

// The clean-up page: 1. tick the tests, 2. read what goes, save the backup, delete, 3. done.
// The server decides what really goes along (src/lib/cleanup.js); the ticks here only show it early.
import { useEffect, useRef, useState } from "react";
import ConfirmButton from "@/components/ConfirmButton";
import { backupCleanUp, checkCleanUp, runCleanUp } from "@/app/clean-up-actions";
import "./clean-up.css";

const KINDS = { clients: "Clients", people: "People", tasks: "Tasks", recurring: "Repeating tasks", leads: "Leads" };
const ONE = { clients: "client", people: "person", tasks: "task", recurring: "repeating task", leads: "lead" };
const count = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const countOf = (kind, n) => count(n, ONE[kind], KINDS[kind].toLowerCase());
const listed = (parts) => (parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0] ?? "");
const say = (counts) => listed(Object.keys(KINDS).filter((k) => counts[k]).map((k) => countOf(k, counts[k])));
const nothing = () => Object.fromEntries(Object.keys(KINDS).map((k) => [k, []]));

export default function CleanUp({ lists, moreTasks }) {
  const [picked, setPicked] = useState(nothing);
  const [find, setFind] = useState("");
  const [plan, setPlan] = useState(null); // set while checking, before the delete
  const [backup, setBackup] = useState(null);
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");
  const [done, setDone] = useState("");
  const top = useRef(null);
  const step = done ? "done" : plan ? "check" : "pick";
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    top.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [step]);

  const nameOf = (kind, id) => lists[kind].find((x) => x.id === id)?.name;
  // A task goes along with its client or with the person who has it.
  const goesWith = (x) => (picked.clients.includes(x.client) ? nameOf("clients", x.client) : picked.people.includes(x.person) ? nameOf("people", x.person) : "");
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (kind) => lists[kind].filter((x) => words.every((w) => `${x.name} ${x.sub} ${x.tag}`.toLowerCase().includes(w)));
  const set = (kind, ids, on) => setPicked((p) => ({ ...p, [kind]: on ? [...new Set([...p[kind], ...ids])] : p[kind].filter((id) => !ids.includes(id)) }));
  const ticked = say(Object.fromEntries(Object.keys(KINDS).map((k) => [k, picked[k].length])));

  const ask = async (what, work, failed) => {
    setBusy(what); setProblem("");
    try { await work(); } catch { setProblem(failed); } finally { setBusy(""); }
  };
  const check = () =>
    ask("check", async () => {
      const p = await checkCleanUp(picked);
      setBackup(null); setPlan(p);
    }, "Desk did not answer. Nothing was deleted. Try again.");
  const save = () =>
    ask("save", async () => {
      const b = await backupCleanUp(picked);
      if (!b.key) return setPlan(await checkCleanUp(picked));
      const url = URL.createObjectURL(new Blob([b.text], { type: "application/json" }));
      const a = Object.assign(document.createElement("a"), { href: url, download: b.name });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      setBackup({ key: b.key, name: b.name });
    }, "The backup could not be made. Nothing was deleted. Try again.");
  const remove = () =>
    ask("delete", async () => {
      const r = await runCleanUp(picked, backup.key);
      if (r.ok) { setPicked(nothing()); setPlan(null); setBackup(null); setFind(""); return setDone(say(r.counts)); }
      setPlan(await checkCleanUp(picked)); setBackup(null);
      setProblem("Something in this list changed a moment ago, so nothing was deleted. Read it again and download a new backup.");
    }, "Desk did not answer, so it is not sure if this was deleted. Reload this page and look before you try again.");

  const messages = <div aria-live="polite">{problem && <div className="msg err">{problem}</div>}</div>;

  if (step === "done")
    return (
      <div className="cu" ref={top} tabIndex={-1}>
        <div className="msg ok">Deleted: {done}.</div>
        <button className="btn-sm btn-white" onClick={() => setDone("")}>Clean up more</button>
      </div>
    );

  if (step === "check") {
    const careful = [...plan.tasks, ...plan.recurring].filter((t) => t.careful);
    const { also, stays } = plan;
    const extras = [
      also.attendance && `${count(also.attendance, "day")} of attendance`,
      also.paySetups && "how they are paid",
      also.payWork && count(also.payWork, "finished work item"),
      also.unpaid && count(also.unpaid, "payment that is not paid yet", "payments that are not paid yet"),
    ].filter(Boolean);
    const kept = [
      stays.samples && `${count(stays.samples, "website sample")} (without a client)`,
      stays.leads && `${count(stays.leads, "lead")} that became a deleted client`,
      stays.unowned && `${count(stays.unowned, "lead")} they handled (now nobody's)`,
      stays.made && `${count(stays.made, "task")} they made for someone else (now under your name)`,
      stays.papers && `${count(stays.papers, "proposal, agreement or invoice", "proposals, agreements or invoices")} (delete tests on their own page)`,
      stays.payWork && `${count(stays.payWork, "work item")} in Pay (without a client)`,
      stays.mail && `${count(stays.mail, "conversation")} in the Inbox`,
    ].filter(Boolean);
    return (
      <div className="cu stack" ref={top} tabIndex={-1}>
        {messages}
        {plan.blocked.map((b) => <div className="msg err" key={b.name}>{b.name} cannot be deleted. {b.why}</div>)}
        {careful.length > 0 && (
          <div className="card cu-careful">
            <h2>Look at {careful.length === 1 ? "this one" : "these"} first</h2>
            <p>
              {careful.length === 1 ? "It is for a client you are keeping, but it goes" : "They are for clients you are keeping, but they go"} too, because of who has {careful.length === 1 ? "it" : "them"}.
              To keep {careful.length === 1 ? "it" : "them"}, go back and give {careful.length === 1 ? "it" : "them"} to someone else first.
            </p>
            <Items list={careful} />
          </div>
        )}
        <div className="card">
          <h2>This will be deleted for good</h2>
          {["clients", "people", "leads"].map((k) => plan[k].length > 0 && (
            <div className="cu-part" key={k}>
              <h3>{countOf(k, plan[k].length)}</h3>
              <div className="chips">{plan[k].map((name, i) => <span className="chip" key={i}>{name}</span>)}</div>
            </div>
          ))}
          {["tasks", "recurring"].map((k) => plan[k].length > 0 && (
            <div className="cu-part" key={k}><h3>{countOf(k, plan[k].length)}</h3><Items list={plan[k]} /></div>
          ))}
          {plan.people.length > 0 && <p className="cu-also">Also deleted for {listed(plan.people)}: {listed([...extras, "their login", "selfies", "notifications"])}.</p>}
          {kept.length > 0 && <p className="cu-also">These stay: {listed(kept)}.</p>}
        </div>
        {plan.blocked.length === 0 && (
          <div className="card">
            <h2>1. Download the backup</h2>
            <p className="muted">One file with everything from this list, in case you deleted something by mistake. It has no passwords or selfies. Keep it private: it has names, phone numbers and emails.</p>
            <button className={`btn-sm ${backup ? "btn-white" : ""}`} onClick={save} disabled={!!busy}>{busy === "save" ? "Making it…" : backup ? "Download again" : "Download backup"}</button>
            {backup && <p className="cu-saved">✓ {backup.name}</p>}
            <h2 className="cu-second">2. Delete</h2>
            <p className="muted">Desk has no button to bring it back. Nobody gets a message about it.</p>
            <ConfirmButton className="btn-sm btn-danger" message={`Delete ${say(plan.counts)} for good? This cannot be undone.`} yes="Yes, delete" onYes={remove} disabled={!backup || !!busy}>
              {busy === "delete" ? "Deleting…" : `Delete ${say(plan.counts)}`}
            </ConfirmButton>
            {!backup && <p className="muted cu-wait">Download the backup first, then this button works.</p>}
          </div>
        )}
        <button className="linkbtn cu-back" onClick={() => { setPlan(null); setProblem(""); }} disabled={!!busy}>← Back to the list</button>
      </div>
    );
  }

  const empty = Object.keys(KINDS).every((k) => shown(k).length === 0);
  return (
    <div className="cu stack" ref={top} tabIndex={-1}>
      {messages}
      <div className="fld cu-find">
        <label htmlFor="cu-find">Find</label>
        <input id="cu-find" type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="For example: test" autoComplete="off" />
      </div>
      {empty && <p className="empty">{words.length ? "Nothing matches that." : "There is nothing to clean up."}</p>}
      {Object.keys(KINDS).map((kind) => {
        const rows = shown(kind);
        if (!rows.length) return null;
        const free = rows.filter((x) => !x.locked && !goesWith(x)).map((x) => x.id);
        const allOn = free.length > 0 && free.every((id) => picked[kind].includes(id));
        return (
          <section className="card" key={kind} aria-label={KINDS[kind]}>
            <div className="cu-head">
              <h2>{KINDS[kind]} <span className="muted">{rows.length}</span></h2>
              {free.length > 1 && <button className="linkbtn" onClick={() => set(kind, free, !allOn)}>{allOn ? "Untick these" : words.length ? `Tick the ${free.length} found` : `Tick all ${free.length}`}</button>}
            </div>
            <div className="cu-list">
              {rows.map((x) => {
                const along = goesWith(x);
                return (
                  <label className={`cu-row ${x.locked ? "locked" : ""}`} key={x.id}>
                    <input type="checkbox" checked={!!along || picked[kind].includes(x.id)} disabled={!!along || !!x.locked} onChange={(e) => set(kind, [x.id], e.target.checked)} />
                    <span className="cu-what">
                      <b>{x.name}</b>
                      <small>{x.locked || x.sub}</small>
                    </span>
                    {along ? <span className="chip red">goes with {along}</span> : x.tag && <span className="chip grey">{x.tag}</span>}
                  </label>
                );
              })}
            </div>
            {kind === "tasks" && moreTasks > 0 && <p className="muted">{count(moreTasks, "older task")} not shown.</p>}
          </section>
        );
      })}
      <div className="cu-bar">
        <span>{ticked ? <><b>Ticked:</b> {ticked} <button className="linkbtn" onClick={() => setPicked(nothing())}>Untick all</button></> : "Nothing ticked yet."}</span>
        <button className="btn-sm" onClick={check} disabled={!ticked || !!busy}>{busy === "check" ? "Checking…" : "See what goes"}</button>
      </div>
    </div>
  );
}

function Items({ list }) {
  return (
    <ul className="cu-items">
      {list.map((t, i) => <li key={i}><b>{t.title}</b> <span className="muted">{t.client} · {t.person}</span></li>)}
    </ul>
  );
}
