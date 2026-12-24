import Link from "next/link";
import { all, get } from "@/lib/db";
import { requireManager } from "@/lib/auth";
import { today, addDays, fmtDate } from "@/lib/time";
import { TASK_SELECT } from "@/lib/queries";
import { approveTask, sendBackTask } from "@/app/actions";
import { PageHead, DueChip, TodayChip, Hidden } from "@/components/ui";
import { FollowChip } from "@/components/leads";

export const metadata = { title: "Dashboard · Yenoh Desk" };

export default async function Dashboard() {
  const me = await requireManager();
  const t = today();
  // The questions below are asked together, not one after another.
  const pOverdue = all(`${TASK_SELECT} WHERE t.status != 'done' AND t.due < ? ORDER BY t.due`, t);
  const pDue = all(`${TASK_SELECT} WHERE t.status != 'done' AND t.due = ? ORDER BY t.id`, t);
  const pReview = all(`${TASK_SELECT} WHERE t.status = 'review' ORDER BY t.due`);
  const pTeam = all(
    `SELECT u.id, u.name, u.job_title, u.emp_type, u.work_mode, a.status, a.in_time, a.out_time
     FROM users u LEFT JOIN attendance a ON a.user_id = u.id AND a.date = ?
     WHERE u.active = 1 AND u.role != 'owner' ORDER BY u.name`,
    t
  );
  // Selfies nobody has checked yet (last 14 days). You never see your own, because nobody verifies themselves.
  const pVerify = get(
    `SELECT COUNT(*) AS n, MIN(a.date) AS oldest FROM attendance a JOIN users u ON u.id = a.user_id
     WHERE a.in_time != '' AND a.verdict = '' AND a.date >= ? AND u.active = 1 AND u.id != ?`,
    addDays(t, -14), me.id
  );
  // Sales leads that need someone today: nobody has contacted them yet, or their follow-up date has come.
  const pLeads = all(
    `SELECT l.id, l.name, l.source, l.stage, l.follow_up, u.name AS assignee, COUNT(*) OVER () AS total
     FROM leads l LEFT JOIN users u ON u.id = l.assigned_to
     WHERE (l.stage = 'new' AND l.follow_up = '') OR (l.stage NOT IN ('won','lost') AND l.follow_up != '' AND l.follow_up <= ?)
     ORDER BY l.stage != 'new', l.follow_up, l.id LIMIT 6`,
    t
  );
  const [overdue, dueToday, review, team, verify, leads] = await Promise.all([pOverdue, pDue, pReview, pTeam, pVerify, pLeads]);
  const notIn = team.filter((m) => m.status !== "present").length;

  return (
    <>
      <PageHead
        title="Today at"
        mark="Yenoh"
        sub={`${fmtDate(t, { weekday: "long", day: "numeric", month: "long" })} · everything that needs your attention.`}
      >
        <Link href="/tasks/new" className="btn">+ New task</Link>
      </PageHead>

      <div className="tiles">
        <div className={"tile" + (overdue.length ? " bad" : "")}>
          <div className="n">{overdue.length}</div>
          <div className="l">Overdue tasks</div>
        </div>
        <div className="tile hot">
          <div className="n">{dueToday.length}</div>
          <div className="l">Due today</div>
        </div>
        <div className="tile">
          <div className="n">{review.length}</div>
          <div className="l">Waiting for review</div>
        </div>
        <div className="tile">
          <div className="n">{notIn}</div>
          <div className="l">Not in / on leave</div>
        </div>
      </div>

      <div className="cols2">
        <div className="stack">
          {verify.n > 0 && (
            <div className="card">
              <h2>Check-ins to verify</h2>
              <div className="row">
                <div>
                  <div className="t">{verify.n} {verify.n === 1 ? "selfie has" : "selfies have"} not been checked yet</div>
                  <div className="muted">Compare each one with the person's reference photo.</div>
                </div>
                <Link href={`/attendance?day=${verify.oldest}#photos`} className="btn-sm">Check now</Link>
              </div>
            </div>
          )}
          {leads.length > 0 && (
            <div className="card">
              <h2>Leads to contact</h2>
              {leads.map((l) => (
                <div className="row" key={l.id}>
                  <div>
                    <Link href={`/leads/${l.id}`} className="t">{l.name}</Link>
                    <div className="muted">From {l.source} · {l.assignee || "nobody has taken it"}</div>
                  </div>
                  {l.follow_up ? <FollowChip lead={l} /> : <span className="chip yellow">New</span>}
                </div>
              ))}
              {leads[0].total > leads.length && (
                <p style={{ marginTop: 10 }}><Link href="/leads" className="linkbtn">See all {leads[0].total}</Link></p>
              )}
            </div>
          )}
          <div className="card">
            <h2>Waiting for your review</h2>
            {review.length === 0 && <div className="empty">Nothing to review.</div>}
            {review.map((task) => (
              <div className="row" key={task.id}>
                <div>
                  <Link href={`/tasks/${task.id}`} className="t">{task.title}</Link>
                  <div className="muted">{task.client} · {task.service} · by {task.assignee}</div>
                </div>
                <div className="acts">
                  <form action={approveTask}><Hidden id={task.id} /><button className="btn-sm">Approve</button></form>
                  <form action={sendBackTask}><Hidden id={task.id} /><button className="btn-sm btn-white">Send back</button></form>
                </div>
              </div>
            ))}
          </div>

          <div className="card">
            <h2>Overdue</h2>
            {overdue.length === 0 && <div className="empty">Nothing is overdue.</div>}
            {overdue.map((task) => (
              <div className="row" key={task.id}>
                <div>
                  <Link href={`/tasks/${task.id}`} className="t">{task.title}</Link>
                  <div className="muted">{task.client} · {task.service} · {task.assignee}</div>
                </div>
                <DueChip task={task} />
              </div>
            ))}
          </div>

          <div className="card">
            <h2>Due today</h2>
            {dueToday.length === 0 && <div className="empty">Nothing is due today.</div>}
            {dueToday.map((task) => (
              <div className="row" key={task.id}>
                <div>
                  <Link href={`/tasks/${task.id}`} className="t">{task.title}</Link>
                  <div className="muted">{task.client} · {task.service} · {task.assignee}</div>
                </div>
                <span className="chip">{{ todo: "To do", doing: "In progress", review: "In review" }[task.status]}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <h2>Team today</h2>
          {team.length === 0 && (
            <div className="empty">No team members yet. <Link href="/team" style={{ textDecoration: "underline" }}>Add your team</Link>.</div>
          )}
          {team.map((m) => (
            <div className="row" key={m.id}>
              <div>
                <div className="t">{m.name}</div>
                <div className="muted">{[m.job_title, m.emp_type, m.work_mode].filter(Boolean).join(" · ")}</div>
              </div>
              <TodayChip att={m} />
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
