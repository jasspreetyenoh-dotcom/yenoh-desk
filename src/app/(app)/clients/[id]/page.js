import Link from "next/link";
import { notFound } from "next/navigation";
import { all } from "@/lib/db";
import { canPapers, requireCan } from "@/lib/auth";
import { can } from "@/lib/roles";
import { clientFor } from "@/lib/clients";
import { rupees } from "@/lib/payMath";
import { CLIENT_KINDS } from "@/lib/papers/kinds";
import { listPapers } from "@/lib/papers/service";
import { NewPaper, PaperTable } from "@/components/papers";
import { TASK_SELECT, services } from "@/lib/queries";
import { updateClient } from "@/app/actions";
import { PageHead, Hidden, DueChip, STATUS } from "@/components/ui";
import ClientLinks from "@/components/ClientLinks";

export const metadata = { title: "Client · Yenoh Desk" };

// For someone who works for this client: what they need for the work, and nothing about contacts or money.
async function ForMyWork({ user, client, error }) {
  const [bought, tasks, samples] = await Promise.all([
    all("SELECT s.name FROM client_services cs JOIN services s ON s.id = cs.service_id WHERE cs.client_id = ? ORDER BY s.sort", client.id),
    all(`${TASK_SELECT} WHERE t.client_id = ? AND t.assignee_id = ? AND t.status != 'done' ORDER BY t.due, t.id`, client.id, user.id),
    can(user, "samples") ? all("SELECT id, title, slug FROM samples WHERE client_id = ? AND archived = 0 ORDER BY id DESC", client.id) : [],
  ]);
  return (
    <>
      <PageHead title="Client:" mark={client.name} sub={<Link href="/clients">← My clients</Link>} />
      <div className="cols2">
        <ClientLinks client={client} user={user} error={error === "link"} />
        <div className="stack">
          <div className="card">
            <h2>Your tasks here</h2>
            {tasks.length === 0 && <div className="empty">Nothing open right now.</div>}
            {tasks.map((task) => (
              <div className="row" key={task.id}>
                <div><Link href="/my-day" className="t">{task.title}</Link><div className="muted">{task.service} · {STATUS[task.status]}</div></div>
                <DueChip task={task} />
              </div>
            ))}
          </div>
          {bought.length > 0 && <div className="card"><h2>What they get from Yenoh</h2><div className="chips">{bought.map((b) => <span className="chip soft" key={b.name}>{b.name}</span>)}</div></div>}
          {samples.length > 0 && (
            <div className="card">
              <h2>Website samples</h2>
              {samples.map((s) => <div className="row" key={s.id}><Link href={`/samples/${s.id}`} className="t">{s.title || s.slug}</Link></div>)}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

export default async function ClientPage({ params, searchParams }) {
  const me = await requireCan("myclients");
  const { id } = await params;
  const c = await clientFor(me, Number(id) || 0);
  if (!c) notFound();
  const { error } = await searchParams;
  if (!can(me, "clients")) return <ForMyWork user={me} client={c} error={error} />;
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
      <div style={{ marginTop: 20, maxWidth: 720 }}><ClientLinks client={c} user={me} error={error === "link"} /></div>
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
