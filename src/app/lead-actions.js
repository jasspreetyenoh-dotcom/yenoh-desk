"use server";

// Changes people make on the Leads page (see src/lib/leads.js).
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { all, get, run, transaction } from "@/lib/db";
import { requireCan } from "@/lib/auth";
import { after } from "next/server";
import { notify, peopleWho } from "@/lib/notify";
import { autoEmail, cleanEmail } from "@/lib/emails";
import { today, isDate, fmtDate } from "@/lib/time";
import { STAGES, SOURCES, LOST_REASONS, LOG_KINDS, CONTACT_KINDS, isOpen, leadPeople, linkMail } from "@/lib/leads";

const str = (fd, k, max = 200) => String(fd.get(k) ?? "").trim().slice(0, max);
const int = (fd, k) => {
  const n = Number(fd.get(k));
  return Number.isInteger(n) && n > 0 ? n : 0;
};
const back = (id, q = "") => {
  revalidatePath("/", "layout");
  redirect(`/leads/${id}${q}`);
};
const event = (db, leadId, userId, kind, body = "") =>
  db.run("INSERT INTO lead_events(lead_id, user_id, kind, body, at) VALUES(?,?,?,?,?)", leadId, userId, kind, body, Date.now());

async function mustLead(fd) {
  const id = int(fd, "id");
  const lead = id && (await get("SELECT * FROM leads WHERE id = ?", id));
  if (!lead) redirect("/leads");
  return lead;
}

// Reads the shared fields of the "new" and "edit" forms.
async function readForm(fd) {
  const person = int(fd, "assigned_to");
  const people = await leadPeople();
  const valid = new Set((await all("SELECT id FROM services")).map((s) => s.id));
  const source = str(fd, "source", 20);
  return {
    name: str(fd, "name", 160),
    person: str(fd, "person", 120),
    phone: str(fd, "phone", 40),
    email: str(fd, "email", 254).toLowerCase(),
    city: str(fd, "city", 80),
    budget: str(fd, "budget", 80),
    details: str(fd, "details", 5000),
    source: SOURCES.includes(source) ? source : "Other",
    assigned: people.some((p) => p.id === person) ? person : null,
    services: [...new Set(fd.getAll("services").map(Number))].filter((s) => valid.has(s)),
  };
}

const saveServices = async (tx, leadId, ids) => {
  await tx.run("DELETE FROM lead_services WHERE lead_id = ?", leadId);
  for (const s of ids) await tx.run("INSERT INTO lead_services(lead_id, service_id) VALUES(?,?)", leadId, s);
};

const tellAssignee = (user, assigned, id, name) =>
  assigned && assigned !== user.id
    ? notify(assigned, { kind: "lead", title: `Lead for you: ${name}`, body: `${user.name} gave you this lead.`, link: `/leads/${id}` })
    : null;

export async function createLead(fd) {
  const user = await requireCan("leads");
  const f = await readForm(fd);
  const followUp = str(fd, "follow_up", 10);
  if (!f.name) redirect("/leads/new?error=name");
  const now = Date.now();
  const id = await transaction(async (tx) => {
    const r = await tx.run(
      `INSERT INTO leads(name, person, phone, email, city, source, budget, details, assigned_to, follow_up, created_by, created_at, updated_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      f.name, f.person, f.phone, f.email, f.city, f.source, f.budget, f.details, f.assigned, isDate(followUp) ? followUp : "", user.id, now, now
    );
    await saveServices(tx, r.id, f.services);
    await event(tx, r.id, user.id, "created", "Added this lead");
    await linkMail(tx, r.id, f.email);
    return r.id;
  });
  if (f.assigned) await tellAssignee(user, f.assigned, id, f.name);
  else await notify(await peopleWho("leads", user.id), { kind: "lead", title: `New lead: ${f.name}`, body: `${user.name} added it. Nobody is handling it yet.`, link: `/leads/${id}` });
  back(id, "?added=1");
}

export async function updateLead(fd) {
  const user = await requireCan("leads");
  const lead = await mustLead(fd);
  const f = await readForm(fd);
  if (!f.name) back(lead.id, "?error=name");
  // Leave the lead with someone who is no longer works on leads unless a new person was picked.
  if (!f.assigned && lead.assigned_to && int(fd, "assigned_to") === lead.assigned_to) f.assigned = lead.assigned_to;
  await transaction(async (tx) => {
    await tx.run(
      `UPDATE leads SET name = ?, person = ?, phone = ?, email = ?, city = ?, source = ?, budget = ?, details = ?,
         assigned_to = ?, updated_at = ? WHERE id = ?`,
      f.name, f.person, f.phone, f.email, f.city, f.source, f.budget, f.details, f.assigned, Date.now(), lead.id
    );
    await saveServices(tx, lead.id, f.services);
    if (f.email !== lead.email) await linkMail(tx, lead.id, f.email);
  });
  if (f.assigned !== lead.assigned_to) await tellAssignee(user, f.assigned, lead.id, f.name);
  back(lead.id, "?saved=1");
}

// "I called them, call again on Friday": saves what happened and the next follow-up date together.
export async function logLead(fd) {
  const user = await requireCan("leads");
  const lead = await mustLead(fd);
  if (!isOpen(lead.stage)) back(lead.id);
  const kind = str(fd, "kind", 20);
  const body = str(fd, "body", 2000);
  const followUp = str(fd, "follow_up", 10);
  if (!Object.hasOwn(LOG_KINDS, kind)) back(lead.id);
  if (followUp && !isDate(followUp)) back(lead.id, "?error=date");
  if (kind === "note" && !body && followUp === lead.follow_up) back(lead.id, "?error=empty");
  await transaction(async (tx) => {
    if (kind !== "note" || body) await event(tx, lead.id, user.id, kind, body);
    // The first time anyone speaks to a new lead, it becomes Contacted by itself.
    if (lead.stage === "new" && CONTACT_KINDS.includes(kind)) {
      await tx.run("UPDATE leads SET stage = 'contacted' WHERE id = ? AND stage = 'new'", lead.id);
      await event(tx, lead.id, user.id, "stage", "Moved to Contacted");
    }
    if (followUp !== lead.follow_up) {
      await event(tx, lead.id, user.id, "follow", followUp ? `Next follow-up: ${fmtDate(followUp)}` : "No follow-up date");
    }
    await tx.run("UPDATE leads SET follow_up = ?, updated_at = ? WHERE id = ?", followUp, Date.now(), lead.id);
  });
  back(lead.id, "?logged=1");
}

// Moves a lead between the open stages, or opens a won or lost lead again.
export async function moveLead(fd) {
  const user = await requireCan("leads");
  const lead = await mustLead(fd);
  const stage = str(fd, "stage", 20);
  if (!isOpen(stage) || stage === lead.stage) back(lead.id);
  await transaction(async (tx) => {
    await tx.run(
      "UPDATE leads SET stage = ?, lost_reason = '', closed_at = NULL, updated_at = ? WHERE id = ?",
      stage, Date.now(), lead.id
    );
    await event(tx, lead.id, user.id, "stage", `${isOpen(lead.stage) ? "Moved" : "Opened again, moved"} to ${STAGES[stage]}`);
  });
  back(lead.id);
}

export async function loseLead(fd) {
  const user = await requireCan("leads");
  const lead = await mustLead(fd);
  if (!isOpen(lead.stage)) back(lead.id);
  const picked = str(fd, "reason", 40);
  const reason = LOST_REASONS.includes(picked) ? picked : "Other";
  const note = str(fd, "note", 500);
  const now = Date.now();
  await transaction(async (tx) => {
    await tx.run(
      "UPDATE leads SET stage = 'lost', lost_reason = ?, follow_up = '', closed_at = ?, updated_at = ? WHERE id = ?",
      reason, now, now, lead.id
    );
    await event(tx, lead.id, user.id, "stage", `Lost: ${reason}${note ? `\n${note}` : ""}`);
  });
  await notify(await peopleWho("leads", user.id), { kind: "lead-result", title: `Lead lost: ${lead.name}`, body: `${user.name} marked it lost. Reason: ${reason}.`, link: `/leads/${lead.id}` });
  back(lead.id);
}

// Won: makes a client with the same contact and services, or links a client that already exists.
export async function winLead(fd) {
  const user = await requireCan("leads");
  const lead = await mustLead(fd);
  if (!isOpen(lead.stage)) back(lead.id);
  const chosen = int(fd, "client_id");
  const now = Date.now();
  const won = await transaction(async (tx) => {
    // Checked again inside, so a double click cannot make two clients.
    const fresh = await tx.get("SELECT stage FROM leads WHERE id = ?", lead.id);
    if (!isOpen(fresh.stage)) return null;
    let client = chosen ? await tx.get("SELECT id, name FROM clients WHERE id = ?", chosen) : null;
    const isNew = !client;
    if (!client) {
      const contact = [lead.person, lead.phone, lead.email].filter(Boolean).join(", ").slice(0, 200);
      const r = await tx.run("INSERT INTO clients(name, contact, email, created_at) VALUES(?,?,?,?)", lead.name.slice(0, 120), contact, cleanEmail(lead.email), today());
      client = { id: r.id, name: lead.name };
    }
    await tx.run(
      "INSERT OR IGNORE INTO client_services(client_id, service_id) SELECT ?, service_id FROM lead_services WHERE lead_id = ?",
      client.id, lead.id
    );
    await tx.run(
      "UPDATE leads SET stage = 'won', client_id = ?, follow_up = '', closed_at = ?, updated_at = ? WHERE id = ?",
      client.id, now, now, lead.id
    );
    // Its proposal, agreement and invoices now belong to the client too.
    await tx.run("UPDATE papers SET client_id = ? WHERE lead_id = ? AND client_id IS NULL", client.id, lead.id);
    await event(tx, lead.id, user.id, "stage", `Won, now a client: ${client.name}`);
    return { client, isNew };
  });
  if (won) {
    await notify(await peopleWho("leads", user.id), { kind: "lead-result", title: `Lead won: ${lead.name}`, body: `${user.name} marked it won.`, link: `/leads/${lead.id}` });
    // Sent only if the owner switched it on, and only to a brand new client.
    if (won.isNew && lead.email) after(() => autoEmail("client-welcome", { to: lead.email, ref: `welcome:${won.client.id}`, about: `lead:${lead.id}` }));
  }
  back(lead.id, "?won=1");
}

// Takes an unowned lead from the list in one click.
export async function takeLead(fd) {
  const user = await requireCan("leads");
  const lead = await mustLead(fd);
  await run("UPDATE leads SET assigned_to = ?, updated_at = ? WHERE id = ? AND assigned_to IS NULL", user.id, Date.now(), lead.id);
  back(lead.id);
}
