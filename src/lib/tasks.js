// Making new tasks, and what the forms for them need to know.
import { all, get } from "./db";
import { addDays, fmtDate, isDate, today } from "./time";
import { can } from "./roles";
import { clientsToPick } from "./clients";
import { notify } from "./notify";
import { parseList, services } from "./queries";
import { PRIORITIES, readPriority } from "./taskRules";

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

export const insertTask = (task, clientId, makerId) => ({
  sql: `INSERT INTO tasks(title, details, client_id, service_id, assignee_id, created_by, due, source, checklist, created_at, priority)
     VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
  args: [task.title, task.details, clientId, task.service, task.person, makerId, task.due, task.source, task.checklist, today(), task.priority],
});

// Tells everyone who got work, once each.
export async function tellAboutNew(tasks, clientName, user) {
  for (const id of new Set(tasks.map((t) => t.person))) {
    const mine = tasks.filter((t) => t.person === id), one = mine[0];
    if (id === user.id) continue;
    await notify(id, {
      kind: "assigned",
      title: mine.length > 1 ? `${mine.length} new tasks for ${clientName}` : `${one.priority === 2 ? "Urgent task" : "New task"}: ${one.title}`,
      body: mine.length > 1
        ? `From ${user.name}:\n${mine.map((t) => `${t.title}, due ${fmtDate(t.due)}${t.priority ? ` (${PRIORITIES[t.priority]})` : ""}`).join("\n")}`
        : `${user.name} gave you a task for ${clientName}. It is due ${fmtDate(one.due)}.`,
      link: "/my-day",
    });
  }
}

const LOOK_BACK = 180; // days: what someone did before that says little about today

// Everyone who can get a task, with what suggestPerson() needs: how busy they are and what they did before.
async function peopleForWork(clientIds) {
  const t = today();
  const [people, past] = await Promise.all([
    all(
      `SELECT u.id, u.name, u.job_title, u.role,
         (SELECT COUNT(*) FROM tasks k WHERE k.assignee_id = u.id AND k.status != 'done') AS open,
         EXISTS(SELECT 1 FROM attendance a WHERE a.user_id = u.id AND a.date = ? AND a.status = 'leave') AS away
       FROM users u WHERE u.active = 1 ORDER BY u.name`,
      t
    ),
    all("SELECT assignee_id, service_id, client_id, COUNT(*) AS n FROM tasks WHERE created_at >= ? GROUP BY 1, 2, 3", addDays(t, -LOOK_BACK)),
  ]);
  return people.map((p) => {
    const mine = past.filter((x) => x.assignee_id === p.id), did = {};
    for (const x of mine) did[x.service_id] = (did[x.service_id] ?? 0) + x.n;
    return { ...p, did, clients: [...new Set(mine.map((x) => x.client_id))].filter((c) => clientIds.has(c)) };
  });
}

// Everything the forms for new tasks need. Only the clients this person may pick are in it, by name and nothing else.
export async function taskFormData(user) {
  if (!can(user, "ask")) return null;
  const [clients, svc, bought] = await Promise.all([clientsToPick(user), services(), all("SELECT client_id, service_id FROM client_services")]);
  return {
    clients: clients.map((c) => ({ id: c.id, name: c.name, services: bought.filter((b) => b.client_id === c.id).map((b) => b.service_id) })),
    services: svc.map((s) => ({ id: s.id, name: s.name })),
    people: await peopleForWork(new Set(clients.map((c) => c.id))),
  };
}
