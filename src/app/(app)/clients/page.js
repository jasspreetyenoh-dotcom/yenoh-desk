import Link from "next/link";
import { all } from "@/lib/db";
import { requireCan } from "@/lib/auth";
import { can } from "@/lib/roles";
import { myClients } from "@/lib/clients";
import { dayNow } from "@/lib/queries";
import { today } from "@/lib/time";
import { PageHead } from "@/components/ui";

export const metadata = { title: "Clients · Yenoh Desk" };

// For people who work for some clients: no contact details, and nothing about the other clients.
async function MyClients({ user }) {
  const [clients, bought] = await Promise.all([myClients(user), all("SELECT cs.client_id, s.name FROM client_services cs JOIN services s ON s.id = cs.service_id ORDER BY s.sort")]);
  return (
    <>
      <PageHead title="My" mark="clients" sub="The clients you have work for, with their files and links." />
      {clients.length === 0 && <div className="card empty">No clients yet. A client shows up here when you get a task for them.</div>}
      <div className="grid3">
        {clients.map((c) => (
          <div className="card" key={c.id}>
            <h2 style={{ marginBottom: 12 }}>{c.name}</h2>
            <div className="chips" style={{ marginBottom: 14 }}>
              {bought.filter((b) => b.client_id === c.id).map((b) => <span className="chip soft" key={b.name}>{b.name}</span>)}
            </div>
            <div className="row" style={{ borderTop: 0, padding: 0 }}>
              <span>{c.open ? `${c.open} open ${c.open === 1 ? "task" : "tasks"} for you` : "Nothing open for you"}{c.links > 0 && <span className="muted"> · {c.links} {c.links === 1 ? "link" : "links"}</span>}</span>
              <Link href={`/clients/${c.id}`} className="btn-sm btn-white">Open</Link>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

export default async function ClientsPage() {
  const me = await requireCan("myclients");
  if (!can(me, "clients")) return <MyClients user={me} />;
  const t = today();
  const clients = await all(
    `SELECT c.*,
       (SELECT COUNT(*) FROM tasks k WHERE k.client_id = c.id AND k.status != 'done') AS open,
       (SELECT COUNT(*) FROM tasks k WHERE k.client_id = c.id AND k.status != 'done' AND ${dayNow("k")} < ?) AS overdue
     FROM clients c ORDER BY c.active DESC, c.name`,
    t
  );
  const links = await all(
    "SELECT cs.client_id, s.name FROM client_services cs JOIN services s ON s.id = cs.service_id ORDER BY s.sort"
  );

  return (
    <>
      <PageHead title="Our" mark="clients" sub="Open a client to see their tasks, links, team and notes.">
        <Link href="/clients/new" className="btn">+ Add client</Link>
      </PageHead>

      <div className="stack">
        {clients.length === 0 && <div className="card empty">No clients yet. Add the first one.</div>}
        {clients.length > 0 && (
          <div className="grid3">
            {clients.map((c) => (
              <div className="card" key={c.id} style={c.active ? undefined : { opacity: 0.55 }}>
                <h2 style={{ marginBottom: 4 }}><Link href={`/clients/${c.id}`}>{c.name}</Link></h2>
                <div className="muted" style={{ marginBottom: 12 }}>{[c.contact, c.contact.includes(c.email) ? "" : c.email].filter(Boolean).join(" · ") || "No contact added"}</div>
                <div className="chips" style={{ marginBottom: 14 }}>
                  {links.filter((l) => l.client_id === c.id).map((l) => (
                    <span className="chip soft" key={l.name}>{l.name}</span>
                  ))}
                  {!c.active && <span className="chip grey">Inactive</span>}
                </div>
                <div className="row" style={{ borderTop: 0, padding: 0 }}>
                  <span>
                    {c.open} open {c.open === 1 ? "task" : "tasks"}
                    {c.overdue > 0 && <> · <b style={{ color: "var(--red)" }}>{c.overdue} overdue</b></>}
                  </span>
                  <Link href={`/clients/${c.id}`} className="btn-sm btn-white">Open</Link>
                </div>
              </div>
            ))}
          </div>
        )}

        {me.role === "owner" && <p className="muted">Made some of these only to try Desk? <Link href="/clean-up" className="linkbtn">Clean up tests</Link></p>}
      </div>
    </>
  );
}
