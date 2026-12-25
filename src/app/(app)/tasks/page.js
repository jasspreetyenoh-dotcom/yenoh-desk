import Link from "next/link";
import { all } from "@/lib/db";
import { requireCan } from "@/lib/auth";
import { can } from "@/lib/roles";
import { clientsToPick } from "@/lib/clients";
import { today, addDays, isDate, isMonth, fmtDate } from "@/lib/time";
import { TASK_ORDER, TASK_SELECT, activeUsers } from "@/lib/queries";
import { approveTask, sendBackTask } from "@/app/actions";
import { PageHead, DueChip, Hidden, PriorityChip, STATUS } from "@/components/ui";
import TaskCalendar, { calendarRange } from "@/components/TaskCalendar";
import "@/components/work.css";

export const metadata = { title: "Tasks · Yenoh Desk" };

// Which due dates to show. The dashboard also links here with one exact day, e.g. ?due=2026-12-28.
const DUE = { overdue: "Overdue", today: "Due today", week: "Due in the next 7 days" };
const MOST = 500; // a search can go through years of finished work

export default async function TasksPage({ searchParams }) {
  const user = await requireCan("ask");
  const seesAll = can(user, "tasks"); // otherwise only the tasks they asked for
  const sp = await searchParams;
  const client = Number(sp.client) || 0;
  const person = Number(sp.person) || 0;
  const q = String(sp.q ?? "").trim().slice(0, 80);
  const t = today();
  const calendar = sp.view === "calendar";
  const month = isMonth(String(sp.month ?? "")) ? String(sp.month) : t.slice(0, 7);
  const due = !calendar && (Object.hasOwn(DUE, sp.due ?? "") || isDate(String(sp.due ?? ""))) ? String(sp.due) : "";

  const where = ["1 = 1"], params = [];
  const only = (sql, ...values) => { where.push(sql); params.push(...values); };
  if (!seesAll) only("t.created_by = ?", user.id);
  if (client) only("t.client_id = ?", client);
  if (person) only("t.assignee_id = ?", person);
  // Every word has to be somewhere in the task, its client, its service or the person's name.
  for (const word of q.split(/\s+/).filter(Boolean).slice(0, 8)) {
    only("(t.title || ' ' || t.details || ' ' || c.name || ' ' || s.name || ' ' || u.name) LIKE ? ESCAPE '\\'", `%${word.replace(/[\\%_]/g, "\\$&")}%`);
  }
  if (calendar) only("t.due BETWEEN ? AND ?", ...calendarRange(month));
  else {
    // Finished tasks stay on the board for 14 days, then drop off. A search finds the older ones too.
    if (!q) only("(t.status != 'done' OR t.done_at >= ?)", addDays(t, -14));
    if (due === "overdue") only("t.status != 'done' AND t.due < ?", t);
    else if (due === "week") only("t.due BETWEEN ? AND ?", t, addDays(t, 6));
    else if (due) only("t.due = ?", due === "today" ? t : due);
  }

  // Open work first, in the usual order. Then finished work, the newest on top.
  const [tasks, clients, users] = await Promise.all([
    all(`${TASK_SELECT} WHERE ${where.join(" AND ")} ORDER BY t.status = 'done', t.done_at DESC, ${TASK_ORDER} LIMIT ${MOST}`, ...params),
    clientsToPick(user),
    activeUsers(),
  ]);

  // The same page with something changed, for example another month. Empty values are left out.
  const now = { view: calendar ? "calendar" : "", q, client, person, due, month: calendar ? sp.month : "" };
  const link = (change) => {
    const list = Object.entries({ ...now, ...change }).filter(([, v]) => v);
    return "/tasks" + (list.length ? `?${new URLSearchParams(list)}` : "");
  };

  return (
    <>
      <PageHead title={seesAll ? "All" : "Work I"} mark={seesAll ? "tasks" : "asked for"} sub={seesAll ? "Every client request becomes a task with an owner and a due date." : "See how far it is. You get a message when it is ready."}>
        <Link href="/tasks/new" className="btn">{seesAll ? "+ New task" : "+ Ask for work"}</Link>
      </PageHead>

      <nav className="doc-tabs" aria-label="How to show the tasks" style={{ marginBottom: 14 }}>
        <Link href={link({ view: "", month: "" })} className={calendar ? "" : "on"} aria-current={calendar ? undefined : "page"}>Board</Link>
        <Link href={link({ view: "calendar", due: "" })} className={calendar ? "on" : ""} aria-current={calendar ? "page" : undefined}>Calendar</Link>
      </nav>

      <form className="bar" method="get" key={link({})}>
        {calendar && <input type="hidden" name="view" value="calendar" />}
        {calendar && sp.month && <input type="hidden" name="month" value={month} />}
        <input type="search" name="q" defaultValue={q} maxLength={80} placeholder="Search tasks" aria-label="Search tasks" className="task-search" />
        <select name="client" defaultValue={client || ""} aria-label="Filter by client">
          <option value="">All clients</option>
          {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select name="person" defaultValue={person || ""} aria-label="Filter by person">
          <option value="">Everyone</option>
          {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
        {!calendar && (
          <select name="due" defaultValue={due} aria-label="Filter by due date">
            <option value="">Any due date</option>
            {Object.entries(DUE).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            {due && !DUE[due] && <option value={due}>Due {fmtDate(due)}</option>}
          </select>
        )}
        <button className="btn-sm btn-white">Search</button>
        {(q || client || person || due) ? <Link href={link({ q: "", client: "", person: "", due: "" })} className="linkbtn">Clear</Link> : null}
      </form>
      {q && !calendar && <p className="muted" style={{ marginBottom: 14 }}>{tasks.length === 0 ? "Nothing" : tasks.length === MOST ? `The first ${MOST}` : tasks.length} found for “{q}”, also in finished work.</p>}

      {calendar ? <TaskCalendar month={month} tasks={tasks} link={link} /> : (
        <div className="board">
          {Object.keys(STATUS).map((s) => {
            const items = tasks.filter((x) => x.status === s);
            return (
              <div className="col" key={s} id={s}>
                <h3><span>{STATUS[s]}</span><span>{items.length}</span></h3>
                {items.length === 0 && <div className="empty">No tasks</div>}
                {items.map((task) => (
                  <div className="tk" key={task.id}>
                    <Link href={`/tasks/${task.id}`} className="t" style={{ display: "block" }}>{task.title}</Link>
                    <div className="muted">{task.client} · {task.service}</div>
                    <div className="f">
                      <span className="muted">{task.assignee}{task.comments > 0 && ` · ${task.comments} ${task.comments === 1 ? "comment" : "comments"}`}</span>
                      <span className="chips"><PriorityChip task={task} /><DueChip task={task} /></span>
                    </div>
                    {s === "review" && seesAll && (
                      <div className="acts" style={{ marginTop: 10 }}>
                        <form action={approveTask}><Hidden id={task.id} /><button className="btn-sm">Approve</button></form>
                        <form action={sendBackTask}><Hidden id={task.id} /><button className="btn-sm btn-white">Send back</button></form>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
