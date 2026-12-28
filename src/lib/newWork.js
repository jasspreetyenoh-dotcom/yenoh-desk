// Saving new clients and new tasks. The normal forms and the AI helper both end here, so the same rules hold for both.
// Whoever calls this has already checked what the person may do.
import { all, transaction } from "./db";
import { today } from "./time";
import { cleanEmail } from "./emails";
import { notify, peopleWho } from "./notify";
import { insertTask, tellAboutNew } from "./tasks";
import { insertSteps } from "./jobs";
import { validateStaged, attachmentStatements } from "./taskAttachments";

// A new client with the services they bought and their first tasks (each from readTask): all of it or nothing.
// The name is checked inside, so pressing twice cannot make two clients. once(tx) can stop it as well.
// Gives { id }, { same: client } when the name exists, or { stopped: true }.
export async function saveClient(user, { name, contact, email, services, tasks }, once) {
  const bought = new Set(services);
  const valid = (await all("SELECT id FROM services")).filter((s) => bought.has(s.id));
  const made = await transaction(async (tx) => {
    const same = await tx.get("SELECT id, name FROM clients WHERE name = ? COLLATE NOCASE", name);
    if (same) return { same };
    if (once && !(await once(tx))) return { stopped: true };
    const { id } = await tx.run("INSERT INTO clients(name, contact, email, created_at) VALUES(?,?,?,?)", name, contact, cleanEmail(email), today());
    const more = [
      ...valid.map((s) => ({ sql: "INSERT INTO client_services(client_id, service_id) VALUES(?,?)", args: [id, s.id] })),
      ...tasks.flatMap((t) => statements(t, id, user)),
    ];
    if (more.length) await tx.batch(more);
    return { id };
  });
  if (!made.id) return made;
  await notify(await peopleWho("clients", user.id), { kind: "client", title: `New client: ${name}`, body: `${user.name} added this client.`, link: `/clients/${made.id}` });
  await tellAboutNew(tasks, name, user);
  return made;
}

// A task from readTask is one statement; a job from readJob brings its steps.
const statements = (task, clientId, user) => [insertTask(task.person ? task : { ...task, person: user.id }, clientId, user.id), ...(task.steps ? insertSteps(task, user) : [])];

// New tasks for clients that exist: [{ task, client }]. All of them or none. True when they were saved.
export async function saveTasks(user, list, once) {
  const saved = await transaction(async (tx) => {
    if (once && !(await once(tx))) return false;
    if (!(await validateStaged(tx, user, list))) return false;
    await tx.batch(list.flatMap(({ task, client, attachments }) => [...statements(task, client.id, user), ...attachmentStatements(attachments, user)]));
    return true;
  });
  if (!saved) return false;
  for (const client of new Map(list.map((x) => [x.client.id, x.client])).values())
    await tellAboutNew(list.filter((x) => x.client.id === client.id).map((x) => x.task), client.name, user);
  return true;
}
