"use server";

// Offer letters (owner), and proposals, agreements and invoices (owner, and leads the owner gave access).
// The buttons of the person who gets the link are in src/app/p/actions.js.
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { get, run, transaction } from "@/lib/db";
import { canPaper, requireOwner, requireUser } from "@/lib/auth";
import { checkAsset } from "@/lib/documents/sanitize";
import { sendOutside } from "@/lib/emails";
import { METHODS, cleanUpi, isDay, readRupees, rupees } from "@/lib/payMath";
import { today } from "@/lib/time";
import { PAPERS, isPaperKind, paperPath, paperTitle, readPaper } from "@/lib/papers/kinds";
import { deletePaper, draftFrom, getPaper, linkOf, logPaper, newVersionOf, pdfResponse, saveAnswer, saveBusiness, saveDraft, sendPaper, startPaper, tellTeam } from "@/lib/papers/service";

const str = (fd, k, max = 200) => String(fd.get(k) ?? "").replace(/\r\n?/g, "\n").trim().slice(0, max);
const int = (fd, k) => {
  const n = Number(fd.get(k));
  return Number.isInteger(n) && n > 0 ? n : 0;
};
const go = (p, q = "") => {
  revalidatePath("/", "layout");
  redirect(`${paperPath(p)}${q}`);
};
const problem = (words) => `?error=${encodeURIComponent(words.slice(0, 700))}`;

// The paper in the form, only for someone who may touch that kind.
async function mine(fd) {
  const user = await requireUser();
  const p = await getPaper(int(fd, "id"));
  if (!p || !canPaper(user, p.kind)) redirect("/");
  return { user, p };
}

/* ---------------- Drafts ---------------- */

export async function newPaper(fd) {
  const user = await requireUser();
  const kind = str(fd, "kind", 20);
  if (!isPaperKind(kind) || !canPaper(user, kind)) redirect("/");
  // The list on the page holds clients and leads together: "client:4", "lead:9" or nothing for someone new.
  const [, what, n] = /^(client|lead):(\d+)$/.exec(str(fd, "for", 30)) ?? [];
  const id = await startPaper({
    kind, userId: user.id, isTest: fd.get("is_test") === "on", name: str(fd, "name", 120).replace(/\s+/g, " "),
    clientId: what === "client" ? Number(n) : 0, leadId: what === "lead" ? Number(n) : 0,
  });
  go({ kind, id });
}

export async function nextPaper(fd) {
  const { user, p } = await mine(fd);
  const kind = str(fd, "kind", 20);
  if (!isPaperKind(kind) || !canPaper(user, kind) || ["draft", "issuing"].includes(p.status)) go(p);
  const id = await draftFrom(kind, p, user.id);
  if (!id) go(p);
  go({ kind, id });
}

export async function changePaper(fd) {
  const { user, p } = await mine(fd);
  if (["draft", "issuing"].includes(p.status)) go(p);
  const id = await newVersionOf(p, user.id);
  go({ kind: p.kind, id });
}

export async function savePaper(fd) {
  const { user, p } = await mine(fd);
  if (p.status !== "draft") go(p, problem("It was already made, so it cannot be changed. Make a new version instead."));
  const input = Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string"));
  const { data, errors } = readPaper(p.kind, input);
  await saveDraft(p, data, fd.get("is_test") === "on", user.id);
  go(p, errors.length ? problem(errors.join("\n")) : "?saved=1#preview");
}

export async function removePaper(fd) {
  const { p } = await mine(fd);
  if (!(await deletePaper(p))) go(p, problem("A real paper that was made cannot be deleted. Cancel it instead."));
  revalidatePath("/", "layout");
  redirect(p.kind === "offer" ? "/offers?deleted=1" : "/papers?deleted=1");
}

/* ---------------- Sending ---------------- */

export async function makePaper(fd) {
  const { user, p } = await mine(fd);
  if (fd.get("sure") !== "on") go(p, problem("Tick the box to say you checked it."));
  const out = await sendPaper(p.id, user.id);
  if (out.error) go(p, problem(out.error));
  if (user.role !== "owner") await tellTeam(p, `${PAPERS[p.kind].title} ${out.number} was made`, `${user.name} made it for ${p.name}.`);
  go(p, "?made=1");
}

// Resend does not allow mail to people who never wrote to Yenoh, and that is what the Lead finder's leads are.
async function neverWrote(p) {
  if (!p.lead_id) return false;
  const l = await get("SELECT source, (SELECT COUNT(*) FROM mail_threads t JOIN mail_messages m ON m.thread_id = t.id WHERE t.lead_id = leads.id AND m.direction = 'in') AS wrote FROM leads WHERE id = ?", p.lead_id);
  return l?.source === "Lead finder" && !Number(l.wrote);
}

export async function emailPaper(fd) {
  const { user, p } = await mine(fd);
  if (!["sent", "changes", "accepted"].includes(p.status) || p.is_test) go(p, "?problem=closed#send");
  if (await neverWrote(p)) go(p, "?problem=cold#send");
  const ref = str(fd, "ref", 40), title = paperTitle(p.kind, p.data), file = await pdfResponse(p);
  if (!file.ok) go(p, "?problem=failed#send");
  const r = await sendOutside({
    kind: "paper-link", to: fd.get("to"), subject: `${title} from Yenoh (${p.number})`,
    text: `Hi,\n\nYour ${title.toLowerCase()} from Yenoh is ready.\n\n${p.kind === "invoice" ? "See it and pay here" : "Read it and answer here"}:\n${linkOf(p)}\n\nThe PDF is attached too. For any question, just reply to this email.\n\nYenoh\nyenoh.in`,
    attachments: [{ filename: "Yenoh.pdf", content: Buffer.from(await file.arrayBuffer()).toString("base64") }],
    ref: /^[0-9a-f-]{36}$/.test(ref) ? `send:${ref}` : null, about: `paper:${p.id}`, userId: user.id,
  });
  if (r.ok) await logPaper({ run }, p.id, `Emailed to ${str(fd, "to", 254).toLowerCase()}`, user.id);
  go(p, `${r.ok || r.why === "repeat" ? "?emailed=1" : `?problem=${r.why}`}#send`);
}

export async function cancelPaper(fd) {
  const { user, p } = await mine(fd);
  const reason = str(fd, "reason", 300);
  if (!reason) go(p, problem("Write a short reason."));
  if (Number(p.paid) > 0) go(p, problem("Money is written down on this invoice. Remove those payments first."));
  await transaction(async (tx) => {
    const r = await tx.run(
      "UPDATE papers SET status = 'cancelled', cancel_reason = ?, updated_at = ? WHERE id = ? AND status IN ('sent','changes','accepted','declined') AND NOT EXISTS(SELECT 1 FROM paper_payments y WHERE y.paper_id = papers.id)",
      reason, Date.now(), p.id
    );
    if (r.changes) await logPaper(tx, p.id, `Cancelled: ${reason}`, user.id);
  });
  go(p);
}

// They answered on WhatsApp or on paper, and someone in Desk writes it down.
export async function writeAnswer(fd) {
  const { user, p } = await mine(fd);
  const status = str(fd, "answer", 20);
  if (!["accepted", "changes", "declined"].includes(status)) go(p);
  await saveAnswer(p, { status, note: str(fd, "note", 500), userId: user.id });
  go(p);
}

/* ---------------- Money on an invoice ---------------- */

export async function addPayment(fd) {
  const { user, p } = await mine(fd);
  const amount = readRupees(fd.get("amount")), day = str(fd, "paid_on", 10), method = str(fd, "method", 30);
  if (p.kind !== "invoice" || p.status !== "sent") go(p);
  if (!amount) go(p, problem("Write the amount in whole rupees, like 5000."));
  if (!isDay(day) || day > today()) go(p, problem("Check the date of the payment."));
  if (!METHODS.includes(method)) go(p);
  const why = await transaction(async (tx) => {
    // The form says how much was received when it was opened. A double click, or two people at once, cannot write the same money down twice.
    const paid = Number((await tx.get("SELECT COALESCE(SUM(amount), 0) AS n FROM paper_payments WHERE paper_id = ?", p.id)).n);
    if (paid !== int(fd, "paid")) {
      const last = await tx.get("SELECT * FROM paper_payments WHERE paper_id = ? ORDER BY id DESC LIMIT 1", p.id);
      return last && Number(last.user_id) === user.id && Number(last.amount) === amount && last.paid_on === day && Date.now() - Number(last.at) < 15000
        ? "same" : "The payments changed while this page was open. Check the list before you write this one down.";
    }
    if (amount > Number(p.total) - paid) return `Only ${rupees(Number(p.total) - paid)} is left to pay on this invoice.`;
    await tx.run("INSERT INTO paper_payments(paper_id, amount, method, ref, paid_on, user_id, at) VALUES(?,?,?,?,?,?,?)", p.id, amount, method, str(fd, "ref", 60), day, user.id, Date.now());
    await logPaper(tx, p.id, `Received ${rupees(amount)} by ${method}`, user.id);
    return "";
  });
  if (why === "same") go(p, "?paid=1#money");
  if (why) go(p, problem(why));
  if (user.role !== "owner") await tellTeam(p, `${p.name} paid ${rupees(amount)}`, `${user.name} wrote it down on invoice ${p.number}.`);
  go(p, "?paid=1#money");
}

export async function removePayment(fd) {
  const { user, p } = await mine(fd);
  const y = await get("SELECT * FROM paper_payments WHERE id = ? AND paper_id = ?", int(fd, "payment_id"), p.id);
  if (y)
    await transaction(async (tx) => {
      const r = await tx.run("DELETE FROM paper_payments WHERE id = ?", y.id);
      if (r.changes) await logPaper(tx, p.id, `Removed the payment of ${rupees(Number(y.amount))} from ${y.paid_on}`, user.id);
    });
  go(p, "#money");
}

/* ---------------- Links to clients, and settings ---------------- */

// Puts the whole row (proposal, agreement, invoices) under one client.
export async function linkClient(fd) {
  const { user, p } = await mine(fd);
  const c = await get("SELECT id, name FROM clients WHERE id = ?", int(fd, "client_id"));
  if (!c || p.kind === "offer") go(p);
  await run("UPDATE papers SET client_id = ? WHERE chain_id = ? AND kind != 'offer'", c.id, p.chain_id);
  await logPaper({ run }, p.id, `Put under client ${c.name}`, user.id);
  go(p);
}

export async function saveBusinessDetails(fd) {
  await requireOwner();
  const input = Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string"));
  if (String(input.upi ?? "").trim() && !cleanUpi(input.upi)) redirect("/papers/business?error=upi");
  input.upi = cleanUpi(input.upi);
  const file = fd.get("signature");
  let picture = null;
  if (file && typeof file === "object" && file.size > 0) {
    const a = file.size > 600_000 ? { error: 1 } : checkAsset(file.name, Buffer.from(await file.arrayBuffer()));
    if (a.error || !["image/png", "image/jpeg", "image/webp"].includes(a.mime)) redirect("/papers/business?error=signature");
    picture = { data: a.data, mime: a.mime };
  }
  await saveBusiness(input, picture);
  revalidatePath("/", "layout");
  redirect("/papers/business?saved=1");
}

export async function setPaperAccess(fd) {
  await requireOwner();
  const u = await get("SELECT id, role FROM users WHERE id = ?", int(fd, "id"));
  if (!u || u.role === "owner") redirect("/team");
  await run("UPDATE users SET paper_access = ? WHERE id = ?", fd.get("paper_access") === "on" && u.role === "lead" ? 1 : 0, u.id);
  revalidatePath("/", "layout");
  redirect(`/team/${u.id}?saved=1`);
}
