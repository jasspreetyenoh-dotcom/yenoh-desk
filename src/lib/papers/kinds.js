// Offer letters, proposals, agreements and invoices ("papers"): what each one asks for, its starting wording,
// the money rules, and how the next paper is made from the one before. No database here, so the same code runs
// in the forms, on the server and in tests/papers.test.mjs. All amounts are whole rupees.
import { addDays, diffDays, fmtDate } from "../time.js";
import { isDay, readRupees, rupees } from "../payMath.js";
import { fillWording } from "../documents/wording.js";

export const longDate = (d) => (isDay(d) ? fmtDate(d, { day: "numeric", month: "long", year: "numeric" }) : "");
const lines = (v) => String(v ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
export { lines as linesOf };

/* ---------------- What each paper holds ---------------- */

const text = (label, max, more) => ({ label, max, kind: "text", ...more });
const area = (label, max, more) => ({ label, max, kind: "lines", ...more });
const date = (label, more) => ({ label, kind: "date", ...more });
const money = (label, more) => ({ label, kind: "rupees", ...more });
const pickOne = (label, options, more) => ({ label, kind: "pick", options, ...more });

const PER = { month: "Every month", project: "One time", year: "Every year" };
const FEE_NAME = { month: "Monthly fee", project: "Project fee", year: "Yearly fee" };

const WHO = {
  name: text("Client or business name", 120, { must: true }),
  person: text("Contact person", 120),
  email: { label: "Email", max: 254, kind: "email" },
  phone: text("Phone", 40),
  address: text("Address", 240),
  country: text("Country", 60),
};

export const PAPERS = {
  proposal: {
    title: "Proposal", code: "PRO", steps: true,
    groups: [
      ["Who it is for", WHO],
      ["Top of the page", {
        service: text("Service", 60, { must: true, hint: "e.g. Social media" }),
        headline: area("Headline", 80, { must: true, hint: "Two short lines work best." }),
        intro: area("Short introduction", 300),
        big_number: text("Big number", 4, { hint: "e.g. 10. Leave empty to hide the box." }),
        big_label: text("What the number is", 40, { hint: "e.g. Videos / month" }),
        big_note: text("Small line under it", 90),
      }],
      ["Package and price", {
        package: text("Package", 100, { must: true, hint: "e.g. 10 AI-generated videos" }),
        package_note: text("Small line under it", 160),
        fee: money("Price", { must: true }),
        per: pickOne("Paid", PER),
      }],
      ["What is included", {
        included: area("What is included", 900, { must: true, hint: "One per line, like this: Create: AI-generated videos, up to 1 minute" }),
        note_title: text("Extra box: title", 60),
        note_text: area("Extra box: text", 400),
        flow: text("How it goes, with commas", 80, { hint: "e.g. Create, Approve, Publish" }),
        flow_note: text("Small line under it", 140),
      }],
      ["End of the page", {
        date: date("Date", { must: true }),
        valid_until: date("They can accept until (optional)"),
        foot: area("Small print", 400),
      }],
    ],
  },
  agreement: {
    title: "Service agreement", code: "AGR", steps: true, signed: true,
    groups: [
      ["Client", WHO],
      ["Service", {
        service: text("Service", 60, { must: true, hint: "e.g. Social media" }),
        intro: area("Short introduction", 400),
        package: text("Package", 100, { must: true }),
        fee: money("Fee", { must: true }),
        per: pickOne("Paid", PER),
        advance: money("Advance (empty for none)"),
        balance_due: text("The rest is due", 80, { hint: "e.g. 15 days after the advance payment" }),
        notice: text("Notice to cancel", 40, { hint: "e.g. 15 days" }),
      }],
      ["Dates", {
        date: date("Agreement date", { must: true }),
        start_date: date("Service starts"),
        end_date: date("Service ends (optional)"),
        valid_until: date("They can accept until (optional)"),
      }],
      ["Terms", {
        included: area("Services included, one per line", 2000, { must: true }),
        terms: area("Working and payment terms, one per line", 4000, { must: true, tokens: true }),
      }],
    ],
  },
  invoice: {
    title: "Invoice", code: "INV",
    groups: [
      ["Bill to", WHO],
      ["Invoice", {
        style: pickOne("Printed as", { invoice: "Invoice", proforma: "Pro forma invoice (asking for payment before the work)" }),
        date: date("Invoice date", { must: true }),
        due: date("Pay by", { must: true }),
        period: text("Service period", 80, { hint: "e.g. December 2026" }),
        intro: area("Short description", 300),
        advance: money("Advance asked for (empty for the full amount)"),
        tax_note: text("Tax line", 60),
        foot: area("Small print", 400),
      }],
    ],
  },
  offer: {
    title: "Offer letter", code: "OFR", steps: true, signed: true,
    groups: [
      ["Who it is for", {
        name: text("Full name", 120, { must: true }),
        email: { label: "Email", max: 254, kind: "email" },
        phone: text("Phone", 40),
      }],
      ["Job", {
        role: text("Job", 80, { must: true, hint: "e.g. Video Editor" }),
        emp_type: pickOne("Type", { "Full-time": "Full-time", "Part-time": "Part-time", Intern: "Intern" }),
        work_mode: pickOne("Works from", { Onsite: "Office", WFH: "Home" }),
        salary: money("Pay for one month", { must: true }),
        date: date("Letter date", { must: true }),
        joining_date: date("Joining date", { must: true }),
        valid_until: date("They can accept until (optional)"),
      }],
      ["Working terms", {
        hours: text("Working hours", 40),
        days: text("Working days", 40),
        weekly_off: text("Weekly off", 30),
        paid_leave: text("Paid leave", 40),
        probation: text("Probation (empty for none)", 30),
        notice: text("Notice period", 30),
        pay_day: text("Pay is given on", 40),
        equipment: text("Equipment", 40),
      }],
      ["Sections of the letter", {
        c_place: area("Place of work", 700, { tokens: true, section: true }),
        c_pay: area("Pay", 900, { tokens: true, section: true }),
        c_probation: area("Probation", 700, { tokens: true, section: true }),
        c_duties: area("Responsibilities", 1200, { must: true, section: true, tokens: true }),
        c_leave: area("Working hours & leave", 900, { tokens: true, section: true }),
        c_equipment: area("Equipment & file handling", 900, { tokens: true, section: true }),
        c_secret: area("Confidentiality & ownership", 1000, { tokens: true, section: true }),
        c_notice: area("Notice & handover", 700, { tokens: true, section: true }),
      }],
    ],
  },
};
export const PAPER_KINDS = Object.keys(PAPERS);
export const CLIENT_KINDS = ["proposal", "agreement", "invoice"];
export const isPaperKind = (k) => Object.hasOwn(PAPERS, k ?? "");
export const fieldsOf = (kind) => Object.assign({}, ...PAPERS[kind].groups.map(([, f]) => f));
export const paperTitle = (kind, data) => (kind === "invoice" && data?.style === "proforma" ? "Pro forma invoice" : PAPERS[kind].title);
export const paperPath = (p) => (p.kind === "offer" ? `/offers/${p.id}` : `/papers/${p.id}`);
export const MAX_ITEMS = 10;

/* ---------------- Business details (one set for all papers) ---------------- */

export const BUSINESS = {
  signer: text("Who signs", 80), signer_title: text("Their title", 60),
  address: text("Office address", 240), city: text("Office city", 60), cities: text("Cities at the bottom of each page", 80),
  phone: text("Phone", 40), website: text("Website", 80),
  bank: text("Bank", 80), account_name: text("Account name", 80), account: text("Account number", 40), ifsc: text("IFSC", 20),
  upi: text("UPI ID (makes a QR on invoices)", 160),
};
// This code is public, so the name, address, phone and bank are never written here. The owner fills them in once.
export const BUSINESS_START = {
  signer: "", signer_title: "CEO, YENOH", address: "", city: "Amritsar", cities: "Amritsar / Mohali", phone: "", website: "www.yenoh.in",
  bank: "", account_name: "", account: "", ifsc: "", upi: "", next_invoice: 1,
};

/* ---------------- Starting wording ---------------- */

export function startOf(kind, day) {
  if (kind === "proposal")
    return {
      date: day, per: "month", headline: "Your story.\nOut there.", flow: "Create, Approve, Publish", flow_note: "Your team reviews everything before it is published.",
      foot: "Start dates will be confirmed with you. Extra work requires written approval.",
    };
  if (kind === "agreement")
    return {
      date: day, per: "month", notice: "15 days",
      terms: [
        "The Client will provide accurate brand information, required account access and timely approvals. Delayed approvals may shift the schedule.",
        "The {{fee_name}} is {{fee}}, inclusive of all taxes. No tax will be added.",
        "[[Advance: {{advance}}. The remaining {{balance}} is due {{balance_due}}.]]",
        "Services outside this package require written approval and a separate quote.",
        "[[Either party may cancel with {{notice}} written notice.]]",
      ].join("\n"),
    };
  if (kind === "invoice") return { date: day, due: addDays(day, 7), style: "invoice", tax_note: "Nil - included", items: [] };
  return {
    date: day, joining_date: day, emp_type: "Full-time", work_mode: "Onsite",
    hours: "9:00 AM - 5:00 PM", days: "Monday to Saturday", weekly_off: "Sunday", paid_leave: "1 day per month", probation: "1 month",
    notice: "15 days", pay_day: "10th of every month", equipment: "Employee-owned",
    c_place: "{{place}}",
    c_pay: "Your agreed monthly {{pay_word}} is {{salary}}[[ ({{salary_year}} annualised)]]. Pay for the preceding month is given on the {{pay_day}}, subject to applicable statutory deductions. Pay for an incomplete month will be calculated proportionately.",
    c_probation: "[[Your probation period is {{probation}}, beginning on {{joining_date}}. Your quality of work, turnaround time, attendance and ability to follow briefs will be reviewed during this period.]]",
    c_duties: "Complete the work assigned to you as {{role}}. Follow the approved brief, keep quality consistent, complete revisions and deliver within the assigned deadlines. Keep all working files and final files organised and accessible to the team.",
    c_leave: "Working hours are {{hours}}, {{days}}[[, with {{weekly_off}} as the weekly off]].[[ Paid leave: {{paid_leave}}.]] Planned leave should be requested in advance; in an emergency, inform your reporting manager as soon as possible. Applicable statutory breaks, holidays and leave entitlements remain unaffected.",
    c_equipment: "Keep the system you work on in working condition and notify the team promptly of technical issues that affect delivery. Store company and client files securely and make project files available to YENOH when required.",
    c_secret: "Client footage, unpublished campaigns, account credentials and internal business information must not be shared or used outside assigned work without permission. Work produced during employment belongs to YENOH, subject to applicable law. Do not publish client work in a personal portfolio without prior approval.",
    c_notice: "Either party may end employment by giving {{notice}} written notice, subject to applicable law. Before leaving, complete the agreed handover of pending work, project files, company materials and access credentials.",
  };
}

// What {{...}} in the wording turns into.
export function tokensFor(kind, d, business = BUSINESS_START) {
  const fee = Number(d.fee) || 0, advance = Number(d.advance) || 0, salary = Number(d.salary) || 0;
  const shown = Object.fromEntries(Object.entries(fieldsOf(kind)).map(([k, f]) => [k, f.kind === "date" ? longDate(d[k]) : f.kind === "rupees" ? (Number(d[k]) ? rupees(Number(d[k])) : "") : String(d[k] ?? "")]));
  return {
    ...shown,
    fee_name: (FEE_NAME[d.per] ?? "Fee").toLowerCase(),
    balance: advance && fee > advance ? rupees(fee - advance) : "",
    balance_due: d.balance_due || (advance ? "when the work is delivered" : ""),
    pay_word: d.emp_type === "Intern" ? "stipend" : "salary",
    salary_year: salary && d.emp_type !== "Intern" ? rupees(salary * 12) : "",
    place: d.work_mode === "WFH"
      ? "You will work from home. You are expected to be reachable and online during your scheduled hours."
      : `${business.address}. You are expected to work from this office during your scheduled hours.`,
  };
}
export const filled = (wording, tokens) => fillWording(wording, tokens).replace(/[ \t]+/g, " ").trim();
export const feeName = (per) => FEE_NAME[per] ?? "Fee";
export const perWords = (per) => ({ month: "Per month", project: "One time", year: "Per year" })[per] ?? "";

/* ---------------- Reading the form ---------------- */

const clean = (v) => String(v ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim();

// Returns { data, errors }. A draft may have empty parts; missingIn() says what is left before it can be sent.
export function readPaper(kind, input) {
  const data = {}, errors = [];
  for (const [key, f] of Object.entries(fieldsOf(kind))) {
    let v = clean(input[key]);
    if (f.kind !== "lines") v = v.replace(/\s+/g, " ");
    if (f.kind === "date" && v && !isDay(v)) { errors.push(`${f.label}: that is not a date.`); v = ""; }
    if (f.kind === "email" && v && !/^[^\s@]+@[^\s@]+\.[^\s@.]+$/.test(v)) { errors.push(`${f.label}: that address is not right.`); v = ""; }
    if (f.kind === "pick") v = Object.hasOwn(f.options, v) ? v : Object.keys(f.options)[0];
    if (f.kind === "rupees") {
      const n = readRupees(v);
      if (n === null) errors.push(`${f.label}: write whole rupees, like 10000.`);
      v = n ?? 0;
    } else if (f.max) v = v.slice(0, f.max);
    data[key] = v;
  }
  if (kind === "invoice") {
    data.items = [];
    for (let i = 0; i < MAX_ITEMS; i++) {
      const title = clean(input[`item_title_${i}`]).slice(0, 120), amount = readRupees(input[`item_amount_${i}`]);
      if (amount === null) errors.push(`Line ${i + 1}: write the amount in whole rupees, like 10000.`);
      if (title || amount) data.items.push({ title, detail: clean(input[`item_detail_${i}`]).slice(0, 200), qty: clean(input[`item_qty_${i}`]).slice(0, 30), amount: amount ?? 0 });
    }
    if (data.advance > totalOf(data)) errors.push("The advance is more than the total.");
  }
  if (kind === "agreement" && data.advance > data.fee) errors.push("The advance is more than the fee.");
  if (data.start_date && data.end_date && data.end_date < data.start_date) errors.push("The service ends before it starts.");
  if (kind === "invoice" && data.date && data.due && data.due < data.date) errors.push("The pay-by date is before the invoice date.");
  return { data, errors };
}

export const totalOf = (d) => (d.items ?? []).reduce((n, i) => n + (Number(i.amount) || 0), 0);

export function missingIn(kind, d) {
  const out = Object.entries(fieldsOf(kind)).filter(([k, f]) => f.must && !d[k]).map(([, f]) => f.label);
  if (kind === "invoice") {
    if (!d.items?.length || totalOf(d) <= 0) out.push("At least one line with an amount");
    else if (d.items.some((i) => !i.title)) out.push("A description on every line");
  }
  return out;
}

/* ---------------- One paper from another ---------------- */

const WHO_KEYS = Object.keys(WHO);
const keep = (d, keys) => Object.fromEntries(keys.filter((k) => d[k]).map((k) => [k, d[k]]));

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
// "December 2026" becomes "January 2027". Anything else is left empty, so nobody sends the old period by mistake.
export function nextPeriod(period) {
  const m = /^([A-Za-z]+) (\d{4})$/.exec(period ?? ""), i = m ? MONTHS.findIndex((x) => x.toLowerCase() === m[1].toLowerCase()) : -1;
  return i < 0 ? "" : `${MONTHS[(i + 1) % 12]} ${Number(m[2]) + (i === 11 ? 1 : 0)}`;
}
const monthYear = (day) => `${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;

export const NEXT = { proposal: ["agreement", "invoice"], agreement: ["invoice"], invoice: ["invoice"], offer: [] };

export function paperFrom(kind, from, day) {
  const d = from.data, start = startOf(kind, day), who = keep(d, WHO_KEYS);
  if (kind === "agreement") {
    const included = lines(d.included).map((l) => l.replace(/^([^:]{1,40}):\s*/, "$1: "));
    return {
      ...start, ...who, ...keep(d, ["service", "package", "fee", "per"]),
      intro: `This agreement records the ${d.per === "project" ? "project" : "package"} and the services provided by Yenoh.`,
      included: [...included, d.package_note, d.note_text].map((l) => String(l ?? "").replace(/\s*\n\s*/g, " ").trim()).filter(Boolean).join("\n"),
    };
  }
  if (kind === "invoice" && from.kind === "invoice")
    return { ...start, ...who, ...keep(d, ["style", "intro", "tax_note", "foot"]), items: (d.items ?? []).map((i) => ({ ...i })), period: nextPeriod(d.period), advance: 0 };
  if (kind === "invoice") {
    const qty = { month: "1 month", year: "1 year", project: "1" }[d.per] ?? "1";
    const first = d.start_date && d.start_date > day ? d.start_date : day;
    return {
      ...start, ...who, ...keep(d, ["advance"]),
      period: d.per === "month" ? monthYear(first) : "",
      items: [{ title: d.package || d.service || "", detail: d.package_note || "", qty, amount: Number(d.fee) || 0 }],
    };
  }
  return { ...start, ...who };
}

/* ---------------- Where a paper stands ---------------- */

export const ANSWERS = { accepted: "Accepted", changes: "Wants a change", declined: "Said no" };

// [chip colour, words]
export function standing(p, day) {
  if (p.status === "draft") return ["soft", "Draft"];
  if (p.status === "issuing") return ["yellow", "Being made…"];
  if (p.status === "cancelled") return ["grey", "Cancelled"];
  if (p.kind === "invoice") {
    const left = Number(p.total) - Number(p.paid || 0);
    if (left <= 0) return ["green", "Paid"];
    if (p.due < day) { const n = diffDays(day, p.due); return ["red", `Late ${n} ${n === 1 ? "day" : "days"}`]; }
    return Number(p.paid) > 0 ? ["yellow", "Part paid"] : ["yellow", "To be paid"];
  }
  if (p.status === "accepted") return ["green", "Accepted"];
  if (p.status === "changes") return ["red", "Wants a change"];
  if (p.status === "declined") return ["grey", "Said no"];
  if (isClosed(p, day)) return ["grey", "Time is over"];
  return p.opened_at ? ["yellow", "Opened"] : ["yellow", "Waiting"];
}
export const isClosed = (p, day) => !!p.valid_until && p.valid_until < day;
export const canAnswer = (p, day) => !!PAPERS[p.kind]?.steps && ["sent", "changes"].includes(p.status) && !isClosed(p, day);
