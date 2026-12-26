// Which clients someone may see, and what of them.
//
// People with "All clients" see everything about every client. People with "The clients they work for" see only
// those clients, and never the contact person, phone number, email or money: these questions do not even read them.
import { all, get } from "./db";
import { can } from "./roles";
import { activeClients } from "./queries";
import { addDays, today } from "./time";

const KEEP_DAYS = 60; // after their last finished task there

// Work on a job: it is with them now, or one of its steps is theirs.
const WORKS_ON = (who) => `(k.assignee_id = ${who} OR EXISTS(SELECT 1 FROM task_steps z WHERE z.task_id = k.id AND z.person_id = ${who}))`;
// ?1 = the person, ?2 = the first day that still counts
const WORKS_FOR = `(EXISTS(SELECT 1 FROM tasks k WHERE k.client_id = c.id AND ${WORKS_ON("?1")} AND k.status != 'done')
  OR (c.active = 1 AND (
    EXISTS(SELECT 1 FROM tasks k WHERE k.client_id = c.id AND ${WORKS_ON("?1")} AND k.done_at >= ?2)
    OR EXISTS(SELECT 1 FROM recurring r WHERE r.client_id = c.id AND r.assignee_id = ?1 AND r.active = 1))))`;
const since = () => addDays(today(), -KEEP_DAYS);

export const myClients = (user) =>
  all(
    `SELECT c.id, c.name, c.active,
       (SELECT COUNT(*) FROM tasks k WHERE k.client_id = c.id AND ${WORKS_ON("?1")} AND k.status != 'done') AS open,
       (SELECT COUNT(*) FROM client_links l WHERE l.client_id = c.id) AS links
     FROM clients c WHERE ${WORKS_FOR} ORDER BY c.name`,
    user.id, since()
  );

// One client, or null when this person may not open it. Contact details are only in it for "All clients".
export async function clientFor(user, id) {
  if (can(user, "clients")) return get("SELECT * FROM clients WHERE id = ?", id);
  if (!can(user, "myclients")) return null;
  return get(`SELECT c.id, c.name, c.active FROM clients c WHERE c.id = ?3 AND ${WORKS_FOR}`, user.id, since(), id);
}

// The clients someone can pick when they make a task.
export const clientsToPick = async (user) =>
  can(user, "tasks") || can(user, "clients") ? activeClients() : (await myClients(user)).filter((c) => c.active);

// Who works for this client, by the same rule as above, the busiest first.
export const teamFor = (clientId) =>
  all(
    `SELECT u.id, u.name, u.job_title,
       (SELECT COUNT(*) FROM tasks k WHERE k.client_id = ?1 AND ${WORKS_ON("u.id")} AND k.status != 'done') AS open,
       (SELECT COUNT(*) FROM recurring r WHERE r.client_id = ?1 AND r.assignee_id = u.id AND r.active = 1) AS repeating
     FROM users u WHERE u.active = 1 AND EXISTS(SELECT 1 FROM clients c WHERE c.id = ?1 AND (
       EXISTS(SELECT 1 FROM tasks k WHERE k.client_id = c.id AND ${WORKS_ON("u.id")} AND (k.status != 'done' OR k.done_at >= ?2))
       OR EXISTS(SELECT 1 FROM recurring r WHERE r.client_id = c.id AND r.assignee_id = u.id AND r.active = 1)))
     ORDER BY open DESC, u.name`,
    clientId, since()
  );

// Notes about a client, the newest first. Only for "All clients": they can be about people and money.
export const notesOf = (clientId) =>
  all("SELECT n.id, n.body, n.at, n.user_id, u.name AS who FROM client_notes n LEFT JOIN users u ON u.id = n.user_id WHERE n.client_id = ? ORDER BY n.id DESC LIMIT 100", clientId);

/* ---------------- Files and links ---------------- */

export const linksOf = (clientId) =>
  all("SELECT l.id, l.title, l.url, l.created_by, u.name AS who FROM client_links l LEFT JOIN users u ON u.id = l.created_by WHERE l.client_id = ? ORDER BY l.title COLLATE NOCASE, l.id", clientId);
