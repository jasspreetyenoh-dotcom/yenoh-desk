import Link from "next/link";
import { all } from "@/lib/db";
import { requirePapers } from "@/lib/auth";
import { activeClients } from "@/lib/queries";
import { today } from "@/lib/time";
import { rupees } from "@/lib/payMath";
import { CLIENT_KINDS, PAPERS } from "@/lib/papers/kinds";
import { businessDetails, listPapers, moneyNow } from "@/lib/papers/service";
import { PageHead } from "@/components/ui";
import { NewPaper, PaperTable, PaperTabs } from "@/components/papers";

export const metadata = { title: "Proposals & invoices · Yenoh Desk" };

const SHOW = { late: "Late invoices", unpaid: "Not paid yet", waiting: "Waiting for an answer", draft: "Drafts" };

export default async function PapersPage({ searchParams }) {
  const user = await requirePapers();
  const { show = "", deleted } = await searchParams;
  const t = today();
  const [rows, money, clients, leads, business] = await Promise.all([
    listPapers(CLIENT_KINDS), moneyNow(t), activeClients(), all("SELECT id, name FROM leads WHERE stage NOT IN ('won','lost') ORDER BY id DESC LIMIT 200"), businessDetails(),
  ]);
  const owes = (p) => p.kind === "invoice" && p.status === "sent" && p.paid < p.total;
  const pick = {
    late: (p) => owes(p) && p.due < t, unpaid: owes, draft: (p) => p.status === "draft",
    waiting: (p) => p.kind !== "invoice" && p.status === "sent" && (!p.valid_until || p.valid_until >= t),
  }[show] ?? ((p) => !PAPERS[show] || p.kind === show);
  const list = rows.filter(pick);
  const tile = (n, words, href, cls = "") => <Link href={href} className={`tile ${n === 0 || n === "₹0" ? "zero" : cls}`}><div className="n" style={{ fontSize: 28 }}>{n}</div><div className="l">{words}</div></Link>;

  return (
    <>
      <PageHead title="Proposals &" mark="invoices" sub="Proposal, agreement, invoice: each one is made from the one before." />
      <PaperTabs on="/papers" user={user} />
      {deleted && <div className="msg ok">Deleted.</div>}
      {user.role === "owner" && (!business.signer || !business.address || !business.signature || !(business.upi || business.account)) && (
        <div className="msg">First add {[(!business.signer || !business.address) && "your name and address", !business.signature && "your signature", !(business.upi || business.account) && "your bank or UPI details"].filter(Boolean).join(", ")} on <Link href="/papers/business" style={{ textDecoration: "underline" }}>Business details</Link>. Desk prints them on the papers.</div>
      )}
      <div className="tiles">
        {tile(rupees(money.owed), "To collect", "/papers?show=unpaid", "hot")}
        {tile(rupees(money.late), "Late", "/papers?show=late", "bad")}
        {tile(rupees(money.got), "Received this month", "/papers?show=invoice")}
        {tile(money.waiting, "Waiting for an answer", "/papers?show=waiting")}
      </div>
      <div className="stack">
        <div className="card"><h2>Start a new one</h2><NewPaper kinds={CLIENT_KINDS} clients={clients} leads={leads} /></div>
        <div className="card">
          <div className="bar" style={{ marginBottom: 8 }}>
            {[["", "All"], ...CLIENT_KINDS.map((k) => [k, `${PAPERS[k].title}s`]), ...Object.entries(SHOW)].map(([k, l]) => <Link key={k} href={k ? `/papers?show=${k}` : "/papers"} className={`chip ${show === k ? "yellow" : ""}`}>{l}</Link>)}
          </div>
          {list.length ? <PaperTable rows={list} /> : <p className="empty">Nothing here{rows.length ? "" : " yet"}.</p>}
        </div>
      </div>
    </>
  );
}
