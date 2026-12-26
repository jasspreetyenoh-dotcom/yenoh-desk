// Moves jobs through their steps, and saves it. The rules are in jobRules.js.
//
// Every change reads the job and writes it back inside one transaction, and says which step it was about (its place in the job). So when two
// people press at the same moment, or someone presses twice, the second one changes nothing ({ stale: true }).
// Nobody is told anything here: each change gives back tell, a list for notify(), and job-actions.js sends it.
import { transaction } from "./db.js";
import { can } from "./roles.js";
import { fmtDate, today } from "./time.js";
import { COLUMNS, columnOf, listIsDue, mayChange, mayFinish, mayPlan, needsOf, placeOf, planDays, readSteps, stepNow } from "./jobRules.js";

export const CHECKERS = "checkers"; // everyone with "All tasks"

const TASK = `SELECT t.id, t.title, t.details, t.status, t.due, t.priority, t.assignee_id, t.created_by, t.step_id, t.round, t.needs, t.note, t.proof, t.checklist,
    t.client_id, c.name AS client, s.name AS service, m.active AS maker_active, m.role AS maker_role, m.access AS maker_access,
    (SELECT id FROM users WHERE role = 'owner' AND active = 1 ORDER BY id LIMIT 1) AS owner_id
  FROM tasks t JOIN clients c ON c.id = t.client_id JOIN services s ON s.id = t.service_id JOIN users m ON m.id = t.created_by WHERE t.id = ?`;
const STEPS = `SELECT z.id, z.pos, z.name, z.kind, z.day, z.minutes, z.ready_at AS ready, z.started_at AS started, z.done_at AS done, z.done_by AS "by", z.proof,
    CASE WHEN w.active = 1 OR z.done_at IS NOT NULL THEN z.person_id END AS person, w.name AS who
  FROM task_steps z LEFT JOIN users w ON w.id = z.person_id WHERE z.task_id = ? ORDER BY z.pos, z.id`;
const INSERT = "INSERT INTO task_steps(task_id, pos, name, kind, person_id, day, minutes, ready_at, started_at, done_at, done_by, proof) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)";

const listOf = (json) => {
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

/* ---------------- New jobs ---------------- */

// The statements that save one new job, for a batch inside a transaction. job: from readJob() in tasks.js.
// The step rows look up the job by its number, which is the highest one: nobody else can add a job in between.
export function insertSteps(job, maker, now = Date.now()) {
  const mine = "(SELECT MAX(id) FROM tasks)";
  const first = job.steps[0];
  return [
    ...job.steps.map((s, i) => ({
      sql: `INSERT INTO task_steps(task_id, pos, name, kind, person_id, day, minutes, ready_at) VALUES(${mine},?,?,?,?,?,?,?)`,
      args: [i, s.name, s.kind, s.person || null, s.day, s.minutes, i === 0 ? now : null],
    })),
    {
      sql: `UPDATE tasks SET step_id = (SELECT MIN(id) FROM task_steps WHERE task_id = tasks.id), needs = ?, assignee_id = ? WHERE id = ${mine}`,
      args: [JSON.stringify(job.needs), first.person || maker.id],
    },
    { sql: `INSERT INTO task_log(task_id, user_id, what, at) VALUES(${mine},?,?,?)`, args: [maker.id, "gave out this job", now] },
  ];
}

/* ---------------- Reading and writing one job ---------------- */

async function open(tx, id) {
  const [t, z] = await tx.batch([{ sql: TASK, args: [id] }, { sql: STEPS, args: [id] }]);
  const task = t.rows[0];
  if (!task) return null;
  // A task without steps gets them now that something happens to it: "Do it" and "Check", like it always was.
  let steps = z.rows;
  if (!steps.length) {
    const now = Date.now(), over = ["review", "done"].includes(task.status), done = task.status === "done";
    const [, , again] = await tx.batch([
      { sql: INSERT, args: [id, 0, "Do it", "work", task.assignee_id, task.due, 0, now, task.status === "todo" ? null : now, over ? now : null, over ? task.assignee_id : null, over ? task.proof : ""] },
      { sql: INSERT, args: [id, 1, "Check", "check", null, task.due, 0, over ? now : null, null, done ? now : null, null, ""] },
      { sql: STEPS, args: [id] },
    ]);
    steps = again.rows;
  }
  task.maker = task.maker_active ? task.created_by : task.owner_id ?? task.created_by;
  return { task, steps, was: new Map(steps.map((s) => [s.id, JSON.stringify(s)])), log: [], tell: [] };
}

// Writes back what is different, and puts the task itself where its steps say it is.
async function save(tx, job, user, more = {}) {
  const { task, steps, was, log } = job;
  const place = placeOf(steps, task, task.maker), t = { ...task, ...more, ...place };
  await tx.batch([
    ...steps.filter((s) => s.id && JSON.stringify(s) !== was.get(s.id)).map((s) => ({
      sql: "UPDATE task_steps SET pos = ?, name = ?, kind = ?, person_id = ?, day = ?, minutes = ?, ready_at = ?, started_at = ?, done_at = ?, done_by = ?, proof = ? WHERE id = ?",
      args: [s.pos, s.name, s.kind, s.person || null, s.day, s.minutes, s.ready ?? null, s.started ?? null, s.done ?? null, s.by ?? null, s.proof, s.id],
    })),
    {
      sql: `UPDATE tasks SET title = ?, details = ?, due = ?, priority = ?, step_id = ?, status = ?, assignee_id = ?, round = ?, needs = ?, note = ?, proof = ?, checklist = ?,
              done_at = CASE WHEN ?6 = 'done' THEN COALESCE(done_at, ?) END WHERE id = ?`,
      args: [t.title, t.details, t.due, t.priority, t.step_id, t.status, t.assignee_id, t.round, t.needs, t.note, t.proof, t.checklist, today(), task.id],
    },
    ...log.map((what) => ({ sql: "INSERT INTO task_log(task_id, user_id, what, at) VALUES(?,?,?,?)", args: [task.id, user.id, what, Date.now()] })),
  ]);
  Object.assign(task, t);
  return { ok: true, task, steps, tell: job.tell.filter((m) => (Array.isArray(m.to) ? (m.to = m.to.filter((id) => id && id !== user.id)).length : true)) };
}

const change = (id, user, fn) =>
  transaction(async (tx) => {
    const job = await open(tx, id);
    if (!job) return { stale: true };
    return (await fn(job, tx)) ?? { stale: true };
  });

const about = (job) => `/tasks/${job.task.id}`;

// The step a job arrives at: it starts to count from now, it is never late at birth, and whoever has it hears it.
function arrive(job, user, said) {
  const { task, steps, tell } = job, now = stepNow(steps), t = today();
  if (!now) return;
  now.ready = Date.now();
  now.started = null;
  if (now.day < t) now.day = t;
  const by = `Ready by ${fmtDate(now.day, { weekday: "short", day: "numeric", month: "short" })}.`;
  if (now.kind === "work" && now.person)
    tell.push({ to: [now.person], kind: "assigned", title: `Your turn: ${now.name}, ${task.title}`, body: `${said}\n${by}`, link: about(job) });
  else if (now.kind === "work")
    tell.push({ to: [task.maker], kind: "task-change", title: `Nobody has "${now.name}" yet: ${task.title}`, body: `${said}\nPick someone, so it can go on.`, link: about(job) });
  else if (now.kind === "check")
    tell.push({ to: now.person ? [now.person] : CHECKERS, kind: "review", title: `Ready to check: ${task.title}`, body: `${said}\nIt is for ${task.client}.`, link: about(job) });
  else
    tell.push({ to: [task.maker], kind: "assigned", title: `Show it to the client: ${task.title}`, body: `${said}\nSend it to ${task.client}, and tell Desk what they say.`, link: about(job) });
}

/* ---------------- What people press ---------------- */

export const startStep = (id, at, user) =>
  change(id, user, async (job, tx) => {
    const now = stepNow(job.steps);
    if (now?.pos !== at || now.kind !== "work" || now.started || !mayFinish(user, job.task, now)) return null;
    now.started = Date.now();
    now.person ??= user.id; // nobody had it: whoever begins, does it
    return save(tx, job, user);
  });

export const tickList = (id, i, user) =>
  change(id, user, async (job, tx) => {
    const now = stepNow(job.steps), list = listOf(job.task.checklist);
    if (!list[i] || !now || !listIsDue(job.steps) || !mayFinish(user, job.task, now)) return null;
    list[i].done = !list[i].done;
    if (now.person) now.started ??= Date.now(); // whoever ticks something has begun
    return save(tx, job, user, { checklist: JSON.stringify(list) });
  });

// "This step is ready": the maker of it, a manager who checked it, or someone who heard the client say yes.
// proof: a link or a few words for whoever comes next.
export const finishStep = (id, at, user, proof = "") =>
  change(id, user, async (job, tx) => {
    const { task, steps, log, tell } = job, now = stepNow(steps);
    if (now?.pos !== at) return null;
    if (!mayFinish(user, task, now)) return { no: true };
    if (listIsDue(steps) && !listOf(task.checklist).every((c) => c.done)) return { list: true };
    now.done = Date.now();
    now.by = user.id;
    if (now.kind === "work" && !now.person) Object.assign(now, { person: user.id, who: user.name });
    now.proof = proof || now.proof;
    const next = stepNow(steps), last = steps.filter((s) => s.kind === "work" && s.done && s.person).at(-1);
    const more = { note: "" };
    if (now.kind === "work" && now.proof) more.proof = now.proof;
    if (now.kind === "check") {
      log.push("checked it: good");
      if (last) tell.push({ to: [last.person], kind: "approved", title: `Approved: ${task.title}`, body: `${user.name} checked your work and it is good. Well done.`, link: about(job) });
    } else if (now.kind === "client") log.push("heard the client say yes");
    else log.push(`finished "${now.name}"${now.person !== user.id ? ` for ${now.who}` : ""}`);
    if (next) {
      arrive(job, user, now.kind === "check" ? `${user.name} checked it and it is good.` : now.kind === "client" ? "The client said yes." : `${now.who} finished "${now.name}".${now.proof ? `\n${now.proof}` : ""}`);
    } else if (can({ role: task.maker_role, access: task.maker_access }, "ask") && !can({ role: task.maker_role, access: task.maker_access }, "tasks") && last?.person !== task.created_by) {
      // Someone who asked for it but does not see all tasks, like Sales, would not know it is ready.
      tell.push({ to: [task.created_by], kind: "approved", title: `Ready: ${task.title}`, body: `The work you asked for is done. It was for ${task.client}.`, link: about(job) });
    }
    return { ...(await save(tx, job, user, more)), finished: now, next };
  });

// Not good yet, says a manager, or the client wants a change. to: the place of the step that has to do it again.
export const returnJob = (id, at, user, { to, note }) =>
  change(id, user, async (job, tx) => {
    const { task, steps, log, tell } = job, now = stepNow(steps);
    if (now?.pos !== at || now.kind === "work") return null;
    if (!mayFinish(user, task, now)) return { no: true };
    const before = steps.filter((s) => s.kind === "work" && s.done), again = before.find((s) => s.pos === to) ?? before.at(-1);
    if (!again) return null;
    const client = now.kind === "client";
    Object.assign(again, { done: null, by: null });
    // Everything after it that looks at the work has to look again. What others made stays made.
    for (const s of steps.slice(steps.indexOf(again) + 1)) if (s.kind !== "work") Object.assign(s, { done: null, by: null, started: null, ready: null });
    const t = today();
    for (const s of steps) if (!s.done && s.day < t) s.day = t;
    again.day = t;
    const list = listOf(task.checklist).map((c) => ({ ...c, done: false }));
    log.push(client ? `wrote down what the client wants to change: ${note}` : `sent it back to "${again.name}": ${note}`);
    const mail = { kind: "sentback", title: `${client ? "The client wants a change" : "Sent back"}: ${task.title}`, body: `${note}\nYour part: ${again.name}.`, link: about(job) };
    tell.push({ to: [again.person ?? task.maker], ...mail });
    again.ready = Date.now();
    again.started = null;
    return save(tx, job, user, { note, round: task.round + (client ? 1 : 0), checklist: JSON.stringify(list) });
  });

// "Oops, not ready yet": the last step opens again, as long as the next person has not begun.
export const takeBack = (id, user) =>
  change(id, user, async (job, tx) => {
    const { task, steps, log, tell } = job, now = stepNow(steps), last = now ? steps[steps.indexOf(now) - 1] : steps.at(-1);
    if (!last?.done || now?.started || !(last.by === user.id || can(user, "tasks"))) return null;
    if (now?.person) tell.push({ to: [now.person], kind: "task-change", title: `Not yet: ${task.title}`, body: `${user.name} is not finished with "${last.name}". You get a message when it is your turn.`, link: about(job) });
    if (now) now.ready = null;
    Object.assign(last, { done: null, by: null });
    log.push(`opened "${last.name}" again`);
    return save(tx, job, user);
  });

export const tickNeed = (id, i, user) =>
  change(id, user, async (job, tx) => {
    const needs = needsOf(job.task);
    if (!needs[i]) return null;
    needs[i].got = !needs[i].got;
    job.log.push(needs[i].got ? `got it from the client: ${needs[i].t}` : `still needs from the client: ${needs[i].t}`);
    return save(tx, job, user, { needs: JSON.stringify(needs) });
  });

// Other people, days or steps for what is still to do. What is ready stays as it was.
// input: the list as it should be, or a function that makes it from the steps that are left.
export const changeSteps = (id, user, input) =>
  change(id, user, async (job, tx) => {
    if (typeof input === "function") input = input(job.steps.filter((s) => !s.done));
    const { task, steps, log, tell } = job;
    if (!mayPlan(user, view(job))) return { no: true };
    const ready = steps.filter((s) => s.done), old = steps.filter((s) => !s.done);
    // After something that is ready, a check may come first. readSteps only wants work first in a new job.
    const wanted = readSteps(ready.length ? [{ name: "x", kind: "work" }, ...(Array.isArray(input) ? input : [])] : input)?.slice(ready.length ? 1 : 0);
    if (!wanted?.length || !old.length) return { wrong: true };
    const people = new Map((await tx.all("SELECT id, name FROM users WHERE active = 1")).map((p) => [p.id, p.name]));
    if (wanted.some((s) => s.person && !people.has(s.person))) return { wrong: true };
    const before = stepNow(steps), was = before.person, t = today(), from = Math.max(-1, ...ready.map((s) => s.pos)) + 1, adds = [], used = new Set();
    const list = wanted.map((w, i) => {
      const free = (o) => !used.has(o);
      const s = old.find((o) => free(o) && w.id && o.id === w.id) ?? old.find((o) => free(o) && !w.id && o.name === w.name && o.kind === w.kind) ?? { id: 0, ready: null, started: null, done: null, by: null, proof: "" };
      const kind = s.id ? s.kind : w.kind;
      if (s.id && s.person !== (w.person || null)) s.started = null;
      Object.assign(s, { pos: from + i, name: w.name, kind, person: w.person || null, who: people.get(w.person) ?? null, day: w.day && w.day >= t ? w.day : s.day && s.day >= t ? s.day : t, minutes: kind === "client" ? 0 : w.minutes });
      used.add(s);
      if (!s.id) adds.push(s);
      return s;
    });
    const gone = old.filter((o) => !list.includes(o));
    for (const s of adds)
      s.id = (await tx.run(INSERT, task.id, s.pos, s.name, s.kind, s.person, s.day, s.minutes, null, null, null, null, "")).id;
    if (gone.length) await tx.run(`DELETE FROM task_steps WHERE id IN (${gone.map((s) => s.id).join(",")})`);
    job.steps = [...ready, ...list];
    const now = stepNow(job.steps);
    log.push("changed the steps");
    // The step it is at now is with someone else, or it is another step: that person hears it.
    if (now !== before || now.person !== was) {
      if (was && was !== now.person) tell.push({ to: [was], kind: "task-change", title: `No longer yours: ${task.title}`, body: `${user.name} gave "${before.name}" to someone else.`, link: "/my-day" });
      const day = now.day;
      arrive(job, user, `${user.name} gave you this for ${task.client}.`);
      now.day = day;
    }
    const last = list.filter((s) => s.kind !== "client").at(-1);
    return save(tx, job, user, last && last.day > task.due ? { due: last.day } : {});
  });

// Someone for the step it is at now.
export const giveStep = (id, at, user, person) =>
  changeSteps(id, user, (open) => (open[0]?.pos === at ? open.map((s, i) => ({ ...s, person: i ? s.person : person })) : []));

// To another column of the board, by a manager. On the way there, every step is marked as ready; on the way back, the
// steps from there on open again. For when the work went faster than the clicks.
export const moveJob = (id, column, user) =>
  change(id, user, async (job, tx) => {
    const { task, steps, log } = job, now = stepNow(steps);
    if (!can(user, "tasks")) return { no: true };
    const from = now ? steps.indexOf(now) : steps.length, first = (kind) => steps.findIndex((s) => s.kind === kind);
    const looks = steps.findIndex((s) => s.kind !== "work"), made = looks < 0 ? steps.length - 1 : looks - 1;
    const to = { start: 0, make: columnOf(view(job)) === "start" ? 0 : Math.min(made, Math.max(0, from)), check: first("check"), client: first("client"), done: steps.length }[column];
    if (!Object.hasOwn(COLUMNS, column) || to < 0) return { none: true };
    if (column === columnOf(view(job))) return null;
    if (column === "make" && !steps[to].person) return { nobody: true };
    const t = Date.now();
    steps.forEach((s, i) => {
      if (i < to && !s.done) Object.assign(s, { done: t, by: user.id });
      if (i >= to) Object.assign(s, { done: null, by: null, started: null });
    });
    log.push(`moved it to "${COLUMNS[column]}"`);
    arrive(job, user, `${user.name} moved this to you.`);
    if (column === "make" && to === 0 && steps[0].person) steps[0].started = t; // otherwise it would be "To start" again
    return save(tx, job, user, { note: "" });
  });

// The name, the details, the due date and the priority. A new due date gives every step that is left a new day.
export const changeJob = (id, user, { title, details, due, priority }) =>
  change(id, user, async (job, tx) => {
    const { task, steps } = job;
    if (!mayChange(user, view(job))) return { no: true };
    const before = { ...task };
    if (due !== task.due) {
      const open = steps.filter((s) => !s.done), days = planDays(open.length, due, today());
      open.forEach((s, i) => (s.day = days[i]));
      job.log.push(`moved it to ${fmtDate(due)}`);
    }
    const saved = await save(tx, job, user, { title, details, due, priority });
    return { ...saved, before };
  });

// The same task as it looks in a list, for the rules that want that.
const view = ({ task, steps }) => ({ ...task, steps: JSON.stringify(steps.map((s) => ({ ...s, active: s.person ? 1 : 0 }))) });

/* ---------------- How full someone is ---------------- */

// Minutes per day for each person: { "5": { "2026-12-28": 240 } }. What should have been ready before today counts today.
export const LOAD = `SELECT z.person_id AS person, CASE WHEN z.day < ?1 THEN ?1 ELSE z.day END AS on_day, SUM(z.minutes) AS minutes
  FROM task_steps z JOIN tasks t ON t.id = z.task_id
  WHERE z.done_at IS NULL AND z.person_id IS NOT NULL AND z.minutes > 0 AND t.status != 'done' GROUP BY 1, 2`;
