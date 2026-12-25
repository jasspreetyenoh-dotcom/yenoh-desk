import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { all, get } from "@/lib/db";
import { payPerson, qrImage } from "@/lib/pay";
import { METHODS, monthName, rupees, upiLink } from "@/lib/payMath";
import { fmtDate, today } from "@/lib/time";
import { when } from "@/lib/samples-ui";
import { cancelPayment, markPaid, undoPaid } from "@/app/pay-actions";
import { PageHead, Hidden } from "@/components/ui";
import ConfirmButton from "@/components/ConfirmButton";
import { MethodRef } from "@/components/PayFields";
import { Lines, PayChip, PayTabs, WorkLines } from "@/components/pay";

export const metadata = { title: "Payment · Yenoh Desk" };

const ERRORS = {
  changed: "The amount changed after you opened this page, so nothing was saved. Check the amount below against what you sent.",
  method: "Choose how you paid.",
  ref: "Write the payment number from your UPI app or bank (6 or more letters and numbers).",
  date: "Check the date. It cannot be in the future.",
  used: "That payment number is already used for another payment. Check that you did not pay twice.",
  reason: "Write why.",
  open: "They have another payment waiting. Pay that one or take it back first.",
};

export default async function PaymentPage({ params, searchParams }) {
  await requireOwner();
  const { id } = await params;
  const q = await searchParams;
  const p = await get("SELECT * FROM payments WHERE id = ?", Number(id) || 0);
  if (!p) notFound();
  const [person, work, log, other] = await Promise.all([
    payPerson(p.person_id),
    all("SELECT w.*, c.name AS client FROM pay_work w LEFT JOIN clients c ON c.id = w.client_id WHERE w.payment_id = ? ORDER BY w.done_on, w.id", p.id),
    all("SELECT l.*, u.name AS who FROM pay_log l LEFT JOIN users u ON u.id = l.user_id WHERE l.payment_id = ? ORDER BY l.id DESC", p.id),
    Number(q.other) ? get("SELECT id, name, total FROM payments WHERE id = ?", Number(q.other)) : null,
  ]);
  const paid = p.status === "paid";
  const what = p.kind === "work" ? "Work" : monthName(p.month);
  const link = !paid && person.upi ? upiLink({ upi: person.upi, name: person.name, amount: p.total, note: `Yenoh ${p.kind === "work" ? "work" : `pay ${monthName(p.month)}`}` }) : "";
  const canLogIn = person.user_id && person.account_active;
  const tellTo = canLogIn ? "in Desk and by email" : person.email ? `by email to ${person.email}` : "";

  return (
    <>
      <PageHead title={paid ? "Paid:" : "Pay"} mark={p.name} sub={what}><PayChip payment={p} /></PageHead>
      <PayTabs on="list" />
      {q.done && paid && <div className="msg ok">Saved as paid. The amount is locked now.</div>}
      {q.undone && !paid && <div className="msg ok">Changed back to not paid.</div>}
      {ERRORS[q.error] && (
        <div className="msg err">{ERRORS[q.error]}{other && <> It is on <Link href={`/pay/${other.id}`} className="linkbtn">{other.name}, {rupees(other.total)}</Link>.</>}</div>
      )}
      <div className="cols2">
        <div className="stack">
          {!paid && (
            <div className="card">
              <h2>1. Send {rupees(p.total)}</h2>
              {person.upi ? (
                <div className="pay-qr">
                  <img src={await qrImage(link)} alt={`QR to pay ${rupees(p.total)} to ${person.upi}`} width="210" height="210" />
                  <div>
                    <p>Scan with your UPI app. The name and amount are already filled in.</p>
                    <p style={{ margin: "8px 0" }}><code>{person.upi}</code></p>
                    <p className="muted">Check that your app shows the right name and <b>{rupees(p.total)}</b> before you enter your PIN.</p>
                    <p style={{ marginTop: 10 }}><a href={link} className="btn-sm btn-white">On your phone? Open UPI app</a></p>
                  </div>
                </div>
              ) : (
                <div className="msg">No UPI ID saved for {person.name}. <Link href={`/pay/people/${person.id}`} className="linkbtn">Add it</Link>, or pay by bank or cash.</div>
              )}
              <p className="muted">Desk cannot see your bank. After you pay, do step 2.</p>
            </div>
          )}
          {!paid && (
            <div className="card">
              <h2>2. Mark as paid</h2>
              <form action={markPaid}>
                <Hidden id={p.id} />
                <input type="hidden" name="total" value={p.total} />
                <MethodRef methods={METHODS}>
                  <div className="fld"><label htmlFor="paid_on">Paid on</label><input id="paid_on" name="paid_on" type="date" required max={today()} defaultValue={today()} /></div>
                </MethodRef>
                {tellTo ? (
                  <div className="checks" style={{ gridTemplateColumns: "1fr" }}>
                    <label><input type="checkbox" name="tell" defaultChecked /> Send the pay slip {tellTo}</label>
                  </div>
                ) : <p className="muted" style={{ marginBottom: 12 }}>No email saved, so no pay slip is sent.</p>}
                <ConfirmButton className="btn" message={`Did you send ${rupees(p.total)} to ${person.name}? After this the amount is locked.`}>Mark as paid</ConfirmButton>
              </form>
            </div>
          )}
          {paid && (
            <div className="card">
              <h2>{p.total === 0 ? "Nothing to pay" : `${rupees(p.total)} paid`}</h2>
              <p>{p.total === 0 ? "Closed" : `By ${p.method}`} on {fmtDate(p.paid_on, { day: "numeric", month: "long", year: "numeric" })}</p>
              {p.ref && <p>Payment number: <b>{p.ref}</b></p>}
              {p.upi && <p>To: <code>{p.upi}</code></p>}
              {p.total > 0 && <p style={{ marginTop: 12 }}><Link href={`/my-pay/${p.id}`} className="btn-sm">Open the pay slip</Link></p>}
            </div>
          )}
          <Link href={p.kind === "work" ? `/pay/people/${p.person_id}` : `/pay?month=${p.month}`} className="linkbtn">Back</Link>
        </div>
        <div className="stack">
          <div className="card">
            <h2>How it is made up</h2>
            {work.length > 0 && <WorkLines work={work} />}
            <Lines payment={p} />
          </div>
          {!paid && (
            <div className="card">
              <h2>Something wrong?</h2>
              <div className="acts">
                {p.kind !== "work" && <Link href={`/pay/check/${p.person_id}?month=${p.month}`} className="btn-sm btn-white">Change the amount</Link>}
                <form action={cancelPayment}><Hidden id={p.id} /><ConfirmButton className="btn-sm btn-white" message="Take back this approval? Use this only if you have not sent the money.">Take back the approval</ConfirmButton></form>
              </div>
            </div>
          )}
          {paid && (
            <details className="card">
              <summary style={{ cursor: "pointer" }}>Marked by mistake, or the money came back?</summary>
              <form action={undoPaid} style={{ marginTop: 12 }}>
                <Hidden id={p.id} />
                <div className="fld"><label htmlFor="reason">What happened</label><input id="reason" name="reason" type="text" required maxLength={200} placeholder="The bank returned it" /></div>
                <ConfirmButton className="btn-sm btn-danger" message="Change this to not paid? Desk does not bring any money back.">Change to not paid</ConfirmButton>
              </form>
            </details>
          )}
          <div className="card">
            <h2>History</h2>
            {log.map((l) => <div className="note-item" key={l.id}><p>{l.what}</p><div className="meta muted">{l.who ?? "Desk"} · {when(l.at)}</div></div>)}
          </div>
        </div>
      </div>
    </>
  );
}
