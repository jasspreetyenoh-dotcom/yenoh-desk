import Link from "next/link";
import { today } from "@/lib/time";
import { KINDS, MONTHLY, rupees, slipLines } from "@/lib/payMath";
import { savePerson } from "@/app/pay-actions";
import { Hidden } from "./ui";
import { KindAmount } from "./PayFields";
import "./pay.css";

export const PayTabs = ({ on }) => (
  <nav className="doc-tabs" aria-label="Pay">
    <Link href="/pay" className={on === "list" ? "on" : ""}>Pay list</Link>
    <Link href="/pay/people" className={on === "people" ? "on" : ""}>People</Link>
  </nav>
);

export function PayChip({ payment }) {
  if (!payment) return <span className="chip yellow">Not checked</span>;
  if (payment.status === "ready") return <span className="chip soft">Ready to pay</span>;
  return <span className="chip green">{payment.total === 0 ? "Nothing to pay" : "Paid"}</span>;
}

export const Lines = ({ payment }) => (
  <table className="pay-lines">
    <tbody>
      {slipLines(payment).map(([label, n], i) => <tr key={i}><td>{label}</td><td>{rupees(n)}</td></tr>)}
      <tr className="sum"><td>{payment.status === "paid" ? "Total paid" : "To pay"}</td><td>{rupees(payment.total)}</td></tr>
    </tbody>
  </table>
);

export const WorkLines = ({ work }) => (
  <table className="pay-lines">
    <tbody>
      {work.map((w) => (
        <tr key={w.id}><td>{w.title}<div className="muted">{w.qty} × {rupees(w.rate)}{w.client ? ` · ${w.client}` : ""}</div></td><td>{rupees(w.amount)}</td></tr>
      ))}
    </tbody>
  </table>
);

export const PERSON_ERRORS = {
  kind: "Choose how they are paid.",
  amount: "Write the amount for one month in whole rupees, like 18000.",
  upi: "That UPI ID does not look right. It looks like name@okaxis.",
  dates: "Check the dates. The last day cannot be before the first day.",
  email: "That email address is not right.",
  name: "Write their name.",
  used: "They already have pay records, so they cannot be removed. Set their last day instead.",
};

// How one person is paid. account: the Desk account it belongs to, or nothing for someone without a login.
export function PersonForm({ person, account, kind, start }) {
  const p = person ?? start ?? {};
  return (
    <form action={savePerson}>
      {person && <Hidden id={p.id} />}
      {!person && account && <input type="hidden" name="user_id" value={account.id} />}
      {!account && (
        <div className="grid2">
          <div className="fld"><label htmlFor="name">Name (as in their bank)</label><input id="name" name="name" type="text" required maxLength={80} defaultValue={p.name} /></div>
          <div className="fld"><label htmlFor="email">Email (for the pay slip)</label><input id="email" name="email" type="email" maxLength={254} defaultValue={p.email} /></div>
        </div>
      )}
      <div className="grid2">
        <KindAmount kinds={KINDS} monthly={MONTHLY} kind={p.kind ?? kind} amount={p.amount} />
        <div className="fld">
          <label htmlFor="start_on">First day to pay from</label>
          <input id="start_on" name="start_on" type="date" required defaultValue={p.start_on ?? account?.created_at ?? today()} />
        </div>
        <div className="fld">
          <label htmlFor="end_on">Last day (only if they left)</label>
          <input id="end_on" name="end_on" type="date" defaultValue={p.end_on} />
        </div>
      </div>
      <div className="fld">
        <label htmlFor="upi">UPI ID (ask them, and check it well)</label>
        <input id="upi" name="upi" type="text" maxLength={160} defaultValue={p.upi} placeholder="name@okaxis" autoComplete="off" autoCapitalize="none" spellCheck={false}
          pattern="\s*[A-Za-z0-9._\-]{2,}@[A-Za-z][A-Za-z0-9]+(\.[iI][fF][sS][cC]\.[nN][pP][cC][iI])?\s*" title="It looks like name@okaxis" />
      </div>
      <div className="fld">
        <label htmlFor="note">Note (only you see this)</label>
        <input id="note" name="note" type="text" maxLength={500} defaultValue={p.note} autoComplete="off" />
      </div>
      <button className="btn-sm">Save</button>
    </form>
  );
}
