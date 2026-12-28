import { all, get } from "@/lib/db";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/roles";
import { today, fmtDate } from "@/lib/time";
import { STEP_ORDER, TASK_SELECT } from "@/lib/queries";
import { canOpenTask } from "@/lib/taskRules";
import { stepNow, stepsOf } from "@/lib/jobRules";
import { peopleToPick } from "@/lib/tasks";
import { checkIn, checkOut } from "@/app/actions";
import { PageHead, DueChip, PriorityChip, STATUS, Typed } from "@/components/ui";
import { Did, GiveTo, JobNow, Needs, Track, dayWord } from "@/components/JobParts";
import { PHOTO_KEEP_DAYS } from "@/lib/photos";
import SelfieAttendance from "@/components/SelfieAttendance";

export const metadata = { title: "My Day · Yenoh Desk" };

// One piece of work. The first one is open; the others open with a click, so the page stays short.
function Job({ task, user, people, big }) {
  const now = stepNow(stepsOf(task)), nobody = now.kind === "work" && !now.person;
  const inside = (
    <>
      {task.details && <p className="lead-text" style={{ margin: "10px 0" }}><Typed text={task.details} /></p>}
      {task.note && <div className="note" style={{ margin: "10px 0" }}><b>{task.round > 0 ? "Change: " : "Sent back: "}</b><Typed text={task.note} /></div>}
      <Needs task={task} />
      {nobody
        ? can(user, "ask") ? <><p style={{ margin: "10px 0" }}>Nobody has this step yet, so it is with you. Give it to someone.</p><GiveTo task={task} people={people} back="/my-day" /></> : <p className="muted">Nobody has this step yet.</p>
        : <JobNow task={task} user={user} back="/my-day" big={big} />}
      <p style={{ marginTop: 14 }}><Link href={`/tasks/${task.id}`} className="btn-sm btn-white">Open task · instructions &amp; files</Link> <Link href={`/tasks/${task.id}#comments`} className="linkbtn">{task.comments ? `${task.comments} ${task.comments === 1 ? "comment" : "comments"}` : "Ask or comment"}</Link></p>
    </>
  );
  const top = (
    <span className="day-top">
      <span className="grow">
        <Link href={`/tasks/${task.id}`} className="day-name">{now.name === "Do it" ? task.title : `${now.name}: ${task.title}`}</Link>
        <span className="muted">{task.client} · {task.service}</span>
      </span>
      <span className="chips"><PriorityChip task={task} /><DueChip task={{ ...task, due: task.now_due }} /></span>
    </span>
  );
  if (big) return <div className="card now-box">{top}<Track task={task} words={false} />{inside}</div>;
  return <details className="card day-job"><summary>{top}</summary><Track task={task} words={false} />{inside}</details>;
}

export default async function MyDay({ searchParams }) {
  const user = await requireUser();
  const { error, did, wrong } = await searchParams;
  const t = today();
  const midnight = Date.parse(`${t}T00:00:00+05:30`);
  const [att, [first, ...rest], coming, out, done, moved] = await Promise.all([
    get("SELECT * FROM attendance WHERE user_id = ? AND date = ?", user.id, t),
    all(`${TASK_SELECT} WHERE t.assignee_id = ? AND t.status IN ('todo','doing') ORDER BY ${STEP_ORDER}`, user.id),
    // Jobs with a step for them later on, but not the ones they have right now.
    all(
      `${TASK_SELECT} WHERE t.status != 'done' AND NOT (t.assignee_id = ?1 AND t.status IN ('todo','doing'))
         AND EXISTS(SELECT 1 FROM task_steps y WHERE y.task_id = t.id AND y.person_id = ?1 AND y.done_at IS NULL AND y.kind = 'work' AND y.id != t.step_id) ORDER BY ${STEP_ORDER} LIMIT 30`,
      user.id
    ),
    all(`${TASK_SELECT} WHERE t.assignee_id = ? AND t.status IN ('review','client') ORDER BY t.due, t.id LIMIT 30`, user.id),
    get("SELECT COUNT(*) AS n FROM task_steps WHERE person_id = ? AND kind = 'work' AND done_at >= ?", user.id, midnight),
    Number(did) ? get(`${TASK_SELECT} WHERE t.id = ?`, Number(did)) : null,
  ]);
  const nobody = [first, ...rest].some((task) => task && !stepNow(stepsOf(task)).person);
  const people = nobody && can(user, "ask") ? await peopleToPick() : [];

  return (
    <>
      <PageHead
        title="Hi"
        mark={user.name.split(" ")[0]}
        sub={`${fmtDate(t, { weekday: "long", day: "numeric", month: "long" })}${done.n ? ` · ${done.n} ready today` : ""}`}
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

        {(did || wrong) && <Did task={moved && canOpenTask(user, moved) ? moved : null} wrong={wrong} />}

        {!first && <div className="card empty">Nothing to do right now.{coming.length > 0 ? " Your next work is below, you get a message when it is your turn." : " Nice work."}</div>}
        {first && (
          <section aria-label="Do this now">
            <h2 className="day-h">Do this now</h2>
            <Job task={first} user={user} people={people} big />
          </section>
        )}
        {rest.length > 0 && (
          <section aria-label="After that">
            <h2 className="day-h">After that ({rest.length})</h2>
            <p className="muted day-sub">Already in the right order.</p>
            <div className="stack">{rest.map((task) => <Job key={task.id} task={task} user={user} people={people} />)}</div>
          </section>
        )}
        {coming.length > 0 && (
          <section aria-label="Coming to you">
            <h2 className="day-h">Coming to you ({coming.length})</h2>
            <p className="muted day-sub">Someone else is still working on these. You get a message when it is your turn.</p>
            <div className="card">
              {coming.map((task) => {
                const part = stepsOf(task).find((s) => !s.done && s.person === user.id && s.id !== task.step_id);
                return (
                  <div className="row" key={task.id}>
                    <div className="lead-wrap grow">
                      <Link href={`/tasks/${task.id}`} className="t">{task.title}</Link>
                      <div className="muted">{task.client} · your part: {part.name}, about {dayWord(part.day)}</div>
                      <Track task={task} />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
        {out.length > 0 && (
          <details className="card">
            <summary className="fold">You did your part ({out.length})</summary>
            {out.map((task) => (
              <div className="row" key={task.id}>
                <div className="lead-wrap grow"><Link href={`/tasks/${task.id}`} className="t">{task.title}</Link><div className="muted">{task.client}</div></div>
                <span className="chip soft">{STATUS[task.status]}</span>
              </div>
            ))}
          </details>
        )}
      </div>
    </>
  );
}
