import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { businessDetails, listPapers } from "@/lib/papers/service";
import { PageHead } from "@/components/ui";
import { NewPaper, PaperTable, PaperTabs } from "@/components/papers";

export const metadata = { title: "Offer letters · Yenoh Desk" };

export default async function OffersPage({ searchParams }) {
  const user = await requireOwner();
  const { deleted } = await searchParams;
  const [rows, business] = await Promise.all([listPapers(["offer"]), businessDetails()]);
  return (
    <>
      <PageHead title="Offer" mark="letters" sub="Only you can see these. When someone accepts, you can add them to the team and set up their pay from here." />
      <PaperTabs on="/offers" user={user} />
      {deleted && <div className="msg ok">Deleted.</div>}
      {(!business.signature || !business.signer || !business.address) && <div className="msg">First add your name, address and signature on <Link href="/papers/business" style={{ textDecoration: "underline" }}>Business details</Link>.</div>}
      <div className="stack">
        <div className="card"><h2>New offer letter</h2><NewPaper kinds={["offer"]} /></div>
        <div className="card">{rows.length ? <PaperTable rows={rows} /> : <p className="empty">No offer letters yet.</p>}</div>
      </div>
    </>
  );
}
