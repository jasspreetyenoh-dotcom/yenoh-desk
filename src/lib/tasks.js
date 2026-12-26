// Making new tasks, and what the forms for them need to know.
import { all, get } from "./db";
import { addDays, fmtDate, isDate, today } from "./time";
import { can } from "./roles";
import { clientsToPick } from "./clients";
import { notify } from "./notify";
import { parseList, services } from "./queries";
import { PRIORITIES, readPriority } from "./taskRules";
import { loadOf, placeDays, planOf, readNeeds, readSteps } from "./jobRules";
import { LOAD } from "./jobs";

// One new task, checked. Null when the title, service, person or date is not right.
// The person must still work here, and the service's checklist goes into the task.
export async function readTask({ title, details = "", serviceId, personId, due, priority, source }) {
  const [service, person] = await Promise.all([
    get("SELECT id, checklist FROM services WHERE id = ?", serviceId),
    get("SELECT id FROM users WHERE id = ? AND active = 1", personId),
  ]);
  if (!title || !service || !person || !isDate(due)) return null;
  const checklist = JSON.stringify(parseList(service.checklist).map((t) => ({ t, done: false })));
  return { title, details, service: service.id, person: person.id, due, priority: readPriority(priority), source, checklist };
}

// One new job with steps, checked the same way. Every step gets its day from the due date, unless someone picked one.
// Only someone with "All tasks" can check work, so a check for anybody else is for whoever comes first.
export async function readJob({ steps, needs, ...rest }) {
  const list = readSteps(steps);
  if (!list) return null;
  const people = new Map((await all("SELECT id, role, access FROM users WHERE active = 1")).map((p) => [p.id, p]));
  for (const s of list) if (!people.has(s.person)) s.person = 0; // they left in the meantime: nobody yet
  const first = list[0].person || [...people.keys()][0];
  const task = await readTask({ ...rest, personId: first });
  if (!task) return null;
  const days = placeDays(list, task.due, today()), last = days.at(-1);
  return {
    ...task, due: last > task.due ? last : task.due, person: list[0].person, needs: readNeeds(needs),
    steps: list.map((s, i) => ({ ...s, day: days[i], person: s.person && (s.kind !== "check" || can(people.get(s.person), "tasks")) ? s.person : 0 })),
  };
}

export const insertTask = (task, clientId, makerId) => ({
  sql: `INSERT INTO tasks(title, details, client_id, service_id, assignee_id, created_by, due, source, checklist, created_at, priority)
     VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
  args: [task.title, task.details, clientId, task.service, task.person, makerId, task.due, task.source, task.checklist, today(), task.priority],
});

// In a job with steps, the first person only hears about their own part.
const part = (t) => (t.steps?.length > 2 ? `${t.steps[0].name}, ${t.title}` : t.title);
const dueOf = (t) => t.steps?.[0].day ?? t.due;

// Tells everyone who got work, once each.
export async function tellAboutNew(tasks, clientName, user) {
  for (const id of new Set(tasks.map((t) => t.person).filter(Boolean))) {
    const mine = tasks.filter((t) => t.person === id), one = mine[0];
    if (id === user.id) continue;
    await notify(id, {
      kind: "assigned",
      title: mine.length > 1 ? `${mine.length} new tasks for ${clientName}` : `${one.priority === 2 ? "Urgent task" : "New task"}: ${part(one)}`,
      body: mine.length > 1
        ? `From ${user.name}:\n${mine.map((t) => `${part(t)}, due ${fmtDate(dueOf(t))}${t.priority ? ` (${PRIORITIES[t.priority]})` : ""}`).join("\n")}`
        : `${user.name} gave you a task for ${clientName}. It is due ${fmtDate(dueOf(one))}.`,
      link: "/my-day",
    });
  }
}

const LOOK_BACK = 180; // days: what someone did before that says little about today

// Everyone who can get a task, with what suggestPerson() needs: how busy they are and what they did before.
async function peopleForWork(clientIds) {
  const t = today();
  const [people, past, load] = await Promise.all([
    all(
      `SELECT u.id, u.name, u.job_title, u.role, u.access,
         (SELECT COUNT(*) FROM tasks k WHERE k.assignee_id = u.id AND k.status IN ('todo','doing','review'))
           + (SELECT COUNT(*) FROM task_steps z JOIN tasks k ON k.id = z.task_id WHERE z.person_id = u.id AND z.done_at IS NULL AND z.id != k.step_id AND k.status != 'done') AS open,
         EXISTS(SELECT 1 FROM attendance a WHERE a.user_id = u.id AND a.date = ? AND a.status = 'leave') AS away
       FROM users u WHERE u.active = 1 ORDER BY u.name`,
      t
    ),
    all(
      `SELECT person AS assignee_id, service_id, client_id, COUNT(*) AS n FROM (
         SELECT id, assignee_id AS person, service_id, client_id FROM tasks WHERE created_at >= ?1
         UNION SELECT k.id, z.person_id, k.service_id, k.client_id FROM task_steps z JOIN tasks k ON k.id = z.task_id WHERE z.done_at IS NOT NULL AND z.kind = 'work' AND k.created_at >= ?1
       ) WHERE person IS NOT NULL GROUP BY 1, 2, 3`,
      addDays(t, -LOOK_BACK)
    ),
    all(LOAD, t),
  ]);
  const full = loadOf(load);
  return people.map((p) => {
    const mine = past.filter((x) => x.assignee_id === p.id), did = {};
    for (const x of mine) did[x.service_id] = (did[x.service_id] ?? 0) + x.n;
    const { access, ...known } = p; // who may use what is nobody else's business; only if they can check work
    return { ...known, checks: can(p, "tasks"), load: full[p.id] ?? {}, did, clients: [...new Set(mine.map((x) => x.client_id))].filter((c) => clientIds.has(c)) };
  });
}

// For a list to pick from: everyone, with how much they have.
export const peopleToPick = async () =>
  (await peopleForWork(new Set())).map(({ id, name, open, away, checks }) => ({ id, name, open, away, checks }));

// Everything the forms for new tasks need. Only the clients this person may pick are in it, by name and nothing else.
export async function taskFormData(user) {
  if (!can(user, "ask")) return null;
  const [clients, svc, bought] = await Promise.all([clientsToPick(user), services(), all("SELECT client_id, service_id FROM client_services")]);
  return {
    clients: clients.map((c) => ({ id: c.id, name: c.name, services: bought.filter((b) => b.client_id === c.id).map((b) => b.service_id) })),
    services: svc.map((s) => ({ id: s.id, name: s.name, plan: planOf(s) })),
    people: await peopleForWork(new Set(clients.map((c) => c.id))),
  };
}
