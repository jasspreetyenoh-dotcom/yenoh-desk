// Pay: who is paid, how much, and what was already paid (Pay pages, owner only; My pay shows each person their own).
// Desk never sends money. The owner pays from their own UPI app or bank and marks it here.
import QRCode from "qrcode";
import { all, get } from "./db";
import { today, addDays, weekday, fmtDate } from "./time";
import { notify, ownerIds } from "./notify";
import { sendOutside, SEND_ERRORS } from "./emails";
import { MONTHLY, baseFor, daysIn, firstDay, lastDay, monthName, monthOf, moveMonth, rupees, slipLines, taxYear } from "./payMath";

// Name and email come from the Desk account when the person has one.
const PERSON = `SELECT p.id, p.user_id, p.kind, p.amount, p.upi, p.start_on, p.end_on, p.note, p.created_at,
    CASE WHEN p.user_id IS NULL THEN p.name ELSE u.name END AS name,
    CASE WHEN p.user_id IS NULL THEN p.email ELSE u.email END AS email,
    u.job_title, u.emp_type, u.active AS account_active, u.created_at AS joined
  FROM pay_people p LEFT JOIN users u ON u.id = p.user_id`;

export const payPeople = () => all(`${PERSON} ORDER BY (p.end_on != '' AND p.end_on < ?), name COLLATE NOCASE`, today());
export const payPerson = (id, db = { get }) => db.get(`${PERSON} WHERE p.id = ?`, id);
export const logPay = (db, personId, paymentId, what, userId) =>
  db.run("INSERT INTO pay_log(person_id, payment_id, what, user_id, at) VALUES(?,?,?,?,?)", personId, paymentId, what.slice(0, 500), userId, Date.now());

// Team members the owner has not decided about yet.
export const withoutPay = () =>
  all(`SELECT u.id, u.name, u.emp_type FROM users u LEFT JOIN pay_people p ON p.user_id = u.id
       WHERE u.active = 1 AND u.role != 'owner' AND p.id IS NULL ORDER BY u.name COLLATE NOCASE`);

// What attendance says about a month: days marked as leave, and working days (Monday to Saturday) without a check-in.
// Only a hint. People forget to check in, and Desk does not know about holidays, so nothing is ever cut by itself.
async function attendanceHints(people, month) {
  const rows = await all("SELECT user_id, date, status, in_time FROM attendance WHERE date BETWEEN ? AND ?", firstDay(month), lastDay(month));
  const seen = new Map(rows.map((r) => [`${r.user_id}|${r.date}`, r]));
  const yesterday = addDays(today(), -1);
  return new Map(
    people.filter((p) => p.user_id).map((p) => {
      const d = daysIn(p, month);
      const hint = { leave: 0, missing: 0 };
      for (let day = d.from > p.joined ? d.from : p.joined; day <= d.to; day = addDays(day, 1)) {
        const a = seen.get(`${p.user_id}|${day}`);
        if (a?.status === "leave") hint.leave++;
        else if (!a && day <= yesterday && weekday(day) !== 0) hint.missing++;
      }
      return [p.id, hint];
    })
  );
}
export const hintText = (h) =>
  [h?.leave && `${h.leave} ${h.leave === 1 ? "day" : "days"} on leave`, h?.missing && `${h.missing} ${h.missing === 1 ? "day" : "days"} without check-in`]
    .filter(Boolean).join(", ");

// Everyone who gets monthly pay for this month, each with their payment when it was already approved.
export async function monthRows(month) {
  const people = (await payPeople()).filter((p) => MONTHLY.includes(p.kind) && daysIn(p, month));
  const made = await all("SELECT * FROM payments WHERE month = ? AND kind != 'work' ORDER BY name COLLATE NOCASE", month);
  const byPerson = new Map(made.map((m) => [m.person_id, m]));
  const hints = await attendanceHints(people.filter((p) => !byPerson.has(p.id)), month);
  const rows = people.map((p) => {
    const hint = hints.get(p.id);
    return {
      person: p, payment: byPerson.get(p.id) ?? null, base: baseFor(p, month), hint: hintText(hint),
      partial: baseFor(p, month) !== p.amount ? daysIn(p, month) : null,
      gone: Boolean(p.user_id && !p.account_active && !p.end_on),
    };
  });
  // Someone who was paid for this month and is set up differently now still belongs on its list.
  const listed = new Set(people.map((p) => p.id));
  for (const m of made) if (!listed.has(m.person_id)) rows.push({ person: await payPerson(m.person_id), payment: m, base: m.base, hint: "", partial: null, gone: false });
  return rows;
}
export const oneHint = async (person, month) => hintText((await attendanceHints([person], month)).get(person.id));

// Per-work people: what waits to be paid, and what this month's payments were.
export async function workRows(month) {
  const people = (await payPeople()).filter((p) => p.kind === "work");
  const open = new Map((await all("SELECT person_id, COUNT(*) AS n, SUM(amount) AS total FROM pay_work WHERE payment_id IS NULL GROUP BY person_id")).map((r) => [r.person_id, r]));
  const payments = await all("SELECT * FROM payments WHERE kind = 'work' AND (month = ? OR status = 'ready') ORDER BY id DESC", month);
  return { people: people.map((p) => ({ ...p, open: open.get(p.id) ?? null })), payments };
}

// The month to open first: last month until everyone in it is paid, then this month.
export async function currentPayMonth() {
  const now = monthOf(today());
  const last = moveMonth(now, -1);
  return (await monthRows(last)).some((r) => r.payment?.status !== "paid") ? last : now;
}

// What a person without a Desk login (or paid per work) already got in the tax year of `day`, for the tax reminder.
export const paidInTaxYear = async (personId, day, except = 0) => {
  const y = taxYear(day);
  return (await get(
    "SELECT COALESCE(SUM(base - leave_cut + bonus - cut), 0) AS n FROM payments WHERE person_id = ? AND id != ? AND status = 'paid' AND paid_on BETWEEN ? AND ?",
    personId, except, `${y}-04-01`, `${y + 1}-03-31`
  )).n;
};

export const qrImage = async (text) =>
  `data:image/svg+xml;base64,${Buffer.from(await QRCode.toString(text, { type: "svg", errorCorrectionLevel: "M", margin: 2 })).toString("base64")}`;

/* ---------------- The pay slip ---------------- */

export const slipFor = (p) => (p.kind === "work" ? `work paid on ${fmtDate(p.paid_on, { day: "numeric", month: "long", year: "numeric" })}` : monthName(p.month));

export async function slipText(p) {
  const work = p.kind === "work" ? await all("SELECT title, qty, rate, amount FROM pay_work WHERE payment_id = ? ORDER BY done_on, id", p.id) : [];
  return [
    ...work.map((w) => `• ${w.title}: ${w.qty} × ${rupees(w.rate)} = ${rupees(w.amount)}`),
    ...(work.length ? [""] : []),
    ...slipLines(p).map(([label, n]) => `${label}: ${rupees(n)}`),
    `Total paid: ${rupees(p.total)}`,
    "",
    `Paid on ${fmtDate(p.paid_on, { day: "numeric", month: "long", year: "numeric" })} by ${p.method}${p.ref ? `, payment number ${p.ref}` : ""}`,
  ].join("\n");
}

// Tells the person they were paid: in Desk (bell and email) when they can log in, otherwise by email only.
export async function sendSlip(payment, byUserId) {
  const person = await payPerson(payment.person_id);
  const text = await slipText(payment);
  if (person.user_id && person.account_active) {
    await notify(person.user_id, { kind: "pay", title: `You were paid: ${slipFor(payment)}`, body: text, link: `/my-pay/${payment.id}` });
    return;
  }
  if (!person.email) return;
  const sent = await sendOutside({
    kind: "pay-slip", to: person.email, subject: "Your payment from Yenoh",
    text: `Hi ${person.name},\n\nYour payment from Yenoh was sent.\n\n${text}\n\nIf it did not reach you or something is wrong, just reply to this email.\n\nYenoh\nyenoh.in`,
    ref: `pay:${payment.id}:${payment.paid_at}`, about: `payment:${payment.id}`, userId: byUserId,
  });
  if (!sent.ok && sent.why !== "repeat") {
    await notify(byUserId, { kind: "mail-returned", title: `The pay slip was not emailed to ${person.name}`, body: SEND_ERRORS[sent.why], link: `/pay/${payment.id}`, email: false });
  }
}

/* ---------------- Morning reminder for the owner ---------------- */

// On the 1st: last month's list is ready. From the 5th: who is still not paid (monthly pay is due by the 7th).
// Every day until the 10th, then on Mondays. Names only; amounts stay in Desk.
export async function remindPay(day) {
  const date = Number(day.slice(8));
  if (!(date === 1 || (date >= 5 && date <= 10) || (date > 10 && weekday(day) === 1))) return 0;
  const month = moveMonth(monthOf(day), -1);
  const open = (await monthRows(month)).filter((r) => r.payment?.status !== "paid");
  if (open.length === 0) return 0;
  const done = new Set((await all("SELECT user_id FROM notifications WHERE day = ? AND kind = 'pay-reminder'", day)).map((r) => r.user_id));
  const owners = (await ownerIds()).filter((id) => !done.has(id));
  if (owners.length === 0) return 0;
  const people = `${open.length} ${open.length === 1 ? "person" : "people"}`;
  await notify(owners, {
    kind: "pay-reminder",
    title: date === 1 ? `Pay list for ${monthName(month)} is ready` : `${people} not paid yet for ${monthName(month)}`,
    body: `${open.slice(0, 10).map((r) => `• ${r.person.name}`).join("\n")}${open.length > 10 ? `\n…and ${open.length - 10} more` : ""}\n\nMonthly pay is due by the 7th.`,
    link: `/pay?month=${month}`,
  });
  return owners.length;
}
