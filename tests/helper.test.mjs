// The AI helper: what goes to Claude, and what is believed of what comes back.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  FINDS, MODEL, MOST_OUT, REPLY, conversation, costOf, examplesFor, fromRupees, hider, instructions, mostItCosts, readReply, rupees,
} from "../src/lib/helperRules.js";
import { ROLES, can } from "../src/lib/roles.js";

const u = (role, id = 1) => ({ id, name: "Simran Gill", role, access: "" });
const lists = {
  clients: [{ id: 5, name: "Sharma Sweets" }, { id: 6, name: "Iron Gym" }], people: [{ id: 1, name: "Simran Gill" }, { id: 2, name: "Aman Verma" }],
  services: [{ id: 3, name: "Graphic Design" }, { id: 4, name: "Video Production & Reels" }],
};
const task = { title: "Edit the reel", details: "", client: 5, service: 4, person: 2, due: "2026-12-28", priority: 2 };
const answer = (x) => JSON.stringify({ say: "Here it is.", client: null, tasks: [], find: null, ...x });

test("phone numbers and emails never leave Desk, and come back into the draft", () => {
  for (const [typed, kind] of [
    ["98765 43210", "PHONE"], ["9876543210", "PHONE"], ["+91 98765-43210", "PHONE"], ["098765 43210", "PHONE"], ["(0161) 234 5678 90", "PHONE"], ["raj.sharma+x@client.co.in", "EMAIL"],
  ]) {
    const { hide, back } = hider(), sent = hide(`Add Royal Cafe, Raj ${typed}, 5 posts`);
    assert.ok(!/\d{4}/.test(sent) && !sent.includes("@"), sent);
    assert.match(sent, new RegExp(`\\[${kind}1\\]`));
    assert.equal(back(sent), `Add Royal Cafe, Raj ${typed}, 5 posts`);
  }
  const { hide } = hider();
  assert.equal(hide("5 posts by 2026-12-31, 30 seconds, 1080 x 1920, 50000 budget"), "5 posts by 2026-12-31, 30 seconds, 1080 x 1920, 50000 budget");
  assert.equal(hide("98765 43210 or 91234 56789, again 98765 43210"), "[PHONE1] or [PHONE2], again [PHONE1]");
});

test("the conversation: only the last messages, all without numbers, and it knows what is already saved", () => {
  const raw = answer({ client: { name: "Royal Cafe", contact: "Raj 98765 43210", email: "", services: [] } });
  const { messages, back } = conversation("make it Monday", [
    { text: "one", raw }, { text: "two", raw }, { text: "", raw }, { text: "Add Royal Cafe, Raj 98765 43210", raw, state: "done" },
  ]);
  assert.deepEqual(messages.map((m) => m.role), ["user", "assistant", "user", "assistant", "user"]);
  assert.ok(!JSON.stringify(messages).includes("98765"));
  assert.match(messages.at(-1).content, /^\(Desk: that draft is saved.*\)\nmake it Monday$/);
  assert.equal(back("[PHONE1]"), "98765 43210");
  for (const bad of [undefined, null, "x", 5, {}, [null, 5, { text: 1 }, { raw: "x" }]]) assert.deepEqual(conversation("hello", bad).messages, [{ role: "user", content: "hello" }]);
  assert.ok(conversation("hello", [{ text: "a", raw: "b", state: "toString" }]).messages.at(-1).content === "hello");
});

test("Claude is told only what this person can use", () => {
  const today = "2026-12-26", owner = instructions(u("owner"), lists, today);
  assert.match(owner, /Saturday 2026-12-26 \(today\)/);
  assert.match(owner, /Friday 2027-01-01/);
  assert.match(owner, /5: Sharma Sweets/);
  assert.match(owner, /add a new client/);
  const sales = instructions(u("sales"), lists, today);
  assert.match(sales, /add a new client/);
  assert.match(sales, /their own and the ones they asked for/);
  const dev = instructions(u("developer"), lists, today);
  assert.ok(!/- add a new client|- give new tasks|- show who has/.test(dev));
  assert.match(dev, /only their own/);
  assert.match(dev, /You cannot: add clients; give tasks to others/);
  const none = instructions(u("designer"), { clients: [], people: [], services: [] }, today);
  for (const l of [...lists.clients, ...lists.people.slice(1)]) assert.ok(!none.includes(l.name.split(" ")[0]), `${l.name} is in the instructions for everyone`);
});

test("an answer becomes a draft", () => {
  const { hide, back } = hider();
  hide("Raj 98765 43210");
  const r = readReply(answer({ client: { name: " Royal  Cafe ", contact: "Raj [PHONE1]", email: "", services: [3, 3, 99, "4"] }, tasks: [{ ...task, client: null }] }), u("owner"), lists, back);
  assert.deepEqual(r.draft.client, { name: "Royal Cafe", contact: "Raj 98765 43210", email: "", services: [3] });
  assert.deepEqual(r.draft.tasks, [{ ...task, client: 0 }]);
  assert.equal(r.find, null);
});

test("numbers that are not in the lists, wrong dates and strange values fall out", () => {
  const [t] = readReply(answer({ tasks: [{ ...task, client: 77, service: "4", person: 99, due: "2026-02-31", priority: 9 }] }), u("owner"), lists).draft.tasks;
  assert.deepEqual(t, { ...task, client: 0, service: 0, person: 0, due: "", priority: 0 });
  assert.equal(readReply(answer({ tasks: [{ ...task, title: "  " }, null, 5] }), u("owner"), lists).draft, null);
  assert.equal(readReply(answer({ tasks: Array(30).fill(task) }), u("owner"), lists).draft.tasks.length, 10);
  for (const bad of ["", "sorry", "null", "5", "[]", "{}", '{"say":5}', '{"say":"cut o']) assert.equal(readReply(bad, u("owner"), lists), null, bad);
  assert.equal(readReply(answer({ find: { what: "tasks", state: "toString" } }), u("owner"), lists).find, null);
  assert.equal(readReply(answer({ find: { what: "salaries", state: "open" } }), u("owner"), lists).find, null);
});

test("whatever Claude answers, nobody gets more than their role", () => {
  const all = answer({ client: { name: "X", contact: "", email: "", services: [] }, tasks: [task], find: { what: "people", state: "open", client: null, person: null, words: "" } });
  for (const role of Object.keys(ROLES)) {
    const r = readReply(all, u(role), lists), who = u(role);
    assert.equal(Boolean(r.draft?.client), can(who, "clients"), role);
    assert.equal(Boolean(r.draft?.tasks.length), can(who, "ask"), role);
    assert.equal(Boolean(r.find), can(who, "ask"), role);
  }
});

test("the form Claude has to fill in follows the rules for fixed answers", () => {
  const check = (s, at) => {
    if (s.type === "object") {
      assert.equal(s.additionalProperties, false, at);
      assert.deepEqual(s.required, Object.keys(s.properties), at);
      for (const [k, v] of Object.entries(s.properties)) check(v, `${at}.${k}`);
    }
    if (s.items) check(s.items, at + "[]");
    for (const x of s.anyOf ?? []) check(x, at);
    for (const k of Object.keys(s)) assert.ok(["type", "properties", "required", "additionalProperties", "description", "items", "anyOf", "enum", "format"].includes(k), `${at}: ${k}`);
  };
  check(REPLY, "reply");
  assert.deepEqual(REPLY.properties.find.anyOf[0].properties.state.enum, Object.keys(FINDS));
  assert.equal(MODEL, "claude-haiku-5-5");
});

test("the money: counted in millionths of a dollar, and never too little", () => {
  assert.equal(costOf(3000, 1000), 800); // 3,000 x $0.10 + 1,000 x $0.50 per million
  assert.ok(rupees(costOf(3000, 1000)) < 0.1);
  assert.ok(mostItCosts(8000) > costOf(8000, MOST_OUT));
  assert.ok(rupees(fromRupees(200)) <= 200 && rupees(fromRupees(200)) > 199.9);
});

test("the examples fit the role", () => {
  assert.match(examplesFor(u("owner"))[0], /Add new client/);
  assert.ok(examplesFor(u("designer")).every((e) => !/client|Give|Who/.test(e)) && examplesFor(u("designer")).length === 2);
});

test("the helper has no way to delete, email or touch money", () => {
  const read = (f) => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
  for (const f of ["lib/helper.js", "app/helper-actions.js", "app/api/helper/route.js", "lib/newWork.js"]) {
    assert.ok(!/DELETE FROM|sendOutside|sendEmail|\bpay(ments|_)|papers|invoice/i.test(read(f)), f);
    for (const [, table] of read(f).matchAll(/(?:UPDATE|INSERT INTO) (?!SET )(\w+)/g)) assert.ok(["helper_use", "helper_settings", "clients", "client_services"].includes(table), `${f}: ${table}`);
  }
});
