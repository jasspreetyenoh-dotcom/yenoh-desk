// The AI helper in the corner Y: what goes to Gemini and what may come back. No database here, so the tests can use it.
//
// Gemini only ever writes a draft. It cannot save, change, delete, send or look up anything: Desk checks the draft
// against what this person may do, shows it, and saves it after they press "Do it" (see helper.js).
import { can } from "./roles.js";
import { addDays, isDate, weekday } from "./time.js";
import { readPriority } from "./taskRules.js";
import { nameFinder } from "./helperNames.js";

// Asked one after another until one answers. On the free plan a model is often overloaded, and Google counts the free
// questions per model. The small one goes first: people who looked in AI Studio (autumn 2026) saw about 500 a day for
// it, and about 20 for 3.8 Flash.
export const MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-3.1-flash-lite"];
export const MOST_OUT = 6000; // tokens: room for its thinking and ten tasks
export const MOST_TASKS = 10;
export const MOST_TEXT = 1500; // letters in one message
const KEEP = 3; // earlier messages it gets to see, so "make it Monday" works

/* ---------------- Google's free plan ---------------- */

// The free plan costs nothing, but Google has a limit per day (it does not publish it; the owner can see it in AI Studio).
// This limit is Desk's own: if the key ever belongs to a paid project, a mistake or a prank cannot become a big bill.
export const MOST_MONTH = 1000; // messages, all people together

// What went wrong, as one of the messages in helper.js. body is Google's answer to a refused question.
export function problemOf(status, body) {
  const e = body?.error ?? {}, all = JSON.stringify(e);
  if (/FREE_TIER_VERIFICATION_REQUIRED/.test(all)) return "check";
  if (status === 401 || status === 403 || /API_KEY_INVALID|API key (not valid|expired)/i.test(all)) return "key";
  if (status === 402) return "paid";
  if (status === 429) return /PerDay|quota_exceeded/i.test(all) ? "day" : "busy";
  return status >= 500 ? "busy" : "off";
}

// went: one { problem } for each model that was asked. Gives the one that says most about what to do now.
const FIRST = ["key", "check", "paid", "unclear", "busy", "day", "off"];
export const worstOf = (went) => FIRST.find((p) => went.some((w) => w.problem === p)) ?? "off";
// With these, asking another model is no use.
export const STOPS = ["key", "check", "paid"];

// The words of a finished answer. Empty when it was cut off or held back.
export function textOf(body) {
  const c = body?.candidates?.[0];
  if (c?.finishReason !== "STOP" || !Array.isArray(c.content?.parts)) return "";
  return c.content.parts.filter((p) => !p?.thought && typeof p?.text === "string").map((p) => p.text).join("");
}

/* ---------------- Names, phone numbers and emails stay in Desk ---------------- */

// On the free plan Google may use what it gets, and people there may read it. So it gets [PHONE1], [EMAIL1], [CLIENT5]
// and [PERSON2], and Desk puts the real ones back into the answer. The number of a client or person is their id.
export const clientCode = (id) => `[CLIENT${id}]`;
export const personCode = (id) => `[PERSON${id}]`;
const CODE = /(\[(?:PHONE|EMAIL|CLIENT|PERSON)\d+\])/;
const MAYBE = /\s*\(maybe \[(?:CLIENT|PERSON)\d+\]\)/g;

export function hider({ clients = [], people = [] } = {}) {
  const kept = [];
  const names = [...clients.map((c) => ({ code: clientCode(c.id), name: c.name })), ...people.map((p) => ({ code: personCode(p.id), name: p.name }))];
  const find = nameFinder(names);
  const keep = (kind) => (found) => {
    const old = kept.find((k) => k.found === found);
    if (old) return old.word;
    const word = `[${kind}${kept.filter((k) => k.kind === kind).length + 1}]`;
    kept.push({ kind, found, word });
    return word;
  };
  const hideNames = (text) => {
    let out = "", at = 0;
    const guessed = new Set(); // one hint per name is enough
    for (const f of find(text)) {
      const typed = text.slice(f.from, f.to), one = f.codes.length === 1;
      if (!f.sure && (!one || guessed.has(f.codes[0]))) continue; // "sweets" fits several clients: it says nothing about who is meant
      if (!f.sure) guessed.add(f.codes[0]);
      if (f.codes.length > 3) continue; // a family name that many people have
      if (f.sure && one && !kept.some((k) => k.word === f.codes[0])) kept.push({ kind: "NAME", found: typed, word: f.codes[0] });
      out += text.slice(at, f.from) + (f.sure ? f.codes.join(" or ") : `${typed} (maybe ${f.codes[0]})`);
      at = f.to;
    }
    return out + text.slice(at);
  };
  const hide = (text) =>
    text
      .replace(/[^\s@,;:<>()[\]]+@[^\s@,;:<>()[\]]+\.[a-z]{2,}/gi, keep("EMAIL"))
      .replace(/\+?\d(?:[\s().-]{0,2}\d){9,14}(?!\d)/g, keep("PHONE"))
      .split(CODE).map((part, i) => (i % 2 ? part : hideNames(part))).join("");
  // An earlier answer: only what it says, not the names of its fields.
  const inside = (v, key) => {
    if (typeof v === "string") return ["what", "state", "due"].includes(key) ? v : hide(v);
    if (Array.isArray(v)) return v.map((x) => inside(x));
    return v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, inside(x, k)])) : v;
  };
  return {
    hide,
    hideAnswer: (raw) => {
      try {
        return JSON.stringify(inside(JSON.parse(raw)));
      } catch {
        return hide(raw);
      }
    },
    // First what was typed, so a title keeps the person's own words. Then the full name for the rest.
    back: (text) => {
      const typed = kept.reduce((t, k) => t.replaceAll(k.word, () => k.found), text.replace(MAYBE, ""));
      return names.reduce((t, n) => t.replaceAll(n.code, () => n.name), typed);
    },
  };
}

/* ---------------- What Gemini may answer ---------------- */

export const obj = (properties) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
export const orNull = (schema) => ({ anyOf: [schema, { type: "null" }] });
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
      client: id("5 for [CLIENT5]. null when it is for the new client, or when there is no code for the client"),
      service: id("Number of the service that fits the work best"),
      person: id("2 for [PERSON2], only when they were named. Otherwise null"),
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

/* ---------------- What Gemini is told ---------------- */

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const calendar = (today) =>
  Array.from({ length: 21 }, (_, i) => addDays(today, i)).map((d, i) => `${DAYS[weekday(d)]} ${d}${i === 0 ? " (today)" : i === 1 ? " (tomorrow)" : ""}`).join("\n");

// No names of clients or people in here: those only go along as a code, and only when they were typed.
export function instructions(user, { services }, today) {
  const add = can(user, "clients"), give = can(user, "ask"), all = can(user, "tasks");
  const may = [
    add && "add a new client (client)",
    give && `give new tasks to the team (tasks, at most ${MOST_TASKS})`,
    `show tasks (find, what "tasks"): ${all ? "everyone's" : give ? "their own and the ones they asked for" : "only their own"}`,
    give && 'show who has how much work (find, what "people")',
  ].filter(Boolean);
  const not = [!add && "add clients", !give && "give tasks to others", "change, finish or delete something that is already in Desk", "send emails or messages", "anything with money, pay, invoices or passwords"].filter(Boolean);
  return `You help the team of Yenoh, a digital marketing agency in India, inside their work app, called Desk. Someone types what they want. You turn it into a draft, which they check before Desk saves anything.

People type quickly, in simple English, Hindi, Punjabi or a mix, often with spelling mistakes. Answer in the language they used, in short and simple words.

Desk hides the names it knows and gives you a code:
- [CLIENT5] is an existing client, number 5. [PERSON2] is someone in the team, number 2. In say, use the code where the name belongs: Desk turns it back into the name.
- "[CLIENT5] or [CLIENT8]" means that what they typed fits both. Take the one that fits the sentence, or ask which one they mean.
- "gym (maybe [CLIENT5])" is only a guess by Desk, from an everyday word. Use it when it fits the sentence, and never write the part between brackets down yourself.
- A name without a code is a new client, or one that Desk did not recognise. Never make up a number for it. If it should be an existing client or person, leave client or person null: Desk then asks for it.
- A code can be part of a new client's name, such as "[CLIENT5] Jewellers". Then copy it as it is.
- [PHONE1] and [EMAIL1] stand for a number and an address. Copy them as they are into contact and email.

The person who is typing ("me", "my", "mujhe") is ${personCode(user.id)}. For them you can:
${may.map((m) => `- ${m}`).join("\n")}
You cannot: ${not.join("; ")}. When they ask for that, say so in one sentence and leave client, tasks and find empty. To change a task that exists, show it with find and say they can open it and change it there.

How to fill in the draft:
- Make one task for each separate piece of work. "5 posts" is one task, "5 posts and a reel" is two.
- Write down only what they said. Leave out what you do not know: no invented dates, people, details or tasks.
- person stays null unless they named someone. Desk then picks who fits best and has the least work.
- Take dates from the calendar below. "By Friday" is the next Friday. When they gave one date for everything, use it for every task.
- priority is 2 for urgent, asap or "jaldi", 1 for important, otherwise 0.
- When a question is about what is in Desk, fill in find. Desk looks it up and shows it under your sentence, so do not guess the answer.
- When you really cannot tell what they want, ask one short question and leave the rest empty.
- When they correct your last draft ("make it Monday"), give the whole draft again with that change.
- You cannot open pages. Desk does that itself when they type "open" and the name in the menu, such as "open inbox". Say so when they ask for a page in another way.
- Nothing is saved until they press "Do it". Never say that something is done, added or sent.

Calendar:
${calendar(today)}

Services, with their numbers:
${services.map((s) => `${s.id}: ${s.name}`).join("\n") || "(none)"}`;
}

// What happened to a draft. Gemini has to know, or it gives work that is already saved a second time.
const AFTER = { done: "(Desk: that draft is saved. Leave it out from now on.)\n", dropped: "(Desk: they cancelled that draft. Leave it out from now on.)\n" };

// The conversation so far, with names, phone numbers and emails taken out, the way Gemini wants it.
// before comes from the browser: [{ text, raw, state }].
export function conversation(words, before, lists) {
  const { hide, hideAnswer, back } = hider(lists);
  const short = (v, max) => String(v ?? "").trim().slice(0, max);
  const messages = [];
  let news = "";
  const add = (role, text) => messages.push({ role, parts: [{ text }] });
  const says = (v) => (add("user", news + hide(short(v, MOST_TEXT))), (news = ""));
  for (const b of (Array.isArray(before) ? before : []).slice(-KEEP)) {
    if (!short(b?.text, 1) || !short(b?.raw, 1)) continue;
    says(b.text);
    add("model", hideAnswer(short(b.raw, 12000)));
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
        name: back(line(c.name, 120)).replace(/^\p{Ll}/u, (x) => x.toUpperCase()), contact: back(line(c.contact, 200)), email: back(line(c.email, 254)),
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
/* ---------------- "Open inbox" ---------------- */

const OPENS = /^(?:please\s+)?(open|go\s*to|take me to|show(?:\s+me)?)\s+(?:the\s+)?(.+?)(?:\s+(?:page|tab|menu))?(?:\s+please)?[\s.!?]*$/i;
const KHOLO = /^(.+?)\s+(?:kholo|khol\s*do|open\s+(?:karo|kar\s*do))[\s.!]*$/i;
const plain = (s) => s.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9 ]+/g, " ").trim().split(/\s+/).map((w) => (w.length > 3 ? w.replace(/s$/, "") : w)).join(" ");

// Someone who types "open inbox" wants the page. Desk does that at once, without asking Google.
// pages: [[href, label]], what this person has in the menu. Gives one of them, or null.
export function pageIn(words, pages) {
  const open = words.trim().match(OPENS), kholo = open ? null : words.trim().match(KHOLO);
  if (!open && !kholo) return null;
  const typed = plain(open ? open[2] : kholo[1]), bare = typed.replace(/^my /, "");
  // "Show my tasks" is a question about their own work, "open my inbox" is just a page.
  const looks = open && /^show/i.test(open[1]) ? [typed] : [typed, bare];
  const names = (label) => [plain(label), ...(/^(my|all) /i.test(label) ? [plain(label).replace(/^(my|all) /, "")] : []), ...label.split("&").map(plain)];
  for (const t of looks) for (const p of pages) if (t && names(p[1]).includes(t)) return p;
  return null;
}

export const examplesFor = (u) => [
  can(u, "clients") && "Add new client Royal Cafe. 5 posts by Friday and one opening reel, urgent",
  can(u, "ask") && "Give the new gym banner to a designer, due Monday",
  can(u, "ask") ? "Who has the least work?" : "What do I have to do this week?",
  can(u, "tasks") ? "What is late?" : "Which of my tasks are late?",
].filter(Boolean);
