"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { saveSteps } from "@/app/job-actions";
import { MOST_STEPS } from "@/lib/jobRules";

const HOURS = [0, 15, 30, 60, 90, 120, 180, 240, 300, 360, 480, 720, 960];
const say = (m) => (m === 0 ? "No time" : m < 60 ? `${m} min` : `${m / 60} h`);
export const TIMES = (now) => [...new Set([...HOURS, now ?? 0])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{say(m)}</option>);

let made = 0;
export const newKey = () => `n${++made}`;

// The people someone can give a step to. Only a manager can check, so a check has a shorter list.
export function WhoOptions({ people, kind, none }) {
  return (
    <>
      {none !== null && <option value={0}>{kind === "check" ? "Whoever checks first" : "Nobody yet"}</option>}
      {people.filter((p) => kind !== "check" || p.checks).map((p) => <option key={p.id} value={p.id}>{p.name}{kind === "check" ? "" : ` (${p.away ? "on leave today" : `${p.open} open`})`}</option>)}
    </>
  );
}

// The steps of a job or a plan, one row each: name, who, when, how long. who(step, i, change) draws the boxes in the middle.
export default function StepRows({ steps, onChange, who, first = true }) {
  const change = (key, what) => onChange(steps.map((s) => (s.key === key ? { ...s, ...what } : s)));
  const up = (i) => onChange(steps.map((s, x) => (x === i - 1 ? steps[i] : x === i ? steps[i - 1] : s)));
  const add = (kind, name) => {
    const s = { key: newKey(), name, kind, role: "", person: 0, picked: 0, minutes: kind === "work" ? 60 : 0, day: steps.at(-1)?.day || undefined, fresh: true };
    onChange([...steps, s]);
  };
  return (
    <div className="rows">
      {steps.map((s, i) => (
        <fieldset className={`step-row is-${s.kind}`} key={s.key}>
          <legend className="sr">Step {i + 1}</legend>
          <span className="step-n" aria-hidden="true">{i + 1}</span>
          <input type="text" aria-label={`Name of step ${i + 1}`} value={s.name} maxLength={60} required autoFocus={s.fresh && s.kind === "work"} placeholder="e.g. Subtitles" onChange={(e) => change(s.key, { name: e.target.value, fresh: false })} />
          <div className="step-boxes">{who(s, i, (what) => change(s.key, what))}</div>
          <div className="step-do">
            <button type="button" className="icon-btn" disabled={i === 0 || (first && i === 1 && s.kind !== "work")} onClick={() => up(i)} aria-label={`Move ${s.name || `step ${i + 1}`} up`} title="Move up">↑</button>
            <button type="button" className="icon-btn" disabled={steps.length === 1} onClick={() => onChange(steps.filter((x) => x.key !== s.key))} aria-label={`Take out ${s.name || `step ${i + 1}`}`} title="Take out">×</button>
          </div>
        </fieldset>
      ))}
      {steps.length < MOST_STEPS && (
        <div className="acts">
          <button type="button" className="btn-sm btn-white" onClick={() => add("work", "")}>+ Step</button>
          <button type="button" className="btn-sm btn-white" onClick={() => add("check", "Check")}>+ Check</button>
          <button type="button" className="btn-sm btn-white" onClick={() => add("client", "Client says yes")}>+ Client says yes</button>
        </div>
      )}
    </div>
  );
}

// On the page of a job: what is still to do, for a manager or whoever asked for it.
export function ChangeSteps({ id, steps: from, people, begun, today }) {
  const router = useRouter();
  const start = () => from.map((s) => ({ ...s, key: newKey(), person: s.person ?? 0 }));
  const [open, setOpen] = useState(false);
  const [steps, setSteps] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!open) return <button type="button" className="btn-sm btn-white" onClick={() => { setSteps(start()); setError(""); setOpen(true); }}>Change people, days or steps</button>;
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    let r;
    try {
      r = await saveSteps(id, steps.map(({ id: step, name, kind, person, day, minutes }) => ({ id: step ?? 0, name, kind, person, day, minutes })));
    } catch {
      r = { error: "That did not arrive. Check your internet and try again." };
    }
    setBusy(false);
    if (r?.error) return setError(r.error);
    setOpen(false);
    router.refresh();
  };
  return (
    <form onSubmit={save} className="change-steps">
      <StepRows
        steps={steps} onChange={setSteps} first={!begun}
        who={(s, i, change) => (
          <>
            {s.kind !== "client" && (
              <select aria-label={`Who does ${s.name || `step ${i + 1}`}`} value={s.person} onChange={(e) => change({ person: Number(e.target.value) })}><WhoOptions people={people} kind={s.kind} /></select>
            )}
            <input type="date" aria-label={`Day for ${s.name || `step ${i + 1}`}`} min={today} value={s.day || today} onChange={(e) => change({ day: e.target.value })} />
            {s.kind === "work" && <select aria-label={`Time for ${s.name || `step ${i + 1}`}`} value={s.minutes} onChange={(e) => change({ minutes: Number(e.target.value) })}>{TIMES(s.minutes)}</select>}
          </>
        )}
      />
      {error && <p className="msg err" role="alert">{error}</p>}
      <div className="acts" style={{ marginTop: 14 }}>
        <button className="btn-sm" disabled={busy}>{busy ? "Saving…" : "Save the steps"}</button>
        <button type="button" className="linkbtn" onClick={() => setOpen(false)} disabled={busy}>Cancel</button>
      </div>
    </form>
  );
}
