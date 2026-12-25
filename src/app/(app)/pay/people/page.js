import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { payPeople, withoutPay } from "@/lib/pay";
import { KINDS, MONTHLY, rupees } from "@/lib/payMath";
import { fmtDate, today } from "@/lib/time";
import { PageHead } from "@/components/ui";
import { PayTabs } from "@/components/pay";

export const metadata = { title: "Pay setup · Yenoh Desk" };

export default async function PayPeoplePage({ searchParams }) {
  const owner = await requireOwner();
  const { removed } = await searchParams;
  const [people, missing] = await Promise.all([payPeople(), withoutPay()]);

  return (
    <>
      <PageHead title="People" mark="to pay" sub="How much each person gets, and where to send it." />
      <PayTabs on="people" />
      {removed && <div className="msg ok">Removed.</div>}
      <div className="stack">
        {missing.length > 0 && (
          <div className="card">
            <h2>Not set up yet</h2>
            {missing.map((m) => (
              <div className="row" key={m.id}>
                <div className="t"><b>{m.name}</b><div className="muted">{m.emp_type}</div></div>
                <Link href={`/pay/people/new?user=${m.id}`} className="btn-sm">Set up pay</Link>
              </div>
            ))}
          </div>
        )}
        <div className="card">
          <h2>Set up</h2>
          {people.length === 0 ? <p className="empty">Nobody yet.</p> : (
            people.map((p) => (
              <div className="pay-row" key={p.id} style={p.end_on && p.end_on < today() ? { opacity: 0.55 } : undefined}>
                <div className="pay-who">
                  <b>{p.name}</b>
                  <div className="muted">{[p.user_id ? p.job_title || p.emp_type : "No Desk login", KINDS[p.kind], p.end_on && `last day ${fmtDate(p.end_on)}`].filter(Boolean).join(" · ")}</div>
                </div>
                <b className="sum">{MONTHLY.includes(p.kind) ? rupees(p.amount) : ""}</b>
                <div className="do">
                  {p.kind !== "none" && !p.upi && <span className="chip yellow">No UPI ID</span>}
                  <Link href={`/pay/people/${p.id}`} className="btn-sm btn-white">Open</Link>
                </div>
              </div>
            ))
          )}
        </div>
        <div className="card">
          <h2>Add someone else</h2>
          <p style={{ marginBottom: 12 }}>For a freelancer or anyone who does not use Desk. They get their pay slip by email.</p>
          <div className="acts">
            <Link href="/pay/people/new?kind=work" className="btn-sm">Add a freelancer</Link>
            {!people.some((p) => p.user_id === owner.id) && <Link href={`/pay/people/new?user=${owner.id}`} className="linkbtn">Add my own pay</Link>}
          </div>
        </div>
      </div>
    </>
  );
}
