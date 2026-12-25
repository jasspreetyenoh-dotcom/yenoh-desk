import { all, get } from "@/lib/db";
import { requireOwner } from "@/lib/auth";
import { LOCKS, lockedWhy } from "@/lib/cleanup";
import { STAGES } from "@/lib/leads";
import { describeRule } from "@/lib/recurring";
import { fmtDate } from "@/lib/time";
import { PageHead, STATUS } from "@/components/ui";
import CleanUp from "@/components/CleanUp";

export const metadata = { title: "Clean up · Yenoh Desk" };

const TASKS = 1000; // the newest ones; tasks of a ticked client or person always go along, however old
const n = (count, one, many = one + "s") => (count ? `${count} ${count === 1 ? one : many}` : "");
const join = (...parts) => parts.filter(Boolean).join(" · ");
const ROLE = { lead: "Lead", member: "Member" };

export default async function CleanUpPage() {
  await requireOwner();
  const [clients, people, tasks, recurring, leads, total] = await Promise.all([
    all(`SELECT c.*, (SELECT COUNT(*) FROM tasks k WHERE k.client_id = c.id) AS tasks FROM clients c ORDER BY c.name COLLATE NOCASE`),
    all(`SELECT u.id, u.name, u.email, u.role, u.active, (SELECT COUNT(*) FROM tasks k WHERE k.assignee_id = u.id) AS tasks, ${LOCKS}
         FROM users u WHERE u.role != 'owner' ORDER BY u.name COLLATE NOCASE`),
    all(`SELECT k.id, k.title, k.client_id, k.assignee_id, k.status, k.due, c.name AS client, u.name AS person
         FROM tasks k JOIN clients c ON c.id = k.client_id JOIN users u ON u.id = k.assignee_id ORDER BY k.id DESC LIMIT ${TASKS}`),
    all(`SELECT r.*, c.name AS client, u.name AS person FROM recurring r JOIN clients c ON c.id = r.client_id JOIN users u ON u.id = r.assignee_id ORDER BY r.id DESC`),
    all(`SELECT l.id, l.name, l.person, l.stage, l.source, l.email, c.name AS client FROM leads l LEFT JOIN clients c ON c.id = l.client_id ORDER BY l.id DESC`),
    get("SELECT COUNT(*) AS n FROM tasks"),
  ]);

  const lists = {
    clients: clients.map((c) => ({ id: c.id, name: c.name, sub: join(n(c.tasks, "task"), c.contact, `added ${fmtDate(c.created_at)}`), tag: c.active ? "" : "Inactive" })),
    people: people.map((u) => ({ id: u.id, name: u.name, sub: join(ROLE[u.role], u.email, n(u.tasks, "task")), tag: u.active ? "" : "Deactivated", locked: lockedWhy(u) })),
    tasks: tasks.map((k) => ({ id: k.id, name: k.title, sub: join(k.client, k.person, `due ${fmtDate(k.due)}`), tag: STATUS[k.status], client: k.client_id, person: k.assignee_id })),
    recurring: recurring.map((r) => ({ id: r.id, name: r.title, sub: join(r.client, r.person, describeRule(r)), tag: r.active ? "" : "Paused", client: r.client_id, person: r.assignee_id })),
    leads: leads.map((l) => ({ id: l.id, name: l.name, sub: join(l.person, l.source, l.email, l.client && `became client ${l.client}`), tag: STAGES[l.stage] ?? l.stage })),
  };

  return (
    <>
      <PageHead title="Clean up" mark="tests" sub="Tick what was only a test. You see everything that goes with it before anything is deleted." />
      <CleanUp lists={lists} moreTasks={Math.max(0, total.n - tasks.length)} />
    </>
  );
}
