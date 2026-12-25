// Database work for offer letters, proposals, agreements and invoices. Pages and actions check who is allowed
// first (see canPaper in auth.js). Names in papers(...): see PAPER_SCHEMA in db.js.
import crypto from "node:crypto";
import { all, get, run, transaction } from "@/lib/db";
import { addDays, today, weekday } from "@/lib/time";
import { rupees } from "@/lib/payMath";
import { APP_URL, notify, ownerIds } from "@/lib/notify";
import { BUSINESS, BUSINESS_START, NEXT, PAPERS, missingIn, paperFrom, paperPath, paperTitle, startOf, totalOf } from "./kinds";
import { drawPaper } from "./draw";
import { renderErrorText } from "@/lib/documents/browser";

const parse = (json) => { try { return JSON.parse(json || "{}") || {}; } catch { return {}; } };

// Everything about a paper except the heavy files.
const COLUMNS = `p.id, p.kind, p.status, p.number, p.name, p.data, p.is_test, p.client_id, p.lead_id, p.user_id, p.chain_id, p.from_id, p.replaces_id,
  p.total, p.due, p.valid_until, p.token, p.opened_at, p.answer_name, p.answer_note, p.answered_at, p.answer_by, p.cancel_reason,
  p.created_by, p.created_at, p.sent_at, p.updated_at, p.pdf IS NOT NULL AS has_pdf, p.signed_pdf IS NOT NULL AS has_signed,
  (SELECT COALESCE(SUM(amount), 0) FROM paper_payments y WHERE y.paper_id = p.id) AS paid`;
const open = (row) => row && { ...row, data: parse(row.data) };

export const getPaper = async (id) => open(await get(`SELECT ${COLUMNS} FROM papers p WHERE p.id = ?`, id));
export const paperByToken = async (token) =>
  /^[A-Za-z0-9_-]{24}$/.test(token ?? "") ? open(await get(`SELECT ${COLUMNS} FROM papers p WHERE p.token = ? AND p.status != 'issuing'`, token)) : null;
export const logPaper = (db, id, what, userId = null) =>
  db.run("INSERT INTO paper_log(paper_id, what, user_id, at) VALUES(?,?,?,?)", id, what.slice(0, 600), userId, Date.now());
export const paperLog = (id) => all("SELECT l.*, u.name AS who FROM paper_log l LEFT JOIN users u ON u.id = l.user_id WHERE l.paper_id = ? ORDER BY l.id DESC LIMIT 100", id);
export const paymentsOf = (id) => all("SELECT y.*, u.name AS who FROM paper_payments y LEFT JOIN users u ON u.id = y.user_id WHERE y.paper_id = ? ORDER BY y.paid_on, y.id", id);
export const linkOf = (p) => (p.token ? `${APP_URL()}/p/${p.token}` : "");

// Newest first. kinds: which ones; more: extra SQL with its values.
export const listPapers = async (kinds, more = "", ...args) =>
  (await all(
    `SELECT ${COLUMNS}, c.name AS client FROM papers p LEFT JOIN clients c ON c.id = p.client_id
     WHERE p.kind IN (${kinds.map(() => "?").join(",")}) ${more} ORDER BY p.id DESC LIMIT 400`,
    ...kinds, ...args
  )).map(open);
export const chainOf = (p) => listPapers([p.kind === "offer" ? "offer" : "proposal", "agreement", "invoice"], "AND p.chain_id = ?", p.chain_id).then((l) => l.reverse());

/* ---------------- Business details ---------------- */

export async function businessDetails() {
  const row = await get("SELECT data, signature, signature_mime FROM paper_business WHERE id = 1");
  return {
    ...BUSINESS_START, ...parse(row?.data),
    signature: row?.signature ? `data:${row.signature_mime};base64,${Buffer.from(row.signature).toString("base64")}` : "",
  };
}
export async function saveBusiness(input, picture) {
  const data = Object.fromEntries(Object.entries(BUSINESS).map(([k, f]) => [k, String(input[k] ?? "").replace(/\s+/g, " ").trim().slice(0, f.max)]));
  data.next_invoice = Math.min(9_999_999, Math.max(1, Math.floor(Number(input.next_invoice)) || 1));
  await run(
    "INSERT INTO paper_business(id, data, updated_at) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at",
    JSON.stringify(data), Date.now()
  );
  if (picture) await run("UPDATE paper_business SET signature = ?, signature_mime = ? WHERE id = 1", picture.data, picture.mime);
}

/* ---------------- Making and changing drafts ---------------- */

const copies = (d) => ({ name: d.name ?? "", total: totalOf(d), due: d.due ?? "", valid_until: d.valid_until ?? "" });

export async function insertDraft({ kind, data, userId, clientId = null, leadId = null, from = null, replaces = null, isTest = 0 }) {
  return transaction(async (tx) => {
    const now = Date.now(), c = copies(data);
    // A double click opens the draft that the first click just made.
    const twin = await tx.get(
      `SELECT id FROM papers WHERE status = 'draft' AND created_at = updated_at AND created_at > ? AND kind = ? AND name = ? AND created_by = ?
         AND from_id IS ? AND replaces_id IS ? AND client_id IS ? AND lead_id IS ? ORDER BY id DESC LIMIT 1`,
      now - 10000, kind, c.name, userId, from?.id ?? null, replaces?.id ?? null, clientId, leadId
    );
    if (twin) return Number(twin.id);
    const r = await tx.run(
      `INSERT INTO papers(kind, name, data, total, due, valid_until, is_test, client_id, lead_id, from_id, replaces_id, chain_id, created_by, created_at, updated_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      kind, c.name, JSON.stringify(data), c.total, c.due, c.valid_until, isTest ? 1 : 0, clientId, leadId, from?.id ?? null, replaces?.id ?? null, (from ?? replaces)?.chain_id ?? null, userId, now, now
    );
    if (!from && !replaces) await tx.run("UPDATE papers SET chain_id = id WHERE id = ?", r.id);
    await logPaper(tx, r.id, replaces ? `Started as a new version of ${replaces.number}` : from ? `Started from ${PAPERS[from.kind].title.toLowerCase()} ${from.number ?? ""}`.trim() : "Started", userId);
    return r.id;
  });
}

// A new draft for a client, a lead or someone new, with everything Desk already knows filled in.
export async function startPaper({ kind, clientId, leadId, name, isTest, userId }) {
  const data = startOf(kind, today());
  let client = null, lead = null;
  if (kind !== "offer" && clientId) client = await get("SELECT * FROM clients WHERE id = ?", clientId);
  if (kind !== "offer" && !client && leadId) lead = await get("SELECT * FROM leads WHERE id = ?", leadId);
  if (client) {
    // The last paper of this client knows the address and the right person better than the client's page does.
    const last = (await listPapers(["proposal", "agreement", "invoice"], "AND p.client_id = ?", client.id))[0]?.data ?? {};
    Object.assign(data, { person: last.person ?? "", phone: last.phone ?? "", address: last.address ?? "", country: last.country ?? "", email: client.email || last.email || "", name: client.name });
  } else if (lead) Object.assign(data, { name: lead.name, person: lead.person, email: lead.email, phone: lead.phone, address: lead.city });
  else data.name = name;
  if (client || lead) {
    const s = await all(
      `SELECT s.name FROM ${client ? "client_services x" : "lead_services x"} JOIN services s ON s.id = x.service_id WHERE x.${client ? "client_id" : "lead_id"} = ? ORDER BY s.sort`,
      (client ?? lead).id
    );
    if (s.length === 1 && kind !== "invoice") data.service = s[0].name.slice(0, 60);
  }
  return insertDraft({ kind, data, userId, clientId: client?.id ?? null, leadId: lead?.id ?? null, isTest });
}

export async function draftFrom(kind, from, userId) {
  if (!NEXT[from.kind].includes(kind)) return 0;
  return insertDraft({ kind, data: paperFrom(kind, from, today()), userId, clientId: from.client_id, leadId: from.lead_id, from, isTest: from.is_test });
}
// The same paper again, to change something in it. Sending the new one cancels the old one.
export const newVersionOf = (p, userId) =>
  insertDraft({ kind: p.kind, data: { ...p.data, date: today() }, userId, clientId: p.client_id, leadId: p.lead_id, replaces: p, isTest: p.is_test });

export async function saveDraft(p, data, isTest, userId) {
  const c = copies(data);
  const r = await run(
    "UPDATE papers SET name = ?, data = ?, total = ?, due = ?, valid_until = ?, is_test = ?, updated_at = ? WHERE id = ? AND status = 'draft'",
    c.name, JSON.stringify(data), c.total, c.due, c.valid_until, isTest ? 1 : 0, Date.now(), p.id
  );
  return r.changes > 0;
}

// Drafts and tests can be deleted. A real paper that was sent stays.
export const canDelete = (p) => p.status === "draft" || !!p.is_test;
export const deletePaper = (p) =>
  transaction(async (tx) => {
    const now = await tx.get("SELECT status, is_test FROM papers WHERE id = ?", p.id);
    if (!now || !canDelete(now)) return false;
    for (const t of ["paper_pages", "paper_payments", "paper_log"]) await tx.run(`DELETE FROM ${t} WHERE paper_id = ?`, p.id);
    await tx.run("UPDATE papers SET from_id = NULL WHERE from_id = ?", p.id);
    await tx.run("UPDATE papers SET replaces_id = NULL WHERE replaces_id = ?", p.id);
    // SQLite may give this number to a new paper, so the others must not keep it as the name of their row.
    const next = await tx.get("SELECT MIN(id) AS id FROM papers WHERE chain_id = ? AND id != ?", p.id, p.id);
    if (next?.id) await tx.run("UPDATE papers SET chain_id = ? WHERE chain_id = ? AND id != ?", next.id, p.id, p.id);
    await tx.run("DELETE FROM notifications WHERE link = ?", paperPath(p));
    await tx.run("DELETE FROM papers WHERE id = ?", p.id);
    return true;
  });

/* ---------------- Drawing and sending ---------------- */

const forDrawing = (p, more = {}) => ({ kind: p.kind, data: p.data, number: p.number, isTest: !!p.is_test, ...more });
export const previewPaper = async (p) => drawPaper(forDrawing(p, { draft: true, number: null }), await businessDetails());

// What still stops a draft from being sent.
export function notReady(p, business) {
  const out = missingIn(p.kind, p.data);
  if (!business.signer || !business.address) out.push("Your name and office address (on the Business details page)");
  if (PAPERS[p.kind].signed && !business.signature) out.push("Your signature (on the Business details page)");
  if (p.kind === "invoice" && !business.upi && !(business.account && business.ifsc)) out.push("A bank account or UPI ID (on the Business details page)");
  if (p.valid_until && p.valid_until < today()) out.push("A later date for “They can accept until”");
  return out;
}

const stuck = (p) => p.status === "issuing" && Number(p.updated_at) < Date.now() - 180000;

// Gives a draft its number and its private link, and keeps the final PDF. After this nothing in it can change.
export async function sendPaper(id, userId) {
  const p = await getPaper(id);
  if (!p || (p.status !== "draft" && !stuck(p))) return { error: "This paper was already made." };
  const business = await businessDetails();
  const missing = notReady(p, business);
  if (missing.length) return { error: `Still missing: ${missing.join(", ")}.` };
  if (p.kind === "invoice" && p.replaces_id) {
    // Money already received on the old invoice moves to this one.
    const got = Number((await get("SELECT COALESCE(SUM(amount), 0) AS n FROM paper_payments WHERE paper_id = ?", p.replaces_id)).n);
    if (got > totalOf(p.data)) return { error: `${rupees(got)} was already received on the old invoice, so the total cannot be less than that.` };
  }
  const year = Number(today().slice(0, 4)), token = crypto.randomBytes(18).toString("base64url"); // 144 random bits: cannot be guessed

  // The number is taken first, so two people sending at once never get the same one.
  const number = await transaction(async (tx) => {
    const now = await tx.get("SELECT status, updated_at FROM papers WHERE id = ?", id);
    if (now.status !== "draft" && !stuck(now)) return null;
    let seq = null, num = `TEST-${id}`;
    if (!p.is_test) {
      // Invoices are one long row of numbers. The others start again every year.
      const last = p.kind === "invoice"
        ? await tx.get("SELECT COALESCE(MAX(seq), 0) AS n FROM papers WHERE kind = 'invoice'")
        : await tx.get("SELECT COALESCE(MAX(seq), 0) AS n FROM papers WHERE kind = ? AND year = ?", p.kind, year);
      seq = Number(last.n) + 1;
      if (p.kind === "invoice") seq = Math.max(seq, Number(business.next_invoice) || 1);
      num = p.kind === "invoice" ? String(seq) : `YEN-${PAPERS[p.kind].code}-${year}-${String(seq).padStart(4, "0")}`;
    }
    await tx.run("UPDATE papers SET status = 'issuing', number = ?, year = ?, seq = ?, token = ?, updated_at = ? WHERE id = ?", num, p.is_test ? null : year, seq, token, Date.now(), id);
    return num;
  });
  if (!number) return { error: "This paper was already made." };

  const undo = () => run("UPDATE papers SET status = 'draft', number = NULL, year = NULL, seq = NULL, token = NULL WHERE id = ? AND status = 'issuing'", id);
  try {
    const out = await drawPaper(forDrawing({ ...p, number }), business, { pdf: true });
    if (out.problems.length) { await undo(); return { error: out.problems.join(" ") }; }
    const now = Date.now();
    await transaction(async (tx) => {
      await tx.run("DELETE FROM paper_pages WHERE paper_id = ?", id);
      for (const [i, image] of out.images.entries()) await tx.run("INSERT INTO paper_pages(paper_id, page, image) VALUES(?,?,?)", id, i + 1, image);
      await tx.run("UPDATE papers SET status = 'sent', made_with = ?, pdf = ?, pdf_sha256 = ?, sent_at = ?, updated_at = ? WHERE id = ? AND status = 'issuing'", JSON.stringify(business), out.pdf, crypto.createHash("sha256").update(out.pdf).digest("hex"), now, now, id);
      await logPaper(tx, id, `Made as ${number}`, userId);
      if (p.replaces_id) {
        const old = await tx.run("UPDATE papers SET status = 'cancelled', cancel_reason = ?, updated_at = ? WHERE id = ? AND status IN ('sent','changes','declined')", `Replaced by ${number}`, now, p.replaces_id);
        if (old.changes) {
          await logPaper(tx, p.replaces_id, `Cancelled: replaced by ${number}`, userId);
          await tx.run("UPDATE paper_payments SET paper_id = ? WHERE paper_id = ?", id, p.replaces_id);
        }
      }
      if (p.lead_id && !p.is_test) {
        const lead = await tx.get("SELECT stage FROM leads WHERE id = ?", p.lead_id);
        await tx.run("INSERT INTO lead_events(lead_id, user_id, kind, body, ref, at) VALUES(?,?,'paper',?,?,?)", p.lead_id, userId, `${PAPERS[p.kind].title} ${number} made`, `paper:${id}`, now);
        if (["new", "contacted", "replied"].includes(lead?.stage)) await tx.run("UPDATE leads SET stage = 'talking', updated_at = ? WHERE id = ?", now, p.lead_id);
      }
    });
    return { ok: true, number };
  } catch (e) {
    await undo();
    console.error("Making a paper failed", e);
    const r = renderErrorText(e);
    return { error: `The PDF could not be made, so nothing was sent. ${r.why} ${r.detail}` };
  }
}

/* ---------------- Their answer ---------------- */

const who = async (p) => [...new Set([...(await ownerIds()), ...(p.kind === "offer" ? [] : (await all("SELECT id FROM users WHERE id = ? AND active = 1 AND role IN ('owner','lead')", p.created_by)).map((u) => u.id))])];
export async function tellTeam(p, title, body) {
  if (p.is_test) return;
  await notify(await who(p), { kind: p.kind === "offer" ? "offer" : "paper", title, body, link: paperPath(p) });
}

// status: accepted, changes or declined. userId: when someone in Desk writes down what they were told.
export async function saveAnswer(p, { status, name = "", note = "", userId = null }) {
  const now = Date.now();
  const done = await transaction(async (tx) => {
    const r = await tx.run(
      "UPDATE papers SET status = ?, answer_name = ?, answer_note = ?, answered_at = ?, answer_by = ?, updated_at = ? WHERE id = ? AND status IN ('sent','changes') AND kind != 'invoice'",
      status, name, note, now, userId, now, p.id
    );
    if (!r.changes) return false;
    const words = { accepted: "Accepted", changes: "Asked for a change", declined: "Said no" }[status];
    await logPaper(tx, p.id, `${words}${userId ? " (written down by us)" : ` online by ${name || p.name}`}${note ? `: ${note}` : ""}`, userId);
    if (p.lead_id && !p.is_test)
      await tx.run("INSERT INTO lead_events(lead_id, user_id, kind, body, ref, at) VALUES(?,?,'paper',?,?,?)", p.lead_id, userId, `${words}: ${PAPERS[p.kind].title.toLowerCase()} ${p.number}${note ? `\n${note}` : ""}`, `paper:${p.id}`, now);
    return true;
  });
  if (done && !userId) {
    const what = `${paperTitle(p.kind, p.data).toLowerCase()} ${p.number}`;
    await tellTeam(p,
      { accepted: `${p.name} accepted the ${what}`, changes: `${p.name} wants a change in the ${what}`, declined: `${p.name} said no to the ${what}` }[status],
      note || (status === "accepted" ? `Accepted online by ${name}.` : "They did not write why."));
  }
  return done;
}

// The copy with their name and the time on it. Made once, right after they accept (or when someone first asks for it).
export async function makeSignedCopy(id) {
  const p = await getPaper(id);
  if (!p || p.status !== "accepted" || p.answer_by || p.has_signed || p.kind === "invoice") return;
  const out = await drawPaper(forDrawing(p, { signed: { name: p.answer_name, at: p.answered_at } }), parse((await get("SELECT made_with FROM papers WHERE id = ?", id)).made_with), { pdf: true });
  if (!out.pdf) throw new Error(out.problems.join(" "));
  await transaction(async (tx) => {
    const r = await tx.run("UPDATE papers SET signed_pdf = ? WHERE id = ? AND signed_pdf IS NULL", out.pdf, id);
    if (!r.changes) return;
    await tx.run("DELETE FROM paper_pages WHERE paper_id = ?", id);
    for (const [i, image] of out.images.entries()) await tx.run("INSERT INTO paper_pages(paper_id, page, image) VALUES(?,?,?)", id, i + 1, image);
  });
}

export const fileName = (p) => {
  const clean = (s) => String(s ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  return `Yenoh_${clean(paperTitle(p.kind, p.data))}_${clean(p.number)}_${clean(p.name).slice(0, 50) || "Copy"}.pdf`;
};
export async function pdfResponse(p, { download = true } = {}) {
  if (p.status === "accepted" && !p.answer_by && !p.has_signed && p.kind !== "invoice") await makeSignedCopy(p.id).catch((e) => console.error("Signed copy failed", e));
  const f = await get("SELECT COALESCE(signed_pdf, pdf) AS pdf FROM papers WHERE id = ?", p.id);
  if (!f?.pdf) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(f.pdf), {
    headers: {
      "Content-Type": "application/pdf", "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${fileName(p)}"`,
      "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex",
    },
  });
}

/* ---------------- Money ---------------- */

// What the page shows on top. Tests, drafts and cancelled invoices do not count.
export async function moneyNow(day = today()) {
  const r = await get(
    `SELECT COALESCE(SUM(MAX(total - paid, 0)), 0) AS owed, COALESCE(SUM(CASE WHEN due < ?1 THEN MAX(total - paid, 0) ELSE 0 END), 0) AS late FROM
       (SELECT total, due, (SELECT COALESCE(SUM(amount), 0) FROM paper_payments y WHERE y.paper_id = p.id) AS paid FROM papers p WHERE kind = 'invoice' AND status = 'sent' AND is_test = 0)`,
    day
  );
  const got = await get("SELECT COALESCE(SUM(y.amount), 0) AS n FROM paper_payments y JOIN papers p ON p.id = y.paper_id WHERE p.is_test = 0 AND y.paid_on LIKE ?", `${day.slice(0, 7)}-%`);
  const waiting = await get("SELECT COUNT(*) AS n FROM papers WHERE kind IN ('proposal','agreement') AND status = 'sent' AND is_test = 0 AND (valid_until = '' OR valid_until >= ?)", day);
  return { owed: Number(r.owed), late: Number(r.late), got: Number(got.n), waiting: Number(waiting.n) };
}

// Morning reminder: the day after an invoice's date, and then every Monday, to the owner and whoever made it.
export async function remindPapers(day) {
  const late = (await listPapers(["invoice"], "AND p.status = 'sent' AND p.is_test = 0 AND p.due < ?", day)).filter((p) => Number(p.paid) < Number(p.total));
  const list = late.filter((p) => weekday(day) === 1 || p.due === addDays(day, -1));
  if (!list.length) return 0;
  const done = new Set((await all("SELECT user_id FROM notifications WHERE day = ? AND kind = 'paper-reminder'", day)).map((r) => r.user_id));
  const forWhom = new Map();
  for (const p of list) for (const id of await who(p)) if (!done.has(id)) forWhom.set(id, [...(forWhom.get(id) ?? []), p]);
  for (const [id, mine] of forWhom)
    await notify(id, {
      kind: "paper-reminder",
      title: `${mine.length} ${mine.length === 1 ? "invoice is" : "invoices are"} past the date`,
      body: mine.slice(0, 10).map((p) => `• ${p.name}: ${rupees(Number(p.total) - Number(p.paid))} (invoice ${p.number})`).join("\n"),
      link: "/papers?show=late",
    });
  return forWhom.size;
}
