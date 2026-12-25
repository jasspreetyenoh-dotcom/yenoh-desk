import Link from "next/link";
import { notFound } from "next/navigation";
import { get } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/roles";
import { fmtDate } from "@/lib/time";
import { TASK_SELECT, parseList, activeUsers } from "@/lib/queries";
import { canOpenTask } from "@/lib/taskRules";
import { approveTask, sendBackTask, updateTask, deleteTask } from "@/app/actions";
import { PageHead, DueChip, Hidden, PriorityChip, STATUS } from "@/components/ui";
import ConfirmButton from "@/components/ConfirmButton";
import TaskComments from "@/components/TaskComments";
import { PriorityPick } from "@/components/TaskPick";
import "@/components/work.css";

export const metadata = { title: "Task · Yenoh Desk" };

function Proof({ task }) {
  if (!task.proof) return null;
  return (
    <p style={{ marginBottom: 14 }}>
      <span className="lbl">Proof from {task.assignee}</span>
      {/^https?:\/\//i.test(task.proof)
        ? <a href={task.proof} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "underline", wordBreak: "break-all" }}>{task.proof}</a>
        : <span style={{ wordBreak: "break-word" }}>{task.proof}</span>}
    </p>
  );
}

export default async function TaskPage({ params, searchParams }) {
  const me = await requireUser();
  const seesAll = can(me, "tasks");
  const { id } = await params;
  const { saved, error } = await searchParams;
  const task = await get(`${TASK_SELECT} WHERE t.id = ?`, Number(id) || 0);
  if (!task || !canOpenTask(me, task)) notFound();
  // Whoever asked for it may change it until it is started. Whoever does it reads it here and works on it in My Day.
  const asked = can(me, "ask") && task.created_by === me.id;
  const mayChange = seesAll || (asked && task.status === "todo");
  const isMine = task.assignee_id === me.id;
  const users = await activeUsers();
  const clientEmail = can(me, "clients") && (await get("SELECT email FROM clients WHERE id = ?", task.client_id))?.email;
  const list = parseList(task.checklist);

  return (
    <>
      <PageHead title={task.title} sub={<>{can(me, "myclients") ? <Link href={`/clients/${task.client_id}`} className="typed-link">{task.client}</Link> : task.client} · {task.service} · {isMine ? "yours" : `with ${task.assignee}`} · came from {task.source} · created {fmtDate(task.created_at)}</>}>
        <div className="chips">
          <span className="chip soft">{STATUS[task.status]}</span>
          <PriorityChip task={task} />
          <DueChip task={task} />
        </div>
      </PageHead>

      {saved && <div className="msg ok">Saved.</div>}
      {error && <div className="msg err">Check the title, person and due date.</div>}

      <div className="cols2">
        <div className="stack">
          {isMine && !asked && !seesAll && (
            <div className="card">
              <h2>What to do</h2>
              <p className="lead-text">{task.details || "No details were added. Ask below if something is not clear."}</p>
              <p style={{ marginTop: 14 }}><Link href="/my-day" className="btn-sm btn-white">Work on it in My Day</Link></p>
            </div>
          )}

          {asked && !seesAll && (
            <div className="card">
              <h2>How far it is</h2>
              <p style={{ marginBottom: task.proof ? 14 : 0 }}>{{ todo: `${task.assignee} has not started yet.`, doing: `${task.assignee} is working on it.`, review: `${task.assignee} is done. A manager is checking it now.`, done: `Done and checked on ${fmtDate(task.done_at)}.` }[task.status]}</p>
              {["review", "done"].includes(task.status) && <Proof task={task} />}
              {task.details && !mayChange && <div className="note" style={{ whiteSpace: "pre-wrap" }}>{task.details}</div>}
            </div>
          )}

          {task.status === "review" && seesAll && (
            <div className="card">
              <h2>Review this work</h2>
              {task.proof ? <Proof task={task} /> : <p className="muted" style={{ marginBottom: 14 }}>No proof link or note was added.</p>}
              <form action={approveTask} style={{ marginBottom: 18 }}>
                <Hidden id={task.id} />
                {clientEmail && (
                  <details style={{ marginBottom: 14 }}>
                    <summary className="muted" style={{ cursor: "pointer" }}>Email the client too?</summary>
                    <div className="checks" style={{ gridTemplateColumns: "1fr", margin: "10px 0" }}>
                      <label className="lead-wrap"><input type="checkbox" name="tell_client" /> Yes, send this to {clientEmail}</label>
                    </div>
                    <div className="fld">
                      <label htmlFor="client_message">Message to the client</label>
                      <textarea
                        id="client_message" name="client_message" maxLength={3000} style={{ minHeight: 170 }}
                        defaultValue={`Hi,\n\nYour ${task.service} work is ready.\n\nIf you want to change something, just reply to this email.\n\nYenoh\nyenoh.in`}
                      />
                    </div>
                  </details>
                )}
                <button className="btn">Approve</button>
              </form>
              <form action={sendBackTask}>
                <Hidden id={task.id} />
                <div className="fld">
                  <label htmlFor="note">What needs fixing?</label>
                  <textarea id="note" name="note" maxLength={500} placeholder="Tell them what to change" />
                </div>
                <button className="btn-sm btn-white">Send back</button>
              </form>
            </div>
          )}

          <TaskComments task={task} me={me} />

          {mayChange && (
            <div className="card">
              <h2>Edit task</h2>
              <form action={updateTask} key={[task.title, task.details, task.assignee_id, task.due, task.priority].join("|")}>
                <Hidden id={task.id} />
                <div className="fld">
                  <label htmlFor="title">Title</label>
                  <input id="title" name="title" type="text" required maxLength={160} defaultValue={task.title} />
                </div>
                <div className="fld">
                  <label htmlFor="details">Details</label>
                  <textarea id="details" name="details" maxLength={1000} defaultValue={task.details} />
                </div>
                <div className="grid2">
                  <div className="fld">
                    <label htmlFor="assignee_id">Assigned to</label>
                    <select id="assignee_id" name="assignee_id" defaultValue={task.assignee_id}>
                      {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                    </select>
                  </div>
                  <div className="fld">
                    <label htmlFor="due">Due date</label>
                    <input id="due" name="due" type="date" required defaultValue={task.due} />
                  </div>
                  <div className="fld">
                    <label htmlFor="priority">Priority</label>
                    <PriorityPick id="priority" name="priority" defaultValue={task.priority} />
                  </div>
                </div>
                <button className="btn-sm">Save changes</button>
              </form>
            </div>
          )}
        </div>

        <div className="stack">
          <div className="card">
            <h2>Checklist</h2>
            {list.length === 0 && <div className="empty">No checklist for this service.</div>}
            {list.map((c, i) => (
              <div className="row" key={i}>
                <span>{c.t}</span>
                <span className={"chip " + (c.done ? "green" : "grey")}>{c.done ? "Done" : "Not yet"}</span>
              </div>
            ))}
            {task.note && <div className="note">Sent back: {task.note}</div>}
          </div>

          {mayChange && (
            <div className="card">
              <h2>Delete task</h2>
              <p className="muted" style={{ marginBottom: 12 }}>This removes the task for good. It cannot be undone.</p>
              <form action={deleteTask}>
                <Hidden id={task.id} />
                <ConfirmButton className="btn-sm btn-danger" message="Delete this task for good? This cannot be undone.">
                  Delete this task
                </ConfirmButton>
              </form>
            </div>
          )}
          {can(me, "ask") ? <Link href="/tasks" className="linkbtn">Back to {seesAll ? "all tasks" : "work I asked for"}</Link> : <Link href="/my-day" className="linkbtn">Back to My Day</Link>}
        </div>
      </div>
    </>
  );
}
