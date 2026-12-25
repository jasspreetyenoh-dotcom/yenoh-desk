// The AI helper in the corner Y: what goes to Claude and what may come back. No database here, so the tests can use it.
//
// Claude only ever writes a draft. It cannot save, change, delete, send or look up anything: Desk checks the draft
// against what this person may do, shows it, and saves it after they press "Do it" (see helper.js).
import { can } from "./roles.js";
import { addDays, isDate, weekday } from "./time.js";
import { readPriority } from "./taskRules.js";

export const MODEL = "claude-haiku-5-5";
export const MOST_OUT = 6000; // tokens: room for its thinking and ten tasks
export const MOST_TASKS = 10;
export const MOST_TEXT = 1500; // letters in one message
const KEEP = 3; // earlier messages it gets to see, so "make it Monday" works

/* ---------------- Money ---------------- */

// Dollars per million tokens, for messages of up to 100,000 tokens, which ours always are.
// So tokens x price gives millionths of a dollar, and that is what Desk writes down.
const PRICE = { in: 0.1, out: 0.5 };
// More than the real rate on purpose (tax and bank costs come on top), so Desk stops too early and never too late.
const RUPEES = 110;
export const costOf = (tokensIn, tokensOut) => Math.ceil(tokensIn * PRICE.in + tokensOut * PRICE.out);
export const rupees = (cost) => (cost / 1e6) * RUPEES;
export const fromRupees = (r) => Math.floor((r / RUPEES) * 1e6);
// Set aside before a message goes out: more than it can really cost, also in Hindi, where a letter can be two tokens.
export const mostItCosts = (letters) => costOf(letters * 2 + 4000, MOST_OUT);

/* ---------------- Phone numbers and emails stay in Desk ---------------- */

// Claude gets [PHONE1] and [EMAIL1] instead, and Desk puts the real ones back into the draft.
export function hider() {
  const kept = [];
  const keep = (kind) => (found) => {
    const old = kept.find((k) => k.found === found);
    if (old) return old.word;
    const word = `[${kind}${kept.filter((k) => k.kind === kind).length + 1}]`;
    kept.push({ kind, found, word });
    return word;
  };
  return {
    hide: (text) =>
      text
        .replace(/[^\s@,;:<>()[\]]+@[^\s@,;:<>()[\]]+\.[a-z]{2,}/gi, keep("EMAIL"))
        .replace(/\+?\d(?:[\s().-]{0,2}\d){9,14}(?!\d)/g, keep("PHONE")),
    back: (text) => kept.reduce((t, k) => t.replaceAll(k.word, k.found), text),
  };
}

/* ---------------- What Claude may answer ---------------- */

const obj = (properties) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
const orNull = (schema) => ({ anyOf: [schema, { type: "null" }] });
const id = (description) => ({ type: ["integer", "null"], description });
const text = (description) => ({ type: "string", description });

export const FINDS = { open: "not finished", late: "overdue", today: "due today", week: "due in the next 7 days", review: "waiting for a check", done: "finished in the last 30 days" };

export const REPLY = obj({
  say: text("One or two short sentences to the person: what the draft holds, a question, or why it cannot be done."),
  client: orNull(obj({
    name: text("The new client's name, written neatly"),
    contact: text("The contact person and phone number, or empty"),
    email: text("Email address, or empty"),
    services: { type: "array", items: { type: "integer" }, description: "Numbers of the services they bought. Only what was said or what the tasks clearly need." },
  })),
  tasks: {
    type: "array",
    items: obj({
      title: text("Short, without the client's or the person's name"),
      details: text("Extra wishes that do not fit in the title, or empty"),
      client: id("Number of the client. null when it is for the new client, or when no client was named"),
      service: id("Number of the service that fits the work best"),
      person: id("Number of the person, only when they were named. Otherwise null"),
      due: orNull({ type: "string", format: "date", description: "The date that was said. null when none was said" }),
      priority: { type: "integer", enum: [0, 1, 2], description: "0 normal, 1 high, 2 urgent" },
    }),
  },
  find: orNull(obj({
    what: { type: "string", enum: ["tasks", "people"] },
    state: { type: "string", enum: Object.keys(FINDS) },
    client: id("Only tasks of this client"),
    person: id("Only tasks of this person"),
    words: text("Only tasks with these words in them, or empty"),
  })),
});

/* ---------------- What Claude is told ---------------- */

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const list = (rows, more = () => "") => rows.map((r) => `${r.id}: ${r.name}${more(r)}`).join("\n") || "(none)";

// Only names go in here, and only the ones this person can pick or see themselves.
export function instructions(user, { clients, people, services }, today) {
  const add = can(user, "clients"), give = can(user, "ask"), all = can(user, "tasks");
  const may = [
    add && "add a new client (client)",
    give && `give new tasks to the team (tasks, at most ${MOST_TASKS})`,
    `show tasks (find, what "tasks"): ${all ? "everyone's" : give ? "their own and the ones they asked for" : "only their own"}`,
    give && 'show who has how much work (find, what "people")',
  ].filter(Boolean);
  const not = [!add && "add clients", !give && "give tasks to others", "change, finish or delete something that is already in Desk", "send emails or messages", "anything with money, pay, invoices or passwords"].filter(Boolean);
  return `You help the team of Yenoh, a digital marketing agency in India, inside their work app, called Desk. Someone types what they want. You turn it into a draft, which they check before Desk saves anything.

People type quickly, in simple English, Hindi, Punjabi or a mix, often with spelling mistakes. Names are often spelled wrong or only half typed: match them with the lists below, and never use a name that is in neither the lists nor their message. Answer in the language they used, in short and simple words.

This person is ${user.name}. For them you can:
${may.map((m) => `- ${m}`).join("\n")}
You cannot: ${not.join("; ")}. When they ask for that, say so in one sentence and leave client, tasks and find empty. To change a task that exists, show it with find and say they can open it and change it there.

How to fill in the draft:
- Make one task for each separate piece of work. "5 posts" is one task, "5 posts and a reel" is two.
- Write down only what they said. Leave out what you do not know: no invented dates, people, details or tasks.
- person stays null unless they named someone. Desk then picks who fits best and has the least work.
- Take dates from the calendar below. "By Friday" is the next Friday. When they gave one date for everything, use it for every task.
- priority is 2 for urgent, asap or "jaldi", 1 for important, otherwise 0.
- When a question is about what is in Desk, fill in find. Desk looks it up and shows it under your sentence, so do not guess the answer.
- When a name fits two clients or people, or you really cannot tell what they want, ask one short question and leave the rest empty.
- When they correct your last draft ("make it Monday"), give the whole draft again with that change.
- Nothing is saved until they press "Do it". Never say that something is done, added or sent.
- [PHONE1] or [EMAIL1] stands for a number or address that Desk keeps to itself. Copy it as it is into contact or email.

Calendar:
${Array.from({ length: 21 }, (_, i) => addDays(today, i)).map((d, i) => `${DAYS[weekday(d)]} ${d}${i === 0 ? " (today)" : i === 1 ? " (tomorrow)" : ""}`).join("\n")}

Services:
${list(services)}

Clients:
${list(clients)}

People:
${list(people, (p) => (p.id === user.id ? " (the person who is typing)" : ""))}`;
}

// What happened to a draft. Claude has to know, or it gives work that is already saved a second time.
const AFTER = { done: "(Desk: that draft is saved. Leave it out from now on.)\n", dropped: "(Desk: they cancelled that draft. Leave it out from now on.)\n" };

// The conversation so far, with phone numbers and emails taken out. before comes from the browser: [{ text, raw, state }].
export function conversation(words, before = []) {
  const { hide, back } = hider();
  const short = (v, max) => String(v ?? "").trim().slice(0, max);
  const messages = [];
  let news = "";
  const says = (v) => (messages.push({ role: "user", content: news + hide(short(v, MOST_TEXT)) }), (news = ""));
  for (const b of (Array.isArray(before) ? before : []).slice(-KEEP)) {
    if (!short(b?.text, 1) || !short(b?.raw, 1)) continue;
    says(b.text);
    messages.push({ role: "assistant", content: hide(short(b.raw, 12000)) });
    news = Object.hasOwn(AFTER, b.state) ? AFTER[b.state] : "";
  }
  says(words);
  return { messages, back };
}

/* ---------------- Checking what came back ---------------- */

const line = (v, max) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const known = (rows, v) => (rows.some((r) => r.id === v) ? v : 0);

// Turns the answer into something Desk can show. Numbers that are not in the lists, and everything this person may
// not do, fall out here. Null when it is not usable at all.
export function readReply(raw, user, { clients, people, services }, back = (t) => t) {
  let r;
  try {
    r = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!r || typeof r !== "object" || typeof r.say !== "string") return null;
  const give = can(user, "ask");
  const c = can(user, "clients") && r.client && typeof r.client === "object" ? r.client : null;
  const client = c && line(c.name, 120)
    ? {
        name: back(line(c.name, 120)), contact: back(line(c.contact, 200)), email: back(line(c.email, 254)),
        services: [...new Set(Array.isArray(c.services) ? c.services : [])].filter((s) => known(services, s)),
      }
    : null;
  const tasks = (give && Array.isArray(r.tasks) ? r.tasks : [])
    .filter((t) => t && typeof t === "object" && line(t.title, 160))
    .slice(0, MOST_TASKS)
    .map((t) => ({
      title: back(line(t.title, 160)), details: back(String(t.details ?? "").trim().slice(0, 1000)),
      client: known(clients, t.client), service: known(services, t.service), person: known(people, t.person),
      due: typeof t.due === "string" && isDate(t.due) ? t.due : "", priority: readPriority(t.priority),
    }));
  const f = r.find && typeof r.find === "object" ? r.find : null;
  const find = f && (f.what === "tasks" || (f.what === "people" && give)) && Object.hasOwn(FINDS, f.state)
    ? { what: f.what, state: f.state, client: known(clients, f.client), person: known(people, f.person), words: back(line(f.words, 80)) }
    : null;
  return { say: back(line(r.say, 600)), draft: client || tasks.length ? { client, tasks } : null, find };
}

// What the box shows before anyone has typed.
export const examplesFor = (u) => [
  can(u, "clients") && "Add new client Royal Cafe. 5 posts by Friday and one opening reel, urgent",
  can(u, "ask") && "Give the new gym banner to a designer, due Monday",
  can(u, "ask") ? "Who has the least work?" : "What do I have to do this week?",
  can(u, "tasks") ? "What is late?" : "Which of my tasks are late?",
].filter(Boolean);
