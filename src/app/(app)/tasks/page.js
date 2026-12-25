import Link from "next/link";
import { all } from "@/lib/db";
import { requireCan } from "@/lib/auth";
import { can } from "@/lib/roles";
import { clientsToPick } from "@/lib/clients";
import { today, addDays, isDate, fmtDate } from "@/lib/time";
import { TASK_SELECT, activeUsers } from "@/lib/queries";
import { approveTask, sendBackTask } from "@/app/actions";
import { PageHead, DueChip, Hidden, STATUS } from "@/components/ui";

export const metadata = { title: "Tasks · Yenoh Desk" };

// Which due dates to show. The dashboard also links here with one exact day, e.g. ?due=2026-12-28.
const DUE = { overdue: "Overdue", today: "Due today", week: "Due in the next 7 days" };

export default async function TasksPage({ searchParams }) {
  const user = await requireCan("ask");
  const seesAll = can(user, "tasks"); // otherwise only the tasks they asked for
  const sp = await searchParams;
  const client = Number(sp.client) || 0;
  const person = Number(sp.person) || 0;
  const t = today();
  const due = Object.hasOwn(DUE, sp.due ?? "") || isDate(String(sp.due ?? "")) ? String(sp.due) : "";

  // Finished tasks stay on the board for 14 days, then drop off.
  const where = ["(t.status != 'done' OR t.done_at >= ?)"];
  const params = [addDays(t, -14)];
  if (!seesAll) { where.push("t.created_by = ?"); params.push(user.id); }
  if (client) { where.push("t.client_id = ?"); params.push(client); }
  if (person) { where.push("t.assignee_id = ?"); params.push(person); }
  if (due === "overdue") { where.push("t.status != 'done' AND t.due < ?"); params.push(t); }
  else if (due === "week") { where.push("t.due BETWEEN ? AND ?"); params.push(t, addDays(t, 6)); }
  else if (due) { where.push("t.due = ?"); params.push(due === "today" ? t : due); }

  const [tasks, clients, users] = await Promise.all([
    all(`${TASK_SELECT} WHERE ${where.join(" AND ")} ORDER BY t.due, t.id`, ...params),
    clientsToPick(user),
    activeUsers(),
  ]);

  return (
    <>
      <PageHead title={seesAll ? "All" : "Work I"} mark={seesAll ? "tasks" : "asked for"} sub={seesAll ? "Every client request becomes a task with an owner and a due date." : "See how far it is. You get a message when it is ready."}>
        <Link href="/tasks/new" className="btn">{seesAll ? "+ New task" : "+ Ask for work"}</Link>
      </PageHead>

      <form className="bar" method="get">
        <select name="client" defaultValue={client || ""} aria-label="Filter by client">
          <option value="">All clients</option>
          {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select name="person" defaultValue={person || ""} aria-label="Filter by person">
          <option value="">Everyone</option>
          {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
        <select name="due" defaultValue={due} aria-label="Filter by due date">
          <option value="">Any due date</option>
          {Object.entries(DUE).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          {due && !DUE[due] && <option value={due}>Due {fmtDate(due)}</option>}
        </select>
        <button className="btn-sm btn-white">Filter</button>
        {(client || person || due) ? <Link href="/tasks" className="linkbtn">Clear</Link> : null}
      </form>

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
                    <span className="muted">{task.assignee}</span>
                    <DueChip task={task} />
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
    </>
  );
}
