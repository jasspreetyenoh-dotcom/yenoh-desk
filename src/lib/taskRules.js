// The rules about tasks that need no database, so forms in the browser and the tests can use them too.
import { can, guessRole, roleName } from "./roles.js";
import { stepsOf } from "./jobRules.js";

export const PRIORITIES = ["Normal", "High", "Urgent"]; // kept as 0, 1, 2
export const readPriority = (v) => (["0", "1", "2"].includes(String(v)) ? Number(v) : 0);

// Whoever has a step in it (also one that is ready or still to come), whoever asked for it, and people with "All tasks".
export const canOpenTask = (u, task) =>
  can(u, "tasks") || task.assignee_id === u.id || (can(u, "ask") && task.created_by === u.id) || stepsOf(task).some((s) => s.person === u.id);

// Who should do this? People whose role or job fits the service; if nobody fits, people who did this service before.
// Of those: not on leave today, interns only when there is nobody else, then the fewest open tasks, then who knows the client.
// people come from peopleForWork() in tasks.js. Gives { person, why }, or null when Desk really cannot tell.
// role: who does this step, when the plan of the service says so.
export function suggestPerson(people, service, clientId, role) {
  if (!service) return null;
  const kind = role || guessRole(service.name);
  const fits = kind === "member" ? [] : people.filter((p) => p.role === kind || guessRole(p.job_title) === kind);
  const did = (p) => p.did[service.id] ?? 0;
  const from = fits.length ? fits : people.filter((p) => did(p) > 0);
  if (from.length === 0) return null;
  const knows = (p) => p.clients.includes(clientId), learns = (p) => /\b(intern|trainee)\b/i.test(p.job_title);
  const best = [...from].sort(
    (a, b) => a.away - b.away || learns(a) - learns(b) || a.open - b.open || knows(b) - knows(a) || did(b) - did(a) || a.name.localeCompare(b.name)
  )[0];
  const work = `${best.open} open ${best.open === 1 ? "task" : "tasks"}`;
  const others = from.filter((p) => p !== best && !p.away);
  const why = [
    fits.length ? roleName(kind) : "Has done this before",
    others.length && others.every((p) => p.open > best.open) ? `fewest open tasks (${best.open})` : work,
    knows(best) && "knows this client",
    best.away && "on leave today",
  ].filter(Boolean).join(", ");
  return { person: best, why };
}
