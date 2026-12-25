// The money rules for the Pay pages. No database here, so the same code runs on the server,
// in the live total on the form, and in tests/pay-math.test.mjs. All amounts are whole rupees.
import { diffDays, fmtDate, isDate } from "./time.js";

export const KINDS = {
  salary: "Salary, every month",
  stipend: "Stipend, every month",
  work: "Per work done",
  none: "Not paid",
};
export const MONTHLY = ["salary", "stipend"];
export const METHODS = ["UPI", "Bank transfer", "Cash"];
export const MAX_RUPEES = 10_000_000;

export const rupees = (n) => (n < 0 ? "−₹" : "₹") + Math.abs(n).toLocaleString("en-IN");

/* ---------------- Months ("2026-12") ---------------- */

export const isMonth = (m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(m ?? "")) && m >= "2020-01";
export const monthOf = (day) => day.slice(0, 7);
export const moveMonth = (m, n) => {
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1 + n, 1)).toISOString().slice(0, 7);
};
export const firstDay = (m) => `${m}-01`;
export const lastDay = (m) => {
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
};
export const monthName = (m) => fmtDate(firstDay(m), { month: "long", year: "numeric" });

// India's tax year runs from 1 April to 31 March. Returns its first year: "2027-02-10" -> 2026.
export const taxYear = (day) => Number(day.slice(0, 4)) - (day.slice(5, 7) < "04" ? 1 : 0);
export const taxYearName = (y) => `${y}-${String((y + 1) % 100).padStart(2, "0")}`;

/* ---------------- Amounts ---------------- */

// Which days of the month someone worked for Yenoh, or null when none.
export function daysIn(person, month) {
  const first = firstDay(month);
  const last = lastDay(month);
  const from = person.start_on > first ? person.start_on : first;
  const to = person.end_on && person.end_on < last ? person.end_on : last;
  if (from > to) return null;
  return { from, to, days: diffDays(to, from) + 1, full: diffDays(last, first) + 1 };
}

// Monthly pay before anything is added or cut. Someone who joined or left during the month gets their share of it.
export function baseFor(person, month) {
  const d = daysIn(person, month);
  if (!d) return 0;
  return d.days === d.full ? person.amount : Math.round((person.amount * d.days) / d.full);
}

// One day of leave is a 30th of the monthly pay, whatever the length of the month. Never more than there is to pay.
export const leaveCut = (amount, days, base) => Math.min(base, Math.round((amount / 30) * days));

export const totalOf = ({ base, leave_cut = 0, bonus = 0, cut = 0, tax = 0 }) => base - leave_cut + bonus - cut - tax;

// Whole rupees typed by the owner: "1,500" or "₹1500". Empty is 0. Returns null when it is not a sensible amount.
export function readRupees(v) {
  const s = String(v ?? "").replace(/[₹,\s]/g, "");
  if (s === "") return 0;
  if (!/^\d{1,8}$/.test(s)) return null;
  const n = Number(s);
  return n <= MAX_RUPEES ? n : null;
}
// Leave days in halves: 0, 0.5, 1 … 31.
export function readDays(v) {
  const s = String(v ?? "").trim();
  if (s === "") return 0;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 && n <= 31 && Number.isInteger(n * 2) ? n : null;
}

/* ---------------- Paying ---------------- */

export const cleanUpi = (v) => {
  const s = String(v ?? "").trim().toLowerCase();
  // Only the "account@bankcode.ifsc.npci" kind has dots after the @, so an email address is refused.
  return /^[a-z0-9._-]{2,100}@[a-z][a-z0-9]{1,60}(\.ifsc\.npci)?$/.test(s) ? s : "";
};
// The number the UPI app or bank shows after paying. Kept in one form so the same one is never used twice.
export const cleanRef = (v) => {
  const s = String(v ?? "").replace(/\s+/g, "").toUpperCase();
  return /^[A-Z0-9/_-]{6,40}$/.test(s) ? s : "";
};
// What the QR holds. Scanning it fills in the person and the amount; the owner still confirms with their own PIN.
export const upiLink = ({ upi, name, amount, note }) =>
  `upi://pay?pa=${upi}&pn=${encodeURIComponent(name.replace(/[^\p{L}\p{M}\p{N} .]/gu, " ").trim())}&am=${amount}.00&cu=INR&tn=${encodeURIComponent(note.replace(/[^A-Za-z0-9 ]/g, " ").trim())}`;

/* ---------------- Tax reminder for people who are not employees ---------------- */

// Above these, whoever pays may have to cut tax (TDS): 30,000 for one contract, or 50,000 in a tax year for
// professional fees (Income-tax Act 2025, section 393, rates for 2026-27). Desk only reminds; the CA decides.
export const TAX_ONE = 30_000;
export const TAX_YEAR = 50_000;
export const askTax = (now, yearBefore) => now > TAX_ONE || now + yearBefore > TAX_YEAR;

export const isDay = (s) => isDate(String(s ?? "")) && s >= "2020-01-01" && s <= "2100-01-01" && new Date(s + "T00:00:00Z").toISOString().startsWith(s);

// The lines of a pay slip, used on the page, in the email and in the bell.
export function slipLines(p) {
  return [
    [p.kind === "work" ? "Work done" : p.kind === "stipend" ? "Stipend" : "Salary", p.base],
    p.leave_cut > 0 && [`Unpaid leave (${p.leave_days} ${p.leave_days === 1 ? "day" : "days"})`, -p.leave_cut],
    p.bonus > 0 && [p.bonus_note || "Bonus", p.bonus],
    p.cut > 0 && [p.cut_note || "Other cut", -p.cut],
    p.tax > 0 && ["Tax", -p.tax],
  ].filter(Boolean);
}
