// The Inbox: mail sent to grow@yenoh.in, read and answered inside Desk.
//
// Resend receives the mail and calls /api/mail/webhook. That call only says "a mail came", so Desk
// then asks Resend for the text and saves it. Mails are kept as plain text: no pictures, scripts or
// tracking from a stranger's email ever run inside Desk.
import crypto from "node:crypto";
import * as cheerio from "cheerio";
import { all, get, run, transaction } from "./db";
import { notify, peopleWho } from "./notify";
import { isOpen } from "./leads";

const API = () => (process.env.RESEND_API_BASE || "https://api.resend.com").replace(/\/$/, "");
const DAY = 864e5;
const BODY_MAX = 100000;

export const inboxAddresses = () =>
  (process.env.INBOX_ADDRESS || "grow@yenoh.in").split(",").map((a) => a.trim().toLowerCase()).filter(Boolean);
export const isOurs = (email) => inboxAddresses().includes(String(email).toLowerCase());
const inboxFrom = () => process.env.INBOX_FROM || `Yenoh <${inboxAddresses()[0]}>`;
export const inboxReady = () => Boolean(process.env.RESEND_INBOX_KEY && process.env.RESEND_WEBHOOK_SECRET);

/* ---------------- Talking to Resend ---------------- */

export async function resend(path, { method = "GET", body, headers = {} } = {}) {
  try {
    const res = await fetch(API() + path, {
      method,
      headers: { Authorization: `Bearer ${process.env.RESEND_INBOX_KEY}`, ...(body ? { "Content-Type": "application/json" } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
      cache: "no-store",
    });
    return { ok: res.ok, status: res.status, data: await res.json().catch(() => null) };
  } catch (e) {
    return { ok: false, status: 0, data: null, error: e.message };
  }
}

// Proves a call really came from Resend: it is signed with the webhook's secret and is under 5 minutes old.
export function webhookIsValid(raw, headers, now = Date.now()) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  const id = headers.get("svix-id") ?? headers.get("webhook-id");
  const time = headers.get("svix-timestamp") ?? headers.get("webhook-timestamp");
  const sent = headers.get("svix-signature") ?? headers.get("webhook-signature");
  if (!secret || !id || !time || !sent) return false;
  if (!/^\d+$/.test(time) || Math.abs(now / 1000 - Number(time)) > 300) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = crypto.createHmac("sha256", key).update(`${id}.${time}.${raw}`).digest();
  return sent.split(" ").some((part) => {
    const [version, value] = part.split(",");
    const given = Buffer.from(value ?? "", "base64");
    return version === "v1" && given.length === expected.length && crypto.timingSafeEqual(given, expected);
  });
}

/* ---------------- Reading a mail ---------------- */

// Names such as "=?UTF-8?B?...?=" are how mail carries Punjabi, Hindi and other letters.
const decodeWords = (s) =>
  s
    .replace(/(\?=)\s+(=\?)/g, "$1$2")
    .replace(/=\?([\w-]+)\?([BbQq])\?([^?]*)\?=/g, (whole, charset, how, text) => {
      try {
        const bytes =
          how.toUpperCase() === "B"
            ? Buffer.from(text, "base64")
            : Buffer.from(text.replace(/_/g, " ").replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))), "latin1");
        return new TextDecoder(charset).decode(bytes);
      } catch {
        return whole;
      }
    });

// "Riya Sharma <riya@example.com>" -> { name, email }
export function parseAddress(value) {
  const s = decodeWords(String(value ?? "")).replace(/[\r\n]+/g, " ").trim();
  const m = s.match(/^(.*?)<([^<>\s]+@[^<>\s]+)>\s*$/);
  const email = (m ? m[2] : s).toLowerCase();
  if (!/^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+$/.test(email) || email.length > 254) return null;
  return { name: m ? m[1].trim().replace(/^"(.*)"$/, "$1").trim().slice(0, 120) : "", email };
}
const addresses = (list) => (Array.isArray(list) ? list : list ? [list] : []).map(parseAddress).filter(Boolean);

export function htmlToText(html) {
  const $ = cheerio.load(String(html));
  $("script,style,head,title,template,noscript").remove();
  $("a[href]").each((_, a) => {
    const href = $(a).attr("href").trim();
    const label = $(a).text().trim();
    if (/^https?:\/\//i.test(href) && label && !label.includes(href)) $(a).append(` (${href.slice(0, 500)})`);
  });
  $("br").replaceWith("\n");
  $("li").prepend("• ");
  $("p,div,tr,li,h1,h2,h3,h4,h5,h6,blockquote,table").append("\n");
  $("td,th").append(" ");
  return $.root().text();
}
const tidy = (s) =>
  String(s)
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u00AD\u034F]/g, "")
    .replace(/[ \t\u00A0]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, BODY_MAX);

export const cleanSubject = (s) => decodeWords(String(s ?? "")).replace(/\s+/g, " ").trim().slice(0, 300);
const REPLY = /^\s*(re|aw|sv|fwd?|wg)\s*(\[\d+\])?\s*:\s*/i;
export function subjectKey(s) {
  let key = cleanSubject(s);
  while (REPLY.test(key)) key = key.replace(REPLY, "");
  return key.toLowerCase();
}

// Splits a mail into what the person wrote now and the older mails quoted under it.
export function splitQuote(body) {
  const at = body.search(/^(On [^\n]{5,300}(\n[^\n]{0,200})? wrote:|-{2,} ?Original Message ?-{2,}|_{20,}\nFrom: )/m);
  const quoted = body.search(/(\n>[^\n]*){3,}/);
  const cut = [at, quoted].filter((n) => n > 0).sort((a, b) => a - b)[0];
  return cut && body.slice(0, cut).trim() ? [body.slice(0, cut).trim(), body.slice(cut).trim()] : [body, ""];
}

const ids = (s) => String(s ?? "").match(/<[^<>\s]{3,300}>/g) ?? [];
const snippet = (body, n = 160) => {
  const s = splitQuote(body)[0].replace(/\s+/g, " ").trim();
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
};
// Resend writes times as ISO, or as "2026-12-25 08:00:00.123+00".
const time = (v) => {
  const s = String(v ?? "").trim().replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00");
  return Date.parse(s) || Date.now();
};

// Saves one received mail. Returns { ignored } when it is not for this inbox, { repeat } when it is already here.
//   announce: tell people about it and move its lead (off when loading older mail)
export async function saveIncoming(mail, { announce = true } = {}) {
  const head = Object.fromEntries(
    Object.entries(mail.headers ?? {}).map(([k, v]) => [k.toLowerCase(), Array.isArray(v) ? v.join(" ") : String(v ?? "")])
  );
  const to = addresses(mail.to);
  const cc = addresses(mail.cc);
  const reached = [...to, ...cc, ...addresses(mail.bcc), ...addresses(mail.received_for)];
  const from = parseAddress(mail.from) ?? parseAddress(head.from);
  if (!mail.id || !from || !reached.some((a) => isOurs(a.email))) return { ignored: true };
  // Desk's own alerts must never come back in as mail.
  const alerts = parseAddress(process.env.MAIL_FROM);
  if (head["x-yenoh-desk"] || (alerts && alerts.email === from.email && !isOurs(from.email))) return { ignored: true };
  from.name ||= parseAddress(head.from)?.name ?? "";

  const body = tidy(String(mail.text ?? "").trim() ? mail.text : htmlToText(String(mail.html ?? "").slice(0, 2e6)));
  const subject = cleanSubject(mail.subject);
  const replyTo = addresses(mail.reply_to).find((a) => a.email !== from.email) ?? null;
  // The website's enquiry mail is sent by us, with the visitor as the reply address. Talk to the visitor.
  const ours = isOurs(from.email);
  const contact = ours && replyTo ? { ...replyTo, name: replyTo.name || body.match(/^Name: (.{1,120})$/m)?.[1] || "" } : from;
  const auto =
    (head["auto-submitted"] && head["auto-submitted"].toLowerCase() !== "no") || /bulk|junk|list|auto/i.test(head.precedence ?? "");
  const auth = mail.authentication;
  const suspicious = Boolean(auth && (auth.dmarc === "fail" || (auth.spf === "fail" && auth.dkim === "fail")));
  const refs = [...new Set([...ids(head.references), ...ids(head["in-reply-to"])])].slice(-40);
  const files = (Array.isArray(mail.attachments) ? mail.attachments : [])
    // Pictures placed inside the text (logos in signatures) are left out; real attachments are kept.
    .filter((f) => f?.id && !(f.content_disposition === "inline" && f.content_id && /^image\//.test(f.content_type ?? "")))
    .slice(0, 30)
    .map((f) => ({ id: String(f.id), name: cleanSubject(f.filename) || "file", size: Number(f.size) || 0 }));
  const at = time(mail.created_at);
  const key = subjectKey(subject);

  const saved = await transaction(async (tx) => {
    const seen = await tx.get("SELECT thread_id FROM mail_messages WHERE resend_id = ?", mail.id);
    if (seen) return { repeat: true, threadId: seen.thread_id };

    // Same conversation: it answers a mail we have, or it is a "Re:" from the same person on the same subject.
    let thread = refs.length
      ? await tx.get(
          `SELECT t.* FROM mail_messages m JOIN mail_threads t ON t.id = m.thread_id
           WHERE m.message_id IN (${refs.map(() => "?").join(",")}) ORDER BY m.id DESC LIMIT 1`,
          ...refs
        )
      : null;
    if (!thread && key && (refs.length || ours || REPLY.test(subject))) {
      thread = await tx.get(
        `SELECT t.* FROM mail_messages m JOIN mail_threads t ON t.id = m.thread_id
         WHERE t.contact_email = ? AND m.subject_key = ? AND m.at > ? ORDER BY m.at DESC LIMIT 1`,
        contact.email, key, at - 90 * DAY
      );
    }
    const lead = thread?.lead_id
      ? await tx.get("SELECT * FROM leads WHERE id = ?", thread.lead_id)
      : await tx.get("SELECT * FROM leads WHERE lower(email) = ? ORDER BY stage IN ('won','lost'), id DESC LIMIT 1", contact.email);
    const fresh = !thread;
    if (!thread) {
      const r = await tx.run(
        "INSERT INTO mail_threads(subject, contact_email, contact_name, lead_id, last_at, created_at) VALUES(?,?,?,?,?,?)",
        subject, contact.email, contact.name, lead?.id ?? null, at, Date.now()
      );
      thread = { id: r.id, last_at: at, unread: 0 };
    }
    await tx.run(
      `INSERT INTO mail_messages(thread_id, direction, resend_id, message_id, refs, from_email, from_name, reply_to, to_list, cc_list,
         subject, subject_key, body, files, suspicious, at) VALUES(?,'in',?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      thread.id, mail.id, ids(mail.message_id)[0] ?? "", refs.join(" "), from.email, from.name, replyTo?.email ?? "",
      JSON.stringify(to.map((a) => a.email)), JSON.stringify(cc.map((a) => a.email)), subject, key, body, JSON.stringify(files), suspicious ? 1 : 0, at
    );
    if (at >= thread.last_at) {
      await tx.run("UPDATE mail_threads SET last_at = ?, last_dir = 'in', snippet = ?, done = 0 WHERE id = ?", at, snippet(body), thread.id);
    }
    await tx.run("UPDATE mail_threads SET unread = 1, lead_id = COALESCE(lead_id, ?) WHERE id = ?", lead?.id ?? null, thread.id);

    if (announce && lead && !ours && !auto) {
      const now = Date.now();
      const log = (kind, text) => tx.run("INSERT INTO lead_events(lead_id, kind, body, at) VALUES(?,?,?,?)", lead.id, kind, text, now);
      await log("email_in", snippet(body, 400));
      if (lead.stage === "contacted") {
        await tx.run("UPDATE leads SET stage = 'replied' WHERE id = ?", lead.id);
        await log("stage", "Moved to Replied");
      }
      await tx.run("UPDATE leads SET updated_at = ? WHERE id = ?", now, lead.id);
    }
    return { threadId: thread.id, lead, tell: fresh || !thread.unread };
  });

  // Only the bell, never an email: emailing about every email would use up Resend's daily limit.
  // The website already announces its own enquiries as new leads.
  if (announce && saved.tell && !auto && !(ours && saved.lead)) {
    const owner = saved.lead && isOpen(saved.lead.stage) ? saved.lead.assigned_to : null;
    const readers = await peopleWho("inbox");
    await notify(readers.includes(owner) ? owner : readers, {
      kind: "mail",
      title: `Email from ${contact.name || contact.email}`,
      body: [subject, snippet(body)].filter(Boolean).join("\n"),
      link: `/inbox/${saved.threadId}`,
      email: false,
    });
  }
  return saved;
}

// Gets one mail from Resend and saves it. Throws when Resend cannot give it, so the webhook is tried again later.
export async function receive(emailId, options) {
  const have = await get("SELECT thread_id FROM mail_messages WHERE resend_id = ?", emailId);
  if (have) return { repeat: true, threadId: have.thread_id };
  const r = await resend(`/emails/receiving/${encodeURIComponent(emailId)}?html_format=cid`);
  if (!r.ok || !r.data) throw new Error(`Resend did not give mail ${emailId} (${r.status || r.error})`);
  return saveIncoming({ ...r.data, id: r.data.id || emailId }, options);
}

// Looks through what Resend still holds and saves anything Desk does not have yet.
// Used by the "Check for new mail" button, and every morning in case a webhook call was missed.
export async function importRecent({ days = 0, max = 40, announce = false } = {}) {
  const since = days ? `&start_date=${new Date(Date.now() - days * DAY).toISOString().slice(0, 10)}` : "";
  const missing = [];
  let after = "";
  for (let page = 0; page < 5; page++) {
    const r = await resend(`/emails/receiving?limit=100${since}${after}`);
    if (!r.ok) return { ok: false, status: r.status, added: 0 };
    const list = (r.data?.data ?? []).filter((m) => [...addresses(m.to), ...addresses(m.cc), ...addresses(m.bcc), ...addresses(m.received_for)].some((a) => isOurs(a.email)));
    if (list.length) {
      const have = new Set(
        (await all(`SELECT resend_id FROM mail_messages WHERE resend_id IN (${list.map(() => "?").join(",")})`, ...list.map((m) => m.id))).map((x) => x.resend_id)
      );
      missing.push(...list.filter((m) => !have.has(m.id)));
    }
    const last = r.data?.data?.at(-1)?.id;
    if (!r.data?.has_more || !last || missing.length >= max) break;
    after = `&after=${encodeURIComponent(last)}`;
  }
  // The newest ones, saved oldest first so conversations build up in the right order.
  const batch = missing.slice(0, max).reverse();
  let added = 0;
  let failed = 0;
  for (const m of batch) {
    try {
      const r = await receive(m.id, { announce });
      if (!r.repeat && !r.ignored) added++;
    } catch (e) {
      failed++;
      console.error("Mail not loaded:", e.message);
    }
  }
  return { ok: true, added, failed, more: missing.length > batch.length };
}

/* ---------------- Answering ---------------- */

export const replyTarget = (m) => m.reply_to || m.from_email;
export const replySubject = (m) => (isOurs(m.from_email) ? (/application/i.test(m.subject) ? "Your application to Yenoh" : "Your enquiry to Yenoh") : `Re: ${m.subject.replace(REPLY, "") || "your email"}`);
export const replyStart = (m, contactName, userName) => {
  const first = (contactName || "").split(/\s+/)[0];
  return `Hi${first ? ` ${first}` : ""},\n\n\n\n${userName}\nYenoh · yenoh.in`;
};

// Everyone else who was on the mail, for "also send to". The website's enquiry mail goes to our own people, so nobody there.
export const others = (m) => {
  if (isOurs(m.from_email)) return [];
  const skip = new Set([replyTarget(m), m.from_email]);
  return [...new Set([...JSON.parse(m.to_list), ...JSON.parse(m.cc_list)])].filter((a) => !skip.has(a) && !isOurs(a)).slice(0, 20);
};

const wrote = (m) =>
  `On ${new Date(Number(m.at)).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}, ${m.from_name || m.from_email} wrote:\n` +
  splitQuote(m.body)[0].slice(0, 5000).split("\n").map((l) => `> ${l}`).join("\n");

// Sends a saved answer. The same key goes with every try, so Resend never delivers it twice.
export async function deliver(id) {
  const m = await get("SELECT * FROM mail_messages WHERE id = ? AND direction = 'out'", id);
  const parent = await get("SELECT * FROM mail_messages WHERE id = ?", m.answers);
  const known = !isOurs(parent.from_email); // the visitor never saw the website's own mail, so do not quote it
  const refs = [...ids(parent.refs), ...ids(parent.message_id)].slice(-20);
  const cc = JSON.parse(m.cc_list);
  const r = await resend("/emails", {
    method: "POST",
    headers: { "Idempotency-Key": `desk-${m.client_ref}` },
    body: {
      from: inboxFrom(),
      to: JSON.parse(m.to_list),
      ...(cc.length ? { cc } : {}),
      subject: m.subject,
      text: known ? `${m.body}\n\n${wrote(parent)}` : m.body,
      ...(known && parent.message_id ? { headers: { "In-Reply-To": parent.message_id, References: refs.join(" ") } } : {}),
    },
  });
  if (!r.ok || !r.data?.id) {
    // 4xx means Resend said no. Anything else means we cannot be sure it did not go out.
    const refused = r.status >= 400 && r.status < 500 && r.status !== 409;
    const why = /quota/.test(r.data?.name ?? "")
      ? "Resend's limit is used up. Try again tomorrow, or upgrade Resend."
      : refused
        ? `Resend refused it: ${String(r.data?.message ?? r.status).slice(0, 200)}`
        : "Resend did not confirm it, so it may or may not have gone out. Trying again will not send it twice.";
    console.error("Answer not sent:", r.status, r.data?.name ?? r.error ?? "");
    await run("UPDATE mail_messages SET status = ?, error = ? WHERE id = ?", refused ? "refused" : "unsure", why, id);
    return false;
  }
  const now = Date.now();
  await transaction(async (tx) => {
    await tx.run("UPDATE mail_messages SET status = 'sent', error = '', resend_id = ?, at = ? WHERE id = ?", r.data.id, now, id);
    await tx.run("UPDATE mail_threads SET last_at = ?, last_dir = 'out', snippet = ?, done = 0 WHERE id = ?", now, snippet(m.body), m.thread_id);
    const lead = await tx.get("SELECT l.* FROM mail_threads t JOIN leads l ON l.id = t.lead_id WHERE t.id = ?", m.thread_id);
    if (!lead) return;
    const log = (kind, text) => tx.run("INSERT INTO lead_events(lead_id, user_id, kind, body, at) VALUES(?,?,?,?,?)", lead.id, m.user_id, kind, text, now);
    await log("email", snippet(m.body, 1000));
    if (lead.stage === "new") {
      await tx.run("UPDATE leads SET stage = 'contacted' WHERE id = ?", lead.id);
      await log("stage", "Moved to Contacted");
    }
    await tx.run("UPDATE leads SET updated_at = ? WHERE id = ?", now, lead.id);
  });
  return true;
}

// An answer can be tried again when it failed, or when it has been "sending" for 2 minutes. If we are not sure
// whether it went out, only within 23 hours, because that is how long Resend remembers the key.
export const canRetry = (m, now = Date.now()) =>
  m.status === "refused" ||
  (m.status === "unsure" && now - m.at < 23 * 36e5) ||
  (m.status === "sending" && now - m.at > 12e4 && now - m.at < 23 * 36e5);

/* ---------------- Counts and the morning reminder ---------------- */

export const unreadMail = async () => (await get("SELECT COUNT(*) AS n FROM mail_threads WHERE unread = 1 AND done = 0")).n;

// Safe to run twice in a day.
export async function remindMail(day) {
  const { n } = await get("SELECT COUNT(*) AS n FROM mail_threads WHERE done = 0 AND last_dir = 'in' AND last_at < ?", Date.now() - 12 * 36e5);
  if (!n) return 0;
  const told = new Set((await all("SELECT user_id FROM notifications WHERE day = ? AND kind = 'mail-reminder'", day)).map((r) => r.user_id));
  const people = (await peopleWho("inbox")).filter((id) => !told.has(id));
  if (people.length === 0) return 0;
  await notify(people, {
    kind: "mail-reminder",
    title: n === 1 ? "1 email is waiting for an answer" : `${n} emails are waiting for an answer`,
    body: "Answer them in the Inbox, or mark them done.",
    link: "/inbox",
  });
  return people.length;
}
