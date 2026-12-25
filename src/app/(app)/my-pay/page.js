import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { all, get } from "@/lib/db";
import { monthName, rupees } from "@/lib/payMath";
import { fmtDate } from "@/lib/time";
import { PageHead } from "@/components/ui";

export const metadata = { title: "My pay · Yenoh Desk" };

export default async function MyPayPage() {
  const user = await requireUser();
  const [me, payments] = await Promise.all([
    get("SELECT upi FROM pay_people WHERE user_id = ? AND kind != 'none'", user.id),
    all(
      `SELECT p.id, p.kind, p.month, p.total, p.paid_on, p.method FROM payments p JOIN pay_people x ON x.id = p.person_id
       WHERE x.user_id = ? AND p.status = 'paid' AND p.total > 0 ORDER BY p.paid_on DESC, p.id DESC`,
      user.id
    ),
  ]);
  return (
    <>
      <PageHead title="My" mark="pay" sub="Only you and the owner can see this." />
      <div className="stack" style={{ maxWidth: 640 }}>
        <div className="card">
          <h2>Pay slips</h2>
          {payments.length === 0 && <p className="empty">Nothing here yet. Each time you are paid, the slip shows here.</p>}
          {payments.map((p) => (
            <Link href={`/my-pay/${p.id}`} className="row" key={p.id}>
              <span className="t"><b>{p.kind === "work" ? "Work" : monthName(p.month)}</b><span className="muted"> · paid {fmtDate(p.paid_on, { day: "numeric", month: "short", year: "numeric" })} by {p.method}</span></span>
              <b>{rupees(p.total)}</b>
            </Link>
          ))}
        </div>
        {me && (
          <div className="card">
            <h2>Where it is sent</h2>
            <p>{me.upi ? <>UPI ID: <code>{me.upi}</code></> : "No UPI ID saved yet."}</p>
            <p className="muted" style={{ marginTop: 6 }}>If this is wrong or empty, tell the owner in person or on a call.</p>
          </div>
        )}
      </div>
    </>
  );
}
