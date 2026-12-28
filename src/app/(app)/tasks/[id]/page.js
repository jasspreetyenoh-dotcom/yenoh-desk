import Link from "next/link";
import { notFound } from "next/navigation";
import { all, get } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/roles";
import { fmtDate, today } from "@/lib/time";
import { phoneIn } from "@/lib/phone";
import { TASK_SELECT } from "@/lib/queries";
import { taskAttachments } from "@/lib/taskAttachments";
import { attachmentSize } from "@/lib/taskAttachmentRules";
import { canOpenTask } from "@/lib/taskRules";
import { askNeeds, columnOf, hours, mayChange, mayPlan, needsOf, stepNow, stepsOf } from "@/lib/jobRules";
import { peopleToPick } from "@/lib/tasks";
import { when } from "@/lib/samples-ui";
import { deleteTask, openAgain, updateTask } from "@/app/job-actions";
import { PageHead, DueChip, Hidden, PriorityChip, STATUS, Typed, WhatsApp } from "@/components/ui";
import { Did, JobNow, Left, Needs, dayWord } from "@/components/JobParts";
import { ChangeSteps } from "@/components/StepRows";
import ConfirmButton from "@/components/ConfirmButton";
import TaskComments from "@/components/TaskComments";
import { PriorityPick } from "@/components/TaskPick";
import "@/components/work.css";

export const metadata = { title: "Job · Yenoh Desk" };

export default async function JobPage({ params, searchParams }) {
  const me = await requireUser();
  const { id } = await params;
  const { saved, did, wrong } = await searchParams;
  const task = await get(`${TASK_SELECT} WHERE t.id = ?`, Number(id) || 0);
  if (!task || !canOpenTask(me, task)) notFound();
  const steps = stepsOf(task), now = stepNow(steps), planner = Boolean(now) && mayPlan(me, task), t = today();
  const [log, client, people, files] = await Promise.all([
    all("SELECT l.what, l.at, u.name AS who FROM task_log l LEFT JOIN users u ON u.id = l.user_id WHERE l.task_id = ? ORDER BY l.id DESC LIMIT 40", task.id),
    can(me, "clients") ? get("SELECT contact, email FROM clients WHERE id = ?", task.client_id) : null,
    planner ? peopleToPick() : [],
    taskAttachments(task.id),
  ]);
  const phone = phoneIn(client?.contact), missing = needsOf(task).filter((n) => !n.got).map((n) => n.t);
  // "Pressed too early": for whoever pressed it, or a manager, until the next one begins. An old job stays closed.
  const last = now ? steps[steps.indexOf(now) - 1] : steps.at(-1);
  const undo = last?.done && !now?.started && last.id && Date.now() - last.done < 2 * 864e5 && (can(me, "tasks") || last.by === me.id);
  const mine = steps.filter((s) => !s.done && s.person === me.id && s !== now);

  return (
    <>
      <nav className="task-crumb"><Link href={can(me, "ask") ? "/tasks" : "/my-day"}>{can(me, "ask") ? "Work" : "My Day"}</Link><span aria-hidden="true"> / </span><span>Task details</span></nav>
      <PageHead title={task.title} sub={<>{can(me, "myclients") ? <Link href={`/clients/${task.client_id}`} className="typed-link">{task.client}</Link> : task.client} · {task.service}{task.round > 0 && <> · <b>round {task.round + 1}</b></>}</>}>
        <div className="chips">
          <span className="chip soft">{STATUS[task.status] || task.status}</span>
          <PriorityChip task={task} />
          <DueChip task={task} />
        </div>
      </PageHead>

      {saved && <div className="msg ok">Saved.</div>}
      {(did || wrong) && <Did task={task} wrong={wrong} />}

      <div className="cols2">
        <div className="stack">
          <div className="card">
            <h2>Task instructions</h2>
            <div className="task-meta"><div><small>Assigned to</small><b>{now ? (now.kind === "client" ? task.client : now.who || (now.kind === "check" ? "A manager" : "Nobody yet")) : task.assignee || "Nobody yet"}</b></div><div><small>Due date</small><b>{fmtDate(task.due)}</b></div></div>
            {task.details ? <p className="lead-text"><Typed text={task.details} /></p> : <p className="muted">No additional instructions.</p>}
            <Needs task={task} />
            {missing.length > 0 && can(me, "ask") && <WhatsApp phone={phone} text={askNeeds(task.title, missing)}>Ask the client for the rest</WhatsApp>}
          </div>
          <div className="card" id="attachments">
            <h2>Attachments <span className="muted">({files.length})</span></h2>
            {files.length ? <ul className="task-file-list">{files.map((file) => (
              <li key={file.id}><span className="task-file-icon" aria-hidden="true">↗</span><span className="grow"><b>{file.name}</b><small>{attachmentSize(file.size)}</small></span><a className="btn-sm btn-white" href={`/api/task-attachments/${task.id}/${file.id}`} download>Download</a></li>
            ))}</ul> : <p className="muted">No files attached to this task.</p>}
          </div>
          <div className="card now-box" id="now">
            <h2>{!now ? "This job is done" : now.kind === "client" ? "With the client" : now.kind === "check" ? now.name === "Check" ? "Check this work" : now.name : `Now: ${now.name}`}</h2>
            {!now && <p>Finished on {fmtDate(task.done_at)}.</p>}
            {task.note && now?.kind === "work" && <div className="note" style={{ margin: "0 0 14px" }}><b>{task.round > 0 ? "Change: " : "Sent back: "}</b><Typed text={task.note} /></div>}
            <JobNow task={task} user={me} phone={phone} email={client?.email} />
            {!now && steps.some((s) => s.proof) && <p style={{ marginTop: 8 }}><Left text={task.proof || steps.filter((s) => s.proof).at(-1).proof} /></p>}
            {mine.length > 0 && <p className="muted" style={{ marginTop: 12 }}>Your part comes later: {mine.map((s) => `${s.name}, about ${dayWord(s.day)}`).join(" and ")}. You get a message.</p>}
            {undo && <form action={openAgain} style={{ marginTop: 12 }}><Hidden id={task.id} /><button className="linkbtn">Pressed too early? Open “{last.name}” again</button></form>}
          </div>

          <TaskComments task={task} me={me} />
        </div>

        <div className="stack">
          <div className="card" id="steps">
            <h2>Steps</h2>
            <ol className="steps">
              {steps.map((s, i) => (
                <li key={i} className={s.done ? "done" : s === now ? "now" : ""}>
                  <span className={"dot" + (s.done ? " done" : s === now ? " now" : "")} aria-hidden="true">{s.done ? "✓" : i + 1}</span>
                  <span className="grow"><b>{s.name}</b><br /><span className="muted">{s.done ? "Ready" : dayWord(s.day)}{s.minutes > 0 && ` · ${hours(s.minutes)}`}</span></span>
                  <span className={s.kind === "work" && !s.who ? "chip red" : "muted"}>{s.kind === "client" ? task.client : s.who ?? (s.kind === "check" ? "A manager" : "Nobody yet")}</span>
                </li>
              ))}
            </ol>
            {planner && <ChangeSteps id={task.id} steps={steps.filter((s) => !s.done).map(({ id, name, kind, person, day, minutes }) => ({ id, name, kind, person, day, minutes }))} people={people} begun={steps.some((s) => s.done)} today={t} />}
          </div>

          {log.length > 0 && (
            <div className="card">
              <details open={log.length < 6}>
                <summary className="fold">What happened ({log.length})</summary>
                <ul className="happened">
                  {log.map((l, i) => <li key={i}><b>{l.who ?? "Someone who left"}</b> {l.what} <span className="muted">{when(l.at)}</span></li>)}
                </ul>
              </details>
            </div>
          )}

          {mayChange(me, task) && (
            <div className="card">
              <details open={wrong === "change"}>
                <summary className="fold">Change the name, date or details</summary>
                <form action={updateTask} style={{ marginTop: 14 }} key={[task.title, task.details, task.due, task.priority].join("|")}>
                  <Hidden id={task.id} />
                  <div className="fld">
                    <label htmlFor="title">Name</label>
                    <input id="title" name="title" type="text" required maxLength={160} defaultValue={task.title} />
                  </div>
                  <div className="fld">
                    <label htmlFor="details">Details</label>
                    <textarea id="details" name="details" maxLength={2000} defaultValue={task.details} />
                  </div>
                  <div className="grid2">
                    <div className="fld">
                      <label htmlFor="due">Ready by</label>
                      <input id="due" name="due" type="date" required defaultValue={task.due} />
                    </div>
                    <div className="fld">
                      <label htmlFor="priority">Priority</label>
                      <PriorityPick id="priority" name="priority" defaultValue={task.priority} />
                    </div>
                  </div>
                  <button className="btn-sm">Save changes</button>
                </form>
                <form action={deleteTask} className="also">
                  <Hidden id={task.id} />
                  <ConfirmButton className="linkbtn" message="Delete this job for good, with its steps, comments and attachments? This cannot be undone.">Delete this job</ConfirmButton>
                </form>
              </details>
            </div>
          )}
          <p className="muted">Came from {task.source}, {fmtDate(task.created_at)}. {can(me, "ask") ? <Link href={columnOf(task) === "done" ? "/tasks?view=board" : "/tasks"} className="linkbtn">Back to {can(me, "tasks") ? "all work" : "work I asked for"}</Link> : <Link href="/my-day" className="linkbtn">Back to My Day</Link>}</p>
        </div>
      </div>
    </>
  );
}
