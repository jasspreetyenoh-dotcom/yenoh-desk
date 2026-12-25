import { all, get } from "@/lib/db";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/roles";
import { today, fmtDate } from "@/lib/time";
import { TASK_ORDER, TASK_SELECT, parseList } from "@/lib/queries";
import { checkIn, checkOut, startTask, toggleCheck, submitTask } from "@/app/actions";
import { PageHead, DueChip, Hidden, PriorityChip } from "@/components/ui";
import { PHOTO_KEEP_DAYS } from "@/lib/photos";
import SelfieAttendance from "@/components/SelfieAttendance";

export const metadata = { title: "My Day · Yenoh Desk" };

export default async function MyDay({ searchParams }) {
  const user = await requireUser();
  const { error } = await searchParams;
  const t = today();
  const [att, tasks, done] = await Promise.all([
    get("SELECT * FROM attendance WHERE user_id = ? AND date = ?", user.id, t),
    all(`${TASK_SELECT} WHERE t.assignee_id = ? AND t.status != 'done' ORDER BY ${TASK_ORDER}`, user.id),
    get("SELECT COUNT(*) n FROM tasks WHERE assignee_id = ? AND status = 'done' AND done_at = ?", user.id, t),
  ]);
  const doneToday = done.n;

  return (
    <>
      <PageHead
        title="Hi"
        mark={user.name.split(" ")[0]}
        sub={`${fmtDate(t, { weekday: "long", day: "numeric", month: "long" })}${doneToday ? ` · ${doneToday} approved today` : ""}`}
      />

      <div className="stack" style={{ maxWidth: 760 }}>
        {error === "photo" && <div className="msg err">The photo did not come through. Please try again.</div>}
        {user.role !== "owner" && (
          <div className="card checkin">
            <div>
              <h2 style={{ marginBottom: 2 }}>Attendance</h2>
              <span className="muted">{user.emp_type} · {user.work_mode === "WFH" ? "Working from home" : "Onsite"}</span>
            </div>
            <div className="acts">
              {att?.status === "leave" && <span className="chip yellow">On leave today</span>}
              {att?.in_time && <span className="chip green">In at {att.in_time}</span>}
              {att?.out_time && <span className="chip grey">Out at {att.out_time}</span>}
              {att?.in_flag === "no-camera" && <span className="chip red">No photo at check-in</span>}
              {att?.out_flag === "no-camera" && <span className="chip red">No photo at check-out</span>}
              {att?.verdict === "ok" && <span className="chip green">Photo verified</span>}
              {att?.verdict === "bad" && <span className="chip red">Photo not verified{att.verdict_note ? `: ${att.verdict_note}` : ""}</span>}
              {!att?.in_time && <SelfieAttendance mode="in" action={checkIn} keepDays={PHOTO_KEEP_DAYS} />}
              {att?.in_time && !att?.out_time && <SelfieAttendance mode="out" action={checkOut} keepDays={PHOTO_KEEP_DAYS} />}
            </div>
          </div>
        )}

        <h2 style={{ marginBottom: 0 }}>My tasks ({tasks.length})</h2>
        {tasks.length === 0 && <div className="card empty">No open tasks. Nice work.</div>}

        {tasks.map((task) => {
          const list = parseList(task.checklist);
          const allDone = list.every((c) => c.done);
          return (
            <div className="card" key={task.id}>
              <div className="head">
                <div>
                  <div style={{ fontWeight: 700, fontSize: 16 }}>{task.title}</div>
                  <div className="muted">{can(user, "myclients") ? <Link href={`/clients/${task.client_id}`} className="linkbtn">{task.client}</Link> : task.client} · {task.service} · via {task.source}</div>
                </div>
                <div className="chips"><PriorityChip task={task} /><DueChip task={task} /></div>
              </div>
              {task.details && <p style={{ marginTop: 10, whiteSpace: "pre-wrap" }}>{task.details}</p>}
              {task.note && <div className="note">Sent back: {task.note}</div>}

              {task.status === "todo" && (
                <form action={startTask} style={{ marginTop: 14 }}>
                  <Hidden id={task.id} />
                  <button className="btn-sm">Start</button>
                </form>
              )}

              {task.status === "doing" && (
                <>
                  {list.length > 0 && (
                    <div className="cl">
                      {list.map((c, i) => (
                        <form action={toggleCheck} key={i}>
                          <Hidden id={task.id} />
                          <input type="hidden" name="i" value={i} />
                          <button className={"check" + (c.done ? " on" : "")} aria-pressed={c.done} aria-label={c.t}>
                            {c.done ? "✓" : ""}
                          </button>
                          <span className={c.done ? "done" : ""}>{c.t}</span>
                        </form>
                      ))}
                    </div>
                  )}
                  <form action={submitTask} style={{ marginTop: 12 }}>
                    <Hidden id={task.id} />
                    <div className="fld">
                      <label htmlFor={`proof-${task.id}`}>Proof (link or short note)</label>
                      <input id={`proof-${task.id}`} name="proof" type="text" maxLength={500} defaultValue={task.proof} placeholder="Paste a link to the post, file or screenshot" />
                    </div>
                    <div className="acts">
                      <button className="btn-sm" disabled={!allDone}>Submit for review</button>
                      {!allDone && <span className="muted">Finish the checklist first</span>}
                    </div>
                  </form>
                </>
              )}

              {task.status === "review" && (
                <div style={{ marginTop: 14 }}><span className="chip soft">Sent for review</span></div>
              )}
              <p style={{ marginTop: 12 }}><Link href={`/tasks/${task.id}#comments`} className="linkbtn">{task.comments ? `${task.comments} ${task.comments === 1 ? "comment" : "comments"}` : "Ask or comment"}</Link></p>
            </div>
          );
        })}
      </div>
    </>
  );
}
