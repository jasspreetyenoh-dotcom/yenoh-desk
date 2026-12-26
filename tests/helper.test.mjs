// The AI helper: what goes to Google, and what is believed of what comes back.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { FINDS, MODELS, MOST_MONTH, REPLY, conversation, examplesFor, hider, instructions, pageIn, problemOf, readReply, textOf, worstOf } from "../src/lib/helperRules.js";
import { pagesFor } from "../src/lib/menu.js";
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

const team = {
  clients: [
    [1, "Corner Cafe"], [2, "Iron Gym"], [3, "Sharma Sweets"], [4, "Smile Dental Care"], [5, "Little Stars School"], [6, "Sharma & Sons Jewellers"], [7, "Kiran Boutique"], [8, "Punjab Agro"], [9, "MK Tyres"],
  ].map(([id, name]) => ({ id, name })),
  people: [[1, "Simran Gill"], [2, "Aman Verma"], [3, "Kiran Bedi"], [4, "Dilpreet Singh"], [5, "Gurpreet Singh"], [6, "Harpreet Singh"], [7, "Jaspal Singh"], [8, "José Fernandes"]].map(([id, name]) => ({ id, name })),
};
const messagesOf = (c) => c.messages.map((m) => [m.role, m.parts[0].text]);

test("the names Desk knows go out as codes, and the person's own words come back", () => {
  for (const [typed, sent] of [
    ["3 reels for Sharma Sweets, Aman, by friday", "3 reels for [CLIENT3], [PERSON2], by friday"],
    ["sharma sweets ka reel aman ko do", "[CLIENT3] ka reel [PERSON2] ko do"],
    ["give the smile dental banner to kiran bedi", "give the [CLIENT4] banner to [PERSON3]"],
    ["Smile Dental Care website", "[CLIENT4] website"],
    ["little stars school admission poster", "[CLIENT5] admission poster"],
    ["what is Dilpreet's work?", "what is [PERSON4]'s work?"],
    ["ask jose to edit it", "ask [PERSON8] to edit it"],
    ["DILPREET SINGH and AMAN", "[PERSON4] and [PERSON2]"],
    ["mk tyres logo", "[CLIENT9] logo"],
    // half a name that fits several
    ["sharma reel urgent", "[CLIENT3] or [CLIENT6] reel urgent"],
    ["reel to kiran", "reel to [CLIENT7] or [PERSON3]"],
    ["kiran boutique reel", "[CLIENT7] reel"],
    ["sharma jewellers banner", "[CLIENT6] banner"],
    // one mistake
    ["dilpret, sharam sweets reel", "[PERSON4], [CLIENT3] reel"],
    ["punjb agro post", "[CLIENT8] post"],
    // only everyday words: a guess, and the words stay
    ["the new gym banner", "the new gym (maybe [CLIENT2]) banner"],
    ["Add new client Royal Cafe, 5 posts", "Add new client Royal Cafe (maybe [CLIENT1]), 5 posts"],
    ["iron gym banner", "[CLIENT2] banner"], ["gym post and gym reel", "gym (maybe [CLIENT2]) post and gym reel"],
    // nothing to hide
    ["What is late?", "What is late?"], ["who has the least work", "who has the least work"], ["take care of the social media posts today", "take care (maybe [CLIENT4]) of the social media posts today"],
    ["give it to singh", "give it to singh"], ["", ""], ["make 5 sweet reels", "make 5 sweet reels"],
  ]) {
    const { hide, back } = hider(team);
    assert.equal(hide(typed), sent);
    if (!/ or \[/.test(sent)) assert.equal(back(sent), typed);
  }
  const { hide, back } = hider(team);
  hide("reel for sharma sweets");
  assert.equal(back("Is it for [CLIENT3] or [CLIENT6]? [PERSON2] is free (maybe [CLIENT1])."), "Is it for sharma sweets or Sharma & Sons Jewellers? Aman Verma is free.");
  assert.equal(back("[CLIENT99] and [PERSON12]"), "[CLIENT99] and [PERSON12]"); // not theirs: no name
  assert.equal(hide("[CLIENT3] [PHONE1]"), "[CLIENT3] [PHONE1]");
  assert.equal(hider().hide("Sharma Sweets"), "Sharma Sweets");
  assert.equal(hider({ clients: [{ id: 5, name: "Cash $& Carry" }] }).back("For [CLIENT5]"), "For Cash $& Carry");
  const hub = { clients: [{ id: 5, name: "Social Media Hub" }] };
  assert.equal(hider(hub).hide("5 social media posts"), "5 social media (maybe [CLIENT5]) posts");
  assert.equal(hider(hub).hide("social media hub posts"), "[CLIENT5] posts");
});

test("hiding names stays quick with a long message and many clients", () => {
  const many = { clients: Array.from({ length: 800 }, (_, i) => ({ id: i + 1, name: `Client${i} Name${i * 7} Traders` })), people: team.people }, t = Date.now();
  hider(many).hide("some long sentence about dilpreets reel and more ".repeat(30));
  assert.ok(Date.now() - t < 1000, `${Date.now() - t} ms`);
});

test("the conversation: only the last messages, all without names and numbers, and it knows what is already saved", () => {
  const raw = answer({ say: "New client for Kiran Bedi.", client: { name: "Royal Cafe", contact: "Raj 98765 43210", email: "", services: [] }, tasks: [{ ...task, title: "Reel for Sharma Sweets", details: "Ask Aman" }] });
  const c = conversation("make it Monday", [
    { text: "one", raw }, { text: "two", raw }, { text: "", raw }, { text: "Add Royal Cafe, Raj 98765 43210", raw, state: "done" },
  ], team), all = messagesOf(c);
  assert.deepEqual(all.map((m) => m[0]), ["user", "model", "user", "model", "user"]);
  assert.ok(!/98765|Sharma|Aman|Bedi/.test(JSON.stringify(all)), JSON.stringify(all));
  assert.deepEqual(JSON.parse(all[1][1]).tasks[0], { ...task, title: "Reel for [CLIENT3]", details: "Ask [PERSON2]" });
  assert.match(all.at(-1)[1], /^\(Desk: that draft is saved.*\)\nmake it Monday$/);
  assert.equal(c.back("[PHONE1]"), "98765 43210");
  for (const bad of [undefined, null, "x", 5, {}, [null, 5, { text: 1 }, { raw: "x" }]]) assert.deepEqual(messagesOf(conversation("hello", bad)), [["user", "hello"]]);
  assert.equal(messagesOf(conversation("hello", [{ text: "a", raw: "b", state: "toString" }], team)).at(-1)[1], "hello");
});

test("Gemini is told what this person can do, and no names", () => {
  const today = "2026-12-26", owner = instructions(u("owner"), lists, today);
  assert.match(owner, /Saturday 2026-12-26 \(today\)/);
  assert.match(owner, /Friday 2027-01-01/);
  assert.match(owner, /3: Graphic Design/);
  assert.match(owner, /add a new client/);
  assert.match(owner, /typing .* is \[PERSON1\]/);
  const sales = instructions(u("sales"), lists, today);
  assert.match(sales, /add a new client/);
  assert.match(sales, /their own and the ones they asked for/);
  const dev = instructions(u("developer"), lists, today);
  assert.ok(!/- add a new client|- give new tasks|- show who has/.test(dev));
  assert.match(dev, /only their own/);
  assert.match(dev, /You cannot: add clients; give tasks to others/);
  for (const role of Object.keys(ROLES)) assert.ok(!/Sharma|Iron|Simran|Gill|Aman/.test(instructions(u(role), lists, today)), role);
});

test("an answer becomes a draft", () => {
  const { hide, back } = hider();
  hide("Raj 98765 43210");
  const r = readReply(answer({ client: { name: " Royal  Cafe ", contact: "Raj [PHONE1]", email: "", services: [3, 3, 99, "4"] }, tasks: [{ ...task, client: null }] }), u("owner"), lists, back);
  assert.deepEqual(r.draft.client, { name: "Royal Cafe", contact: "Raj 98765 43210", email: "", services: [3] });
  assert.deepEqual(r.draft.tasks, [{ ...task, client: 0 }]);
  assert.equal(r.find, null);
  const h = hider(team);
  h.hide("new client sharma chemists, reel for kiran bedi");
  const n = readReply(answer({ say: "[CLIENT3] is new.", client: { name: "[CLIENT3] Chemists", contact: "", email: "", services: [] } }), u("owner"), lists, h.back);
  assert.equal(n.draft.client.name, "Sharma Sweets Chemists"); // "sharma" fits two clients here, so the full name; it can be changed in the box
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

test("whatever Gemini answers, nobody gets more than their role", () => {
  const all = answer({ client: { name: "X", contact: "", email: "", services: [] }, tasks: [task], find: { what: "people", state: "open", client: null, person: null, words: "" } });
  for (const role of Object.keys(ROLES)) {
    const r = readReply(all, u(role), lists), who = u(role);
    assert.equal(Boolean(r.draft?.client), can(who, "clients"), role);
    assert.equal(Boolean(r.draft?.tasks.length), can(who, "ask"), role);
    assert.equal(Boolean(r.find), can(who, "ask"), role);
  }
});

test("the form Gemini has to fill in follows the rules for fixed answers", () => {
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
  assert.equal(MODELS.length, 3);
  assert.equal(MODELS[0], "gemini-3.5-flash-lite"); // the one with the most free questions a day
});

test("only the words of a finished answer count", () => {
  const body = (finishReason, ...parts) => ({ candidates: [{ finishReason, content: { role: "model", parts } }] });
  assert.equal(textOf(body("STOP", { text: "thinking", thought: true }, { text: '{"a"' }, { text: ":1}", thoughtSignature: "x" })), '{"a":1}');
  for (const cut of ["MAX_TOKENS", "SAFETY", "RECITATION", undefined]) assert.equal(textOf(body(cut, { text: "{}" })), "");
  for (const bad of [null, {}, { candidates: [] }, { promptFeedback: { blockReason: "SAFETY" } }, { candidates: [{ finishReason: "STOP" }] }, { candidates: [{ finishReason: "STOP", content: { parts: [null, { inlineData: {} }] } }] }]) assert.equal(textOf(bad), "");
});

test("what Google refuses becomes a message people understand", () => {
  const e = (message, status, details = []) => ({ error: { message, status, details } });
  for (const [status, body, kind] of [
    [400, e("API key not valid. Please pass a valid API key.", "INVALID_ARGUMENT", [{ reason: "API_KEY_INVALID" }]), "key"], // as Google answered on 26 December 2026
    [400, e("API key expired. Please renew the API key.", "INVALID_ARGUMENT"), "key"], [401, e("x", "UNAUTHENTICATED"), "key"], [403, e("Permission denied on the service.", "PERMISSION_DENIED"), "key"],
    [403, e("x", "PERMISSION_DENIED", [{ reason: "FREE_TIER_VERIFICATION_REQUIRED" }]), "check"], [402, e("x", "x"), "paid"],
    [429, e("Quota exceeded", "RESOURCE_EXHAUSTED", [{ violations: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier" }] }]), "day"],
    [429, e("Quota exceeded", "RESOURCE_EXHAUSTED", [{ violations: [{ quotaId: "GenerateRequestsPerMinutePerProjectPerModel-FreeTier" }] }]), "busy"], [429, null, "busy"],
    [503, e("The model is overloaded.", "UNAVAILABLE"), "busy"], [500, {}, "busy"], [400, e("bad", "INVALID_ARGUMENT"), "off"], [404, e("no such model", "NOT_FOUND"), "off"],
  ]) assert.equal(problemOf(status, body), kind, `${status} ${JSON.stringify(body)}`);
  assert.ok(MOST_MONTH > 0);
  const worst = (...l) => worstOf(l.map((problem) => ({ problem })));
  assert.equal(worst("day", "busy", "off"), "busy"); // one of them may work again in a minute
  assert.equal(worst("day", "off", "day"), "day");
  assert.equal(worst("busy", "key"), "key");
  assert.equal(worst("busy", "unclear", "busy"), "unclear");
  assert.equal(worst("off", "off"), "off");
});

test("open inbox: Desk opens a page by itself, and only one the person has", () => {
  const owner = { role: "owner", access: "" }, designer = { role: "designer", access: "" }, sales = { role: "sales", access: "" };
  const to = (u, words) => pageIn(words, pagesFor(u))?.[0] ?? null;
  for (const [words, href] of [
    ["open inbox", "/inbox"], ["Open Inbox.", "/inbox"], ["please open the inbox page", "/inbox"], ["go to inbox", "/inbox"], ["goto leads", "/leads"], ["take me to my inbox", "/inbox"], ["show me the inbox", "/inbox"], ["inbox kholo", "/inbox"], ["inbox open karo", "/inbox"],
    ["open tasks", "/tasks"], ["open task", "/tasks"], ["open clients", "/clients"], ["open all clients", "/clients"], ["open invoices", "/papers"], ["open proposals and invoices", "/papers"], ["open team", "/team"], ["open people", "/team"], ["open pay", "/pay"], ["open my day", "/my-day"],
    ["open home", "/"], ["open dashboard", "/dashboard"], ["open notifications", "/notifications"], ["open new task", "/tasks/new"], ["open ai helper", "/helper"], ["open certificates", "/documents"],
    ["show my tasks", null], ["inbox", null], ["what is late?", null], ["open a task for iron gym", null], ["add client", null], ["open", null], ["open the", null], ["open the opening reel for the gym on monday", null], ["", null],
  ]) assert.equal(to(owner, words), href, words);
  for (const words of ["open inbox", "open leads", "open team", "open tasks", "open invoices", "open services", "open dashboard"]) assert.equal(to(designer, words), null, "designer: " + words);
  assert.equal(to(designer, "open clients"), "/clients");
  for (const words of ["open my pay", "open pay"]) assert.equal(to(designer, words), "/my-pay");
  assert.equal(to(sales, "open inbox"), "/inbox");
  assert.equal(to(sales, "open services"), null);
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
