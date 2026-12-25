import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { all, get } from "@/lib/db";
import { payPerson } from "@/lib/pay";
import { daysIn, monthName } from "@/lib/payMath";
import { fmtDate } from "@/lib/time";
import { PageHead } from "@/components/ui";
import { Lines, WorkLines } from "@/components/pay";
import PrintButton from "@/components/PrintButton";

export const metadata = { title: "Pay slip · Yenoh Desk" };

// One pay slip. The owner can open any; everyone else only their own.
export default async function SlipPage({ params }) {
  const user = await requireUser();
  const { id } = await params;
  const p = await get("SELECT * FROM payments WHERE id = ? AND status = 'paid' AND total > 0", Number(id) || 0);
  const person = p && (await payPerson(p.person_id));
  if (!p || (user.role !== "owner" && person.user_id !== user.id)) notFound();
  const work = p.kind === "work" ? await all("SELECT * FROM pay_work WHERE payment_id = ? ORDER BY done_on, id", p.id) : [];
  const d = p.kind === "work" ? null : daysIn(person, p.month);
  const long = { day: "numeric", month: "long", year: "numeric" };

  return (
    <>
      <PageHead title="Pay" mark="slip" sub={p.kind === "work" ? "Payment for work" : monthName(p.month)} />
      <div className="card slip">
        <div className="slip-top">
          <img src="/yenoh-logo.png" alt="Yenoh" />
          <b>{p.kind === "work" ? "Payment slip" : "Pay slip"} · {p.kind === "work" ? fmtDate(p.paid_on, long) : monthName(p.month)}</b>
        </div>
        <p><b>{p.name}</b>{person.job_title ? `, ${person.job_title}` : ""}</p>
        {d && d.days !== d.full && <p className="muted">{fmtDate(d.from)} to {fmtDate(d.to)} ({d.days} of {d.full} days)</p>}
        <div style={{ margin: "14px 0" }}>
          {work.length > 0 && <WorkLines work={work} />}
          <Lines payment={p} />
        </div>
        <p>Paid on {fmtDate(p.paid_on, long)} by {p.method}{p.ref ? `. Payment number ${p.ref}` : ""}</p>
        {p.upi && <p className="muted">To {p.upi}</p>}
        <p className="muted" style={{ marginTop: 14 }}>Slip number {p.id} · Yenoh, yenoh.in</p>
      </div>
      <div className="acts no-print" style={{ marginTop: 14 }}>
        <PrintButton>Print or save as PDF</PrintButton>
        <Link href={user.role === "owner" && person.user_id !== user.id ? `/pay/${p.id}` : "/my-pay"} className="linkbtn">Back</Link>
      </div>
    </>
  );
}
