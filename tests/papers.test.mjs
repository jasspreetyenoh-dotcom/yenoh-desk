// The rules behind offer letters, proposals, agreements and invoices.
import { test } from "node:test";
import assert from "node:assert/strict";
import { canAnswer, fieldsOf, filled, linesOf, missingIn, nextPeriod, paperFrom, readPaper, standing, startOf, tokensFor, totalOf, PAPERS } from "../src/lib/papers/kinds.js";

const day = "2026-12-25";
const proposal = readPaper("proposal", {
  ...startOf("proposal", day), name: "Example Foundation", email: "a@example.test", address: "Street 1", service: "Social media", package: "10 videos", package_note: "One revision each",
  fee: "₹10,000", per: "month", included: "Create: videos up to 1 minute\nReview: one revision",
}).data;

test("amounts are read as whole rupees, and mistakes are named", () => {
  assert.equal(proposal.fee, 10000);
  const bad = readPaper("proposal", { ...proposal, fee: "10.5", date: "2026-02-31", email: "nope" });
  assert.equal(bad.errors.length, 3);
  assert.deepEqual([bad.data.fee, bad.data.date, bad.data.email], [0, "", ""]);
});

test("a draft says what is missing before it can be made", () => {
  assert.deepEqual(missingIn("proposal", proposal), []);
  assert.ok(missingIn("proposal", readPaper("proposal", startOf("proposal", day)).data).includes("Price"));
  const empty = readPaper("invoice", { ...startOf("invoice", day), name: "x" }).data;
  assert.deepEqual(missingIn("invoice", empty), ["At least one line with an amount"]);
  assert.deepEqual(missingIn("invoice", { ...empty, items: [{ title: "", amount: 5 }] }), ["A description on every line"]);
});

test("proposal, agreement, invoice and the next invoice carry everything along", () => {
  const a = paperFrom("agreement", { kind: "proposal", data: proposal }, day);
  assert.deepEqual([a.name, a.address, a.package, a.fee, a.per], ["Example Foundation", "Street 1", "10 videos", 10000, "month"]);
  assert.ok(a.included.includes("Create: videos up to 1 minute") && a.included.includes("One revision each"));
  const i = paperFrom("invoice", { kind: "agreement", data: { ...a, advance: 5000 } }, day);
  assert.deepEqual([totalOf(i), i.advance, i.period, i.items[0].qty, i.due], [10000, 5000, "December 2026", "1 month", "2027-01-01"]);
  const n = paperFrom("invoice", { kind: "invoice", data: i }, "2027-01-25");
  assert.deepEqual([totalOf(n), n.advance, n.period, n.date], [10000, 0, "January 2027", "2027-01-25"]);
  n.items[0].amount = 1; // the new one is a copy, not the same list
  assert.equal(totalOf(i), 10000);
});

test("the next period, also at the end of a year", () => {
  assert.equal(nextPeriod("December 2026"), "January 2027");
  assert.equal(nextPeriod("dates to be confirmed"), "");
});

test("wording fills in, and parts about empty boxes disappear", () => {
  const terms = startOf("agreement", day).terms;
  const without = linesOf(filled(terms, tokensFor("agreement", { fee: 10000, per: "month", notice: "15 days" })));
  assert.ok(without.some((l) => l.includes("The monthly fee is ₹10,000")) && !without.some((l) => l.includes("Advance")));
  const withIt = filled(terms, tokensFor("agreement", { fee: 10000, advance: 4000, per: "month", notice: "" }));
  assert.match(withIt, /Advance: ₹4,000\. The remaining ₹6,000 is due when the work is delivered\./);
  assert.doesNotMatch(withIt, /cancel/);
  const o = startOf("offer", day);
  assert.match(filled(o.c_pay, tokensFor("offer", { ...o, salary: 20000 })), /salary is ₹20,000 \(₹2,40,000 annualised\)/);
  assert.match(filled(o.c_pay, tokensFor("offer", { ...o, salary: 8000, emp_type: "Intern" })), /stipend is ₹8,000\. Pay/);
  assert.equal(filled(o.c_probation, tokensFor("offer", { ...o, probation: "" })), "");
});

test("no starting wording uses a word that nothing fills in", () => {
  for (const kind of Object.keys(PAPERS)) {
    const start = startOf(kind, day), known = tokensFor(kind, start);
    for (const [k, v] of Object.entries(start)) for (const m of String(v).matchAll(/\{\{\s*([a-z_]+)\s*\}\}/g)) assert.ok(m[1] in known, `${kind}.${k}: ${m[1]}`);
    for (const k of Object.keys(start)) assert.ok(k === "items" || k in fieldsOf(kind), `${kind}.${k} has no box`);
  }
});

test("wrong advances and dates are refused", () => {
  assert.match(readPaper("agreement", { fee: "100", advance: "200" }).errors.join(), /advance/);
  assert.match(readPaper("invoice", { item_title_0: "x", item_amount_0: "100", advance: "200" }).errors.join(), /advance/);
  assert.match(readPaper("invoice", { date: "2026-12-20", due: "2026-12-10" }).errors.join(), /pay-by/);
});

test("where an invoice stands, and who can still answer", () => {
  const i = { kind: "invoice", status: "sent", total: 100, paid: 0, due: "2026-12-25" };
  assert.equal(standing(i, day)[1], "To be paid");
  assert.equal(standing({ ...i, due: "2026-12-24" }, day)[1], "Late 1 day");
  assert.equal(standing({ ...i, paid: 40 }, day)[1], "Part paid");
  assert.equal(standing({ ...i, paid: 100, due: "2026-01-01" }, day)[1], "Paid");
  const p = { kind: "proposal", status: "sent", valid_until: day };
  assert.equal(canAnswer(p, day), true);
  assert.equal(canAnswer(p, "2026-12-26"), false);
  for (const status of ["draft", "accepted", "declined", "cancelled"]) assert.equal(canAnswer({ ...p, status }, day), false);
  assert.equal(canAnswer(i, day), false);
});
