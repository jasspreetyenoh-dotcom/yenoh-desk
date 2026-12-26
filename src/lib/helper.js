// The AI helper in the corner Y. Someone types what they want, Google's Gemini writes a draft, and Desk shows it.
// Nothing is saved here: that happens in helper-actions.js, after "Do it", with the same checks as the normal forms.
//
// What leaves Desk: what was typed, with codes for the phone numbers, emails and names that Desk knows, and the names of
// the services. On the free plan Google may use that and people there may read it. Desk does not keep what was typed.
import { all, get, run, transaction } from "./db";
import { can } from "./roles";
import { today, addDays } from "./time";
import { clientsToPick, myClients } from "./clients";
import { dayNow, services } from "./queries";
import { taskFormData } from "./tasks";
import { MODELS, MOST_MONTH, MOST_OUT, REPLY, STOPS, conversation, instructions, problemOf, readReply, textOf, worstOf } from "./helperRules";

export const helperReady = () => Boolean(process.env.GEMINI_API_KEY);
export const WHO = { off: "Nobody", owner: "Only you", team: "Your team, each with their own role" };

export const helperSettings = async () => (await get("SELECT who FROM helper_settings WHERE id = 1")) ?? { who: "owner" };

export async function mayUseHelper(user) {
  if (!user || !helperReady() || !can(user, "helper")) return false;
  const { who } = await helperSettings();
  return who === "team" || (who === "owner" && user.role === "owner");
}

const month = () => today().slice(0, 7);

export async function helperUse() {
  const people = await all(
    `SELECT u.name, COUNT(*) AS n, SUM(h.status = 'saved') AS saved
     FROM helper_use h LEFT JOIN users u ON u.id = h.user_id WHERE h.month = ? GROUP BY h.user_id ORDER BY n DESC`,
    month()
  );
  return { n: people.reduce((sum, p) => sum + p.n, 0), people };
}

const FAST = { n: 20, minutes: 10 }; // per person

// Counts a message before it goes out, so several people at once cannot go over the limits.
// cost is from when the helper was paid per message (until December 2026). The free plan costs nothing.
async function reserve(user) {
  return transaction(async (tx) => {
    const { used } = await tx.get("SELECT COUNT(*) AS used FROM helper_use WHERE month = ?", month());
    if (used >= MOST_MONTH) return { error: "limit" };
    const { n } = await tx.get("SELECT COUNT(*) AS n FROM helper_use WHERE user_id = ? AND at > ?", user.id, Date.now() - FAST.minutes * 60000);
    if (n >= FAST.n) return { error: "fast" };
    return tx.run("INSERT INTO helper_use(user_id, at, month, cost, status) VALUES(?,?,?,0,'asked')", user.id, Date.now(), month());
  });
}
const settle = (id, status) => run("UPDATE helper_use SET status = ? WHERE id = ?", status, id);

const PROBLEMS = {
  limit: `The helper has had its ${MOST_MONTH.toLocaleString("en-IN")} messages for this month. It works again next month.`,
  day: "Google's free messages are used up for now. New ones come every day, early in the afternoon.",
  fast: "That was a lot of messages. Please wait a few minutes.",
  busy: "Google's free AI is too busy right now. Please try again in a few minutes.",
  unclear: "I could not work that out. Try it again in other words.",
  off: "The helper is not working right now. Please tell the owner.",
};
// The owner can do something about these, so they hear what it is.
const OWNER = {
  key: "Google does not accept the key. It may be copied wrong or switched off. Make a new one (Work > AI helper has the steps), put it in Vercel and redeploy.",
  check: "Google wants to check your account first. Open aistudio.google.com, do what it asks there, and try again.",
  paid: "This key is from a Google project with billing. Make one in a project without billing (Work > AI helper has the steps), put it in Vercel and redeploy.",
};

const GOOGLE = process.env.GEMINI_TEST_URL || "https://generativelanguage.googleapis.com"; // the other address is only for tests

// Asks the models one after another until one answers. Gives { text } or { problem, about }.
// Three tries of 17 seconds fit in the 60 that the page allows (maxDuration in api/helper).
async function gemini(system, contents, schema) {
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: system }] }, contents,
    generationConfig: { responseMimeType: "application/json", responseJsonSchema: schema, maxOutputTokens: MOST_OUT, thinkingConfig: { thinkingLevel: "LOW" } },
  });
  const went = [];
  for (const model of MODELS) {
    if (went.length) await new Promise((r) => setTimeout(r, 500));
    const failed = (problem, said) => went.push({ problem, about: `${model.replace("gemini-", "")} ${said}` });
    try {
      const res = await fetch(`${GOOGLE}/v1beta/models/${model}:generateContent`, {
        method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY }, body, cache: "no-store", signal: AbortSignal.timeout(17000),
      });
      const answer = await res.json().catch((e) => (e.name === "TimeoutError" ? Promise.reject(e) : null));
      const text = res.ok ? textOf(answer) : "";
      if (text) return { text };
      if (res.ok) failed("unclear", answer?.candidates?.[0]?.finishReason ?? answer?.promptFeedback?.blockReason ?? "empty");
      else failed(problemOf(res.status, answer), `${res.status} ${answer?.error?.status ?? ""}`.trim());
    } catch (e) {
      failed("busy", e.name === "TimeoutError" ? "no answer in time" : "no connection");
    }
    if (STOPS.includes(went.at(-1).problem)) break;
  }
  return { problem: worstOf(went), about: went.map((w) => w.about).join(", ") };
}

// One question to Google, counted. Gives { id, text } or { error, problem }. The words of error are for whoever asked.
// done(status) says afterwards what came of it: "answered" or "unclear".
export async function askGoogle(user, system, contents, schema) {
  const place = await reserve(user);
  if (place.error) return { error: PROBLEMS[place.error], problem: place.error };
  const { text, problem, about } = await gemini(system, contents, schema);
  if (!problem) return { id: place.id, text, done: (status) => settle(place.id, status) };
  console.error("AI helper:", problem, about);
  await settle(place.id, problem === "unclear" ? "unclear" : "failed");
  if (user.role !== "owner" || problem === "unclear") return { error: PROBLEMS[problem], problem };
  return { error: OWNER[problem] ?? `${problem === "off" ? "Google did not accept the question." : PROBLEMS[problem]} (Google said: ${about})`, problem };
}

// words: what was typed. before: the last few messages in this conversation, from the browser.
// Gives { error } or { id, say, raw, draft, found, work }.
export async function askHelper(user, words, before) {
  const [work, svc, own] = await Promise.all([taskFormData(user), services(), can(user, "clients") || can(user, "ask") ? clientsToPick(user) : myClients(user)]);
  const lists = {
    clients: own.map((c) => ({ id: c.id, name: c.name })),
    people: (work?.people ?? [user]).map((p) => ({ id: p.id, name: p.name })),
    services: svc.map((s) => ({ id: s.id, name: s.name })),
  };
  const system = instructions(user, lists, today());
  const { messages, back } = conversation(words, before, lists);
  const { id, text, error, done } = await askGoogle(user, system, messages, REPLY);
  if (error) return { error };
  const reply = readReply(text, user, lists, back);
  await done(reply ? "answered" : "unclear");
  if (!reply) return { error: PROBLEMS.unclear };
  return {
    // raw comes back with the next message. It holds the real names again, and those are hidden anew then.
    id, say: reply.say, raw: back(text), draft: reply.draft,
    found: reply.find ? await look(user, reply.find, work) : null,
    work: reply.draft ? { clients: work?.clients ?? [], people: work?.people ?? [], services: lists.services } : null,
  };
}

/* ---------------- Looking something up ---------------- */

const SHOW = 12;
const like = (words) => `%${words.replace(/[\\%_]/g, "\\$&")}%`;

// Desk does this itself. Google never sees what comes out, and nobody sees more than on their own pages.
async function look(user, find, work) {
  if (find.what === "people") {
    const rows = [...(work?.people ?? [])].filter((p) => !find.person || p.id === find.person).sort((a, b) => a.away - b.away || a.open - b.open);
    return { what: "people", total: rows.length, rows: rows.slice(0, SHOW).map((p) => ({ id: p.id, name: p.name, open: p.open, away: Boolean(p.away) })) };
  }
  const t = today(), where = [], args = [];
  const add = (sql, ...a) => (where.push(sql), args.push(...a));
  if (!can(user, "tasks")) can(user, "ask") ? add("(t.assignee_id = ? OR t.created_by = ?)", user.id, user.id) : add("t.assignee_id = ?", user.id);
  if (find.client) add("t.client_id = ?", find.client);
  if (find.person) add("t.assignee_id = ?", find.person);
  if (find.words) add("(t.title LIKE ? ESCAPE '\\' OR t.details LIKE ? ESCAPE '\\')", like(find.words), like(find.words));
  const state = {
    open: ["t.status != 'done'"], late: [`t.status != 'done' AND ${dayNow("t")} < ?`, t], today: [`t.status != 'done' AND ${dayNow("t")} = ?`, t],
    week: ["t.status != 'done' AND t.due BETWEEN ? AND ?", t, addDays(t, 7)], review: ["t.status = 'review'"], done: ["t.status = 'done' AND t.done_at >= ?", addDays(t, -30)],
  }[find.state];
  add(...state);
  const from = `FROM tasks t JOIN clients c ON c.id = t.client_id JOIN users u ON u.id = t.assignee_id WHERE ${where.join(" AND ")}`;
  const [rows, { n }] = await Promise.all([
    all(`SELECT t.id, t.title, t.due, ${dayNow("t")} AS now_due, t.status, t.priority, c.name AS client, u.name AS assignee ${from}
         ORDER BY ${find.state === "done" ? "t.done_at DESC" : "t.priority = 2 DESC, t.due"}, t.id LIMIT ${SHOW}`, ...args),
    get(`SELECT COUNT(*) AS n ${from}`, ...args),
  ]);
  return { what: "tasks", state: find.state, total: n, rows };
}
