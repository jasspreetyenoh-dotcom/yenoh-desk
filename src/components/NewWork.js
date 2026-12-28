"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AttachmentPick from "./AttachmentPick";
import { uploadTaskFile, discardTaskFiles } from "@/lib/uploadTaskFiles";
import { filesIssue } from "@/lib/taskAttachmentRules";
import { giveJobs } from "@/app/job-actions";
import { suggestPerson } from "@/lib/taskRules";
import { SMALL, askNeeds, firstDue, hours, isFull, nextFree, placeDays } from "@/lib/jobRules";
import { MOST_JOBS, MOST_MESSAGE } from "@/lib/workRules";
import { addDays, fmtDate } from "@/lib/time";
import { PriorityPick, ServicePick } from "./TaskPick";
import StepRows, { TIMES, WhoOptions, newKey } from "./StepRows";
import { WhatsApp } from "./ui";
import "./jobs.css";

export const WORDS_KEY = "desk:work"; // the line typed on Today comes along in the browser, never in the address

const dayWord = (d, today) => (d === today ? "today" : fmtDate(d, { weekday: "short", day: "numeric", month: "short" }));

// Several of the same: "2 posts for the offer" can also be two jobs.
const MANY = /^(\d{1,2})\s+(\S.*)$/;
const single = (words) => {
  const t = words.replace(/^\w+/, (w) => w.replace(/ies$/i, "y").replace(/(x|ch|sh|ss)es$/i, "$1").replace(/([^s])s$/i, "$1"));
  return t[0].toUpperCase() + t.slice(1);
};

// Fills in who does each step and on which day. What was given in an earlier job counts, so not everything goes to the
// same free person, and someone does not get two full days on one day without anyone noticing.
function fill(jobs, { people, services }, me, today) {
  const extra = {}, load = {};
  return jobs.map((job) => {
    const service = services.find((s) => s.id === job.service), days = placeDays(job.steps, job.due, today), same = {};
    const now = people.map((p) => ({ ...p, open: p.open + (extra[p.id] ?? 0) }));
    const steps = job.steps.map((s, i) => {
      let person = s.picked;
      if (person === undefined) {
        if (s.kind !== "work") person = s.kind === "check" && me.checks ? me.id : 0;
        else person = same[s.role] ?? suggestPerson(now, service, job.client, s.role)?.person.id ?? 0;
      }
      if (s.kind === "work") same[s.role] ??= person;
      return { ...s, person, day: days[i], own: s.day };
    });
    let full = null;
    for (const s of steps) {
      if (s.kind !== "work" || !s.person || !s.minutes) continue;
      const mine = (load[s.person] ??= { ...people.find((p) => p.id === s.person)?.load });
      mine[s.day] = (mine[s.day] ?? 0) + s.minutes;
      if (!full && isFull(mine[s.day])) full = { step: s, minutes: mine[s.day], to: nextFree(mine, addDays(s.day, 1), s.minutes) };
    }
    for (const id of new Set(steps.map((s) => s.person).filter(Boolean))) extra[id] = (extra[id] ?? 0) + 1;
    return { ...job, steps, full, last: days.at(-1), plan: service?.plan };
  });
}

export default function NewWork({ data, me, today, client, person, due, from, phones, ai, gives }) {
  const router = useRouter();
  const bought = (id) => data.clients.find((c) => c.id === id)?.services ?? [];
  const steps = (plan, who) => plan.steps.map((s) => ({ ...s, key: newKey(), picked: s.kind === "work" ? who : undefined }));

  // A draft: from a message, from a ready plan, or empty.
  const draft = (d = {}) => {
    const service = data.services.find((s) => s.id === (d.service || 0)), small = d.small || !service, plan = small ? SMALL : service.plan;
    const list = steps(plan);
    const chosen = d.person || person;
    if (chosen) {
      // Somebody was named: they get the biggest part, and the other steps of the same kind.
      const big = [...list].filter((s) => s.kind === "work").sort((a, b) => b.minutes - a.minutes)[0];
      for (const s of list) if (s.kind === "work" && s.role === big.role) s.picked = chosen;
    }
    return {
      key: newKey(), title: d.title ?? "", details: d.details ?? "", client: d.client || client || (data.clients.length === 1 ? data.clients[0].id : 0), service: d.service || 0,
      due: d.due && d.due >= today ? d.due : due || firstDue(list.length, today), said: Boolean(d.due || due), priority: d.priority ?? 0, small, steps: list,
      needs: small ? [] : plan.needs.map((t) => ({ t, got: Boolean(d.got?.includes(t)) })), quote: d.quote ?? "", wide: false, files: [],
    };
  };

  const [text, setText] = useState("");
  const [jobs, setJobs] = useState(() => (person ? [draft({ small: true })] : []));
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const [note, setNote] = useState(null); // { text, bad }
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState("");
  const [error, setError] = useState("");
  const asked = useRef(0);
  const list = useRef(null);
  const sent = useRef(false); // at once, because two very fast presses both come before the button is grey

  const read = async (words, plain = false) => {
    words = words.trim();
    if (!words) return setNote({ text: "Paste or type something first.", bad: true });
    const turn = ++asked.current;
    setBusy(true);
    setSlow(false);
    setNote(null);
    setError("");
    const timer = setTimeout(() => turn === asked.current && setSlow(true), 6000);
    let r;
    try {
      const res = await fetch("/api/work", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: words, plain }) });
      r = await res.json();
    } catch {
      r = { error: "No answer. Check your internet and try again." };
    }
    clearTimeout(timer);
    if (turn !== asked.current) return; // they did not wait for this one
    setBusy(false);
    if (r.error) return setNote({ text: r.error, bad: true });
    if (!r.jobs.length) return setNote({ text: "I found no work in this. Try it like: 2 posts for Sharma Sweets by Friday. Or start with a ready plan below.", bad: true });
    // A second reading replaces the first one. What was added by hand stays.
    setJobs((old) => [...r.jobs.map(draft), ...old.filter((j) => !j.quote)].slice(0, MOST_JOBS));
    if (r.note) setNote({ text: r.note });
    setTimeout(() => list.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 50);
  };

  useEffect(() => {
    let words = "";
    try {
      words = sessionStorage.getItem(WORDS_KEY) ?? "";
      sessionStorage.removeItem(WORDS_KEY);
    } catch {}
    if (!words) return;
    setText(words);
    read(words);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const change = (key, what) => setJobs((l) => l.map((j) => (j.key === key ? { ...j, ...(typeof what === "function" ? what(j) : what) } : j)));
  const drop = (key) => setJobs((l) => l.filter((j) => j.key !== key));
  const stepTo = (key, step, what) => change(key, (j) => ({ steps: j.steps.map((s) => (s.key === step ? { ...s, ...what } : s)) }));
  // Another service, or one person instead of the whole plan: new steps. A date nobody asked for moves along.
  const plan = (job, service, small) => {
    const p = small || !service ? SMALL : service.plan, l = steps(p);
    return { service: service?.id ?? 0, small: small || !service, steps: l, needs: small || !service ? [] : p.needs.map((t) => ({ t, got: job.needs.some((n) => n.t === t && n.got) })), due: job.said ? job.due : firstDue(l.length, today) };
  };
  const split = (job, n, words) => setJobs((l) => l.flatMap((j) => (j.key !== job.key ? [j] : Array.from({ length: Math.min(n, MOST_JOBS - l.length + 1) }, (_, i) => ({ ...j, key: newKey(), steps: j.steps.map((s) => ({ ...s, key: newKey() })), title: `${single(words)} (${i + 1} of ${n})` })))));

  const rows = fill(jobs, data, me, today);
  const save = async (e) => {
    e.preventDefault();
    if (sent.current) return;
    sent.current = true;
    setSaving(true);
    setError("");
    let r, savingJobs = false;
    const staged = [];
    try {
      const work = [];
      for (const j of rows) {
        const issue = filesIssue(j.files ?? []);
        if (issue) throw new Error(issue);
        const attachments = [];
        for (const file of j.files ?? []) {
          setUploading(`Uploading ${file.name}…`);
          attachments.push(await uploadTaskFile(file, (id) => staged.push(id), (p) => setUploading(`Uploading ${file.name} · ${Math.round(p * 100)}%`)));
        }
        work.push({
          title: j.title, details: j.details, quote: j.quote, client: j.client, service: j.service, due: j.due, priority: j.priority, needs: j.needs, source: j.quote ? "WhatsApp" : "Internal",
          steps: j.steps.map(({ name, kind, person: who, minutes, own }) => ({ name, kind, person: who, minutes, day: own })), attachments,
        });
      }
      setUploading("");
      savingJobs = true;
      r = await giveJobs(work, from);
    } catch (err) {
      r = { error: savingJobs ? "The response did not arrive. Check Desk before trying again." : err?.message || "File upload failed. Try again." };
    }
    // Only drafts can be discarded: if the save succeeded but the response failed, linked files stay attached.
    if (!r?.to) await discardTaskFiles(staged);
    setUploading("");
    if (r?.to) return router.push(r.to);
    sent.current = false;
    setSaving(false);
    setError(r?.error ?? "Something went wrong. Nothing was saved.");
  };

  return (
    <div className="new-work">
      <form className="card paste" onSubmit={(e) => { e.preventDefault(); if (!saving) read(text); }}>
        <label htmlFor="msg"><h2>Paste the client&apos;s message</h2></label>
        <p className="muted">Or type it in your own words. English, Hindi or a mix.</p>
        <textarea id="msg" rows={7} maxLength={MOST_MESSAGE} value={text} onChange={(e) => setText(e.target.value)} placeholder={"e.g. New Year offer ka ek reel chahiye 1 jan tak\naur 2 posts bhi"} />
        <div className="acts" style={{ marginTop: 12 }}>
          <button className="btn" disabled={saving || busy || !text.trim()}>{busy ? "Reading it…" : "Make jobs from this"}</button>
          {slow && <button type="button" className="linkbtn" onClick={() => read(text, true)}>Taking long? Let Desk read it without the AI</button>}
        </div>
        {note && <p className={`msg ${note.bad ? "err" : ""}`} style={{ margin: "14px 0 0" }} role={note.bad ? "alert" : "status"}>{note.text}</p>}
        <div className="also">
          <span className="lbl">Or start with a ready plan</span>
          <div className="chips">
            {data.services.map((s) => <button type="button" key={s.id} className="chip soft" disabled={saving || jobs.length >= MOST_JOBS} onClick={() => { setJobs((l) => [...l, { ...draft({ service: s.id }), fresh: true }]); setNote(null); }}>{s.name}</button>)}
            <button type="button" className="chip" disabled={saving || jobs.length >= MOST_JOBS} onClick={() => { setJobs((l) => [...l, { ...draft({ small: true }), fresh: true }]); setNote(null); }}>Small job</button>
          </div>
        </div>
        {ai && <p className="helper-foot" style={{ padding: 0, marginTop: 14 }}>Google&apos;s AI reads this. Desk hides the names, phone numbers and emails it knows first.</p>}
      </form>

      <form onSubmit={save} ref={list} className="drafts" aria-label="The jobs">
        {rows.length === 0 && (
          <div className="card empty drafts-empty">
            <b>The jobs come here.</b>
            <p>Each one gets its steps, the right people and a day for everyone. You look at it, change what you want, and give it out.</p>
          </div>
        )}
        {rows.map((j, i) => {
          const many = j.title.match(MANY), n = Number(many?.[1] ?? 0), missing = j.needs.filter((x) => !x.got).map((x) => x.t), id = `d${j.key}`;
          return (
            <fieldset className="card draft" key={j.key} disabled={saving}>
              <legend className="sr">Job {i + 1}</legend>
              <button type="button" className="icon-btn draft-x" onClick={() => drop(j.key)} aria-label={`Take out ${j.title || `job ${i + 1}`}`} title="Take out">×</button>
              <label htmlFor={`${id}t`} className="sr">Name of the job</label>
              <input id={`${id}t`} className="draft-t" type="text" required maxLength={160} value={j.title} autoFocus={j.fresh} placeholder="What needs to be done?" autoComplete="off" onChange={(e) => change(j.key, { title: e.target.value })} />
              {n > 1 && n <= 10 && jobs.length < MOST_JOBS && <p className="hint"><button type="button" className="linkbtn" onClick={() => split(j, n, many[2])}>Make {n} separate jobs of this</button></p>}
              <div className="draft-row">
                <div className="fld"><label htmlFor={`${id}c`}>Client</label>
                  <select id={`${id}c`} required value={j.client || ""} onChange={(e) => change(j.key, { client: Number(e.target.value) })}>
                    <option value="">Choose a client</option>
                    {data.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div className="fld"><label htmlFor={`${id}s`}>What kind of work</label>
                  <ServicePick id={`${id}s`} services={data.services} bought={bought(j.client)} value={j.service} onChange={(service) => change(j.key, (old) => plan(old, data.services.find((s) => s.id === service), j.service ? j.small : false))} />
                </div>
                <div className="fld"><label htmlFor={`${id}d`}>Ready by</label>
                  <input id={`${id}d`} type="date" required min={today} value={j.due} onChange={(e) => change(j.key, { due: e.target.value, said: true, steps: jobs.find((x) => x.key === j.key).steps.map((s) => ({ ...s, day: undefined })) })} />
                </div>
                <div className="fld"><label htmlFor={`${id}p`}>Priority</label><PriorityPick id={`${id}p`} value={j.priority} onChange={(e) => change(j.key, { priority: Number(e.target.value) })} /></div>
              </div>
              {!j.said && <p className="hint">No date yet, so this is the first day it can be ready with one step a day.</p>}

              {j.wide ? (
                <StepRows
                  steps={j.steps} onChange={(l) => change(j.key, { steps: l.map(({ person: _p, own, ...s }) => ({ ...s, day: own })) })}
                  who={(s, x, set) => s.kind !== "client" && (
                    <>
                      <select aria-label={`Who does ${s.name || `step ${x + 1}`}`} value={s.person} onChange={(e) => set({ picked: Number(e.target.value) })}><WhoOptions people={data.people} kind={s.kind} /></select>
                      {s.kind === "work" && <select aria-label={`Time for ${s.name || `step ${x + 1}`}`} value={s.minutes} onChange={(e) => set({ minutes: Number(e.target.value) })}>{TIMES(s.minutes)}</select>}
                    </>
                  )}
                />
              ) : (
                <div className="step-who">
                  {j.steps.map((s) => (
                    <label key={s.key} className={`is-${s.kind}`}>
                      <span><b>{s.name || "Step"}</b> <small>{dayWord(s.day, today)}</small></span>
                      {s.kind === "client" ? <span className="muted who-client">{data.clients.find((c) => c.id === j.client)?.name ?? "The client"}</span>
                        : <select value={s.person} onChange={(e) => stepTo(j.key, s.key, { picked: Number(e.target.value) })}><WhoOptions people={data.people} kind={s.kind} /></select>}
                    </label>
                  ))}
                </div>
              )}
              <div className="acts draft-more">
                <button type="button" className="linkbtn" aria-expanded={j.wide} onClick={() => change(j.key, { wide: !j.wide })}>{j.wide ? "Done with the steps" : "Change the steps"}</button>
                {j.service > 0 && j.plan?.steps.length > 2 && <button type="button" className="linkbtn" onClick={() => change(j.key, (old) => plan(old, data.services.find((s) => s.id === j.service), !j.small))}>{j.small ? `Use all steps (${j.plan.steps.length})` : "Small job: one person does it"}</button>}
              </div>

              {j.full && (
                <div className="note full">
                  <span><b>{data.people.find((p) => p.id === j.full.step.person)?.name} is full {dayWord(j.full.step.day, today)}:</b> {hours(j.full.minutes)} of work planned, with “{j.full.step.name}”.</span>
                  {j.full.to && <button type="button" className="btn-sm btn-white" onClick={() => change(j.key, (old) => {
                    const l = old.steps.map((s) => (s.key === j.full.step.key ? { ...s, day: j.full.to } : s)), end = placeDays(l, old.due, today).at(-1);
                    return { steps: l, due: end > old.due ? end : old.due };
                  })}>Do it {dayWord(j.full.to, today)}</button>}
                </div>
              )}

              {j.needs.length > 0 && (
                <div className="need">
                  <b>Do we have everything?</b>
                  <div className="checks">{j.needs.map((x, y) => <label key={x.t}><input type="checkbox" checked={x.got} onChange={(e) => change(j.key, (old) => ({ needs: old.needs.map((o, z) => (z === y ? { ...o, got: e.target.checked } : o)) }))} /> {x.t}</label>)}</div>
                  {missing.length > 0 && <WhatsApp phone={phones?.[j.client]} className="linkbtn" text={askNeeds(j.title || "your work", missing)}>Ask the client for the rest on WhatsApp</WhatsApp>}
                </div>
              )}
              <div className="fld" style={{ marginTop: 14 }}>
                <label htmlFor={`${id}x`}>Task instructions (optional)</label>
                <textarea id={`${id}x`} rows={2} maxLength={1000} value={j.details} placeholder="Brief, requirements, instructions and links" onChange={(e) => change(j.key, { details: e.target.value })} />
              </div>
              <AttachmentPick id={`${id}files`} files={j.files} disabled={saving} onChange={(files) => change(j.key, { files })} />
              {j.quote && <p className="quote">From the message: “{j.quote}”</p>}
            </fieldset>
          );
        })}
        {error && <div className="msg err" role="alert">{error}</div>}
        {rows.length > 0 && (
          <div className="acts give-bar">
            <button className="btn" disabled={saving}>{saving ? uploading || "Saving…" : gives ? (rows.length > 1 ? `Give out these ${rows.length} jobs` : "Give out this job") : "Send it to the team"}</button>
            <Link href={from === "client" && client ? `/clients/${client}` : "/tasks"} className="linkbtn">Cancel</Link>
            {uploading && <span className="muted" role="status">{uploading}</span>}
            <span className="muted">Whoever is first gets a message. The others when it is their turn.</span>
          </div>
        )}
      </form>
    </div>
  );
}
