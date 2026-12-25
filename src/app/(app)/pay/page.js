import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { today } from "@/lib/time";
import { currentPayMonth, monthRows, withoutPay, workRows } from "@/lib/pay";
import { isMonth, monthName, monthOf, moveMonth, rupees, taxYear, taxYearName } from "@/lib/payMath";
import { approveEasy } from "@/app/pay-actions";
import { PageHead } from "@/components/ui";
import { PayTabs, PayChip } from "@/components/pay";

export const metadata = { title: "Pay · Yenoh Desk" };

export default async function PayPage({ searchParams }) {
  await requireOwner();
  const q = await searchParams;
  const now = monthOf(today());
  const month = isMonth(q.month) && q.month <= now ? q.month : await currentPayMonth();
  const [rows, work, missing] = await Promise.all([monthRows(month), workRows(month), withoutPay()]);
  const easy = rows.filter((r) => !r.payment && !r.hint && !r.partial && !r.gone && r.base > 0);
  const payments = [...rows.map((r) => r.payment).filter(Boolean), ...work.payments];
  const sum = (list) => list.reduce((n, p) => n + p.total, 0);
  const unchecked = rows.filter((r) => !r.payment);
  const waiting = work.people.filter((p) => p.open);
  const year = taxYear(today());

  return (
    <>
      <PageHead title="Pay" mark="list" sub="Desk works out the pay. You send the money from your own UPI app or bank, then mark it here. Only you can see this page." />
      <PayTabs on="list" />
      {q.approved && <div className="msg ok">{q.approved === "0" ? "There was nothing to approve." : `${q.approved} approved. Open each one to pay.`}</div>}
      {missing.length > 0 && (
        <div className="msg">
          Pay is not set up for {missing.slice(0, 5).map((m) => m.name).join(", ")}{missing.length > 5 ? ` and ${missing.length - 5} more` : ""}.{" "}
          <Link href="/pay/people" className="linkbtn">Set it up</Link>
        </div>
      )}

      <div className="pay-months">
        <Link href={`/pay?month=${moveMonth(month, -1)}`} className="btn-sm btn-white" aria-label="Month before">←</Link>
        <b>{monthName(month)}</b>
        {month < now && <Link href={`/pay?month=${moveMonth(month, 1)}`} className="btn-sm btn-white" aria-label="Month after">→</Link>}
      </div>

      <div className="stack">
        <div className="stats">
          <div className="stat"><b>{rupees(sum(payments.filter((p) => p.status === "paid")))}</b><span>Paid</span></div>
          <div className="stat"><b>{rupees(sum(payments.filter((p) => p.status === "ready")))}</b><span>Ready to pay</span></div>
          <div className="stat"><b>{rupees(unchecked.reduce((n, r) => n + r.base, 0))}</b><span>To check ({unchecked.length})</span></div>
          <div className="stat"><b>{rupees(waiting.reduce((n, p) => n + p.open.total, 0))}</b><span>Freelance work not paid</span></div>
        </div>

        <div className="card">
          <h2>Monthly staff and interns</h2>
          {rows.length === 0 ? (
            <p className="empty">Nobody gets monthly pay for {monthName(month)}. <Link href="/pay/people" className="linkbtn">Set up people</Link></p>
          ) : (
            rows.map(({ person, payment, base, hint, partial, gone }) => (
              <div className="pay-row" key={person.id}>
                <div className="pay-who">
                  <b>{person.name}</b>
                  <div className="muted">
                    {[
                      (payment ?? person).kind === "stipend" ? "Stipend" : "Salary",
                      !payment && partial && `${partial.days} of ${partial.full} days in the month`,
                      !payment && hint,
                    ].filter(Boolean).join(" · ")}
                  </div>
                  {gone && <div className="chip red">Account is off. Set their last day</div>}
                </div>
                <b className="sum">{rupees(payment ? payment.total : base)}</b>
                <div className="do">
                  <PayChip payment={payment} />
                  <Link href={payment ? `/pay/${payment.id}` : gone ? `/pay/people/${person.id}` : `/pay/check/${person.id}?month=${month}`} className={"btn-sm" + (payment?.status === "ready" ? "" : " btn-white")}>
                    {!payment ? "Check" : payment.status === "ready" ? "Pay" : "Open"}
                  </Link>
                </div>
              </div>
            ))
          )}
          {easy.length > 1 && (
            <form action={approveEasy} style={{ marginTop: 14 }}>
              <input type="hidden" name="month" value={month} />
              <button className="btn-sm">Approve the {easy.length} with nothing to look at</button>
            </form>
          )}
          {rows.length > 0 && <p className="muted" style={{ marginTop: 12 }}>Monthly pay is due by the 7th of the next month. Leave is never cut by itself: you decide when you check.</p>}
        </div>

        <div className="card">
          <h2>Freelancers, paid per work</h2>
          {work.people.length === 0 && work.payments.length === 0 ? (
            <p className="empty">No freelancers yet. <Link href="/pay/people/new?kind=work" className="linkbtn">Add one</Link></p>
          ) : (
            <>
              {work.people.map((p) => (
                <div className="pay-row" key={`p${p.id}`}>
                  <div className="pay-who"><b>{p.name}</b><div className="muted">{p.open ? `${p.open.n} ${p.open.n === 1 ? "work" : "works"} not paid` : "No work waiting"}</div></div>
                  <b className="sum">{p.open ? rupees(p.open.total) : ""}</b>
                  <div className="do">
                    {p.open && <span className="chip yellow">Not checked</span>}
                    <Link href={`/pay/people/${p.id}#work`} className="btn-sm btn-white">{p.open ? "Check" : "Add work"}</Link>
                  </div>
                </div>
              ))}
              {work.payments.map((p) => (
                <div className="pay-row" key={p.id}>
                  <div className="pay-who"><b>{p.name}</b><div className="muted">Payment for work</div></div>
                  <b className="sum">{rupees(p.total)}</b>
                  <div className="do">
                    <PayChip payment={p} />
                    <Link href={`/pay/${p.id}`} className={"btn-sm" + (p.status === "ready" ? "" : " btn-white")}>{p.status === "ready" ? "Pay" : "Open"}</Link>
                  </div>
                </div>
              ))}
            </>
          )}
        </div>

        <div className="card">
          <h2>For your CA</h2>
          <p style={{ marginBottom: 12 }}>A file that opens in Excel, with every payment you marked as paid in one tax year (April to March).</p>
          <div className="acts">
            {[year, year - 1].map((y) => <a key={y} href={`/api/pay/export?year=${y}`} className="btn-sm btn-white" download>Download {taxYearName(y)}</a>)}
          </div>
        </div>
      </div>
    </>
  );
}
