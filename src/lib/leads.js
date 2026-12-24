// Leads: people and businesses who may become Yenoh clients.
//
// A lead moves New -> Contacted -> Replied -> In talks, and ends as Won or Lost.
// Winning a lead makes it a client. Everything that happens is kept in lead_events.
import crypto from "node:crypto";
import { all, get, transaction } from "./db";
import { after } from "next/server";
import { notify, managerIds } from "./notify";
import { autoEmail } from "./emails";

export const OPEN_STAGES = { new: "New", contacted: "Contacted", replied: "Replied", talking: "In talks" };
export const STAGES = { ...OPEN_STAGES, won: "Won", lost: "Lost" };
export const isOpen = (stage) => Object.hasOwn(OPEN_STAGES, stage);

export const SOURCES = ["Website", "WhatsApp", "Call", "Instagram", "Facebook", "Google", "Referral", "Walk-in", "Email", "Other"];
export const LOST_REASONS = ["Too expensive", "No reply", "Chose someone else", "Not needed now", "Not a real lead", "Other"];

// What someone can log on a lead. The first four mean "we spoke to them".
export const LOG_KINDS = { call: "Called", whatsapp: "WhatsApp sent", email: "Email sent", meeting: "Met them", note: "Note" };
export const CONTACT_KINDS = ["call", "whatsapp", "email", "meeting"];

export const LEAD_SELECT = `
  SELECT l.*, u.name AS assignee,
    (SELECT GROUP_CONCAT(s.name, '|') FROM lead_services ls JOIN services s ON s.id = ls.service_id
     WHERE ls.lead_id = l.id) AS wants
  FROM leads l LEFT JOIN users u ON u.id = l.assigned_to`;

export const wantsList = (lead) => (lead.wants ? lead.wants.split("|") : []);

// The owner and leads (the role) can work on leads.
export const leadPeople = () =>
  all("SELECT id, name FROM users WHERE active = 1 AND role IN ('owner','lead') ORDER BY name");

// Digits for wa.me and tel links. A bare 10-digit number is an Indian mobile number.
export function phoneDigits(phone) {
  const raw = String(phone ?? "").trim();
  let d = raw.replace(/\D/g, "");
  if (raw.startsWith("+")) return d;
  if (d.startsWith("00")) return d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return d.length === 10 ? "91" + d : d;
}

// Other leads with the same phone or email, so two people do not chase the same business.
export async function sameContact(lead) {
  const digits = phoneDigits(lead.phone);
  const email = lead.email.toLowerCase();
  if (!digits && !email) return [];
  const rows = await all("SELECT id, name, stage, phone, email FROM leads WHERE id != ? AND (phone != '' OR email != '')", lead.id);
  return rows.filter((r) => (email && r.email.toLowerCase() === email) || (digits && phoneDigits(r.phone) === digits));
}

// Mail from this person that is not on a lead yet goes onto this one (see the Inbox).
export const linkMail = (db, leadId, email) =>
  email ? db.run("UPDATE mail_threads SET lead_id = ? WHERE lead_id IS NULL AND contact_email = ?", leadId, email.toLowerCase()) : null;

/* ---------------- Enquiries from yenoh.in ---------------- */

// The website calls /api/leads with "Authorization: Bearer <LEADS_SECRET>".
export function isWebsiteRequest(request) {
  const secret = process.env.LEADS_SECRET;
  if (!secret) return false;
  const sent = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return sent.length === expected.length && crypto.timingSafeEqual(sent, expected);
}

const clean = (v, max) =>
  String(typeof v === "string" ? v : "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max);

// Adds a website enquiry. Sending the same one again changes nothing. If the person already has
// an open lead, the new message goes on that lead instead of making a second one.
export async function addWebsiteLead(q) {
  const externalId = clean(q?.id, 80);
  const person = clean(q?.name, 120);
  const email = clean(q?.email, 254).toLowerCase();
  if (!externalId || !person || !email) return { ok: false };
  const company = clean(q.company, 160);
  const phone = clean(q.phone, 40);
  const message = clean(q.message, 5000);
  const types = (Array.isArray(q.projectTypes) ? q.projectTypes : []).map((t) => clean(t, 60)).filter(Boolean).slice(0, 7);
  const details = [types.length && `Interested in: ${types.join(", ")}`, message].filter(Boolean).join("\n\n");
  const now = Date.now();

  const saved = await transaction(async (tx) => {
    const seen =
      (await tx.get("SELECT id FROM leads WHERE external_id = ?", externalId)) ??
      (await tx.get("SELECT lead_id AS id FROM lead_events WHERE kind = 'enquiry' AND ref = ?", externalId));
    if (seen) return { id: seen.id, repeat: true };

    const open = await tx.get(
      `SELECT id, name, assigned_to FROM leads WHERE lower(email) = ? AND stage NOT IN ('won','lost') ORDER BY id DESC LIMIT 1`,
      email
    );
    if (open) {
      const extra = [phone && `Phone: ${phone}`, q.budget && `Budget: ${clean(q.budget, 80)}`].filter(Boolean).join("\n");
      await tx.run(
        "INSERT INTO lead_events(lead_id, kind, body, ref, at) VALUES(?,?,?,?,?)",
        open.id, "enquiry", [details, extra].filter(Boolean).join("\n\n"), externalId, now
      );
      await tx.run("UPDATE leads SET updated_at = ? WHERE id = ?", now, open.id);
      return { ...open, again: true };
    }
    const r = await tx.run(
      `INSERT INTO leads(name, person, phone, email, source, budget, details, external_id, created_at, updated_at)
       VALUES(?,?,?,?,?,?,?,?,?,?)`,
      company || person, company ? person : "", phone, email, "Website", clean(q.budget, 80), details, externalId, now, now
    );
    await tx.run("INSERT INTO lead_events(lead_id, kind, body, at) VALUES(?,?,?,?)", r.id, "created", "Came from the yenoh.in form", now);
    await linkMail(tx, r.id, email);
    return { id: r.id, name: company || person };
  });

  if (!saved.repeat) {
    await notify(saved.assigned_to ? [saved.assigned_to] : await managerIds(), {
      kind: "lead",
      title: saved.again ? `${saved.name} sent another enquiry` : `New website lead: ${saved.name}`,
      body: details.length > 200 ? details.slice(0, 197) + "…" : details,
      link: `/leads/${saved.id}`,
    });
    // A thank-you to the person who wrote, if the owner switched it on.
    after(() => autoEmail("lead-thanks", { to: email, ref: `enquiry:${externalId}`, about: `lead:${saved.id}` }));
  }
  return { ok: true, id: saved.id };
}

/* ---------------- Morning reminder ---------------- */

// One message per person listing the leads to follow up today. A lead nobody owns goes to all managers.
// Safe to run twice in a day.
export async function remindLeads(day) {
  const due = await all(
    `SELECT l.id, l.name, l.follow_up, u.id AS person_id FROM leads l
     LEFT JOIN users u ON u.id = l.assigned_to AND u.active = 1 AND u.role IN ('owner','lead')
     WHERE l.follow_up != '' AND l.follow_up <= ? AND l.stage NOT IN ('won','lost') ORDER BY l.follow_up, l.id`,
    day
  );
  if (due.length === 0) return 0;
  const done = new Set((await all("SELECT user_id FROM notifications WHERE day = ? AND kind = 'lead-reminder'", day)).map((r) => r.user_id));
  const everyone = await managerIds();
  const byPerson = new Map();
  for (const l of due) {
    for (const id of l.person_id ? [l.person_id] : everyone) {
      if (!byPerson.has(id)) byPerson.set(id, []);
      byPerson.get(id).push(l);
    }
  }
  let sent = 0;
  for (const [id, rows] of byPerson) {
    if (done.has(id)) continue;
    await notify(id, {
      kind: "lead-reminder",
      title: rows.length === 1 ? `Follow up with ${rows[0].name}` : `${rows.length} leads to follow up`,
      body: rows.slice(0, 5).map((l) => `• ${l.name}${l.follow_up < day ? " (late)" : ""}`).join("\n") + (rows.length > 5 ? `\n…and ${rows.length - 5} more` : ""),
      link: rows.length === 1 ? `/leads/${rows[0].id}` : "/leads?due=1",
    });
    sent++;
  }
  return sent;
}

export const leadById = (id) => get(`${LEAD_SELECT} WHERE l.id = ?`, id);
