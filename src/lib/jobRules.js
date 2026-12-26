// How a job moves through its steps: Script, Shoot, Edit, Check, Client says yes, Post it.
// The rules only, without a database, so pages in the browser and the tests use the same ones. Saving is in jobs.js.
//
// A job has one step at a time. When it is ready, the next person gets a message. tasks.status and tasks.assignee_id
// always say the same as the step it is at (see placeOf), so My Day, the dashboard and the reminders need not know steps.
import { can } from "./roles.js";
import { addDays, isDate, weekday } from "./time.js";

export const MOST_STEPS = 12;
export const MOST_NEEDS = 10;
export const FULL_DAY = 480; // minutes of work in a day; more than this is "full"

// work: someone in the team does it. check: a manager looks at it. client: the client has to say yes.
export const STEP_KINDS = ["work", "check", "client"];
export const COLUMNS = { start: "To start", make: "Being made", check: "To check", client: "With the client", done: "Done" };

/* ---------------- Ready plans ---------------- */

const work = (name, role, hours) => ({ name, kind: "work", role, minutes: hours * 60 });
const CHECK = { name: "Check", kind: "check", role: "", minutes: 0 };
const YES = { name: "Client says yes", kind: "client", role: "", minutes: 0 };
export const SMALL = { steps: [work("Do it", "", 1), CHECK], needs: [] };

// Every service starts with one of these, by its name, until the owner changes it on the Services page.
// The order matters: "Video Production & Reels" is not a design job, "Google Ads" is not a website.
const PLANS = [
  [/video|reel/i, { steps: [work("Script", "social", 1), work("Shoot", "editor", 3), work("Edit", "editor", 4), work("Cover picture", "designer", 1), CHECK, YES, work("Post it", "social", 0.5)], needs: ["Offer text", "Music choice", "Place and time to shoot"] }],
  [/\bads?\b|seo|campaign/i, { steps: [work("Plan and budget", "social", 1), work("Picture or video", "designer", 2), CHECK, YES, work("Switch on", "social", 0.5)], needs: ["Budget", "Start and end date"] }],
  [/\bpr\b|comment|reply|repl/i, SMALL],
  [/web|site|\bapps?\b|software/i, { steps: [work("Text", "social", 1), work("Design", "designer", 3), work("Build", "developer", 4), CHECK, YES, work("Put live", "developer", 0.5)], needs: ["Text for the page", "Photos"] }],
  [/identity|logo/i, { steps: [work("Ideas", "designer", 3), work("Design", "designer", 4), CHECK, YES, work("Send the files", "designer", 0.5)], needs: ["What the business does", "Examples they like"] }],
  [/social|content|post/i, { steps: [work("Words", "social", 0.5), work("Design", "designer", 2), CHECK, YES, work("Post it", "social", 0.5)], needs: ["Offer text", "Photo or logo"] }],
  [/design|graphic/i, { steps: [work("Design", "designer", 2), CHECK, YES, work("Send the files", "designer", 0.5)], needs: ["Text to put on it", "Photo or logo", "Size"] }],
];
export const readyPlan = (name) => PLANS.find(([words]) => words.test(name))?.[1] ?? SMALL;

const line = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const minutes = (v) => (Number.isFinite(Number(v)) ? Math.min(2400, Math.max(0, Math.round(Number(v)))) : 0);

// Steps as they come out of a form. Null when they cannot work: a job starts with something that somebody does,
// because a check without anything before it has nobody to send it back to.
export function readSteps(list) {
  if (!Array.isArray(list) || !list.length || list.length > MOST_STEPS) return null;
  const steps = list.map((s) => ({
    id: Number.isInteger(s?.id) && s.id > 0 ? s.id : 0,
    name: line(s?.name, 60), kind: STEP_KINDS.includes(s?.kind) ? s.kind : "work", role: line(s?.role, 20),
    person: Number.isInteger(s?.person) && s.person > 0 && s.kind !== "client" ? s.person : 0,
    day: isDate(String(s?.day ?? "")) ? s.day : "", minutes: s?.kind === "client" ? 0 : minutes(s?.minutes),
  }));
  return steps[0].kind === "work" && steps.every((s) => s.name) ? steps : null;
}
export const readNeeds = (list) =>
  (Array.isArray(list) ? list : []).map((n) => (typeof n === "string" ? { t: line(n, 80), got: false } : { t: line(n?.t, 80), got: n?.got === true })).filter((n) => n.t).slice(0, MOST_NEEDS);

// The plan of a service: what the owner wrote, or the ready one.
export function planOf(service) {
  try {
    const own = JSON.parse(service.plan || "null"), steps = readSteps(own?.steps);
    if (steps) return { steps: steps.map(({ name, kind, role, minutes }) => ({ name, kind, role, minutes })), needs: readNeeds(own.needs).map((n) => n.t) };
  } catch {}
  return readyPlan(service.name);
}

/* ---------------- Days ---------------- */

const off = (d) => weekday(d) === 0; // Sunday

// The working days from one day to another, both included. When there is none (only a Sunday), the last day itself.
function workDays(from, to) {
  const days = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (!off(d)) days.push(d);
  return days.length ? days : [to < from ? from : to];
}

// Which day each step is for: the last one on the due date, and each one before it a working day earlier.
// Never before today. With fewer days than steps, they share the days that are left.
export function planDays(count, due, today) {
  const days = workDays(today, due);
  return Array.from({ length: count }, (_, i) =>
    days.length >= count ? days[days.length - count + i] : days[Math.floor((i * days.length) / count)]);
}
// The same, but where someone chose a day for a step themselves, that day counts, and what comes after it is never earlier.
export function placeDays(steps, due, today) {
  const days = planDays(steps.length, due, today);
  let least = today;
  return steps.map((s, i) => {
    const day = s.day && s.day >= today ? s.day : days[i];
    return (least = day > least ? day : least);
  });
}
// The first day a job with this many steps can be ready without two steps on one day.
export function firstDue(count, today) {
  let d = today;
  for (let n = off(today) ? 0 : 1; n < count; ) if (!off((d = addDays(d, 1)))) n++;
  return d;
}

/* ---------------- Where a job is ---------------- */

const parse = (json) => {
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
export const needsOf = (task) => readNeeds(parse(task.needs));

// The steps of a task from TASK_SELECT, in order. Tasks from before there were steps, and the ones that repeat or come
// from the AI helper, have none yet: they show as "Do it" and "Check", which is what always happened to them.
// Somebody who left Desk does not do anything any more, so a step they still had is nobody's.
export function stepsOf(task) {
  const steps = parse(task.steps).sort((a, b) => a.pos - b.pos);
  if (steps.length) return steps.map((s) => (s.active || s.done ? s : { ...s, person: null, who: null }));
  const over = ["review", "done"].includes(task.status);
  return [
    { id: 0, pos: 0, name: "Do it", kind: "work", person: task.assignee_id, who: task.assignee, day: task.due, minutes: 0, started: task.status === "todo" ? null : 1, done: over ? 1 : null, proof: task.proof ?? "" },
    { id: 0, pos: 1, name: "Check", kind: "check", person: null, who: null, day: task.due, minutes: 0, started: null, done: task.status === "done" ? 1 : null, proof: "" },
  ];
}
export const stepNow = (steps) => steps.find((s) => !s.done) ?? null;

// The words for "who has it now".
export function atNow(task) {
  const now = stepNow(stepsOf(task));
  if (!now) return "Done";
  if (now.kind === "client") return "With the client";
  if (now.kind === "check") return now.who ? `${now.name}, ${now.who}` : now.name;
  return `${now.name}, ${now.who ?? "nobody yet"}`;
}

export function columnOf(task) {
  const steps = stepsOf(task), now = stepNow(steps);
  if (!now) return "done";
  if (now.kind !== "work") return now.kind;
  return now.started || steps.some((s) => s.done) ? "make" : "start";
}

// What the task itself has to say while it is at this step. "Nobody yet" is with whoever gave out the job, until
// they pick someone. While it is checked or with the client, it keeps the name of whoever made it.
export function placeOf(steps, task, maker) {
  const now = stepNow(steps);
  const made = steps.filter((s) => s.kind === "work" && s.done && s.person).at(-1)?.person ?? task.assignee_id;
  if (!now) return { step_id: null, status: "done", assignee_id: made };
  if (now.kind === "work") return { step_id: now.id, status: now.started ? "doing" : "todo", assignee_id: now.person || maker };
  return { step_id: now.id, status: now.kind === "check" ? "review" : "client", assignee_id: made };
}

// The checklist of the service belongs to the last thing somebody makes before it is checked.
export function listIsDue(steps) {
  const now = stepNow(steps), next = steps[steps.indexOf(now) + 1];
  return now?.kind === "work" && next?.kind === "check";
}

/* ---------------- Who may do what ---------------- */

export const isMaker = (u, task) => can(u, "ask") && task.created_by === u.id;
export function mayFinish(u, task, now) {
  if (!now) return false;
  if (can(u, "tasks")) return true;
  if (now.kind === "work") return task.assignee_id === u.id;
  return now.kind === "client" && isMaker(u, task);
}
// People with "All tasks" may change every job. Someone who only asked for it, until the work has begun.
export const mayChange = (u, task) => can(u, "tasks") || (isMaker(u, task) && columnOf(task) === "start");
// A step that nobody has is with the maker, so the maker may always give that one to someone.
export function mayPlan(u, task) {
  const now = stepNow(stepsOf(task));
  return mayChange(u, task) || (isMaker(u, task) && now?.kind === "work" && !now.person);
}

/* ---------------- How full someone is ---------------- */

// rows: from LOAD in jobs.js. Gives minutes per day for each person: { 5: { "2026-12-28": 240 } }.
export function loadOf(rows) {
  const out = {};
  for (const r of rows) (out[r.person] ??= {})[r.on_day] = r.minutes;
  return out;
}
export const isFull = (minutes) => minutes > FULL_DAY;
// The first working day from this one on that still has room for so many minutes. "" when the next weeks are full.
export function nextFree(load, day, extra) {
  for (let d = day, n = 0; n < 21; d = addDays(d, 1), n++) if (!off(d) && !isFull((load?.[d] ?? 0) + extra)) return d;
  return "";
}

/* ---------------- The Today page ---------------- */

export const SLOW = 2; // days a client may think about it before Desk says so
const dayOf = (at) => new Date(at + 5.5 * 3600e3).toISOString().slice(0, 10); // the day in India
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

// Puts one open job in the right part of Today: { part, why }. why is what the person reads next to it.
// away: ids of the people who are on leave today.
export function todayPart(task, user, today, away = new Set()) {
  const steps = stepsOf(task), now = stepNow(steps), all = can(user, "tasks");
  const late = (day) => daysBetween(day, today);
  const days = (n) => `${n} ${n === 1 ? "day" : "days"}`;
  if (!now) return { part: "done", why: "" };
  if (now.kind === "client") {
    const n = task.step_since ? daysBetween(dayOf(task.step_since), today) : 0;
    return { part: "client", why: n >= SLOW ? `No answer for ${days(n)}` : n === 1 ? "Since yesterday" : "Since today", slow: n >= SLOW };
  }
  if (now.kind === "check") {
    if (all && (!now.person || now.person === user.id)) return { part: "you", why: "" };
    return late(now.day) > 0 ? { part: "stuck", why: `${now.name} is ${days(late(now.day))} late` } : { part: "fine", why: "" };
  }
  if (!now.person) return { part: "you", why: `Nobody has "${now.name}" yet`, nobody: true };
  const open = needsOf(task).filter((n) => !n.got).map((n) => n.t);
  if (late(now.day) > 0) return { part: "stuck", why: `${now.who} is ${days(late(now.day))} late with "${now.name}"`, needs: open };
  if (late(now.day) === 0 && away.has(now.person)) return { part: "stuck", why: `${now.who} is on leave today`, needs: open };
  if (late(now.day) === 0 && open.length) return { part: "stuck", why: "Something from the client is missing", needs: open };
  return { part: "fine", why: "" };
}

/* ---------------- Words ---------------- */

export const hours = (m) => (!m ? "" : m < 60 ? `${m} min` : `${Math.round((m / 60) * 10) / 10} h`);
const list = (words) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);
const small = (t) => (/^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t);

// Ready to send on WhatsApp. The person reads it there first and presses send themselves.
export const askNeeds = (title, needs) => `Hi, to start on "${title}" we still need: ${list(needs.map(small))}. Can you send it?`;
export const askYes = (title, link) => `Hi, "${title}" is ready.${link ? ` Please have a look: ${link}` : " Please have a look."}\nIs it okay like this, or do you want a change?`;
export const linkIn = (text) => String(text ?? "").match(/https?:\/\/[^\s<>"]+/i)?.[0] ?? "";
