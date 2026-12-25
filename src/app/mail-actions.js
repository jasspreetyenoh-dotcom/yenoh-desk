"use server";

// What people do in the Inbox (see src/lib/mail.js).
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { get, run, transaction } from "@/lib/db";
import { requireCan } from "@/lib/auth";
import { can } from "@/lib/roles";
import { cleanSubject, subjectKey, replyTarget, replyStart, others, isOurs, deliver, canRetry, importRecent, inboxReady, splitQuote } from "@/lib/mail";

const int = (fd, k) => {
  const n = Number(fd.get(k));
  return Number.isInteger(n) && n > 0 ? n : 0;
};
const back = (id, q = "") => {
  revalidatePath("/", "layout");
  redirect(`/inbox/${id}${q}`);
};
// For the buttons that make or show a lead.
async function withLeads() {
  const user = await requireCan("inbox");
  if (!can(user, "leads")) redirect("/inbox");
  return user;
}
async function mustThread(fd) {
  const id = int(fd, "id");
  const t = id && (await get("SELECT * FROM mail_threads WHERE id = ?", id));
  if (!t) redirect("/inbox");
  return t;
}

// Called when a conversation is opened. A mail that arrived after the page was drawn stays unread.
export async function markRead(threadId, lastMessageId) {
  await requireCan("inbox");
  await run(
    `UPDATE mail_threads SET unread = 0 WHERE id = ? AND NOT EXISTS
       (SELECT 1 FROM mail_messages WHERE thread_id = ? AND direction = 'in' AND id > ?)`,
    Number(threadId) || 0, Number(threadId) || 0, Number(lastMessageId) || 0
  );
}

export async function sendReply(fd) {
  const user = await requireCan("inbox");
  const t = await mustThread(fd);
  if (!inboxReady()) back(t.id, "?error=off");
  // The answer goes to the mail that was on screen, even if a newer one from someone else just came in.
  const m = await get("SELECT * FROM mail_messages WHERE id = ? AND thread_id = ? AND direction = 'in'", int(fd, "message"), t.id);
  const ref = String(fd.get("ref") ?? "");
  if (!m || !/^[0-9a-f-]{36}$/.test(ref)) back(t.id);
  if (isOurs(replyTarget(m))) back(t.id, "?error=self");
  const body = String(fd.get("body") ?? "").replace(/\r\n?/g, "\n").trim().slice(0, 20000);
  if (!body || body === replyStart(m, t.contact_name, user.name).trim()) back(t.id, "?error=empty");
  const subject = cleanSubject(fd.get("subject")) || "Yenoh";
  const cc = fd.get("cc") === "on" ? others(m) : [];
  const r = await run(
    `INSERT INTO mail_messages(thread_id, direction, from_email, from_name, to_list, cc_list, subject, subject_key, body, status, answers, client_ref, user_id, at)
     VALUES(?,'out',?,?,?,?,?,?,?,'sending',?,?,?,?) ON CONFLICT(client_ref) DO NOTHING`,
    t.id, "", user.name, JSON.stringify([replyTarget(m)]), JSON.stringify(cc), subject, subjectKey(subject), body, m.id, ref, user.id, Date.now()
  );
  if (r.changes === 0) {
    // A double click: the first one already went, so show how that one ended.
    const first = await get("SELECT status FROM mail_messages WHERE client_ref = ?", ref);
    back(t.id, first?.status === "sent" ? "?sent=1" : first?.status === "sending" ? "" : "?error=send");
  }
  const ok = await deliver(r.id);
  back(t.id, ok ? "?sent=1" : "?error=send");
}

export async function retryReply(fd) {
  await requireCan("inbox");
  const m = await get("SELECT * FROM mail_messages WHERE id = ? AND direction = 'out'", int(fd, "id"));
  if (!m) redirect("/inbox");
  if (!inboxReady()) back(m.thread_id, "?error=off");
  if (!canRetry(m)) back(m.thread_id);
  // A refused mail certainly did not go out, so it gets a new key. Otherwise the same key stops a second copy.
  const claimed = await run(
    "UPDATE mail_messages SET status = 'sending', client_ref = ? WHERE id = ? AND status = ? AND client_ref = ?",
    m.status === "refused" ? crypto.randomUUID() : m.client_ref, m.id, m.status, m.client_ref
  );
  if (claimed.changes === 0) back(m.thread_id);
  const ok = await deliver(m.id);
  back(m.thread_id, ok ? "?sent=1" : "?error=send");
}

// Throws away an answer that was refused, so it can be written again.
export async function dropReply(fd) {
  await requireCan("inbox");
  const m = await get("SELECT id, thread_id FROM mail_messages WHERE id = ? AND direction = 'out'", int(fd, "id"));
  if (!m) redirect("/inbox");
  await run("DELETE FROM mail_messages WHERE id = ? AND direction = 'out' AND status = 'refused'", m.id);
  back(m.thread_id);
}

export async function setDone(fd) {
  await requireCan("inbox");
  const t = await mustThread(fd);
  const done = fd.get("done") === "1";
  await run("UPDATE mail_threads SET done = ?, unread = 0 WHERE id = ?", done ? 1 : 0, t.id);
  revalidatePath("/", "layout");
  redirect(done ? "/inbox?finished=1" : `/inbox/${t.id}`);
}

export async function markAllMailRead() {
  await requireCan("inbox");
  await run("UPDATE mail_threads SET unread = 0 WHERE unread = 1");
  revalidatePath("/", "layout");
  redirect("/inbox");
}

export async function linkLead(fd) {
  await withLeads();
  const t = await mustThread(fd);
  const lead = await get("SELECT id FROM leads WHERE id = ?", int(fd, "lead_id"));
  await run("UPDATE mail_threads SET lead_id = ? WHERE id = ?", lead?.id ?? null, t.id);
  back(t.id);
}

// Makes a new lead from the person who wrote.
export async function leadFromMail(fd) {
  const user = await withLeads();
  const t = await mustThread(fd);
  const first = await get("SELECT subject, body FROM mail_messages WHERE thread_id = ? AND direction = 'in' ORDER BY at, id LIMIT 1", t.id);
  const now = Date.now();
  const id = await transaction(async (tx) => {
    const fresh = await tx.get("SELECT lead_id FROM mail_threads WHERE id = ?", t.id);
    if (fresh.lead_id) return fresh.lead_id;
    const answered = await tx.get("SELECT 1 FROM mail_messages WHERE thread_id = ? AND direction = 'out' AND status = 'sent' LIMIT 1", t.id);
    const details = [first?.subject, first && splitQuote(first.body)[0]].filter(Boolean).join("\n\n").slice(0, 5000);
    const r = await tx.run(
      `INSERT INTO leads(name, email, source, details, stage, assigned_to, created_by, created_at, updated_at) VALUES(?,?,'Email',?,?,?,?,?,?)`,
      t.contact_name || t.contact_email, t.contact_email, details, answered ? "contacted" : "new", user.id, user.id, now, now
    );
    await tx.run("INSERT INTO lead_events(lead_id, user_id, kind, body, at) VALUES(?,?,'created','Made from an email',?)", r.id, user.id, now);
    await tx.run("UPDATE mail_threads SET lead_id = ? WHERE lead_id IS NULL AND contact_email = ?", r.id, t.contact_email);
    return r.id;
  });
  revalidatePath("/", "layout");
  redirect(`/leads/${id}?added=1`);
}

export async function checkMail() {
  await requireCan("inbox");
  if (!inboxReady()) redirect("/inbox");
  const r = await importRecent();
  revalidatePath("/", "layout");
  redirect(r.ok ? `/inbox?added=${r.added}${r.more ? "&more=1" : ""}${r.failed ? `&failed=${r.failed}` : ""}` : `/inbox?error=${[401, 403].includes(r.status) ? "key" : "resend"}`);
}
