// Jobs that move in steps: the plans, the days, who may press what, and the real saving on a throwaway database.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

delete process.env.TURSO_DATABASE_URL;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "desk-jobs-"));
process.env.DESK_DATA_DIR = dir;
const { run, all, get, transaction } = await import("../src/lib/db.js");
const J = await import("../src/lib/jobs.js");
const R = await import("../src/lib/jobRules.js");
const { today, addDays, weekday } = await import("../src/lib/time.js");
const { canOpenTask, suggestPerson } = await import("../src/lib/taskRules.js");
after(async () => { try { (await globalThis.__yenohDesk).close(); fs.rmSync(dir, { recursive: true, force: true }); } catch {} });

const T = today();
const SELECT = `SELECT t.*, (SELECT json_group_array(json_object('id', z.id, 'pos', z.pos, 'name', z.name, 'kind', z.kind, 'person', z.person_id, 'who', w.name, 'active', w.active,
  'day', z.day, 'started', z.started_at, 'done', z.done_at, 'proof', z.proof)) FROM task_steps z LEFT JOIN users w ON w.id = z.person_id WHERE z.task_id = t.id) AS steps, k.ready_at AS step_since
  FROM tasks t LEFT JOIN task_steps k ON k.id = t.step_id WHERE t.id = ?`;
const look = (id) => get(SELECT, id);
const at = async (id) => { const t = await look(id), n = R.stepNow(R.stepsOf(t)); return [n?.name ?? null, t.status, t.assignee_id]; };
const u = {};
let client;

before(async () => {
  for (const [k, role] of [["owner", "owner"], ["boss", "lead"], ["sales", "sales"], ["soc", "social"], ["ed", "editor"], ["des", "designer"], ["gone", "editor"]]) {
    const { id } = await run("INSERT INTO users(name, email, pass_hash, role, created_at) VALUES(?,?,'x',?,?)", k, `${k}@example.test`, role, T);
    u[k] = { id, name: k, role, access: "" };
  }
  client = (await run("INSERT INTO clients(name, created_at) VALUES('Iron Gym', ?)", T)).id;
});

const reel = () => [
  { name: "Script", kind: "work", person: u.soc.id }, { name: "Edit", kind: "work", person: u.ed.id }, { name: "Cover", kind: "work", person: u.des.id },
  { name: "Check", kind: "check", person: 0 }, { name: "Client says yes", kind: "client", person: 0 }, { name: "Post it", kind: "work", person: u.soc.id },
];
async function give(maker = u.owner, steps = reel(), more = {}) {
  const due = addDays(T, 10), days = R.planDays(steps.length, due, T);
  const job = { steps: steps.map((s, i) => ({ minutes: 60, ...s, day: days[i] })), needs: [{ t: "Offer text", got: false }] };
  await transaction((tx) => tx.batch([
    { sql: "INSERT INTO tasks(title, client_id, service_id, assignee_id, created_by, due, checklist, created_at) VALUES('Offer reel',?,3,?,?,?,?,?)", args: [client, maker.id, maker.id, due, more.checklist ?? "[]", T] },
    ...J.insertSteps(job, maker),
  ]));
  return (await get("SELECT MAX(id) AS id FROM tasks")).id;
}

test("every service has a ready plan that fits it, and it starts with work", async () => {
  const names = (s) => R.readyPlan(s).steps.map((x) => x.name).join(" > ");
  assert.equal(names("Video Production & Reels"), "Script > Shoot > Edit > Cover picture > Check > Client says yes > Post it");
  assert.equal(names("Website Design & Development"), "Text > Design > Build > Check > Client says yes > Put live");
  assert.equal(names("Google Ads & SEO"), names("Meta Ads"));
  assert.equal(names("Social Media – PR Management"), "Do it > Check");
  assert.equal(names("Printing"), "Do it > Check");
  for (const s of await all("SELECT name, plan FROM services")) {
    const { steps } = R.planOf(s);
    assert.ok(R.readSteps(steps), s.name);
    assert.equal(steps.filter((x) => x.kind === "check").length, 1, s.name);
  }
  const own = { name: "Meta Ads", plan: JSON.stringify({ steps: [{ name: "Plan", kind: "work", role: "social", minutes: 90 }], needs: ["Budget"] }) };
  assert.deepEqual(R.planOf(own), { steps: [{ name: "Plan", kind: "work", role: "social", minutes: 90 }], needs: ["Budget"] });
  assert.equal(R.planOf({ name: "Meta Ads", plan: "{broken" }).steps.length, 5);
});

test("strange steps from a form are refused or cleaned", () => {
  assert.equal(R.readSteps([]), null);
  assert.equal(R.readSteps("x"), null);
  assert.equal(R.readSteps([{ name: "Check", kind: "check" }]), null);
  assert.equal(R.readSteps([{ name: "  ", kind: "work" }]), null);
  assert.equal(R.readSteps(Array(13).fill({ name: "a", kind: "work" })), null);
  const [s, c] = R.readSteps([{ name: " Do   it ", kind: "steal", person: "5", minutes: 1e9, day: "2026-02-31" }, { name: "Yes", kind: "client", person: 4, minutes: 30 }]);
  assert.deepEqual(s, { id: 0, name: "Do it", kind: "work", role: "", person: 0, day: "", minutes: 2400 });
  assert.equal(c.person, 0);
  assert.equal(c.minutes, 0);
});

test("days are planned back from the due date, never on Sunday and never before today", () => {
  // 2026-12-28 is a Monday
  assert.deepEqual(R.planDays(3, "2027-01-04", "2026-12-28"), ["2027-01-01", "2027-01-02", "2027-01-04"]);
  assert.deepEqual(R.planDays(5, "2026-12-29", "2026-12-28"), ["2026-12-28", "2026-12-28", "2026-12-28", "2026-12-29", "2026-12-29"]);
  assert.deepEqual(R.planDays(2, "2026-12-20", "2026-12-28"), ["2026-12-28", "2026-12-28"]);
  assert.deepEqual(R.planDays(2, "2026-12-27", "2026-12-27"), ["2026-12-27", "2026-12-27"]); // a Sunday, today
  assert.deepEqual(R.planDays(1, "2027-01-03", "2026-12-28"), ["2027-01-02"]);
  for (let n = 1; n <= 12; n++) for (const from of ["2026-12-26", "2026-12-27", "2026-12-28"]) {
    const due = R.firstDue(n, from), days = R.planDays(n, due, from);
    assert.equal(new Set(days).size, n, `${n} steps from ${from}`);
    assert.ok(days.every((d) => weekday(d) !== 0 && d >= from));
  }
});

test("a job goes from person to person, and each one hears it", async () => {
  const id = await give();
  assert.deepEqual(await at(id), ["Script", "todo", u.soc.id]);
  assert.equal(R.columnOf(await look(id)), "start");
  // Only whoever has the step, or a manager.
  assert.deepEqual(await J.finishStep(id, 0, u.ed), { no: true });
  await J.startStep(id, 0, u.soc);
  assert.deepEqual(await at(id), ["Script", "doing", u.soc.id]);
  let r = await J.finishStep(id, 0, u.soc, "https://example.test/script");
  assert.deepEqual(await at(id), ["Edit", "todo", u.ed.id]);
  assert.equal(R.columnOf(await look(id)), "make");
  assert.deepEqual(r.tell.map((m) => [m.to, m.kind]), [[[u.ed.id], "assigned"]]);
  assert.match(r.tell[0].title, /^Your turn: Edit, Offer reel$/);
  assert.match(r.tell[0].body, /soc finished "Script"\.\nhttps:\/\/example\.test\/script/);
  // Pressed twice: nothing happens the second time.
  assert.deepEqual(await J.finishStep(id, 0, u.soc), { stale: true });
  assert.deepEqual(await J.finishStep(id, 0, u.owner), { stale: true });
  assert.deepEqual(await at(id), ["Edit", "todo", u.ed.id]);
  await J.finishStep(id, 1, u.ed);
  r = await J.finishStep(id, 2, u.des, "done");
  assert.equal(r.tell[0].to, J.CHECKERS);
  assert.deepEqual(await at(id), ["Check", "review", u.des.id]);
  assert.deepEqual(await J.finishStep(id, 3, u.des), { no: true });
  assert.deepEqual(await J.finishStep(id, 3, u.sales), { no: true });
  r = await J.finishStep(id, 3, u.boss);
  assert.deepEqual(r.tell.map((m) => [m.kind, m.to]), [["approved", [u.des.id]], ["assigned", [u.owner.id]]]);
  assert.deepEqual(await at(id), ["Client says yes", "client", u.des.id]);
  assert.deepEqual(await J.finishStep(id, 4, u.des), { no: true });
  await J.finishStep(id, 4, u.owner);
  assert.deepEqual(await at(id), ["Post it", "todo", u.soc.id]);
  await J.finishStep(id, 5, u.soc);
  const t = await look(id);
  assert.deepEqual([t.status, t.done_at, t.step_id, t.assignee_id], ["done", T, null, u.soc.id]);
  assert.equal(R.columnOf(t), "done");
  assert.equal((await all("SELECT what FROM task_log WHERE task_id = ? ORDER BY id", id)).length, 7);
});

test("two people press at the same moment: the job moves one step, not two", async () => {
  const id = await give();
  // The file database of these tests refuses a second writer; the online one lets it wait. Either way: once.
  const done = await Promise.allSettled([J.finishStep(id, 0, u.owner), J.finishStep(id, 0, u.soc), J.finishStep(id, 0, u.boss)]);
  assert.equal(done.filter((r) => r.value?.ok).length, 1);
  assert.deepEqual(await at(id), ["Edit", "todo", u.ed.id]);
});

test("sent back goes to the one who has to fix it, and the rest stays ready", async () => {
  const id = await give(u.owner, reel(), { checklist: JSON.stringify([{ t: "Logo", done: false }]) });
  await J.finishStep(id, 0, u.soc);
  await J.finishStep(id, 1, u.ed);
  // The checklist belongs to the last step before the check.
  assert.deepEqual(await J.finishStep(id, 2, u.des), { list: true });
  await J.tickList(id, 0, u.des);
  assert.equal((await at(id))[1], "doing");
  assert.ok((await J.finishStep(id, 2, u.des)).ok);
  let r = await J.returnJob(id, 3, u.boss, { to: 1, note: "Music is too loud" });
  assert.deepEqual(r.tell.map((m) => [m.to, m.kind, m.body]), [[[u.ed.id], "sentback", "Music is too loud\nYour part: Edit."]]);
  assert.deepEqual(await at(id), ["Edit", "todo", u.ed.id]);
  let t = await look(id);
  assert.equal(t.note, "Music is too loud");
  assert.equal(JSON.parse(t.checklist)[0].done, false);
  // The cover was fine, so after the edit it goes straight to the check again.
  await J.finishStep(id, 1, u.ed);
  assert.deepEqual((await at(id)).slice(0, 2), ["Check", "review"]);
  assert.equal((await look(id)).note, "");
  await J.finishStep(id, 3, u.boss);
  // The client wants a change: that counts as a round, and the check comes back as well.
  r = await J.returnJob(id, 4, u.owner, { note: "Make the phone number bigger" });
  t = await look(id);
  assert.equal(t.round, 1);
  assert.deepEqual(await at(id), ["Cover", "todo", u.des.id]);
  assert.match(r.tell[0].title, /^The client wants a change/);
  await J.tickList(id, 0, u.des);
  await J.finishStep(id, 2, u.des);
  assert.deepEqual((await at(id)).slice(0, 2), ["Check", "review"]);
  assert.deepEqual(await J.returnJob(id, 0, u.boss, { note: "x" }), { stale: true });
});

test("someone who asked for work follows it, and hears it when it is ready", async () => {
  const id = await give(u.sales);
  let t = await look(id);
  assert.ok(R.mayChange(u.sales, t));
  assert.equal(R.mayChange(u.soc, t), false);
  await J.finishStep(id, 0, u.soc);
  t = await look(id);
  assert.equal(R.mayChange(u.sales, t), false);
  assert.ok(canOpenTask(u.sales, t));
  assert.ok(canOpenTask(u.des, t), "a step that is still to come");
  assert.ok(canOpenTask(u.soc, t), "a step that is ready");
  assert.equal(canOpenTask(u.gone, t), false);
  await J.finishStep(id, 1, u.ed);
  await J.finishStep(id, 2, u.des);
  assert.deepEqual(await J.returnJob(id, 3, u.sales, { note: "x" }), { no: true });
  await J.finishStep(id, 3, u.owner);
  assert.ok((await J.finishStep(id, 4, u.sales)).ok, "they talk to the client, so they may say what the client said");
  const r = await J.finishStep(id, 5, u.soc);
  assert.deepEqual(r.tell.map((m) => [m.to, m.title]), [[[u.sales.id], "Ready: Offer reel"]]);
});

test("nobody yet: it waits with whoever gave it out", async () => {
  const steps = reel(); steps[1].person = 0; steps[2].person = u.gone.id;
  const id = await give(u.sales, steps);
  let r = await J.finishStep(id, 0, u.soc);
  assert.match(r.tell[0].title, /^Nobody has "Edit" yet/);
  assert.deepEqual(r.tell[0].to, [u.sales.id]);
  assert.deepEqual(await at(id), ["Edit", "todo", u.sales.id]);
  let t = await look(id);
  assert.deepEqual(R.todayPart(t, u.owner, T).part, "you");
  assert.ok(R.mayPlan(u.sales, t) && !R.mayChange(u.sales, t));
  const mine = R.stepsOf(t).filter((s) => !s.done).map((s) => (s.name === "Edit" ? { ...s, person: u.ed.id } : s));
  r = await J.changeSteps(id, u.sales, mine);
  assert.deepEqual(r.tell.map((m) => [m.to, m.title]), [[[u.ed.id], "Your turn: Edit, Offer reel"]]);
  assert.deepEqual(await at(id), ["Edit", "todo", u.ed.id]);
  // Someone who left does nothing any more.
  await run("UPDATE users SET active = 0 WHERE id = ?", u.gone.id);
  r = await J.finishStep(id, 1, u.ed);
  assert.match(r.tell[0].title, /^Nobody has "Cover" yet/);
  t = await look(id);
  assert.equal(R.atNow(t), "Cover, nobody yet");
  // A manager who does it himself just presses ready.
  await J.finishStep(id, 2, u.boss);
  assert.equal((await get("SELECT person_id FROM task_steps WHERE task_id = ? AND pos = 2", id)).person_id, u.boss.id);
});

test("give one step to someone, right where you see that nobody has it", async () => {
  const steps = reel(); steps[1].person = 0;
  const id = await give(u.sales, steps);
  await J.finishStep(id, 0, u.soc);
  assert.ok((await J.giveStep(id, 1, u.des, u.des.id)).no, "a designer cannot give out work");
  assert.ok((await J.giveStep(id, 0, u.sales, u.ed.id)).wrong, "that step is over already");
  assert.ok((await J.giveStep(id, 1, u.sales, u.gone.id)).wrong, "they left");
  assert.deepEqual(await at(id), ["Edit", "todo", u.sales.id]);
  const r = await J.giveStep(id, 1, u.sales, u.ed.id);
  assert.deepEqual(r.tell.map((m) => m.to), [[u.ed.id]]);
  assert.deepEqual(await at(id), ["Edit", "todo", u.ed.id]);
  assert.ok((await J.giveStep(id, 1, u.sales, u.des.id)).no, "now only a manager can change who has it");
});

test("pulling a card on the board moves the job, forwards and back", async () => {
  const id = await give(), column = async () => R.columnOf(await look(id));
  assert.equal(await column(), "start");
  assert.ok((await J.moveJob(id, "make", u.sales)).no);
  assert.ok((await J.moveJob(id, "start", u.boss)).stale, "it is there already");
  await J.moveJob(id, "make", u.boss);
  assert.deepEqual([await column(), ...(await at(id))], ["make", "Script", "doing", u.soc.id]);
  let r = await J.moveJob(id, "check", u.boss);
  assert.deepEqual([await column(), ...(await at(id))], ["check", "Check", "review", u.des.id]);
  assert.equal(r.tell[0].to, J.CHECKERS);
  await J.moveJob(id, "client", u.boss);
  assert.deepEqual([await column(), (await look(id)).status], ["client", "client"]);
  r = await J.moveJob(id, "make", u.boss);
  assert.deepEqual(await at(id), ["Cover", "todo", u.des.id], "back to whoever made the last thing before the check");
  assert.deepEqual(r.tell.map((m) => m.to), [[u.des.id]]);
  assert.equal(await column(), "make");
  await J.moveJob(id, "done", u.boss);
  assert.deepEqual([await column(), (await look(id)).status, (await look(id)).done_at], ["done", "done", T]);
  await J.moveJob(id, "start", u.boss);
  assert.deepEqual([await column(), ...(await at(id))], ["start", "Script", "todo", u.soc.id]);
  assert.equal((await look(id)).done_at, null);
  // A small job has no client step, and a job that nobody has cannot be "being made".
  const small = await give(u.owner, [{ name: "Do it", kind: "work", person: 0 }, { name: "Check", kind: "check", person: 0 }]);
  assert.ok((await J.moveJob(small, "client", u.boss)).none);
  assert.ok((await J.moveJob(small, "make", u.boss)).nobody);
  for (const strange of ["nowhere", "constructor", "__proto__", ""]) assert.ok((await J.moveJob(small, strange, u.boss)).none, strange);
});

test("steps can change while the job runs, what is ready stays", async () => {
  const id = await give();
  await J.finishStep(id, 0, u.soc);
  const open = R.stepsOf(await look(id)).filter((s) => !s.done);
  assert.deepEqual(await J.changeSteps(id, u.ed, open), { no: true });
  assert.deepEqual(await J.changeSteps(id, u.owner, []), { wrong: true });
  assert.deepEqual(await J.changeSteps(id, u.owner, [{ name: "x", kind: "work", person: 9999 }]), { wrong: true });
  // Out: Edit and the client. In: Subtitles. The cover comes first now.
  const [, cover, check, , post] = open;
  const r = await J.changeSteps(id, u.owner, [cover, { name: "Subtitles", kind: "work", person: u.ed.id, minutes: 30 }, check, post]);
  assert.ok(r.ok);
  assert.deepEqual(r.tell.map((m) => [m.to, m.kind]), [[[u.ed.id], "task-change"], [[u.des.id], "assigned"]]);
  assert.deepEqual(R.stepsOf(await look(id)).map((s) => s.name), ["Script", "Cover", "Subtitles", "Check", "Post it"]);
  assert.deepEqual(await at(id), ["Cover", "todo", u.des.id]);
  // The same list again: nobody gets a message about nothing.
  const same = await J.changeSteps(id, u.owner, R.stepsOf(await look(id)).filter((s) => !s.done));
  assert.deepEqual(same.tell, []);
});

test("a new due date moves the steps that are left, and pressed too early can be taken back", async () => {
  const id = await give();
  await J.finishStep(id, 0, u.soc);
  const due = addDays(T, 30), r = await J.changeJob(id, u.owner, { title: "New name", details: "", due, priority: 2 });
  assert.equal(r.before.title, "Offer reel");
  const t = await look(id), steps = R.stepsOf(t);
  assert.deepEqual([t.title, t.due, t.priority], ["New name", due, 2]);
  assert.deepEqual(steps.slice(1).map((s) => s.day), R.planDays(5, due, T));
  assert.deepEqual(await J.takeBack(id, u.des), { stale: true });
  const back = await J.takeBack(id, u.soc);
  assert.deepEqual(back.tell.map((m) => m.to), [[u.ed.id]]);
  assert.deepEqual(await at(id), ["Script", "todo", u.soc.id]);
  await J.finishStep(id, 0, u.soc);
  await J.startStep(id, 1, u.ed);
  assert.deepEqual(await J.takeBack(id, u.soc), { stale: true }, "the next one has begun");
});

test("a task from before there were steps works the same way, and nothing in it is lost", async () => {
  const old = async (status, more = {}) => (await run(
    "INSERT INTO tasks(title, client_id, service_id, assignee_id, created_by, due, status, checklist, proof, created_at) VALUES('Old one',?,1,?,?,?,?,?,?,?)",
    client, u.des.id, u.owner.id, addDays(T, 2), status, more.checklist ?? "[]", more.proof ?? "", T)).id;
  const id = await old("todo", { checklist: JSON.stringify([{ t: "Logo", done: true }]) });
  assert.deepEqual(R.stepsOf({ ...(await look(id)), assignee: "des" }).map((s) => [s.name, s.who, Boolean(s.done)]), [["Do it", "des", false], ["Check", null, false]]);
  assert.equal(R.atNow({ ...(await look(id)), assignee: "des" }), "Do it, des");
  assert.equal((await all("SELECT id FROM task_steps WHERE task_id = ?", id)).length, 0, "looking changes nothing");
  assert.ok((await J.finishStep(id, 0, u.des, "https://example.test/x")).ok);
  assert.deepEqual(await J.finishStep(id, 0, u.owner), { stale: true }, "pressing twice does not approve it as well");
  let t = await look(id);
  assert.deepEqual([t.status, t.proof, t.assignee_id], ["review", "https://example.test/x", u.des.id]);
  const waiting = await old("review", { proof: "seen" });
  const r = await J.finishStep(waiting, 1, u.boss);
  assert.deepEqual(r.tell.map((m) => [m.to, m.kind]), [[[u.des.id], "approved"]]);
  t = await look(waiting);
  assert.deepEqual([t.status, t.done_at, t.proof], ["done", T, "seen"]);
  const busy = await old("doing");
  await J.changeSteps(busy, u.owner, [{ id: 0, name: "Do it", kind: "work", person: u.ed.id }, { id: 0, name: "Check", kind: "check" }]);
  assert.deepEqual(await at(busy), ["Do it", "todo", u.ed.id]);
  assert.equal((await all("SELECT id FROM task_steps WHERE task_id = ?", busy)).length, 2);
});

test("Today puts every job in the right part", async () => {
  const base = { created_by: 1, assignee_id: 5, status: "todo", due: "2026-12-31", needs: "[]" };
  const s = (list) => JSON.stringify(list.map((x, pos) => ({ id: pos + 1, pos, kind: "work", active: 1, person: 5, who: "Asha", day: "2026-12-28", ...x })));
  const part = (task, user = u.owner, away) => R.todayPart({ ...base, ...task }, user, "2026-12-28", away);
  assert.equal(part({ steps: s([{ name: "Edit" }]) }).part, "fine");
  assert.deepEqual(part({ steps: s([{ name: "Edit", day: "2026-12-26" }]) }), { part: "stuck", why: 'Asha is 2 days late with "Edit"', needs: [] });
  assert.equal(part({ steps: s([{ name: "Edit" }]) }, u.owner, new Set([5])).why, "Asha is on leave today");
  assert.deepEqual(part({ steps: s([{ name: "Edit" }]), needs: '[{"t":"Music","got":false},{"t":"Text","got":true}]' }).needs, ["Music"]);
  assert.equal(part({ steps: s([{ name: "Edit", day: "2026-12-30" }]), needs: '[{"t":"Music","got":false}]' }).part, "fine", "still time");
  const check = { steps: s([{ name: "Edit", done: 1 }, { name: "Check", kind: "check", person: null }]) };
  assert.equal(part(check).part, "you");
  assert.equal(part(check, u.sales).part, "fine");
  const yes = s([{ name: "Edit", done: 1 }, { name: "Client says yes", kind: "client", person: null }]);
  assert.deepEqual(part({ steps: yes, step_since: Date.parse("2026-12-25T10:00:00+05:30") }), { part: "client", why: "No answer for 3 days", slow: true });
  assert.equal(part({ steps: yes, step_since: Date.parse("2026-12-28T00:10:00+05:30") }).why, "Since today");
});

test("who gets a step: the role of that step, and a full day is seen", () => {
  const p = (id, name, role, open = 0) => ({ id, name, role, job_title: "", open, away: 0, did: {}, clients: [] });
  const people = [p(1, "Asha", "editor"), p(2, "Bir", "designer", 3), p(3, "Chan", "social")], video = { id: 3, name: "Video Production & Reels" };
  assert.equal(suggestPerson(people, video, 1, "designer").person.id, 2);
  assert.equal(suggestPerson(people, video, 1, "social").person.id, 3);
  assert.equal(suggestPerson(people, video, 1, "").person.id, 1);
  assert.equal(suggestPerson(people, video, 1, "developer"), null);
  const load = R.loadOf([{ person: 1, on_day: "2026-12-26", minutes: 400 }, { person: 1, on_day: "2026-12-28", minutes: 480 }]);
  assert.equal(R.isFull(load[1]["2026-12-26"] + 60), false);
  assert.equal(R.nextFree(load[1], "2026-12-26", 120), "2026-12-29"); // Sunday is off, Monday is full
});

test("the words for the client", () => {
  assert.equal(R.askNeeds("Diwali reel", ["Offer text", "Music choice", "Budget"]), 'Hi, to start on "Diwali reel" we still need: offer text, music choice and budget. Can you send it?');
  assert.match(R.askYes("Diwali reel", "https://x.test/1"), /https:\/\/x\.test\/1/);
  assert.equal(R.linkIn("see https://drive.google.com/abc and more"), "https://drive.google.com/abc");
});
