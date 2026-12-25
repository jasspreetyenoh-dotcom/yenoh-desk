// Runs the real clean-up on a throwaway database, with real and test data mixed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createClient } from "@libsql/client";

delete process.env.TURSO_DATABASE_URL;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "desk-clean-up-"));
process.env.DESK_DATA_DIR = dir;
const { run, all } = await import("../src/lib/db.js");
const { GOES, STAYS, FORGET, LOCKS, backupOf, cleanUp, planCleanUp, readPicked } = await import("../src/lib/cleanup.js");
const raw = createClient({ url: "file:" + path.join(dir, "desk.db").replace(/\\/g, "/") });
after(() => { raw.close(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} });

const D = "2026-12-01", N = 1764547200000;
const id = {};
const add = async (table, row) => {
  const k = Object.keys(row);
  return (await run(`INSERT INTO ${table}(${k.join(",")}) VALUES(${k.map(() => "?").join(",")})`, ...Object.values(row))).id;
};

before(async () => {
  const user = (name, role = "member") => add("users", { name, email: `${name}@example.test`, pass_hash: `secret-${name}`, role, created_at: D });
  for (const [k, role] of [["owner", "owner"], ["real", "lead"], ["test"], ["paid"], ["maker", "lead"], ["chief", "owner"]]) id[k] = await user(k, role);
  for (const k of ["realCo", "testCo"]) {
    id[k] = await add("clients", { name: k, created_at: D });
    await add("client_services", { client_id: id[k], service_id: 1 });
    await add("samples", { slug: k, client_id: id[k], created_at: N });
  }
  const job = (table, title, client, who, by, more) => add(table, { title, client_id: client, service_id: 1, assignee_id: who, created_by: by, created_at: D, ...more });
  const rule = (...a) => job("recurring", ...a, { last_run: D });
  const task = (title, c, w, b, more) => job("tasks", title, c, w, b, { due: D, ...more });
  id.testRule = await rule("rule of testCo", id.testCo, id.real, id.owner);
  id.realRule = await rule("rule made by test", id.realCo, id.real, id.test);
  id.t1 = await task("of testCo, by real", id.testCo, id.real, id.owner, { recurring_id: id.testRule });
  id.t2 = await task("of realCo, given to test", id.realCo, id.test, id.owner);
  id.t3 = await task("real, made by test", id.realCo, id.real, id.test, { recurring_id: id.realRule });
  id.t4 = await task("real, came from the test rule", id.realCo, id.real, id.owner, { recurring_id: id.testRule });
  id.t5 = await task("ticked alone", id.realCo, id.real, id.owner);
  const lead = (name, more) => add("leads", { name, created_at: N, updated_at: N, ...more });
  id.realLead = await lead("realLead", { client_id: id.testCo, assigned_to: id.test, created_by: id.test });
  id.testLead = await lead("testLead", { client_id: id.realCo, assigned_to: id.real, external_id: "web-1" });
  for (const l of [id.realLead, id.testLead]) {
    await add("lead_services", { lead_id: l, service_id: 1 });
    await add("lead_events", { lead_id: l, user_id: id.test, kind: "call", at: N });
    await add("finder_places", { place_id: `place-${l}`, lead_id: l, user_id: id.test, at: N });
    const th = await add("mail_threads", { contact_email: "a@example.test", lead_id: l, last_at: N, created_at: N });
    await add("mail_messages", { thread_id: th, direction: "out", from_email: "b@example.test", user_id: id.test, at: N });
  }
  for (const u of ["real", "test", "paid", "maker"]) {
    await add("attendance", { user_id: id[u], date: D, verdict: "ok", verdict_by: id.test });
    await add("attendance_photos", { user_id: id[u], date: D, kind: "in", image: Buffer.from("jpg"), created_at: N });
    await add("reference_photos", { user_id: id[u], image: Buffer.from("jpg"), set_by: id.test, set_at: N });
    await add("sessions", { token_hash: `s-${u}`, user_id: id[u], expires_at: N });
    await add("login_attempts", { email: `${u}@example.test`, count: 1 });
    id[`pay_${u}`] = await add("pay_people", { user_id: id[u], kind: "month", start_on: D, created_at: N });
    id[`payment_${u}`] = await add("payments", { person_id: id[`pay_${u}`], month: "2026-12", kind: "month", name: u, base: 100, total: 100, status: u === "paid" ? "paid" : "ready", approved_at: N });
    await add("pay_work", { person_id: id[`pay_${u}`], title: "w", qty: 1, rate: 1, amount: 1, client_id: id.testCo, done_on: D, payment_id: u === "real" ? null : id[`payment_${u}`], created_at: N });
    await add("pay_log", { person_id: id[`pay_${u}`], what: "x", user_id: u === "test" ? id.test : id.owner, at: N });
  }
  const s = (await all("SELECT id FROM samples LIMIT 1"))[0].id;
  await add("sample_comments", { sample_id: s, name: "x", body: "x", resolved: 1, resolved_by: id.test, at: N });
  await add("sample_views", { sample_id: s, at: N });
  const tpl = await add("doc_templates", { name: "x", doc_type: "x", created_by: id.owner, created_at: N });
  const ver = await add("doc_template_versions", { template_id: tpl, version: 1, created_by: id.owner, created_at: N });
  await add("documents", { doc_type: "x", template_id: tpl, version_id: ver, recipient_name: "x", created_by: id.owner, issued_by: id.maker, created_at: N });
  // A proposal for the test client made by the test person, and an offer letter that became their account.
  // Notes and comments: they go with their client or task, and stay without a name when only the writer goes.
  for (const c of ["realCo", "testCo"]) await add("client_notes", { client_id: id[c], user_id: id.test, body: c, at: N });
  for (const k of ["t1", "t2", "t3", "t5"]) await add("task_comments", { task_id: id[k], user_id: id.test, body: k, at: N });
  id.paper = await add("papers", { kind: "proposal", client_id: id.testCo, lead_id: id.testLead, created_by: id.test, answer_by: id.test, created_at: N, updated_at: N });
  id.letter = await add("papers", { kind: "offer", user_id: id.test, created_by: id.owner, created_at: N, updated_at: N });
  await add("paper_log", { paper_id: id.paper, what: "x", user_id: id.test, at: N });
  await add("paper_payments", { paper_id: id.paper, amount: 5, method: "UPI", paid_on: D, user_id: id.test, at: N });
  const note = (u, link) => add("notifications", { user_id: u, kind: "x", title: link, link, day: D, created_at: N });
  for (const k of ["t1", "t2", "t3", "t5"]) await note(id.owner, `/tasks/${id[k]}`);
  await note(id.owner, `/leads/${id.testLead}`); await note(id.owner, `/tasks/${id.t1}0`); await note(id.test, "/my-day"); await note(id.real, "/my-day");
  const sent = (kind, ref, about, user = null) => add("email_log", { kind, to_email: "a@example.test", status: "sent", ref, about, user_id: user, at: N });
  await sent("work-ready", `work:${id.t1}:${D}`, `task:${id.t1}`, id.test); await sent("work-ready", `work:${id.t3}:${D}`, `task:${id.t3}`);
  await sent("client-welcome", `welcome:${id.testCo}`, `lead:${id.realLead}`); await sent("client-welcome", `welcome:${id.realCo}`, `lead:${id.testLead}`);
});

const tables = async () => (await all("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")).map((t) => t.name);
const dump = async () => Object.fromEntries(await Promise.all((await tables()).map(async (t) => [t, (await all(`SELECT * FROM ${t} ORDER BY rowid`)).map((r) => JSON.stringify(r))])));
const pick = () => readPicked({ clients: [id.testCo], people: [id.test], tasks: [id.t5], leads: [id.testLead] });

test("every link in the database is covered, also in tables added later", async () => {
  const p = readPicked({}), covered = new Set();
  const targets = ["clients", "users", "tasks", "recurring", "leads", "pay_people", "payments"];
  for (const [t, rule] of GOES(p)) for (const c of rule.matchAll(/\b([a-z_]+_id|user_id) IN/g)) covered.add(`${t}.${c[1]}`);
  for (const [t, , col] of STAYS(p, 1)) covered.add(`${t}.${col}`);
  for (const sql of FORGET(p)) { const m = /^DELETE FROM (\w+) WHERE (user_id) IN/.exec(sql); if (m) covered.add(`${m[1]}.${m[2]}`); }
  covered.add("pay_work.payment_id"); // always the same person's payment, so both go together
  const missing = [];
  for (const t of await tables())
    for (const f of await all(`SELECT "table" AS target, "from" AS col FROM pragma_foreign_key_list('${t}')`))
      if (targets.includes(f.target) && !covered.has(`${t}.${f.col}`) && !/^(documents|doc_)/.test(t)) missing.push(`${t}.${f.col}`);
  assert.deepEqual(missing, [], "add these to src/lib/cleanup.js");
  // Certificates lock the person instead.
  for (const t of await tables()) if (/^(documents|doc_)/.test(t)) for (const f of await all(`SELECT "table" AS target, "from" AS col FROM pragma_foreign_key_list('${t}')`)) if (f.target === "users") assert.match(LOCKS, new RegExp(`FROM ${t} WHERE[^)]*(\\([^)]*)?${f.col}`));
});

test("only whole numbers get through", () => {
  assert.deepEqual(readPicked({ clients: [3, 3, 1, "2", -1, 0, 1.5, "1) OR 1=1 --", null, {}], people: "all", x: [1] }), { clients: [1, 3], people: [], tasks: [], recurring: [], leads: [] });
  assert.deepEqual(readPicked(null).clients, []);
});

test("nothing ticked deletes nothing", async () => {
  const was = await dump(), none = readPicked({}), b = await backupOf(none, id.owner);
  assert.equal((await cleanUp(none, b.key, id.owner)).ok, true);
  assert.deepEqual(await dump(), was);
});

test("the owner, paid people and makers of certificates are refused", async () => {
  const was = await dump();
  for (const who of ["owner", "chief", "paid", "maker"]) {
    const p = readPicked({ people: [id.test, id[who]] });
    assert.deepEqual((await planCleanUp(p, id.owner)).blocked.map((x) => x.name), [who]);
    assert.equal((await backupOf(p, id.owner)).key, undefined);
    assert.equal((await cleanUp(p, "x", id.owner)).blocked.length, 1);
  }
  assert.deepEqual(await dump(), was);
});

test("the list to read before deleting says what goes along and what stays", async () => {
  const p = await planCleanUp(pick(), id.owner);
  assert.deepEqual(p.counts, { clients: 1, people: 1, tasks: 3, recurring: 1, leads: 1 });
  assert.deepEqual(p.tasks.filter((t) => t.careful).map((t) => t.title), ["of realCo, given to test"]);
  assert.deepEqual(p.stays, { samples: 1, leads: 1, payWork: 3, papers: 1, mail: 1, made: 2, unowned: 1 });
  assert.deepEqual(p.also, { attendance: 1, paySetups: 1, payWork: 1, unpaid: 1 });
});

test("no backup, an old backup or another list: nothing is deleted", async () => {
  const p = pick(), { key } = await backupOf(p, id.owner);
  const extra = await add("tasks", { title: "added meanwhile", client_id: id.testCo, service_id: 1, assignee_id: id.real, created_by: id.owner, due: D, created_at: D });
  const was = await dump();
  assert.equal((await cleanUp(p, key, id.owner)).changed, true);
  assert.equal((await cleanUp(p, "", id.owner)).changed, true);
  assert.equal((await cleanUp(readPicked({ clients: [id.realCo] }), key, id.owner)).changed, true);
  assert.deepEqual(await dump(), was);
  await run("DELETE FROM tasks WHERE id = ?", extra);
});

test("a clean-up deletes the ticked things, keeps the rest exactly, and the backup can bring it back", async () => {
  const was = await dump(), p = pick(), b = await backupOf(p, id.owner), file = JSON.parse(b.text);
  assert.ok(!b.text.includes("secret-") && !("attendance_photos" in file.deleted), "no passwords or selfies in the file");
  assert.equal((await cleanUp(p, b.key, id.owner)).ok, true);
  const now = await dump();

  assert.equal((await raw.execute("PRAGMA foreign_key_check")).rows.length, 0, "no broken links");
  const ids = async (t) => (await all(`SELECT id FROM ${t} ORDER BY id`)).map((r) => r.id);
  assert.deepEqual(await ids("clients"), [id.realCo]);
  assert.deepEqual(await ids("users"), [id.owner, id.real, id.paid, id.maker, id.chief]);
  assert.deepEqual(await ids("tasks"), [id.t3, id.t4]);
  assert.deepEqual(await ids("recurring"), [id.realRule]);
  assert.deepEqual(await ids("leads"), [id.realLead]);
  assert.deepEqual(await all("SELECT body, user_id FROM client_notes UNION ALL SELECT body, user_id FROM task_comments"), [{ body: "realCo", user_id: null }, { body: "t3", user_id: null }]);
  assert.equal(now.samples.length, 2); assert.equal(now.mail_threads.length, 2); assert.equal(now.mail_messages.length, 2);
  assert.equal(now.payments.length, 3); assert.equal(now.documents.length, 1);
  assert.deepEqual((await all("SELECT created_by FROM tasks")).map((r) => r.created_by), [id.owner, id.owner]);
  assert.deepEqual((await all("SELECT DISTINCT verdict_by AS v FROM attendance")).map((r) => r.v), [0]);
  // The next new client gets the old number, so nothing may still be waiting for it.
  assert.deepEqual((await all("SELECT ref, about FROM email_log ORDER BY id")).map((r) => `${r.ref} ${r.about}`), ["null ", `work:${id.t3}:${D} task:${id.t3}`, `null lead:${id.realLead}`, `welcome:${id.realCo} `]);
  assert.deepEqual((await all("SELECT link FROM notifications ORDER BY id")).map((r) => r.link), [`/tasks/${id.t3}`, `/tasks/${id.t1}0`, "/my-day"]);
  assert.deepEqual(now.sessions.length, 3); assert.equal(now.login_attempts.length, 3); assert.equal(now.attendance_photos.length, 3);

  // Every row that is left is the same, apart from the links that were cut on purpose.
  const cut = new Set([...STAYS(p, id.owner).map(([t, , c]) => `${t}.${c}`), "email_log.ref", "email_log.about"]);
  for (const [t, rows] of Object.entries(now)) for (const r of rows.map((x) => JSON.parse(x))) {
    const before = was[t].map((x) => JSON.parse(x)).find((x) => Object.keys(r).every((c) => cut.has(`${t}.${c}`) || JSON.stringify(x[c]) === JSON.stringify(r[c])));
    assert.ok(before, `${t} changed: ${JSON.stringify(r)}`);
  }

  // Put it back from the file alone, parents first.
  const order = GOES(p).map(([t]) => t).reverse();
  for (const t of order) for (const row of file.deleted[t]) await add(t, t === "users" ? { ...row, pass_hash: `secret-${row.name}` } : row);
  for (const x of file.unlinked) await run(`UPDATE ${x.table} SET ${x.column} = ? WHERE ${STAYS(p, 1).find(([t, , c]) => t === x.table && c === x.column)[1]} = ?`, x.was, x.row);
  const again = await dump(), lost = ["attendance_photos", "reference_photos", "notifications", "sessions", "login_attempts", "email_log"];
  for (const t of Object.keys(was)) if (!lost.includes(t)) assert.deepEqual([...again[t]].sort(), [...was[t]].sort(), t);
});
