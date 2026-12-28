// Cleaning up test data (owner only, see /clean-up). Deletes clients, people, tasks, repeating tasks and
// leads for good, together with everything that means nothing without them.
//
// The three lists GOES, STAYS and FORGET decide what happens to every table. tests/clean-up.test.mjs compares
// them with the database: a new table that points at any of these must be added here, or that test fails.
import crypto from "node:crypto";
import { readAll, transaction } from "./db.js";

export const KINDS = ["clients", "people", "tasks", "recurring", "leads"];

// Only whole numbers get through, so the lists can be written straight into the SQL below.
export const readPicked = (picked) =>
  Object.fromEntries(
    KINDS.map((k) => [
      k,
      [...new Set(Array.isArray(picked?.[k]) ? picked[k] : [])].filter((n) => Number.isSafeInteger(n) && n > 0).slice(0, 5000).sort((a, b) => a - b),
    ])
  );

const rules = (p) => {
  const [C, P, T, R, L] = KINDS.map((k) => `(${p[k].join(",")})`);
  const tasks = `id IN ${T} OR client_id IN ${C} OR assignee_id IN ${P}`;
  const recurring = `id IN ${R} OR client_id IN ${C} OR assignee_id IN ${P}`;
  const paid = `person_id IN (SELECT id FROM pay_people WHERE user_id IN ${P})`;
  return { C, P, L, tasks, recurring, paid };
};

// [table, which rows]. Deleted, and written in the backup. A table comes after the ones that point at it.
export const GOES = (p) => {
  const { C, P, L, tasks, recurring, paid } = rules(p);
  return [
    ["client_services", `client_id IN ${C}`],
    ["client_links", `client_id IN ${C}`],
    ["client_notes", `client_id IN ${C}`],
    ["task_attachments", `task_id IN (SELECT id FROM tasks WHERE ${tasks}) OR user_id IN ${P}`],
    ["task_comments", `task_id IN (SELECT id FROM tasks WHERE ${tasks})`],
    ["task_steps", `task_id IN (SELECT id FROM tasks WHERE ${tasks})`],
    ["task_log", `task_id IN (SELECT id FROM tasks WHERE ${tasks})`],
    ["lead_services", `lead_id IN ${L}`],
    ["lead_events", `lead_id IN ${L}`],
    ["finder_places", `lead_id IN ${L}`], // emptying lead_id instead would mean "Not a fit"
    ["tasks", tasks],
    ["recurring", recurring],
    ["pay_log", paid],
    ["pay_work", paid],
    ["payments", paid],
    ["pay_people", `user_id IN ${P}`],
    ["attendance", `user_id IN ${P}`],
    ["leads", `id IN ${L}`],
    ["clients", `id IN ${C}`],
    ["users", `id IN ${P}`],
  ];
};

// [table, its key, column, which values, what is written instead]. The row stays; only the link is cut.
// The old value goes in the backup. A task needs a maker, so the owner takes that over.
export const STAYS = (p, ownerId) => {
  const { C, P, L, recurring } = rules(p);
  return [
    ["client_links", "id", "created_by", P, null],
    ["client_notes", "id", "user_id", P, null],
    ["task_comments", "id", "user_id", P, null],
    ["task_steps", "id", "person_id", P, null], // a step that was still to come is "nobody yet" again
    ["task_steps", "id", "done_by", P, null],
    ["task_log", "id", "user_id", P, null],
    ["samples", "id", "client_id", C, null],
    ["leads", "id", "client_id", C, null],
    ["papers", "id", "client_id", C, null],
    ["papers", "id", "lead_id", L, null],
    ["papers", "id", "user_id", P, null],
    ["papers", "id", "answer_by", P, null],
    ["papers", "id", "created_by", P, ownerId],
    ["paper_log", "id", "user_id", P, null],
    ["paper_payments", "id", "user_id", P, null],
    ["pay_work", "id", "client_id", C, null],
    ["mail_threads", "id", "lead_id", L, null],
    ["tasks", "id", "recurring_id", `(SELECT id FROM recurring WHERE ${recurring})`, null],
    ["tasks", "id", "created_by", P, ownerId],
    ["recurring", "id", "created_by", P, ownerId],
    ["leads", "id", "assigned_to", P, null],
    ["leads", "id", "created_by", P, null],
    ["lead_events", "id", "user_id", P, null],
    ["mail_messages", "id", "user_id", P, null],
    ["email_log", "id", "user_id", P, null],
    ["helper_use", "id", "user_id", P, null], // the message still counts
    ["finder_places", "place_id", "user_id", P, null],
    ["pay_log", "id", "user_id", P, null],
    ["sample_comments", "id", "resolved_by", P, null],
    ["attendance", "user_id || ' ' || date", "verdict_by", P, 0], // 0 = someone who is gone; empty means the AI did it
    ["reference_photos", "user_id", "set_by", P, 0],
  ];
};

// Deleted too, but not written in the backup: logins, selfies and old messages.
// SQLite gives the number of a deleted row to the next new one, so nothing old may keep pointing at that number.
export const FORGET = (p) => {
  const { C, P, L, tasks, recurring, paid } = rules(p);
  const about = `SELECT 'task:' || id FROM tasks WHERE ${tasks} UNION ALL SELECT 'lead:' || id FROM leads WHERE id IN ${L}
    UNION ALL SELECT 'payment:' || id FROM payments WHERE ${paid}`;
  const links = `SELECT '/tasks/' || id FROM tasks WHERE ${tasks} UNION ALL SELECT '/leads/' || id FROM leads WHERE id IN ${L}
    UNION ALL SELECT '/clients/' || id FROM clients WHERE id IN ${C} UNION ALL SELECT '/team/' || id FROM users WHERE id IN ${P}
    UNION ALL SELECT '/pay/' || id FROM payments WHERE ${paid} UNION ALL SELECT '/pay/people/' || id FROM pay_people WHERE user_id IN ${P}`;
  return [
    `DELETE FROM task_attachment_chunks WHERE attachment_id IN (SELECT id FROM task_attachments WHERE task_id IN (SELECT id FROM tasks WHERE ${tasks}) OR user_id IN ${P})`,
    `UPDATE email_log SET ref = NULL WHERE ref IN (SELECT 'welcome:' || id FROM clients WHERE id IN ${C})`,
    `UPDATE email_log SET ref = CASE WHEN kind = 'work-ready' THEN NULL ELSE ref END, about = '' WHERE about IN (${about})`,
    `DELETE FROM notifications WHERE user_id IN ${P} OR link IN (${links})`,
    `DELETE FROM sessions WHERE user_id IN ${P}`,
    `DELETE FROM password_resets WHERE user_id IN ${P}`,
    `DELETE FROM login_attempts WHERE email IN (SELECT email FROM users WHERE id IN ${P})`,
    `DELETE FROM attendance_photos WHERE user_id IN ${P}`,
    `DELETE FROM reference_photos WHERE user_id IN ${P}`,
  ];
};

// People who can never be deleted here, because a real record would lose its meaning.
export const LOCKS = `u.role = 'owner' AS is_owner,
  EXISTS(SELECT 1 FROM payments y JOIN pay_people h ON h.id = y.person_id WHERE h.user_id = u.id AND y.status = 'paid') AS was_paid,
  (EXISTS(SELECT 1 FROM documents WHERE u.id IN (created_by, updated_by, issued_by, revoked_by))
    OR EXISTS(SELECT 1 FROM doc_templates WHERE created_by = u.id)
    OR EXISTS(SELECT 1 FROM doc_template_versions WHERE u.id IN (created_by, activated_by))
    OR EXISTS(SELECT 1 FROM doc_type_wording WHERE updated_by = u.id)
    OR EXISTS(SELECT 1 FROM doc_audit WHERE user_id = u.id)
    OR EXISTS(SELECT 1 FROM papers WHERE created_by = u.id AND is_test = 0 AND number IS NOT NULL)) AS made_papers`;
export const lockedWhy = (u) =>
  u.is_owner ? "This is the owner's login."
    : u.was_paid ? "Has a payment marked as paid. If that was a test too, open it in Pay and change it to not paid first."
      : u.made_papers ? "Worked on certificates, letters or invoices, and those must keep the name of who made them."
        : "";

// Reads everything the ticked items touch, in one question to the database.
async function look(ask, picked, ownerId) {
  const goes = GOES(picked), stays = STAYS(picked, ownerId), { P, tasks, recurring } = rules(picked);
  const withNames = (table, rule) =>
    `SELECT k.id, k.title, k.client_id, k.assignee_id, c.name AS client, u.name AS person
     FROM ${table} k LEFT JOIN clients c ON c.id = k.client_id LEFT JOIN users u ON u.id = k.assignee_id
     WHERE k.id IN (SELECT id FROM ${table} WHERE ${rule}) ORDER BY c.name, k.id`;
  const read = await ask([
    `SELECT u.name, ${LOCKS} FROM users u WHERE u.id IN ${P}`,
    withNames("tasks", tasks),
    withNames("recurring", recurring),
    ...goes.map(([t, rule]) => `SELECT * FROM ${t} WHERE ${rule} ORDER BY rowid`),
    ...stays.map(([t, key, col, values]) => `SELECT ${key} AS k, ${col} AS was FROM ${t} WHERE ${col} IN ${values} ORDER BY rowid`),
  ]);
  const [people, taskList, ruleList, ...rest] = read.map((r) => r.rows);
  const deleted = Object.fromEntries(goes.map(([t], i) => [t, rest[i]]));
  for (const u of deleted.users) delete u.pass_hash;
  const unlinked = stays.flatMap(([table, , column], i) => rest[goes.length + i].map((r) => ({ table, row: r.k, column, was: r.was })));
  return {
    blocked: people.filter(lockedWhy).map((u) => ({ name: u.name, why: lockedWhy(u) })),
    deleted, unlinked, taskList, ruleList,
    // Changes when anything here changes, so what is deleted is always exactly what is in the backup.
    key: crypto.createHash("sha256").update(JSON.stringify([deleted, unlinked])).digest("hex"),
  };
}

const counts = (deleted) => ({
  clients: deleted.clients.length, people: deleted.users.length, tasks: deleted.tasks.length,
  recurring: deleted.recurring.length, leads: deleted.leads.length,
});

// What the owner reads before deleting.
export async function planCleanUp(picked, ownerId) {
  const { blocked, deleted, unlinked, taskList, ruleList } = await look(readAll, picked, ownerId);
  const gone = Object.fromEntries(["tasks", "leads", "recurring", "pay_work"].map((t) => [t, new Set(deleted[t].map((r) => r.id))]));
  const stays = (table, column) => unlinked.filter((x) => x.table === table && x.column === column && !gone[table]?.has(x.row)).length;
  const item = (kind) => (k) => ({
    id: k.id, title: k.title, client: k.client, person: k.person,
    // Not ticked, and the client stays: it only goes because of the person. The owner should look twice.
    careful: !picked[kind].includes(k.id) && !picked.clients.includes(k.client_id),
  });
  return {
    blocked,
    counts: counts(deleted),
    clients: deleted.clients.map((c) => c.name),
    people: deleted.users.map((u) => u.name),
    leads: deleted.leads.map((l) => l.name),
    tasks: taskList.map(item("tasks")),
    recurring: ruleList.map(item("recurring")),
    also: { attendance: deleted.attendance.length, paySetups: deleted.pay_people.length, payWork: deleted.pay_work.length, unpaid: deleted.payments.length },
    stays: {
      samples: stays("samples", "client_id"), leads: stays("leads", "client_id"), payWork: stays("pay_work", "client_id"),
      papers: stays("papers", "client_id"), mail: stays("mail_threads", "lead_id"), made: stays("tasks", "created_by") + stays("recurring", "created_by"), unowned: stays("leads", "assigned_to"),
    },
  };
}

export async function backupOf(picked, ownerId) {
  const { blocked, deleted, unlinked, key } = await look(readAll, picked, ownerId);
  if (blocked.length) return { blocked };
  const text = JSON.stringify(
    {
      about: "Backup from Yenoh Desk, made just before cleaning up test data. It holds what was deleted, and the links that were cut. Passwords, selfies, notifications and attachment file contents are not in it. Keep it private: it has names, phone numbers and emails.",
      made: new Date().toISOString(),
      deleted,
      unlinked,
    },
    null, 1
  );
  return { key, text };
}

// Deletes, all or nothing. The key comes with the backup, so nothing can be deleted without one.
export const cleanUp = (picked, key, ownerId) =>
  transaction(async (tx) => {
    const found = await look(tx.batch, picked, ownerId);
    if (found.blocked.length) return { blocked: found.blocked };
    if (found.key !== key) return { changed: true };
    const goes = GOES(picked);
    const done = await tx.batch([
      ...STAYS(picked, ownerId).map(([t, , col, values, to]) => `UPDATE ${t} SET ${col} = ${to === null ? "NULL" : Number(to)} WHERE ${col} IN ${values}`),
      ...FORGET(picked),
      ...goes.map(([t, rule]) => `DELETE FROM ${t} WHERE ${rule}`),
    ]);
    // A last check. If the numbers are not the ones in the backup, everything is put back.
    goes.forEach(([t], i) => {
      const n = done[done.length - goes.length + i].changes;
      if (n !== found.deleted[t].length) throw new Error(`Clean-up stopped: ${t} had ${found.deleted[t].length} rows to delete, not ${n}`);
    });
    return { ok: true, counts: counts(found.deleted) };
  });
