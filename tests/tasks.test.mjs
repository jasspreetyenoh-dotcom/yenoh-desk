// Who may open a task, who Desk suggests for it, and the small helpers of the client and task pages.
import test from "node:test";
import assert from "node:assert/strict";
import { PRIORITIES, canOpenTask, readPriority, suggestPerson } from "../src/lib/taskRules.js";
import { phoneIn } from "../src/lib/phone.js";
import { isDate, isMonth, monthWeeks } from "../src/lib/time.js";

test("a task opens for whoever does it, whoever asked for it, and people with All tasks", () => {
  const task = { assignee_id: 5, created_by: 7 };
  const u = (id, role, access = "") => ({ id, role, access });
  assert.equal(canOpenTask(u(1, "owner"), task), true);
  assert.equal(canOpenTask(u(1, "lead"), task), true);
  assert.equal(canOpenTask(u(5, "member"), task), true);
  assert.equal(canOpenTask(u(7, "sales"), task), true);
  assert.equal(canOpenTask(u(8, "sales"), task), false);
  assert.equal(canOpenTask(u(9, "editor"), task), false);
  // Asked for it once, but may not ask for work any more.
  assert.equal(canOpenTask(u(7, "member"), task), false);
  assert.equal(canOpenTask(u(1, "lead", '{"tasks":false}'), task), false);
});

test("priority is one of three, and anything strange is Normal", () => {
  assert.deepEqual(PRIORITIES, ["Normal", "High", "Urgent"]);
  assert.deepEqual(["0", "1", "2", 2, "3", "-1", "", null, undefined, "1.5", "x"].map(readPriority), [0, 1, 2, 2, 0, 0, 0, 0, 0, 0, 0]);
});

const person = (id, name, more) => ({ id, name, job_title: "", role: "member", open: 0, away: 0, did: {}, clients: [], ...more });
const VIDEO = { id: 3, name: "Video Production & Reels" }, ADS = { id: 5, name: "Meta Ads" }, ODD = { id: 90, name: "Printing" };

test("the person with the right role or job and the fewest open tasks is suggested", () => {
  const people = [
    person(1, "Asha", { role: "editor", open: 4 }), person(2, "Bir", { role: "editor", open: 1 }),
    person(3, "Chan", { role: "designer" }), person(4, "Dee", { job_title: "Video Editor", open: 2 }),
  ];
  assert.equal(suggestPerson(people, VIDEO, 1).person.id, 2);
  assert.equal(suggestPerson(people, VIDEO, 1).why, "Video editor, fewest open tasks (1)");
  // The job counts as much as the role.
  assert.equal(suggestPerson(people.filter((p) => p.id !== 2), VIDEO, 1).person.id, 4);
  // An intern who is free does not come before the person whose work it is.
  const intern = person(5, "Eli", { job_title: "Video Intern" });
  assert.equal(suggestPerson([...people, intern], VIDEO, 1).person.id, 2);
  assert.equal(suggestPerson([intern, people[2]], VIDEO, 1).person.id, 5);
  // On leave today: only when there is nobody else.
  const away = people.map((p) => (p.id === 2 ? { ...p, away: 1 } : p));
  assert.equal(suggestPerson(away, VIDEO, 1).person.id, 4);
  assert.match(suggestPerson([away[1]], VIDEO, 1).why, /on leave today/);
});

test("equally busy: whoever knows the client, and it says so", () => {
  const people = [person(1, "Asha", { role: "social", open: 1 }), person(2, "Bir", { role: "social", open: 1, clients: [7] })];
  const best = suggestPerson(people, ADS, 7);
  assert.equal(best.person.id, 2);
  assert.equal(best.why, "Social media & ads, 1 open task, knows this client");
  assert.equal(suggestPerson(people, ADS, 8).person.id, 1);
});

test("no role fits: whoever did it before, and otherwise Desk says nothing", () => {
  const people = [person(1, "Asha"), person(2, "Bir", { did: { 90: 3 }, open: 2 })];
  assert.equal(suggestPerson(people, ODD, 1).person.id, 2);
  assert.match(suggestPerson(people, ODD, 1).why, /^Has done this before/);
  assert.equal(suggestPerson(people, VIDEO, 1), null);
  assert.equal(suggestPerson(people, null, 1), null);
  assert.equal(suggestPerson([], VIDEO, 1), null);
});

test("the phone number is found in what someone typed as contact", () => {
  for (const [text, digits] of [
    ["Raj, 98765 43210", "919876543210"], ["Raj 098765-43210, raj@example.test", "919876543210"], ["+91 98765 43210 / 99999 88888", "919876543210"],
    ["+44 20 7946 0958, Tom", "442079460958"], ["Raj, since 2024", ""], ["raj12@example.test", ""], ["12-05-2024", ""], ["", ""], [null, ""],
  ]) assert.equal(phoneIn(text), digits, String(text));
});

test("a calendar page starts on Monday and holds the whole month", () => {
  for (let y = 2026; y < 2030; y++) for (let m = 1; m <= 12; m++) {
    const month = `${y}-${String(m).padStart(2, "0")}`, days = monthWeeks(month).flat();
    assert.equal(new Date(days[0] + "T00:00:00Z").getUTCDay(), 1, month);
    assert.equal(days.length % 7, 0);
    assert.equal(days.filter((d) => d.startsWith(month)).length, new Date(Date.UTC(y, m, 0)).getUTCDate(), month);
    assert.ok(days.slice(0, 7).some((d) => d.startsWith(month)) && days.slice(-7).some((d) => d.startsWith(month)), `${month} has an empty week`);
  }
  assert.deepEqual(["2026-12", "2026-00", "2026-13", "2026-1", "x", ""].map(isMonth), [true, false, false, false, false, false]);
  assert.deepEqual(["2026-12-31", "2028-02-29", "2026-02-29", "2026-02-31", "2026-13-01", "2026-1-1", ""].map(isDate), [true, true, false, false, false, false, false]);
});
