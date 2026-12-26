import Link from "next/link";
import { all, get } from "@/lib/db";
import { requireCan } from "@/lib/auth";
import { can } from "@/lib/roles";
import { clientsToPick } from "@/lib/clients";
import { phoneIn } from "@/lib/phone";
import { today, addDays, isDate, isMonth, fmtDate } from "@/lib/time";
import { STEP_ORDER, TASK_ORDER, TASK_SELECT, activeUsers } from "@/lib/queries";
import { canOpenTask } from "@/lib/taskRules";
import { COLUMNS, askNeeds, columnOf, stepsOf, todayPart } from "@/lib/jobRules";
import { peopleToPick } from "@/lib/tasks";
import { PageHead, DueChip, PriorityChip, WhatsApp } from "@/components/ui";
import { Did, GiveTo, Handed, JobNow, Track } from "@/components/JobParts";
import Board from "@/components/Board";
import QuickWork from "@/components/QuickWork";
import TaskCalendar, { calendarRange } from "@/components/TaskCalendar";
import "@/components/work.css";

export const metadata = { title: "Work today · Yenoh Desk" };

// Which due dates to show. Overdue and today go by the day of the step a job is at. The dashboard also links here with one exact day, e.g. ?due=2026-12-28.
const DUE = { overdue: "Overdue", today: "Due today", week: "Due in the next 7 days" };
const MOST = 500; // a search can go through years of finished work

const Tabs = ({ on }) => (
  <nav className="doc-tabs" aria-label="How to show the work" style={{ marginBottom: 18 }}>
    {[["today", "Today", "/tasks"], ["board", "Board", "/tasks?view=board"], ["calendar", "Calendar", "/tasks?view=calendar"]].map(([key, label, href]) => (
      <Link key={key} href={href} className={on === key ? "on" : ""} aria-current={on === key ? "page" : undefined}>{label}</Link>
    ))}
  </nav>
);

export default async function TasksPage({ searchParams }) {
  const user = await requireCan("ask");
  const sp = await searchParams;
  const filters = ["q", "client", "person", "due"].some((k) => String(sp[k] ?? "").trim());
  return sp.view === "calendar" || sp.view === "board" || filters ? <Everything user={user} sp={sp} /> : <Today user={user} sp={sp} />;
}

/* ---------------- Today: only what needs someone ---------------- */

const says = (n, one, many) => (n === 1 ? one : many);

async function Today({ user, sp }) {
  const seesAll = can(user, "tasks"), t = today(), mine = seesAll ? "" : "AND t.created_by = ?";
  const [tasks, away, contacts, moved, weekDone] = await Promise.all([
    all(`${TASK_SELECT} WHERE t.status != 'done' ${mine} ORDER BY ${STEP_ORDER} LIMIT ${MOST}`, ...(seesAll ? [] : [user.id])),
    all("SELECT user_id FROM attendance WHERE date = ? AND status = 'leave'", t),
    can(user, "clients") ? all("SELECT id, contact FROM clients WHERE contact != ''") : [],
    Number(sp.did) ? get(`${TASK_SELECT} WHERE t.id = ?`, Number(sp.did)) : null,
    get(`SELECT COUNT(*) AS n FROM tasks t WHERE t.status = 'done' AND t.done_at >= ? ${mine}`, addDays(t, -6), ...(seesAll ? [] : [user.id])),
  ]);
  const off = new Set(away.map((a) => a.user_id)), phones = new Map(contacts.map((c) => [c.id, phoneIn(c.contact)]));
  const parts = { you: [], stuck: [], client: [], fine: [] };
  for (const task of tasks) {
    const is = todayPart(task, user, t, off);
    parts[is.part].push({ task, is });
  }
  parts.client.sort((a, b) => (a.task.step_since ?? 0) - (b.task.step_since ?? 0));
  const people = parts.you.some((x) => x.is.nobody) ? await peopleToPick() : [];
  const n = parts.you.length, given = Number(sp.given) || 0;

  const Item = ({ task, is, children }) => (
    <div className="item">
      <div>
        <Link href={`/tasks/${task.id}`} className="t">{task.title}</Link>
        <div className="muted">{task.client} · {task.service}</div>
        {is.why && <div className={"why" + (is.part === "stuck" || is.slow ? " bad" : "")}>{is.why}</div>}
        <Track task={task} />
        {is.part === "you" && !is.nobody && <Handed task={task} />}
      </div>
      <div className="item-do">
        {(task.priority > 0 || task.due <= t || task.now_due < t) && <div className="chips end" style={{ marginBottom: 10 }}><PriorityChip task={task} /><DueChip task={task} /></div>}
        {children}
      </div>
    </div>
  );

  return (
    <>
      <PageHead
        title={n ? `${n} ${says(n, "thing", "things")}` : "Nothing"} mark={says(n, "needs you", n ? "need you" : "needs you")}
        sub={`${fmtDate(t, { weekday: "long", day: "numeric", month: "long" })} · ${tasks.length} ${says(tasks.length, "job", "jobs")} open, ${weekDone.n} done in the last 7 days${seesAll ? "" : ". Only the work you asked for."}`}
      >
        <Link href="/tasks/new" className="btn">{seesAll ? "+ New work" : "+ Ask for work"}</Link>
      </PageHead>

      {given > 0 && <div className="msg ok" role="status">{given} {says(given, "job is", "jobs are")} out. Whoever is first has a message, the others get one when it is their turn.</div>}
      {(sp.did || sp.wrong) && <Did task={moved && canOpenTask(user, moved) ? moved : null} wrong={sp.wrong} />}

      <QuickWork />
      <Tabs on="today" />

      {tasks.length === 0 && (
        <div className="card empty drafts-empty">
          <b>No open work.</b>
          <p>Paste a client&apos;s message in the line above, and Desk makes the jobs from it.</p>
        </div>
      )}

      {n > 0 && (
        <section className="part" id="review">
          <h2>Waiting for you</h2>
          <p className="muted">The others cannot go on before you did this.</p>
          {parts.you.map(({ task, is }) => (
            <Item key={task.id} task={task} is={is}>
              {is.nobody ? <GiveTo task={task} people={people} back="/tasks" /> : <JobNow task={task} user={user} back="/tasks" big={false} hand={false} />}
            </Item>
          ))}
        </section>
      )}

      {parts.stuck.length > 0 && (
        <section className="part" id="stuck">
          <h2>Stuck</h2>
          <p className="muted">These will be late if nobody does something.</p>
          {parts.stuck.map(({ task, is }) => (
            <Item key={task.id} task={task} is={is}>
              {is.needs?.length > 0 && <p className="muted">Still missing: {is.needs.join(", ")}</p>}
              <div className="acts">
                {is.needs?.length > 0 && <WhatsApp phone={phones.get(task.client_id)} text={askNeeds(task.title, is.needs)}>Ask the client</WhatsApp>}
                <Link href={`/tasks/${task.id}#${seesAll ? "steps" : "comments"}`} className="btn-sm btn-white">{seesAll ? "Other person or day" : "Ask the team"}</Link>
              </div>
            </Item>
          ))}
        </section>
      )}

      {parts.client.length > 0 && (
        <section className="part" id="client">
          <h2>With the client</h2>
          <p className="muted">They have to say yes, or what they want to change.</p>
          {parts.client.map(({ task, is }) => (
            <Item key={task.id} task={task} is={is}><JobNow task={task} user={user} back="/tasks" phone={phones.get(task.client_id)} big={false} /></Item>
          ))}
        </section>
      )}

      {parts.fine.length > 0 && (
        <details className="card fine" open={n + parts.stuck.length + parts.client.length === 0}>
          <summary className="fold">Going fine ({parts.fine.length})</summary>
          {parts.fine.map(({ task }) => (
            <div className="row" key={task.id}>
              <div className="grow lead-wrap">
                <Link href={`/tasks/${task.id}`} className="t">{task.title}</Link> <span className="muted">{task.client}</span>
                <Track task={task} />
              </div>
              <span className="chips end"><PriorityChip task={task} /><DueChip task={task} /></span>
            </div>
          ))}
        </details>
      )}
    </>
  );
}

/* ---------------- The board, the calendar and search: everything there is ---------------- */

async function Everything({ user, sp }) {
  const seesAll = can(user, "tasks"); // otherwise only the work they asked for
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
  // Someone's work: what they have now, and the steps that still come to them.
  if (person) only("(t.assignee_id = ? OR EXISTS(SELECT 1 FROM task_steps y WHERE y.task_id = t.id AND y.person_id = ? AND y.done_at IS NULL))", person, person);
  // Every word has to be somewhere in the job, its client, its service or the person's name.
  for (const word of q.split(/\s+/).filter(Boolean).slice(0, 8)) {
    only("(t.title || ' ' || t.details || ' ' || c.name || ' ' || s.name || ' ' || u.name) LIKE ? ESCAPE '\\'", `%${word.replace(/[\\%_]/g, "\\$&")}%`);
  }
  if (calendar) only("t.due BETWEEN ? AND ?", ...calendarRange(month));
  else {
    // Finished jobs stay on the board for 14 days, then drop off. A search finds the older ones too.
    if (!q) only("(t.status != 'done' OR t.done_at >= ?)", addDays(t, -14));
    if (due === "overdue") only("t.status != 'done' AND now_due < ?", t);
    else if (due === "week") only("t.due BETWEEN ? AND ?", t, addDays(t, 6));
    else if (due === "today") only("t.status != 'done' AND now_due = ?", t);
    else if (due) only("t.due = ?", due);
  }

  // Open work first, in the usual order. Then finished work, the newest on top.
  const [tasks, clients, users] = await Promise.all([
    all(`${TASK_SELECT} WHERE ${where.join(" AND ")} ORDER BY t.status = 'done', t.done_at DESC, ${TASK_ORDER} LIMIT ${MOST}`, ...params),
    clientsToPick(user),
    activeUsers(),
  ]);

  // The same page with something changed, for example another month. Empty values are left out.
  const now = { view: calendar ? "calendar" : "board", q, client, person, due, month: calendar ? sp.month : "" };
  const link = (change) => `/tasks?${new URLSearchParams(Object.entries({ ...now, ...change }).filter(([, v]) => v))}`;

  const columns = calendar ? [] : Object.entries(COLUMNS).map(([key, label]) => ({
    key, label,
    items: tasks.filter((task) => columnOf(task) === key).map((task) => ({
      id: task.id, title: task.title, can: ["start", "make", ...["check", "client"].filter((k) => stepsOf(task).some((s) => s.kind === k)), "done"],
      card: (
        <>
          <Link href={`/tasks/${task.id}`} className="t" style={{ display: "block" }} draggable={false}>{task.title}</Link>
          <div className="muted">{task.client}</div>
          <Track task={task} words={key !== "done"} />
          <div className="f">
            <span className="muted">{task.comments > 0 && `${task.comments} ${says(task.comments, "comment", "comments")}`}</span>
            <span className="chips"><PriorityChip task={task} /><DueChip task={task} /></span>
          </div>
        </>
      ),
    })),
  }));

  return (
    <>
      <PageHead title={seesAll ? "All" : "Work I"} mark={seesAll ? "work" : "asked for"} sub={seesAll ? "Every job, and how far it is." : "See how far it is. You get a message when it is ready."}>
        <Link href="/tasks/new" className="btn">{seesAll ? "+ New work" : "+ Ask for work"}</Link>
      </PageHead>
      <Tabs on={calendar ? "calendar" : "board"} />

      <form className="bar" method="get" key={link({})}>
        <input type="hidden" name="view" value={now.view} />
        {calendar && sp.month && <input type="hidden" name="month" value={month} />}
        <input type="search" name="q" defaultValue={q} maxLength={80} placeholder="Search work" aria-label="Search work" className="task-search" />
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
      {!calendar && seesAll && !q && tasks.length > 0 && <p className="muted board-tip">With a mouse you can pull a card to another column. Click a name to open the job.</p>}

      {calendar ? <TaskCalendar month={month} tasks={tasks} link={link} /> : <Board columns={columns} canMove={seesAll} />}
    </>
  );
}
