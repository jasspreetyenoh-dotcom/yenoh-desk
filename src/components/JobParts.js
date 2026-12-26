// The parts of a job that several pages show: the dots, who has it now, and the box with what to do next.
import Link from "next/link";
import { fmtDate, today } from "@/lib/time";
import { parseList } from "@/lib/queries";
import { askYes, atNow, linkIn, listIsDue, mayFinish, needsOf, stepNow, stepsOf } from "@/lib/jobRules";
import { finishJob, giveTo, returnWork, startJob, tickCheck, tickSent } from "@/app/job-actions";
import { WhoOptions } from "./StepRows";
import { Hidden, Typed, WhatsApp } from "./ui";
import "./jobs.css";

const short = (name) => name.trim().slice(0, 2);
export const dayWord = (d) => (d === today() ? "today" : fmtDate(d, { weekday: "short", day: "numeric", month: "short" }));

// One dot per step: a tick is ready, yellow is now, the letters are the person, the square one is the client.
export function Track({ task, words = true }) {
  const steps = stepsOf(task), now = stepNow(steps);
  return (
    <div className="track">
      <span className="dots" aria-hidden="true">
        {steps.map((s, i) => (
          <span
            key={i} title={`${s.name}: ${s.kind === "client" ? "client" : s.who ?? (s.kind === "check" ? "a manager" : "nobody yet")}`}
            className={"dot" + (s.done ? " done" : s === now ? " now" : "") + (s.kind === "client" ? " ask" : s.kind === "work" && !s.who && !s.done ? " nobody" : "")}
          >
            {s.done ? "✓" : s.kind === "client" ? "Cl" : s.who ? short(s.who) : s.kind === "check" ? "OK" : "?"}
          </span>
        ))}
      </span>
      {words && now && <span className="track-now"><span className="sr">Step {steps.indexOf(now) + 1} of {steps.length}: </span><b>{now.name}</b>{now.kind === "work" && `, ${now.who ?? "nobody yet"}`}</span>}
    </div>
  );
}

// "Passed on. Now: Edit, Ravi." after a button was pressed. did: the number in the address.
export function Did({ task, wrong }) {
  if (wrong) return <div className="msg err" role="alert">{wrong === "list" ? "Tick the whole checklist first, then it can go on." : wrong === "change" ? "Check the name and the due date." : "This job has already moved on, so nothing was changed."}</div>;
  if (!task) return null;
  return <div className="msg ok" role="status">{task.status === "done" ? <>“{task.title}” is done.</> : <>Saved. “{task.title}” is now at: {atNow(task)}.</>}</div>;
}

// A link or a few words that somebody left for the next one.
export const Left = ({ text }) => (text ? <span className="lead-wrap"><Typed text={text} /></span> : null);

// What the people before left behind, the newest first. Only from work, because a check leaves nothing.
export function handed(task) {
  const steps = stepsOf(task), now = stepNow(steps);
  return steps.filter((s) => s !== now && s.kind === "work" && s.proof && s.done).reverse();
}

export function Handed({ task, first = "From" }) {
  const list = handed(task);
  if (!list.length) return null;
  return (
    <ul className="handed">
      {list.map((s, i) => <li key={i}><b>{first} {s.who ?? "someone who left"}, {s.name}:</b> <Left text={s.proof} /></li>)}
    </ul>
  );
}

// What the client still has to send, with a tick for each.
export function Needs({ task }) {
  const needs = needsOf(task);
  if (!needs.length) return null;
  return (
    <div className="cl">
      <span className="lbl">From the client</span>
      {needs.map((n, i) => (
        <form action={tickSent} key={i}>
          <Hidden id={task.id} /><input type="hidden" name="i" value={i} />
          <button className={"check" + (n.got ? " on" : "")} aria-pressed={n.got} aria-label={n.t}>{n.got ? "✓" : ""}</button>
          <span className={n.got ? "done" : ""}>{n.t}</span>
        </form>
      ))}
    </div>
  );
}

const At = ({ task, now, back }) => <><Hidden id={task.id} /><input type="hidden" name="at" value={now.pos} />{back && <input type="hidden" name="back" value={back} />}</>;

// "Not good yet": what has to change, and who does it again.
export function SendBack({ task, now, back, label, who = "Who does it again" }) {
  const before = stepsOf(task).filter((s) => s.kind === "work" && s.done), client = now.kind === "client", id = `back-${task.id}`;
  return (
    <details className="sendback">
      <summary className="btn-sm btn-white">{label ?? (client ? "They want a change" : "Send back")}</summary>
      <form action={returnWork}>
        <At task={task} now={now} back={back} />
        <div className="fld">
          <label htmlFor={`${id}-n`}>{client ? "What does the client want to change?" : "What has to change?"}</label>
          <textarea id={`${id}-n`} name="note" required maxLength={500} rows={2} placeholder="e.g. Make the phone number bigger" />
        </div>
        {before.length > 1 && (
          <div className="fld">
            <label htmlFor={`${id}-t`}>{who}</label>
            <select id={`${id}-t`} name="to" defaultValue={before.at(-1).pos}>
              {before.map((s) => <option key={s.pos} value={s.pos}>{s.who ?? "Nobody"} ({s.name})</option>)}
            </select>
          </div>
        )}
        <button className="btn-sm">Send it back</button>
      </form>
    </details>
  );
}

// "Nobody has this yet": pick someone, right where you see it.
export function GiveTo({ task, people, back }) {
  const now = stepNow(stepsOf(task));
  return (
    <form action={giveTo} className="acts give-to">
      <At task={task} now={now} back={back} />
      <select name="person" required defaultValue="" aria-label={`Who does ${now.name} for ${task.title}`}><option value="" disabled>Who does it?</option><WhoOptions people={people} kind={now.kind} none={null} /></select>
      <button className="btn-sm">Give it</button>
    </form>
  );
}

// The one thing that has to happen now, for whoever is looking. phone and email of the client only for "All clients".
// hand: also show what the people before left, unless the page already does.
export function JobNow({ task, user, back, phone, email, big = true, hand = true }) {
  const steps = stepsOf(task), now = stepNow(steps);
  if (!now) return null;
  const next = steps[steps.indexOf(now) + 1], may = mayFinish(user, task, now), mine = task.assignee_id === user.id && now.person === user.id;
  const btn = big ? "btn" : "btn-sm";

  if (now.kind === "check") {
    if (!may) return <p className="muted">{now.who ?? "A manager"} checks it now. {next ? "After that it goes on by itself." : ""}</p>;
    return (
      <>
        {handed(task).length ? hand && <Handed task={task} /> : <p className="muted" style={{ marginBottom: 10 }}>Nobody left a link or a note.</p>}
        <div className="now-do">
          <form action={finishJob}>
            <At task={task} now={now} back={back} />
            {big && email && (
              <details style={{ marginBottom: 14 }}>
                <summary className="muted" style={{ cursor: "pointer" }}>Email the client too?</summary>
                <div className="checks" style={{ gridTemplateColumns: "1fr", margin: "10px 0" }}>
                  <label className="lead-wrap"><input type="checkbox" name="tell_client" /> Yes, send this to {email}</label>
                </div>
                <div className="fld">
                  <label htmlFor="client_message">Message to the client</label>
                  <textarea id="client_message" name="client_message" maxLength={3000} style={{ minHeight: 170 }}
                    defaultValue={next?.kind === "client"
                      ? `Hi,\n\n"${task.title}" is ready for you to look at.${linkIn(task.proof) ? `\n${linkIn(task.proof)}` : ""}\n\nIs it okay like this? If you want to change something, just reply to this email.\n\nYenoh\nyenoh.in`
                      : `Hi,\n\nYour ${task.service} work is ready.\n\nIf you want to change something, just reply to this email.\n\nYenoh\nyenoh.in`} />
                </div>
              </details>
            )}
            <button className={btn}>Approve</button>
          </form>
          <SendBack task={task} now={now} back={back} />
        </div>
      </>
    );
  }

  if (now.kind === "client") {
    if (!may) return <p className="muted">The client is looking at it. You get a message when there is something for you.</p>;
    return (
      <>
        {big && <Handed task={task} />}
        <div className="now-do">
          <WhatsApp phone={phone} text={askYes(task.title, linkIn(task.proof))}>{task.step_since && Date.now() - task.step_since > 864e5 ? "Remind on WhatsApp" : "Show it on WhatsApp"}</WhatsApp>
          <form action={finishJob}><At task={task} now={now} back={back} /><button className={btn}>Client said yes</button></form>
          <SendBack task={task} now={now} back={back} />
        </div>
      </>
    );
  }

  // Work. Someone else's work can be marked as ready by a manager, but that is not the first thing they see.
  if (!may) return <p className="muted">{now.who ?? "Nobody yet"}{now.started ? " is working on it." : now.who ? " has it now." : " has this step."}</p>;
  const list = parseList(task.checklist), tick = listIsDue(steps) && list.length > 0, ready = !tick || list.every((c) => c.done), id = `proof-${task.id}`;
  const on = !next ? "" : next.kind === "check" ? ", send it to be checked" : next.kind === "work" && next.person === now.person && now.person ? `, go on to ${next.name}` : `, pass it on to ${next.kind === "client" ? "the client" : next.who ?? "the next step"}`;
  return (
    <>
      <Handed task={task} />
      {tick && (
        <div className="cl">
          <span className="lbl">Check this before it goes on</span>
          {list.map((c, i) => (
            <form action={tickCheck} key={i}>
              <Hidden id={task.id} /><input type="hidden" name="i" value={i} />
              <button className={"check" + (c.done ? " on" : "")} aria-pressed={c.done} aria-label={c.t}>{c.done ? "✓" : ""}</button>
              <span className={c.done ? "done" : ""}>{c.t}</span>
            </form>
          ))}
        </div>
      )}
      <form action={finishJob} className="now-form">
        <At task={task} now={now} back={back} />
        <div className="fld">
          <label htmlFor={id}>{next ? "Link or note for the next person" : "Link or note"}</label>
          <input id={id} name="proof" type="text" maxLength={500} defaultValue={now.proof} placeholder="e.g. a link to the file or the post" autoComplete="off" />
        </div>
        <div className="acts">
          <button className={btn} disabled={!ready}>{mine || !now.who ? "Ready" : `${now.who} is ready`}{on}</button>
          {!now.started && mine && <button className="btn-sm btn-white" formAction={startJob} formNoValidate>I am on it</button>}
          {now.started && mine && <span className="chip soft">You are on it</span>}
          {!ready && <span className="muted">Tick the list first</span>}
        </div>
      </form>
    </>
  );
}

