// Everything the dashboard shows, asked from the database in one go. Only what this person may use is asked
// (see roles.js); the rest stays empty.
import { all, get } from "./db";
import { STEP_ORDER, TASK_ORDER, TASK_SELECT, dayNow } from "./queries";
import { addDays, weekday } from "./time";
import { can } from "./roles";
import { SLOW } from "./jobRules";

// How many rows each list shows before "See all".
const SHOW = 4;
const SHOW_WORK = 5;

export async function dashboardData(me, t) {
  const monday = addDays(t, -((weekday(t) + 6) % 7));
  const monthStart = Date.parse(`${t.slice(0, 7)}-01T00:00:00+05:30`);

  const allFor = (feature, ...q) => (can(me, feature) ? all(...q) : []);
  const oneFor = (feature, none, ...q) => (can(me, feature) ? get(...q) : none);

  const [dueRows, now, work, review, slow, own, leads, sales, mail, notes, verify, team, clients, done, asked] = await Promise.all([
    // Open jobs per due date, for the week ahead.
    allFor("tasks", "SELECT due, COUNT(*) AS n FROM tasks WHERE status != 'done' AND due BETWEEN ? AND ? GROUP BY due", t, addDays(t, 6)),
    oneFor(
      "tasks", { overdue: 0, today: 0 },
      `SELECT COUNT(*) FILTER (WHERE day < ?1) AS overdue, COUNT(*) FILTER (WHERE day = ?1) AS today
       FROM (SELECT ${dayNow("t")} AS day FROM tasks t WHERE t.status != 'done')`,
      t
    ),
    // What people still have to do. Work already sent for review is in the review list instead.
    allFor("tasks", `${TASK_SELECT} WHERE t.status IN ('todo','doing') AND now_due <= ? ORDER BY ${STEP_ORDER} LIMIT ${SHOW_WORK}`, t),
    allFor("tasks", `SELECT *, COUNT(*) OVER () AS total FROM (${TASK_SELECT} WHERE t.status = 'review') ORDER BY due, id LIMIT ${SHOW}`),
    // Clients who have been thinking about it for days.
    allFor("tasks", `SELECT *, COUNT(*) OVER () AS total FROM (${TASK_SELECT} WHERE t.status = 'client' AND k.ready_at < ?) ORDER BY step_since LIMIT ${SHOW}`, Date.parse(`${addDays(t, 1 - SLOW)}T00:00:00+05:30`)),
    get(`SELECT COUNT(*) AS n FROM tasks t WHERE t.assignee_id = ? AND t.status IN ('todo','doing') AND ${dayNow("t")} <= ?`, me.id, t),
    // Leads that need someone today: their follow-up date has come, or nobody has contacted them yet.
    allFor(
      "leads",
      `SELECT l.id, l.name, l.source, l.stage, l.follow_up, u.name AS assignee, COUNT(*) OVER () AS total
       FROM leads l LEFT JOIN users u ON u.id = l.assigned_to
       WHERE (l.stage = 'new' AND l.follow_up = '') OR (l.stage NOT IN ('won','lost') AND l.follow_up != '' AND l.follow_up <= ?)
       ORDER BY l.follow_up = '', l.follow_up, l.id LIMIT ${SHOW}`,
      t
    ),
    oneFor(
      "leads", { talking: 0, won: 0 },
      `SELECT COUNT(*) FILTER (WHERE stage = 'talking') AS talking,
         COUNT(*) FILTER (WHERE stage = 'won' AND closed_at >= ?) AS won FROM leads`,
      monthStart
    ),
    // Emails nobody has answered, the longest wait first.
    allFor(
      "inbox",
      `SELECT id, subject, contact_name, contact_email, last_at, COUNT(*) OVER () AS total
       FROM mail_threads WHERE done = 0 AND last_dir = 'in' ORDER BY last_at LIMIT ${SHOW}`
    ),
    allFor(
      "samples",
      `SELECT s.id, s.title, s.slug, c.name AS client, COUNT(*) AS n, COUNT(*) OVER () AS total
       FROM sample_comments m JOIN samples s ON s.id = m.sample_id LEFT JOIN clients c ON c.id = s.client_id
       WHERE m.resolved = 0 AND s.archived = 0 GROUP BY s.id ORDER BY MAX(m.at) DESC LIMIT ${SHOW}`
    ),
    // Selfies nobody has checked yet (last 14 days). You never see your own, because nobody verifies themselves.
    oneFor(
      "team", { n: 0 },
      `SELECT COUNT(*) AS n, MIN(a.date) AS oldest FROM attendance a JOIN users u ON u.id = a.user_id
       WHERE a.in_time != '' AND a.verdict = '' AND a.date >= ? AND u.active = 1 AND u.id != ?`,
      addDays(t, -14), me.id
    ),
    (can(me, "tasks") || can(me, "team") ? all : () => [])(
      `SELECT u.id, u.name, u.job_title, u.work_mode, a.status, a.in_time, a.out_time,
         COUNT(k.id) AS todo, COUNT(k.id) FILTER (WHERE ${dayNow("k")} < ?) AS overdue,
         (SELECT COALESCE(y.name || ', ', '') || d.title FROM tasks d LEFT JOIN task_steps y ON y.id = d.step_id AND y.name != 'Do it'
           WHERE d.assignee_id = u.id AND d.status = 'doing' ORDER BY d.due, d.id LIMIT 1) AS doing
       FROM users u LEFT JOIN attendance a ON a.user_id = u.id AND a.date = ?
       LEFT JOIN tasks k ON k.assignee_id = u.id AND k.status IN ('todo','doing')
       WHERE u.active = 1 AND u.role != 'owner' GROUP BY u.id ORDER BY u.name`,
      t, t
    ),
    // Clients with overdue work, or with no open task and no repeating task (nobody is working on them).
    allFor(
      "tasks",
      `SELECT c.id, c.name, COUNT(k.id) AS open, COUNT(k.id) FILTER (WHERE ${dayNow("k")} < ?1) AS overdue, COUNT(*) OVER () AS total
       FROM clients c LEFT JOIN tasks k ON k.client_id = c.id AND k.status != 'done'
       WHERE c.active = 1 GROUP BY c.id
       HAVING COUNT(k.id) FILTER (WHERE ${dayNow("k")} < ?1) > 0
         OR (COUNT(k.id) = 0 AND NOT EXISTS (SELECT 1 FROM recurring r WHERE r.client_id = c.id AND r.active = 1))
       ORDER BY overdue DESC, c.name LIMIT ${SHOW + 1}`,
      t
    ),
    oneFor(
      "tasks", { this_week: 0, last_week: 0 },
      `SELECT COUNT(*) FILTER (WHERE done_at >= ?1) AS this_week, COUNT(*) FILTER (WHERE done_at < ?1) AS last_week
       FROM tasks WHERE status = 'done' AND done_at >= ?2`,
      monday, addDays(monday, -7)
    ),
    // For someone who asks for work but does not see all tasks, like Sales: what they asked for that is not ready yet.
    !can(me, "tasks") && can(me, "ask") ? all(`${TASK_SELECT} WHERE t.created_by = ? AND t.status != 'done' ORDER BY ${TASK_ORDER} LIMIT 20`, me.id) : [],
  ]);

  const dueOn = new Map(dueRows.map((r) => [r.due, r.n]));
  const total = (rows) => rows[0]?.total ?? 0;
  const count = {
    overdue: now.overdue,
    today: now.today,
    review: total(review),
    slow: total(slow),
    leads: total(leads),
    mail: total(mail),
    notes: total(notes),
    verify: verify.n,
    own: own.n,
  };
  return {
    count,
    waiting: count.review + count.slow + count.leads + count.mail + count.notes + count.verify + count.own,
    work, review, slow, leads, mail, notes, verify, team, clients, sales, done, asked,
    clientsTotal: total(clients),
    week: Array.from({ length: 7 }, (_, i) => addDays(t, i)).map((day) => ({ day, n: dueOn.get(day) ?? 0 })),
  };
}
