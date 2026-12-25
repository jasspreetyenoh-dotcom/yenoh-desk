import { test } from "node:test";
import assert from "node:assert/strict";
import {
  askTax, baseFor, cleanRef, cleanUpi, daysIn, isDay, isMonth, lastDay, leaveCut, moveMonth, readDays, readRupees,
  rupees, slipLines, taxYear, taxYearName, totalOf, upiLink,
} from "../src/lib/payMath.js";

const asha = { amount: 18000, start_on: "2026-01-01", end_on: "" };

test("a full month pays the full amount, whatever its length", () => {
  for (const m of ["2026-02", "2026-04", "2026-12", "2028-02"]) assert.equal(baseFor(asha, m), 18000);
});

test("joining or leaving during the month pays a share", () => {
  assert.equal(baseFor({ ...asha, start_on: "2026-12-16" }, "2026-12"), 9290); // 16 of 31 days
  assert.equal(baseFor({ ...asha, end_on: "2026-11-15" }, "2026-11"), 9000); // 15 of 30 days
  assert.equal(baseFor({ ...asha, start_on: "2026-12-31" }, "2026-12"), 581); // one day
  assert.equal(baseFor({ ...asha, start_on: "2027-01-01" }, "2026-12"), 0);
  assert.equal(baseFor({ ...asha, end_on: "2026-11-30" }, "2026-12"), 0);
  assert.deepEqual(daysIn({ ...asha, start_on: "2026-12-10", end_on: "2026-12-19" }, "2026-12"), { from: "2026-12-10", to: "2026-12-19", days: 10, full: 31 });
});

test("leave is a 30th of the pay per day and never more than there is to pay", () => {
  assert.equal(leaveCut(18000, 1, 18000), 600);
  assert.equal(leaveCut(18000, 0.5, 18000), 300);
  assert.equal(leaveCut(18000, 31, 18000), 18000);
  assert.equal(leaveCut(18000, 20, 9000), 9000);
  assert.equal(leaveCut(10000, 1, 10000), 333);
});

test("total adds and cuts everything once", () => {
  assert.equal(totalOf({ base: 18000, leave_cut: 600, bonus: 1000, cut: 2000, tax: 200 }), 16200);
  const p = { kind: "salary", base: 18000, leave_days: 1, leave_cut: 600, bonus: 1000, bonus_note: "Diwali", cut: 2000, cut_note: "", tax: 200 };
  assert.equal(slipLines(p).reduce((n, [, v]) => n + v, 0), totalOf(p));
  assert.deepEqual(slipLines(p).map(([l]) => l), ["Salary", "Unpaid leave (1 day)", "Diwali", "Other cut", "Tax"]);
});

test("typed amounts and days are read strictly", () => {
  assert.equal(readRupees("₹1,50,000"), 150000);
  assert.equal(readRupees(""), 0);
  for (const bad of ["-5", "10.5", "1e5", "abc", "99999999", "10000001"]) assert.equal(readRupees(bad), null, bad);
  assert.equal(readDays("1.5"), 1.5);
  for (const bad of ["-1", "0.3", "32", "x", "Infinity"]) assert.equal(readDays(bad), null, bad);
});

test("months, tax years and dates", () => {
  assert.equal(moveMonth("2026-01", -1), "2025-12");
  assert.equal(moveMonth("2026-12", 1), "2027-01");
  assert.equal(lastDay("2028-02"), "2028-02-29");
  assert.equal(taxYear("2027-03-31"), 2026);
  assert.equal(taxYear("2027-04-01"), 2027);
  assert.equal(taxYearName(2099), "2099-00");
  assert.ok(isMonth("2026-12") && !isMonth("2026-13") && !isMonth("2026-1") && !isMonth(undefined));
  assert.ok(isDay("2026-12-31") && !isDay("2026-02-31") && !isDay("") && !isDay("31-12-2026"));
});

test("UPI IDs, payment numbers and the QR", () => {
  assert.equal(cleanUpi(" Asha.K@OkAxis "), "asha.k@okaxis");
  assert.equal(cleanUpi("123456789@HDFC0000001.ifsc.npci"), "123456789@hdfc0000001.ifsc.npci");
  for (const bad of ["asha", "asha@gmail.com", "a b@ybl", "x@", "asha@ybl&am=1", ""]) assert.equal(cleanUpi(bad), "", bad);
  assert.equal(cleanRef(" 4123 4567 8901 "), "412345678901");
  assert.equal(cleanRef("abc"), "");
  const u = new URL(upiLink({ upi: "asha@ybl", name: "Asha & Co?am=1", amount: 17400, note: "Yenoh pay Dec 2026" }));
  assert.equal(u.searchParams.get("pa"), "asha@ybl");
  assert.equal(u.searchParams.get("am"), "17400.00");
  assert.equal(u.searchParams.getAll("am").length, 1);
  assert.equal(u.searchParams.get("pn"), "Asha   Co am 1");
});

test("tax reminder and Indian number style", () => {
  assert.ok(!askTax(30000, 0) && askTax(30001, 0) && !askTax(20000, 30000) && askTax(20001, 30000));
  assert.equal(rupees(1234567), "₹12,34,567");
  assert.equal(rupees(-600), "−₹600");
});
