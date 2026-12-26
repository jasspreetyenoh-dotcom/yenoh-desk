// Every email Desk sends by itself goes through here, so it can be switched off, counted and looked up.
//
// Two kinds:
//   TEAM     alerts to people who use Desk (sent by notify.js). On from the start.
//   OUTSIDE  mail to visitors, applicants and clients. Off until the owner switches it on (Auto emails page).
// Outside mail never contains anything a visitor typed. Otherwise a stranger could use the contact form
// to send their own words, or their own links, to somebody else in Yenoh's name.
// Answers from the Inbox are separate (see mail.js).
import { all, get, run, transaction } from "./db";
import { fmtDate } from "./time";

const DAY = 864e5;

export const TEAM = {
  assigned: ["New work, or their step is next", "the person who gets it"],
  "task-change": ["A task was changed, moved to someone else or deleted", "the person who has the task"],
  sentback: ["Work sent back", "the person who did it"],
  approved: ["Work approved", "the person who did it, and whoever in Sales asked for it"],
  review: ["Work ready to be checked", "whoever checks it, or the owner and people with All tasks"],
  reminder: ["Morning reminder of work due", "each person"],
  summary: ["Morning team summary", "owner, and people with All tasks"],
  verify: ["Check-in photo needs checking, or was not verified", "owner, people who check attendance, and that person"],
  lead: ["New lead, or a lead given to someone", "the person it is for, or everyone who works on leads"],
  "lead-result": ["Lead won or lost", "owner, and people who work on leads"],
  "lead-reminder": ["Leads to follow up today", "the person handling them"],
  "mail-reminder": ["Mail waiting for an answer", "owner, and people with the Inbox"],
  sample: ["Sample opened, commented on or approved", "owner, and people with Website samples"],
  client: ["New client added", "owner, and people with All clients"],
  document: ["Certificate or letter issued, revoked or emailed", "owner"],
  paper: ["Proposal, agreement or invoice opened or answered", "owner, and whoever made it"],
  "paper-reminder": ["Invoices past their date", "owner, and whoever made them"],
  offer: ["Offer letter opened or answered", "owner"],
  account: ["Role or password changed", "that person"],
  pay: ["Pay slip, when their pay is marked as paid", "the person who was paid"],
  "pay-reminder": ["Pay list is ready, or someone is not paid yet", "owner"],
};

const SIGN = "\n\nYenoh\nyenoh.in";
const formNote = "\n\n--\nYou got this because this address was used in a form on yenoh.in. If that was not you, ignore this email.";

export const OUTSIDE = {
  "lead-thanks": {
    label: "Thank you, we got your message",
    to: "someone who sends the contact form on yenoh.in",
    subject: () => "We got your message",
    text: () =>
      "Hi,\n\nThank you for writing to Yenoh. We got your message, and someone from our team will get back to you soon.\n\nIf you want to add something, just reply to this email." + SIGN + formNote,
  },
  "creative-thanks": {
    label: "Thank you, we got your application",
    to: "someone who sends Join as Creative on yenoh.in",
    subject: () => "We got your application",
    text: () =>
      "Hi,\n\nThank you for wanting to work with Yenoh. We got your application. Our team will look at it and write to you if there is a match.\n\nIf you want to add something, just reply to this email." + SIGN + formNote,
  },
  "client-welcome": {
    label: "Welcome to Yenoh",
    to: "a new client, when their lead is marked Won",
    subject: () => "Welcome to Yenoh",
    text: () => "Hi,\n\nWelcome, and thank you for choosing Yenoh. We are happy to work with you.\n\nFor anything you need, just reply to this email." + SIGN,
  },
  "client-approved": {
    label: "Your design is approved",
    to: "the client, when a sample is approved on pages.yenoh.in",
    subject: () => "Your design is approved",
    text: ({ title, day }) =>
      `Hi,\n\nThank you. Your design "${title}" was approved${day ? ` on ${fmtDate(day)}` : ""}. Our team will take it from here.\n\nIf you did not approve it, please reply to this email.` + SIGN,
  },
};

// Sent only when someone in Desk presses Send.
export const BY_HAND = {
  "sample-link": ["Website sample link", "Samples > open a sample"],
  "work-ready": ["Your work is ready", "Tasks > open work that waits for a check > Approve"],
  "document-copy": ["Certificate or letter with its PDF", "Documents > open an issued document"],
  activation: ["Login and first password for a new person", "People > Add a team member"],
  "paper-link": ["Offer letter, proposal, agreement or invoice", "Clients > Proposals & invoices, or Team > Offer letters"],
  "password-reset": ["Link to choose a new password", "Login page > Forgot password"],
  "pay-slip": ["Pay slip to someone without a Desk login", "Pay > open a payment > Mark as paid"],
};
export const kindLabel = (k) =>
  TEAM[k]?.[0] ?? OUTSIDE[k]?.label ?? BY_HAND[k]?.[0] ?? k;

/* ---------------- Switches ---------------- */

export async function switches() {
  const saved = new Map((await all("SELECT kind, is_on FROM email_switches")).map((r) => [r.kind, Boolean(r.is_on)]));
  return Object.fromEntries([...Object.keys(TEAM).map((k) => [k, saved.get(k) ?? true]), ...Object.keys(OUTSIDE).map((k) => [k, saved.get(k) ?? false])]);
}
export async function isOn(kind) {
  const r = await get("SELECT is_on FROM email_switches WHERE kind = ?", kind);
  return r ? Boolean(r.is_on) : !(kind in OUTSIDE);
}

/* ---------------- The daily limit ---------------- */

// Resend's free plan allows 100 emails a day, sent and received together, and starts again at midnight UTC
// (5:30 in the morning in India). When it is used up, nothing goes out, not even answers from the Inbox.
// So automatic mail stops early and leaves room for people.
export const DAILY_LIMIT = () => Math.max(10, Number(process.env.EMAIL_DAILY_LIMIT) || 100);
const KEEP_FREE = () => Math.ceil(DAILY_LIMIT() * 0.2);
const OUTSIDE_AUTO_MAX = () => Math.ceil(DAILY_LIMIT() * 0.3); // a flood of fake form entries stops here
const utcMidnight = () => Math.floor(Date.now() / DAY) * DAY;

// About how many of today's emails are used. Each enquiry mail from the website is one received and two sent.
export async function usedToday(db = { get }) {
  const since = utcMidnight();
  const r = await db.get(
    `SELECT (SELECT COUNT(*) FROM email_log WHERE at >= ?1 AND status IN ('sending','sent','returned','spam')) AS auto,
       (SELECT COUNT(*) FROM mail_messages WHERE at >= ?1 AND direction = 'in') AS came,
       (SELECT COUNT(*) FROM mail_messages WHERE at >= ?1 AND direction = 'in' AND from_email LIKE '%@yenoh.in') AS site,
       (SELECT COALESCE(SUM(1 + json_array_length(cc_list)), 0) FROM mail_messages WHERE at >= ?1 AND direction = 'out' AND status = 'sent') AS answers`,
    since
  );
  return Number(r.auto) + Number(r.came) + 2 * Number(r.site) + Number(r.answers);
}
export const roomForAlerts = async () => (await usedToday()) < DAILY_LIMIT() - KEEP_FREE();

export const logEmail = ({ kind, to, subject, status, error = "", resendId = null, userId = null, about = "" }) =>
  run(
    "INSERT INTO email_log(kind, to_email, subject, status, error, resend_id, user_id, about, at) VALUES(?,?,?,?,?,?,?,?,?)",
    kind, to, subject.slice(0, 200), status, error.slice(0, 300), resendId, userId, about, Date.now()
  );

/* ---------------- Sending ---------------- */

// Hands one email to Resend. Returns { ok, id, error }.
export async function post(body) {
  try {
    const res = await fetch(process.env.RESEND_API_URL || "https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(body.attachments ? 25000 : 8000),
    });
    const data = await res.json().catch(() => null);
    if (res.ok) return { ok: true, id: data?.id ?? null };
    console.error("Email not sent:", res.status, data?.name ?? "");
    return { ok: false, error: /quota/.test(data?.name ?? "") ? "Resend's daily or monthly limit is used up" : `${res.status} ${data?.message ?? ""}`.trim() };
  } catch (e) {
    console.error("Email not sent:", e.message);
    return { ok: false, error: "Resend did not answer" };
  }
}

export const mailIsSetUp = () => Boolean(process.env.RESEND_API_KEY && process.env.MAIL_FROM);

// Outside mail goes out from hello@ on the same domain as Desk's alerts (mail.yenoh.in), so a problem there does
// not hurt grow@yenoh.in. Replies still go to grow@, which is the Inbox.
const outsideFrom = () => {
  const domain = process.env.MAIL_FROM.match(/@([\w.-]+)/)?.[1] ?? "mail.yenoh.in";
  return process.env.CLIENT_MAIL_FROM || `Yenoh <hello@${domain}>`;
};
const replyAddress = () => (process.env.INBOX_ADDRESS || "grow@yenoh.in").split(",")[0].trim();

export const cleanEmail = (v) => {
  const e = String(v ?? "").trim().toLowerCase();
  return e.length <= 254 && /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:".]+$/.test(e) ? e : "";
};

// Sends one email to somebody outside Desk.
//   auto: true when nobody pressed Send. Needs its switch on, and never sends the same kind twice to one address in a day.
//   ref:  the same ref is never sent twice (double click, or the website calling again)
// Returns { ok } or { ok: false, why } with why: setup, address, off, repeat, limit, failed.
export async function sendOutside({ kind, to, subject, text, ref = null, about = "", userId = null, attachments, auto = false, test = false }) {
  if (!mailIsSetUp()) return { ok: false, why: "setup" };
  const email = cleanEmail(to);
  if (!email || (!test && /[@.]yenoh\.in$/.test(email))) return { ok: false, why: "address" };
  if (auto && !(await isOn(kind))) return { ok: false, why: "off" };

  const row = await transaction(async (tx) => {
    if (ref && (await tx.get("SELECT id FROM email_log WHERE ref = ?", ref))) return { why: "repeat" };
    if (auto) {
      const again = await tx.get(
        "SELECT id FROM email_log WHERE to_email = ? AND kind = ? AND at > ? AND status != 'limit' AND subject NOT LIKE '[Test]%' LIMIT 1",
        email, kind, Date.now() - DAY
      );
      if (again) return { why: "repeat" };
    }
    const used = await usedToday(tx);
    const kinds = Object.keys(OUTSIDE);
    const autoToday = auto
      ? Number((await tx.get(`SELECT COUNT(*) AS n FROM email_log WHERE at >= ? AND status != 'limit' AND kind IN (${kinds.map(() => "?").join(",")})`, utcMidnight(), ...kinds)).n)
      : 0;
    const full = auto ? used >= DAILY_LIMIT() - KEEP_FREE() || autoToday >= OUTSIDE_AUTO_MAX() : used >= DAILY_LIMIT();
    if (full && !auto) return { why: "limit" };
    const r = await tx.run(
      "INSERT INTO email_log(kind, to_email, subject, status, ref, user_id, about, at) VALUES(?,?,?,?,?,?,?,?)",
      kind, email, subject.slice(0, 200), full ? "limit" : "sending", full ? null : ref, userId, about, Date.now()
    );
    return full ? { why: "limit" } : { id: r.id };
  });
  if (!row.id) return { ok: false, why: row.why };

  const r = await post({
    from: outsideFrom(), to: [email], reply_to: replyAddress(), subject, text,
    ...(auto ? { headers: { "Auto-Submitted": "auto-generated" } } : {}),
    ...(attachments ? { attachments } : {}),
  });
  // A failed one gives its ref back, so pressing Send again works.
  await run(
    "UPDATE email_log SET status = ?, error = ?, resend_id = ?, ref = CASE WHEN ? THEN ref ELSE NULL END WHERE id = ?",
    r.ok ? "sent" : "failed", (r.error ?? "").slice(0, 300), r.id ?? null, r.ok ? 1 : 0, row.id
  );
  return r.ok ? { ok: true } : { ok: false, why: "failed" };
}

// The automatic outside emails. Never throws: a mail problem must not break saving a lead or an approval.
export async function autoEmail(kind, { to, about = "", ref, ...details }) {
  try {
    const m = OUTSIDE[kind];
    const r = await sendOutside({ kind, to, subject: m.subject(details), text: m.text(details), ref, about, auto: true });
    const leadId = r.ok && about.match(/^lead:(\d+)$/)?.[1];
    if (leadId) await run("INSERT INTO lead_events(lead_id, kind, body, at) VALUES(?,'auto_email',?,?)", Number(leadId), m.label, Date.now());
    return r;
  } catch (e) {
    console.error("Automatic email problem:", kind, e.message);
    return { ok: false, why: "failed" };
  }
}

// What to tell the person who pressed Send.
export const SEND_ERRORS = {
  setup: "Email is not set up yet, so nothing was sent.",
  address: "That email address is not right.",
  repeat: "It was already sent.",
  limit: "Today's email limit is used up. Try again tomorrow after 5:30 in the morning.",
  failed: "It was not sent. Try again in a minute.",
};

/* ---------------- When a mail comes back ---------------- */

// Resend tells us when an address does not exist ("bounced") or someone pressed Spam ("complained").
// It stops sending to that address by itself; Desk shows it so the address can be corrected.
export async function markReturned(resendId, type) {
  const spam = type === "email.complained";
  const note = spam ? "They marked it as spam. Do not email them again." : "It came back. The address may be wrong.";
  const r = await run("UPDATE email_log SET status = ?, error = ? WHERE resend_id = ? AND status = 'sent'", spam ? "spam" : "returned", note, resendId);
  if (r.changes) return get("SELECT kind, to_email, user_id FROM email_log WHERE resend_id = ?", resendId);
  const m = await run("UPDATE mail_messages SET error = ? WHERE resend_id = ? AND direction = 'out' AND error = ''", note, resendId);
  if (!m.changes) return null;
  const row = await get("SELECT thread_id, to_list, user_id FROM mail_messages WHERE resend_id = ?", resendId);
  return { kind: "answer", to_email: JSON.parse(row.to_list)[0], user_id: row.user_id, link: `/inbox/${row.thread_id}` };
}
