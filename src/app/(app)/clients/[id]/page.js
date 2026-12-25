import Link from "next/link";
import { notFound } from "next/navigation";
import { all, get } from "@/lib/db";
import { canPapers, requireManager } from "@/lib/auth";
import { rupees } from "@/lib/payMath";
import { CLIENT_KINDS } from "@/lib/papers/kinds";
import { listPapers } from "@/lib/papers/service";
import { NewPaper, PaperTable } from "@/components/papers";
import { services } from "@/lib/queries";
import { updateClient } from "@/app/actions";
import { PageHead, Hidden } from "@/components/ui";

export const metadata = { title: "Edit client · Yenoh Desk" };

export default async function ClientPage({ params, searchParams }) {
  const me = await requireManager();
  const { id } = await params;
  const c = await get("SELECT * FROM clients WHERE id = ?", Number(id) || 0);
  if (!c) notFound();
  const { error } = await searchParams;
  const svc = await services();
  const has = new Set((await all("SELECT service_id FROM client_services WHERE client_id = ?", c.id)).map((r) => r.service_id));

  const papers = canPapers(me) ? await listPapers(CLIENT_KINDS, "AND p.client_id = ?", c.id) : null;
  const owed = (papers ?? []).filter((p) => p.kind === "invoice" && p.status === "sent" && !p.is_test).reduce((n, p) => n + Math.max(0, p.total - p.paid), 0);

  return (
    <>
      <PageHead title="Edit" mark={c.name} />
      {error === "email" && <div className="msg err">That email address is not right. Nothing was saved.</div>}
      <div className="card" style={{ maxWidth: 720 }}>
        <form action={updateClient}>
          <Hidden id={c.id} />
          <div className="grid2">
            <div className="fld">
              <label htmlFor="name">Client name</label>
              <input id="name" name="name" type="text" required maxLength={120} defaultValue={c.name} />
            </div>
            <div className="fld">
              <label htmlFor="contact">Contact (person, phone)</label>
              <input id="contact" name="contact" type="text" maxLength={200} defaultValue={c.contact} />
            </div>
          </div>
          <div className="fld">
            <label htmlFor="email">Email (optional, used when Desk emails them)</label>
            <input id="email" name="email" type="email" maxLength={254} defaultValue={c.email} />
          </div>
          <span className="lbl">Services they have bought</span>
          <div className="checks">
            {svc.map((s) => (
              <label key={s.id}>
                <input type="checkbox" name="services" value={s.id} defaultChecked={has.has(s.id)} /> {s.name}
              </label>
            ))}
          </div>
          <div className="checks" style={{ gridTemplateColumns: "1fr" }}>
            <label>
              <input type="checkbox" name="active" defaultChecked={!!c.active} />
              Active client (untick when they stop working with Yenoh)
            </label>
          </div>
          <div className="acts">
            <button className="btn-sm">Save changes</button>
            <Link href="/clients" className="linkbtn">Cancel</Link>
          </div>
        </form>
      </div>
      {papers && (
        <div className="card" id="papers" style={{ marginTop: 20 }}>
          <h2>Proposals, agreements &amp; invoices</h2>
          {owed > 0 && <p style={{ marginBottom: 10 }}><b>{rupees(owed)}</b> still to collect from this client.</p>}
          {papers.length > 0 ? <PaperTable rows={papers} client={false} /> : <p className="empty">Nothing yet.</p>}
          <div style={{ marginTop: 14 }}><NewPaper kinds={CLIENT_KINDS} who={`client:${c.id}`} /></div>
        </div>
      )}
    </>
  );
}
