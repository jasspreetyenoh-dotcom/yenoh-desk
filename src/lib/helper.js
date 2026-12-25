// The AI helper in the corner Y. Someone types what they want, Claude writes a draft, and Desk shows it.
// Nothing is saved here: that happens in helper-actions.js, after "Do it", with the same checks as the normal forms.
//
// What leaves Desk: what was typed (without phone numbers and emails) and the names of clients, services and people
// that this person can pick themselves. What someone typed is never kept in Desk either.
import Anthropic from "@anthropic-ai/sdk";
import { all, get, run, transaction } from "./db";
import { can } from "./roles";
import { today, addDays } from "./time";
import { clientsToPick, myClients } from "./clients";
import { services } from "./queries";
import { taskFormData } from "./tasks";
import { MODEL, MOST_OUT, REPLY, conversation, costOf, fromRupees, instructions, mostItCosts, readReply, rupees } from "./helperRules";

export const helperReady = () => Boolean(process.env.ANTHROPIC_API_KEY);
export const WHO = { off: "Nobody", owner: "Only you", team: "Your team, each with their own role" };

export const helperSettings = async () => (await get("SELECT who, month_limit FROM helper_settings WHERE id = 1")) ?? { who: "owner", month_limit: 200 };

export async function mayUseHelper(user) {
  if (!user || !helperReady() || !can(user, "helper")) return false;
  const { who } = await helperSettings();
  return who === "team" || (who === "owner" && user.role === "owner");
}

const month = () => today().slice(0, 7);

export async function helperUse() {
  const [sum, people] = await Promise.all([
    get("SELECT COALESCE(SUM(cost), 0) AS cost, COUNT(*) AS n FROM helper_use WHERE month = ?", month()),
    all(
      `SELECT u.name, COUNT(*) AS n, SUM(h.status = 'saved') AS saved, SUM(h.cost) AS cost
       FROM helper_use h LEFT JOIN users u ON u.id = h.user_id WHERE h.month = ? GROUP BY h.user_id ORDER BY n DESC`,
      month()
    ),
  ]);
  return { rupees: rupees(sum.cost), n: sum.n, people: people.map((p) => ({ ...p, rupees: rupees(p.cost) })) };
}

const FAST = { n: 20, minutes: 10 }; // per person

// Sets the money for one message aside before it goes out, so several people at once cannot go over the limit.
async function reserve(user, cost) {
  const { month_limit } = await helperSettings();
  return transaction(async (tx) => {
    const { used } = await tx.get("SELECT COALESCE(SUM(cost), 0) AS used FROM helper_use WHERE month = ?", month());
    if (used + cost > fromRupees(month_limit)) return { error: "limit" };
    const { n } = await tx.get("SELECT COUNT(*) AS n FROM helper_use WHERE user_id = ? AND at > ?", user.id, Date.now() - FAST.minutes * 60000);
    if (n >= FAST.n) return { error: "fast" };
    return tx.run("INSERT INTO helper_use(user_id, at, month, cost, status) VALUES(?,?,?,?,'asked')", user.id, Date.now(), month(), cost);
  });
}
const settle = (id, status, cost) => run("UPDATE helper_use SET status = ?, cost = COALESCE(?, cost) WHERE id = ?", status, cost ?? null, id);

const PROBLEMS = {
  limit: "The helper has used up this month's budget. It works again next month, or when the owner raises the limit.",
  fast: "That was a lot of messages. Please wait a few minutes.",
  busy: "The helper is busy right now. Please try again in a minute.",
  unclear: "I could not work that out. Try it again in other words.",
  off: "The helper is not working right now. Please tell the owner.",
};
// The owner can do something about these, so they hear what it is.
const OWNER = {
  key: "Claude does not accept the key. It may have expired or be copied wrong. Make a new one (Work > AI helper has the steps), put it in Vercel and redeploy.",
  scope: "This key is for your whole organization. Make a new key with one workspace as its scope, put it in Vercel and redeploy.",
  money: "There is no credit left in your Anthropic account. Add some under Billing in the Claude Console.",
};

// Two tries of 28 seconds fit in the 60 that the page allows (maxDuration in api/helper).
async function claude(system, messages) {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, authToken: null, timeout: 28000, maxRetries: 1 });
  return client.messages.create({
    model: MODEL, max_tokens: MOST_OUT, system, messages,
    output_config: { effort: "low", format: { type: "json_schema", schema: REPLY } },
  });
}

// What Claude could not do, in our words, and whether it may have cost something anyway.
function problemOf(e) {
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return { kind: "key" };
  if (e instanceof Anthropic.RateLimitError) return { kind: "busy" };
  if (e instanceof Anthropic.APIConnectionError) return { kind: "busy", unsure: true };
  if (e instanceof Anthropic.APIError && /scoped to a workspace/i.test(e.message)) return { kind: "scope" };
  if (e instanceof Anthropic.APIError) return e.type === "billing_error" || /credit balance/i.test(e.message) ? { kind: "money" } : { kind: e.status >= 500 ? "busy" : "off" };
  throw e;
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
  const { messages, back } = conversation(words, before);
  const letters = system.length + messages.reduce((n, m) => n + m.content.length, 0);
  const place = await reserve(user, mostItCosts(letters));
  if (place.error) return { error: PROBLEMS[place.error] };

  let answer;
  try {
    answer = await claude(system, messages);
  } catch (e) {
    const { kind, unsure } = problemOf(e);
    console.error("AI helper:", kind, e.status ?? "", e.name, e.requestID ?? "");
    await settle(place.id, "failed", unsure ? undefined : 0); // a request that was refused costs nothing
    return { error: user.role === "owner" && OWNER[kind] ? OWNER[kind] : PROBLEMS[kind] ?? PROBLEMS.off };
  }
  const { input_tokens = 0, cache_creation_input_tokens: made = 0, cache_read_input_tokens: read = 0, output_tokens = 0 } = answer.usage ?? {};
  const cost = costOf(input_tokens + (made ?? 0) + (read ?? 0), output_tokens);
  const raw = answer.content.findLast((b) => b.type === "text")?.text ?? "";
  const reply = answer.stop_reason === "end_turn" ? readReply(raw, user, lists, back) : null;
  await settle(place.id, reply ? "answered" : "unclear", cost);
  if (!reply) return { error: PROBLEMS.unclear };
  return {
    id: place.id, say: reply.say, raw, draft: reply.draft,
    found: reply.find ? await look(user, reply.find, work) : null,
    work: reply.draft ? { clients: work?.clients ?? [], people: work?.people ?? [], services: lists.services } : null,
  };
}

/* ---------------- Looking something up ---------------- */

const SHOW = 12;
const like = (words) => `%${words.replace(/[\\%_]/g, "\\$&")}%`;

// Desk does this itself. Claude never sees what comes out, and nobody sees more than on their own pages.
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
    open: ["t.status != 'done'"], late: ["t.status != 'done' AND t.due < ?", t], today: ["t.status != 'done' AND t.due = ?", t],
    week: ["t.status != 'done' AND t.due BETWEEN ? AND ?", t, addDays(t, 7)], review: ["t.status = 'review'"], done: ["t.status = 'done' AND t.done_at >= ?", addDays(t, -30)],
  }[find.state];
  add(...state);
  const from = `FROM tasks t JOIN clients c ON c.id = t.client_id JOIN users u ON u.id = t.assignee_id WHERE ${where.join(" AND ")}`;
  const [rows, { n }] = await Promise.all([
    all(`SELECT t.id, t.title, t.due, t.status, t.priority, c.name AS client, u.name AS assignee ${from}
         ORDER BY ${find.state === "done" ? "t.done_at DESC" : "t.priority = 2 DESC, t.due"}, t.id LIMIT ${SHOW}`, ...args),
    get(`SELECT COUNT(*) AS n ${from}`, ...args),
  ]);
  return { what: "tasks", state: find.state, total: n, rows };
}
