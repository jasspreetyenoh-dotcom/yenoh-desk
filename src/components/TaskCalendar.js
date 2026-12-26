import Link from "next/link";
import { addDays, fmtDate, monthWeeks, today } from "@/lib/time";
import { PRIORITIES } from "@/lib/taskRules";

const SHOW = 4; // per day; "more" opens the board with only that day

// Which months to read: everything the page shows, also the days around the month.
export const calendarRange = (month) => {
  const days = monthWeeks(month).flat();
  return [days[0], days.at(-1)];
};

// A month of due dates. link({...}) keeps the filters that are on. On a phone it becomes a list of the days that still have work.
export default function TaskCalendar({ month, tasks, link }) {
  const t = today();
  const on = new Map();
  for (const task of tasks) on.set(task.due, [...(on.get(task.due) ?? []), task]);
  const step = (n) => addDays(`${month}-15`, n * 30).slice(0, 7);
  return (
    <div className="card cal-card">
      <div className="cal-head">
        <h2>{fmtDate(`${month}-01`, { month: "long", year: "numeric" })}</h2>
        <div className="acts">
          <Link href={link({ month: step(-1) })} className="btn-sm btn-white" aria-label="Month before">←</Link>
          {month !== t.slice(0, 7) && <Link href={link({ month: "" })} className="btn-sm btn-white">Today</Link>}
          <Link href={link({ month: step(1) })} className="btn-sm btn-white" aria-label="Month after">→</Link>
        </div>
      </div>
      <div className="cal">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div className="cal-name" key={d}>{d}</div>)}
        {monthWeeks(month).flat().map((day) => {
          const list = on.get(day) ?? [];
          return (
            <div className={"cal-day" + (day.startsWith(month) ? "" : " out") + (day === t ? " now" : "") + (list.length === 0 ? " none" : day < t && list.every((task) => task.status === "done") ? " old" : "")} key={day}>
              <Link href={`/tasks/new?due=${day}`} className="cal-n" aria-label={`New work for ${fmtDate(day)}`} title="New work for this day">
                <span className="cal-wide">{+day.slice(8)}</span><span className="cal-small">{fmtDate(day, { weekday: "short", day: "numeric", month: "short" })}</span>
              </Link>
              {list.slice(0, SHOW).map((task) => (
                <Link
                  key={task.id} href={`/tasks/${task.id}`} title={`${task.title} · ${task.client} · ${task.assignee}`}
                  className={"cal-task" + (task.status === "done" ? " done" : task.due < t ? " late" : task.priority === 2 ? " urgent" : "")}
                >
                  <b>{task.priority > 0 && task.status !== "done" && `${PRIORITIES[task.priority]}: `}{task.title}</b>
                  <span>{task.assignee.split(" ")[0]} · {task.client}</span>
                </Link>
              ))}
              {list.length > SHOW && <Link href={link({ view: "board", month: "", due: day })} className="cal-more">{list.length - SHOW} more</Link>}
            </div>
          );
        })}
      </div>
      {tasks.length === 0 && <p className="empty cal-empty">No tasks due in this month.</p>}
    </div>
  );
}
