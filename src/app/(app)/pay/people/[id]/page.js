import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { all } from "@/lib/db";
import { paidInTaxYear, payPerson, qrImage } from "@/lib/pay";
import { KINDS, askTax, monthName, rupees, taxYear, taxYearName, upiLink } from "@/lib/payMath";
import { fmtDate, today } from "@/lib/time";
import { when } from "@/lib/samples-ui";
import { addWork, approveWork, removePerson, removeWork } from "@/app/pay-actions";
import { PageHead, Hidden } from "@/components/ui";
import ConfirmButton from "@/components/ConfirmButton";
import PayExtras from "@/components/PayExtras";
import { PayTabs, PayChip, PersonForm, PERSON_ERRORS } from "@/components/pay";

export const metadata = { title: "Pay setup · Yenoh Desk" };

const WORK_ERRORS = {
  work: "Write what was done, how many, the price of each in whole rupees, and a date that is not in the future.",
  extras: "Use whole rupees, like 500.",
  none: "Tick at least one work.",
  stale: "The list changed in the meantime. Check it and try again.",
  total: "The total must be more than zero.",
};

export default async function PayPersonPage({ params, searchParams }) {
  await requireOwner();
  const { id } = await params;
  const q = await searchParams;
  const p = await payPerson(Number(id) || 0);
  if (!p) notFound();
  const perWork = p.kind === "work";
  const [payments, work, log, clients] = await Promise.all([
    all("SELECT * FROM payments WHERE person_id = ? ORDER BY id DESC LIMIT 60", p.id),
    all("SELECT w.*, c.name AS client FROM pay_work w LEFT JOIN clients c ON c.id = w.client_id WHERE w.person_id = ? AND w.payment_id IS NULL ORDER BY w.done_on, w.id", p.id),
    all("SELECT l.*, u.name AS who FROM pay_log l LEFT JOIN users u ON u.id = l.user_id WHERE l.person_id = ? ORDER BY l.id DESC LIMIT 40", p.id),
    perWork ? all("SELECT id, name FROM clients WHERE active = 1 ORDER BY name COLLATE NOCASE") : [],
  ]);
  const ready = payments.find((x) => x.status === "ready" && x.kind === "work");
  const waiting = work.reduce((n, w) => n + w.amount, 0);
  const got = perWork || !p.user_id ? await paidInTaxYear(p.id, today()) : 0;
  const unused = payments.length === 0 && work.length === 0;

  return (
    <>
      <PageHead title="Pay:" mark={p.name} sub={`${KINDS[p.kind]}${p.user_id ? "" : " · no Desk login"}`} />
      <PayTabs on="people" />
      {q.saved && <div className="msg ok">Saved.</div>}
      {PERSON_ERRORS[q.error] && <div className="msg err">{PERSON_ERRORS[q.error]}</div>}
      <div className="cols2">
        <div className="stack">
          {perWork && (
            <div className="card" id="work">
              <h2>Work not paid yet</h2>
              {q.added && <div className="msg ok">Added.</div>}
              {WORK_ERRORS[q.error] && <div className="msg err">{WORK_ERRORS[q.error]}</div>}
              {ready ? (
                <p style={{ marginBottom: 14 }}>A payment of <b>{rupees(ready.total)}</b> is ready. Pay it first, then you can make the next one. <Link href={`/pay/${ready.id}`} className="btn-sm">Pay it</Link></p>
              ) : null}
              {work.length === 0 ? <p className="empty">No work waiting.</p> : ready ? (
                work.map((w) => <div className="row" key={w.id}><div className="t"><b>{w.title}</b><div className="muted">{w.qty} × {rupees(w.rate)}</div></div><b>{rupees(w.amount)}</b></div>)
              ) : (
                <form action={approveWork}>
                  <input type="hidden" name="person_id" value={p.id} />
                  {askTax(waiting, got) && (
                    <div className="msg">{got > 0 && `They already got ${rupees(got)} in tax year ${taxYearName(taxYear(today()))}. `}With this payment you may have to cut tax (TDS). Ask your CA before you pay.</div>
                  )}
                  <PayExtras
                    key={work.map((w) => w.id).join()} button="Approve"
                    work={work.map((w) => ({ id: w.id, title: w.title, amount: w.amount, line: `${w.qty} × ${rupees(w.rate)} = ${rupees(w.amount)} · ${fmtDate(w.done_on)}${w.client ? ` · ${w.client}` : ""}` }))}
                  />
                </form>
              )}
              {work.length > 0 && !ready && (
                <details style={{ marginTop: 14 }}>
                  <summary className="muted" style={{ cursor: "pointer" }}>Delete work added by mistake</summary>
                  {work.map((w) => (
                    <form action={removeWork} key={w.id} className="row">
                      <Hidden id={w.id} />
                      <span className="t">{w.title} ({rupees(w.amount)})</span>
                      <ConfirmButton className="btn-sm btn-danger" message={`Delete "${w.title}"?`}>Delete</ConfirmButton>
                    </form>
                  ))}
                </details>
              )}
            </div>
          )}
          {perWork && (
            <div className="card">
              <h2>Add finished work</h2>
              <form action={addWork}>
                <input type="hidden" name="person_id" value={p.id} />
                <input type="hidden" name="ref" value={crypto.randomUUID()} />
                <div className="fld"><label htmlFor="title">What was done</label><input id="title" name="title" type="text" required maxLength={120} placeholder="Reels for December" /></div>
                <div className="grid2">
                  <div className="fld"><label htmlFor="qty">How many</label><input id="qty" name="qty" type="text" inputMode="numeric" required maxLength={5} pattern="[1-9][0-9]*" title="A whole number, like 8" defaultValue="1" /></div>
                  <div className="fld"><label htmlFor="rate">Price of each ₹</label><input id="rate" name="rate" type="text" inputMode="numeric" required maxLength={12} pattern="[₹\s]*[1-9][0-9,\s]*" title="Whole rupees, like 500" placeholder="500" /></div>
                  <div className="fld"><label htmlFor="done_on">Done on</label><input id="done_on" name="done_on" type="date" required max={today()} defaultValue={today()} /></div>
                  <div className="fld">
                    <label htmlFor="client_id">Client (optional)</label>
                    <select id="client_id" name="client_id" defaultValue=""><option value="">–</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                  </div>
                </div>
                <button className="btn-sm">Add work</button>
              </form>
            </div>
          )}
          <div className="card">
            <h2>Details</h2>
            <PersonForm key={[p.kind, p.amount, p.upi, p.start_on, p.end_on, p.name, p.email, p.note].join("|")} person={p} account={p.user_id ? { id: p.user_id } : null} />
          </div>
        </div>
        <div className="stack">
          {p.upi && (
            <div className="card">
              <h2>Check the UPI ID</h2>
              <div className="pay-qr">
                <img src={await qrImage(upiLink({ upi: p.upi, name: p.name, amount: 1, note: "Yenoh test" }))} alt={`QR to send 1 rupee to ${p.upi}`} width="210" height="210" />
                <div>
                  <p>Before the first real payment, scan this and send <b>₹1</b>.</p>
                  <p className="muted" style={{ marginTop: 8 }}>Your UPI app shows the name from their bank. If it is not {p.name}, stop and ask them again.</p>
                  <p style={{ marginTop: 8 }}><code>{p.upi}</code></p>
                </div>
              </div>
            </div>
          )}
          <div className="card">
            <h2>Payments</h2>
            {payments.length === 0 && <p className="empty">No payments yet.</p>}
            {payments.map((x) => (
              <Link href={`/pay/${x.id}`} className="row" key={x.id}>
                <span className="t"><b>{rupees(x.total)}</b><span className="muted"> · {x.kind === "work" ? "Work" : monthName(x.month)}{x.paid_on ? ` · ${fmtDate(x.paid_on)}` : ""}</span></span>
                <PayChip payment={x} />
              </Link>
            ))}
          </div>
          <div className="card">
            <h2>History</h2>
            {log.map((l) => <div className="note-item" key={l.id}><p>{l.what}</p><div className="meta muted">{l.who ?? "Desk"} · {when(l.at)}</div></div>)}
          </div>
          {unused && (
            <form action={removePerson}>
              <Hidden id={p.id} />
              <ConfirmButton className="linkbtn" message={`Remove the pay setup for ${p.name}?`}>Added by mistake? Remove</ConfirmButton>
            </form>
          )}
          <Link href="/pay/people" className="linkbtn">Back to people</Link>
        </div>
      </div>
    </>
  );
}
