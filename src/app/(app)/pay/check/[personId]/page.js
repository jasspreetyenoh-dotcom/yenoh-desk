import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { get } from "@/lib/db";
import { oneHint, paidInTaxYear, payPerson } from "@/lib/pay";
import { MONTHLY, askTax, baseFor, daysIn, isMonth, leaveCut, monthName, monthOf, rupees, taxYear, taxYearName } from "@/lib/payMath";
import { fmtDate, today } from "@/lib/time";
import { approveMonth } from "@/app/pay-actions";
import { PageHead } from "@/components/ui";
import PayExtras from "@/components/PayExtras";
import { PayTabs } from "@/components/pay";

export const metadata = { title: "Check pay · Yenoh Desk" };

const ERRORS = {
  amount: "Use whole rupees, like 1500, and days like 1 or 0.5.",
  total: "The cuts are more than the pay.",
  dates: "They did not work in this month.",
  kind: "They do not get monthly pay.",
};

export default async function CheckPayPage({ params, searchParams }) {
  await requireOwner();
  const { personId } = await params;
  const { month, error } = await searchParams;
  const p = await payPerson(Number(personId) || 0);
  if (!p || !isMonth(month) || month > monthOf(today())) notFound();
  const old = await get("SELECT * FROM payments WHERE person_id = ? AND month = ? AND kind != 'work'", p.id, month);
  if (old?.status === "paid") redirect(`/pay/${old.id}`);
  const base = MONTHLY.includes(p.kind) ? baseFor(p, month) : 0;
  if (base <= 0) redirect(`/pay?month=${month}`);
  const d = daysIn(p, month);
  const hint = p.user_id ? await oneHint(p, month) : "";
  const got = p.user_id ? 0 : await paidInTaxYear(p.id, today());

  return (
    <>
      <PageHead title={`${monthName(month)}:`} mark={p.name} sub="Check, change what you need, then approve. No money moves yet." />
      <PayTabs on="list" />
      {ERRORS[error] && <div className="msg err">{ERRORS[error]}</div>}
      <div className="card" style={{ maxWidth: 640 }}>
        <p style={{ marginBottom: 6 }}>{p.kind === "stipend" ? "Stipend" : "Salary"}: <b>{rupees(p.amount)}</b> a month</p>
        {d.days !== d.full && <p style={{ marginBottom: 6 }}>Worked {fmtDate(d.from)} to {fmtDate(d.to)} ({d.days} of {d.full} days), so <b>{rupees(base)}</b> for this month.</p>}
        {hint && (
          <div className="msg">
            Attendance shows {hint}. One day of unpaid leave is {rupees(leaveCut(p.amount, 1, base))}. People forget to check in and Desk does not know your holidays, so you decide.
          </div>
        )}
        {!p.user_id && askTax(base, got) && (
          <div className="msg">{got > 0 && `They already got ${rupees(got)} in tax year ${taxYearName(taxYear(today()))}. `}You may have to cut tax (TDS). Ask your CA before you pay.</div>
        )}
        <form action={approveMonth} style={{ marginTop: 14 }}>
          <input type="hidden" name="person_id" value={p.id} />
          <input type="hidden" name="month" value={month} />
          <PayExtras base={base} monthly={p.amount} start={old ?? {}} button="Approve" />
        </form>
      </div>
      <Link href={`/pay?month=${month}`} className="linkbtn" style={{ display: "inline-block", marginTop: 14 }}>Back to the list</Link>
    </>
  );
}
