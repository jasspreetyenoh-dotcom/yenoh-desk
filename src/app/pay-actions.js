"use server";

// Everything on the Pay pages. Owner only.
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { get, run, transaction } from "@/lib/db";
import { requireOwner } from "@/lib/auth";
import { today, fmtDate } from "@/lib/time";
import { cleanEmail } from "@/lib/emails";
import { notify } from "@/lib/notify";
import { logPay, monthRows, payPerson, sendSlip, slipFor } from "@/lib/pay";
import {
  KINDS, METHODS, MONTHLY, MAX_RUPEES, baseFor, cleanRef, cleanUpi, isDay, isMonth, leaveCut, monthName, monthOf, readDays, readRupees, rupees, totalOf,
} from "@/lib/payMath";

const str = (fd, k, max = 200) => String(fd.get(k) ?? "").trim().slice(0, max);
const int = (fd, k) => {
  const n = Number(fd.get(k));
  return Number.isInteger(n) && n > 0 ? n : 0;
};
const refresh = () => revalidatePath("/", "layout");

/* ---------------- People ---------------- */

export async function savePerson(fd) {
  const owner = await requireOwner();
  const id = int(fd, "id");
  const before = id ? await get("SELECT * FROM pay_people WHERE id = ?", id) : null;
  if (id && !before) redirect("/pay/people");
  const userId = before ? before.user_id : int(fd, "user_id") || null;
  const form = before ? `/pay/people/${id}?` : `/pay/people/new?${userId ? `user=${userId}&` : ""}`;
  const fail = (why) => redirect(`${form}error=${why}`);

  const kind = str(fd, "kind");
  if (!Object.hasOwn(KINDS, kind)) fail("kind");
  const amount = MONTHLY.includes(kind) ? readRupees(fd.get("amount")) : 0;
  if (amount === null || (MONTHLY.includes(kind) && amount === 0)) fail("amount");
  const typedUpi = str(fd, "upi", 200);
  const upi = cleanUpi(typedUpi);
  if (typedUpi && !upi) fail("upi");
  const start = str(fd, "start_on", 10);
  const end = str(fd, "end_on", 10);
  if (!isDay(start) || (end && (!isDay(end) || end < start))) fail("dates");
  const typedEmail = userId ? "" : str(fd, "email", 254);
  const email = cleanEmail(typedEmail);
  if (typedEmail && !email) fail("email");
  const name = userId ? "" : str(fd, "name", 80);
  if (userId ? !(await get("SELECT id FROM users WHERE id = ?", userId)) : !name) fail("name");
  const note = str(fd, "note", 500);

  let personId = id;
  if (before) {
    await run("UPDATE pay_people SET name = ?, email = ?, kind = ?, amount = ?, upi = ?, start_on = ?, end_on = ?, note = ? WHERE id = ?", name, email, kind, amount, upi, start, end, note, id);
    const changes = [
      before.kind !== kind && `paid as: ${KINDS[kind]}`,
      before.amount !== amount && `amount ${rupees(before.amount)} → ${rupees(amount)}`,
      before.upi !== upi && `UPI ID ${before.upi || "none"} → ${upi || "none"}`,
      before.start_on !== start && `first day ${start}`,
      before.end_on !== end && `last day ${end || "removed"}`,
    ].filter(Boolean);
    if (changes.length) await logPay({ run }, id, null, `Changed: ${changes.join(", ")}`, owner.id);
  } else {
    const r = await run(
      `INSERT INTO pay_people(user_id, name, email, kind, amount, upi, start_on, end_on, note, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(user_id) DO NOTHING`,
      userId, name, email, kind, amount, upi, start, end, note, Date.now()
    );
    if (!r.changes) redirect(`/pay/people/${(await get("SELECT id FROM pay_people WHERE user_id = ?", userId)).id}`);
    personId = r.id;
    await logPay({ run }, personId, null, `Set up: ${KINDS[kind]}${amount ? `, ${rupees(amount)}` : ""}${upi ? `, UPI ID ${upi}` : ""}`, owner.id);
  }
  refresh();
  redirect(`/pay/people/${personId}?saved=1`);
}

// For someone added by mistake. Anyone with a payment or work stays, so the records stay complete.
export async function removePerson(fd) {
  await requireOwner();
  const id = int(fd, "id");
  const gone = await transaction(async (tx) => {
    if (await tx.get("SELECT 1 AS x FROM payments WHERE person_id = ?1 UNION SELECT 1 FROM pay_work WHERE person_id = ?1", id)) return false;
    await tx.run("DELETE FROM pay_log WHERE person_id = ?", id);
    await tx.run("DELETE FROM pay_people WHERE id = ?", id);
    return true;
  });
  refresh();
  redirect(gone ? "/pay/people?removed=1" : `/pay/people/${id}?error=used`);
}

/* ---------------- Approving ---------------- */

// The parts typed by the owner. Returns null when something is not a sensible number.
function readExtras(fd) {
  const x = {
    leave_days: readDays(fd.get("leave_days")), bonus: readRupees(fd.get("bonus")), cut: readRupees(fd.get("cut")), tax: readRupees(fd.get("tax")),
    bonus_note: str(fd, "bonus_note", 80), cut_note: str(fd, "cut_note", 80),
  };
  return [x.leave_days, x.bonus, x.cut, x.tax].includes(null) ? null : x;
}

// Writes an approved payment. Nothing to pay (a whole month of unpaid leave) is closed straight away.
const insertPayment = (tx, p) => {
  const nothing = p.total === 0;
  return tx.run(
    `INSERT INTO payments(person_id, month, kind, name, base, leave_days, leave_cut, bonus, bonus_note, cut, cut_note, tax, total, status, paid_on, method, approved_at, paid_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    p.person_id, p.month, p.kind, p.name, p.base, p.leave_days, p.leave_cut, p.bonus, p.bonus_note, p.cut, p.cut_note, p.tax, p.total,
    nothing ? "paid" : "ready", nothing ? today() : "", nothing ? "Nothing to pay" : "", Date.now(), nothing ? Date.now() : null
  );
};

// Approves one person's month, or changes it while it is not paid yet.
export async function approveMonth(fd) {
  const owner = await requireOwner();
  const personId = int(fd, "person_id");
  const month = str(fd, "month", 7);
  if (!isMonth(month) || month > monthOf(today())) redirect("/pay");
  const back = (why) => redirect(`/pay/check/${personId}?month=${month}&error=${why}`);
  const x = readExtras(fd);
  if (!x) back("amount");

  const r = await transaction(async (tx) => {
    const person = await payPerson(personId, tx);
    if (!person || !MONTHLY.includes(person.kind)) return { why: "kind" };
    const base = baseFor(person, month);
    if (base <= 0) return { why: "dates" };
    const old = await tx.get("SELECT id, status FROM payments WHERE person_id = ? AND month = ? AND kind != 'work'", personId, month);
    if (old?.status === "paid") return { id: old.id };
    const leave_cut = leaveCut(person.amount, x.leave_days, base);
    const total = totalOf({ base, leave_cut, ...x });
    if (total < 0 || total > MAX_RUPEES) return { why: "total" };
    if (old) await tx.run("DELETE FROM payments WHERE id = ? AND status = 'ready'", old.id);
    const made = await insertPayment(tx, { person_id: personId, month, kind: person.kind, name: person.name, base, leave_cut, total, ...x });
    await logPay(tx, personId, made.id, `${old ? "Changed" : "Approved"} ${monthName(month)}: ${rupees(total)}`, owner.id);
    return { id: made.id };
  });
  if (r.why) back(r.why);
  refresh();
  redirect(`/pay/${r.id}`);
}

// Approves, in one press, everyone in the month who has nothing to look at.
export async function approveEasy(fd) {
  const owner = await requireOwner();
  const month = str(fd, "month", 7);
  if (!isMonth(month) || month > monthOf(today())) redirect("/pay");
  const easy = (await monthRows(month)).filter((r) => !r.payment && !r.hint && !r.partial && !r.gone && r.base > 0);
  let n = 0;
  for (const { person, base } of easy) {
    n += await transaction(async (tx) => {
      if (await tx.get("SELECT id FROM payments WHERE person_id = ? AND month = ? AND kind != 'work'", person.id, month)) return 0;
      const p = { person_id: person.id, month, kind: person.kind, name: person.name, base, leave_days: 0, leave_cut: 0, bonus: 0, bonus_note: "", cut: 0, cut_note: "", tax: 0, total: base };
      const made = await insertPayment(tx, p);
      await logPay(tx, person.id, made.id, `Approved ${monthName(month)}: ${rupees(base)}`, owner.id);
      return 1;
    });
  }
  refresh();
  redirect(`/pay?month=${month}&approved=${n}`);
}

// Takes back an approval. Only while it is not paid.
export async function cancelPayment(fd) {
  const owner = await requireOwner();
  const id = int(fd, "id");
  const p = await transaction(async (tx) => {
    const pay = await tx.get("SELECT * FROM payments WHERE id = ? AND status = 'ready'", id);
    if (!pay) return null;
    await tx.run("UPDATE pay_work SET payment_id = NULL WHERE payment_id = ?", id);
    await tx.run("DELETE FROM payments WHERE id = ?", id);
    await logPay(tx, pay.person_id, null, `Took back the approval of ${rupees(pay.total)} (${monthName(pay.month)})`, owner.id);
    return pay;
  });
  refresh();
  redirect(p ? (p.kind === "work" ? `/pay/people/${p.person_id}` : `/pay?month=${p.month}`) : `/pay/${id}`);
}

/* ---------------- Work done by freelancers ---------------- */

export async function addWork(fd) {
  await requireOwner();
  const personId = int(fd, "person_id");
  const person = await get("SELECT id, kind FROM pay_people WHERE id = ?", personId);
  if (!person || person.kind !== "work") redirect("/pay/people");
  const back = (q) => redirect(`/pay/people/${personId}?${q}#work`);
  const title = str(fd, "title", 120);
  const qty = int(fd, "qty");
  const rate = readRupees(fd.get("rate"));
  const doneOn = str(fd, "done_on", 10);
  if (!title || !qty || qty > 10000 || !rate || qty * rate > MAX_RUPEES || !isDay(doneOn) || doneOn > today()) back("error=work");
  const client = int(fd, "client_id");
  const ref = str(fd, "ref", 36);
  // The ref comes from the form, so pressing Add twice does not add the work twice.
  await run(
    "INSERT INTO pay_work(person_id, title, qty, rate, amount, client_id, done_on, ref, created_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(ref) DO NOTHING",
    personId, title, qty, rate, qty * rate, client && (await get("SELECT id FROM clients WHERE id = ?", client)) ? client : null, doneOn, ref || null, Date.now()
  );
  refresh();
  back("added=1");
}

export async function removeWork(fd) {
  await requireOwner();
  const w = await get("SELECT person_id FROM pay_work WHERE id = ?", int(fd, "id"));
  if (!w) redirect("/pay/people");
  await run("DELETE FROM pay_work WHERE id = ? AND payment_id IS NULL", int(fd, "id"));
  refresh();
  redirect(`/pay/people/${w.person_id}#work`);
}

// Puts the ticked work into one payment.
export async function approveWork(fd) {
  const owner = await requireOwner();
  const personId = int(fd, "person_id");
  const back = (why) => redirect(`/pay/people/${personId}?error=${why}#work`);
  const x = readExtras(fd);
  if (!x) back("extras");
  const ids = [...new Set(fd.getAll("work").map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 500);
  if (!ids.length) back("none");
  const r = await transaction(async (tx) => {
    const person = await payPerson(personId, tx);
    if (!person) return { why: "none" };
    const open = await tx.get("SELECT id FROM payments WHERE person_id = ? AND kind = 'work' AND status = 'ready'", personId);
    if (open) return { id: open.id };
    const marks = ids.map(() => "?").join(",");
    const work = await tx.all(`SELECT id, amount FROM pay_work WHERE person_id = ? AND payment_id IS NULL AND id IN (${marks})`, personId, ...ids);
    if (work.length !== ids.length) return { why: "stale" };
    const base = work.reduce((n, w) => n + w.amount, 0);
    const extras = { ...x, leave_days: 0, leave_cut: 0 };
    const total = totalOf({ base, ...extras });
    if (total <= 0 || total > MAX_RUPEES) return { why: "total" };
    const made = await insertPayment(tx, { person_id: personId, month: monthOf(today()), kind: "work", name: person.name, base, total, ...extras });
    await tx.run(`UPDATE pay_work SET payment_id = ? WHERE person_id = ? AND payment_id IS NULL AND id IN (${marks})`, made.id, personId, ...ids);
    await logPay(tx, personId, made.id, `Approved ${rupees(total)} for ${work.length} ${work.length === 1 ? "work" : "works"}`, owner.id);
    return { id: made.id };
  });
  if (r.why) back(r.why);
  refresh();
  redirect(`/pay/${r.id}`);
}

/* ---------------- Paid ---------------- */

// The owner has sent the money and says so. Works once, only for the amount shown on the page they paid from.
export async function markPaid(fd) {
  const owner = await requireOwner();
  const id = int(fd, "id");
  const back = (q) => redirect(`/pay/${id}?${q}`);
  const p = await get("SELECT * FROM payments WHERE id = ?", id);
  if (!p) redirect("/pay");
  if (p.status === "paid") back("done=1");
  if (Number(fd.get("total")) !== p.total) back("error=changed");
  const method = str(fd, "method");
  if (!METHODS.includes(method)) back("error=method");
  const typedRef = str(fd, "ref", 60);
  const ref = cleanRef(typedRef);
  if ((typedRef && !ref) || (!ref && method !== "Cash")) back("error=ref");
  const paidOn = str(fd, "paid_on", 10);
  if (!isDay(paidOn) || paidOn > today()) back("error=date");
  const used = ref && (await get("SELECT id FROM payments WHERE ref = ? AND id != ?", ref, id));
  if (used) back(`error=used&other=${used.id}`);

  const person = await payPerson(p.person_id);
  const now = Date.now();
  let r;
  try {
    r = await run(
      "UPDATE payments SET status = 'paid', paid_on = ?, method = ?, ref = ?, upi = ?, paid_at = ? WHERE id = ? AND status = 'ready' AND total = ?",
      paidOn, method, ref, method === "UPI" ? person.upi : "", now, id, p.total
    );
  } catch (e) {
    if (!/UNIQUE/i.test(e.message)) throw e;
    back("error=used");
  }
  if (r.changes) {
    await logPay({ run }, p.person_id, id, `Marked as paid: ${rupees(p.total)} by ${method}${ref ? `, ${ref}` : ""}, on ${paidOn}`, owner.id);
    if (fd.get("tell") === "on") {
      const paid = await get("SELECT * FROM payments WHERE id = ?", id);
      after(() => sendSlip(paid, owner.id));
    }
    refresh();
  }
  back("done=1");
}

// For a payment marked by mistake, or one the bank sent back. The old payment number stays in the history.
export async function undoPaid(fd) {
  const owner = await requireOwner();
  const id = int(fd, "id");
  const reason = str(fd, "reason", 200);
  if (!reason) redirect(`/pay/${id}?error=reason`);
  const p = await get("SELECT * FROM payments WHERE id = ? AND status = 'paid'", id);
  if (!p) redirect(`/pay/${id}`);
  // A freelancer can have only one payment waiting at a time.
  if (p.kind === "work" && (await get("SELECT id FROM payments WHERE person_id = ? AND kind = 'work' AND status = 'ready'", p.person_id))) redirect(`/pay/${id}?error=open`);
  const nothing = p.total === 0;
  const r = nothing
    ? await run("DELETE FROM payments WHERE id = ? AND status = 'paid' AND total = 0", id)
    : await run("UPDATE payments SET status = 'ready', paid_on = '', method = '', ref = '', upi = '', paid_at = NULL WHERE id = ? AND status = 'paid'", id);
  if (r.changes) {
    await logPay({ run }, p.person_id, nothing ? null : id, `Not paid after all (${rupees(p.total)}${p.ref ? `, ${p.ref}` : ""}). Reason: ${reason}`, owner.id);
    const person = await payPerson(p.person_id);
    if (!nothing && person.user_id && person.account_active) {
      await notify(person.user_id, {
        kind: "pay", title: `Correction: not paid yet (${slipFor(p)})`,
        body: `This payment was marked as paid on ${fmtDate(p.paid_on)}, but it did not go through. You will get a new message when it is paid.`, link: "/my-pay",
      });
    }
    refresh();
  }
  redirect(nothing ? `/pay?month=${p.month}` : `/pay/${id}?undone=1`);
}
