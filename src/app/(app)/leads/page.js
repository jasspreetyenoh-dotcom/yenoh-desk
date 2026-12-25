import Link from "next/link";
import { all, get } from "@/lib/db";
import { requireManager } from "@/lib/auth";
import { today } from "@/lib/time";
import { when } from "@/lib/samples-ui";
import { OPEN_STAGES, SOURCES, LEAD_SELECT, wantsList, leadPeople } from "@/lib/leads";
import { takeLead } from "@/app/lead-actions";
import { PageHead, Hidden } from "@/components/ui";
import { FollowChip, LeadTabs } from "@/components/leads";

export const metadata = { title: "Leads · Yenoh Desk" };

export default async function LeadsPage({ searchParams }) {
  await requireManager();
  const sp = await searchParams;
  const t = today();
  const show = ["won", "lost"].includes(sp.show) ? sp.show : "open";
  const q = String(sp.q ?? "").trim().slice(0, 80);
  const source = SOURCES.includes(sp.source) ? sp.source : "";
  const person = sp.person === "none" ? "none" : Number(sp.person) || 0;
  const due = sp.due === "1" && show === "open";

  const where = [show === "open" ? "l.stage NOT IN ('won','lost')" : "l.stage = ?"];
  const params = show === "open" ? [] : [show];
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
    where.push(`(${["name", "person", "phone", "email", "city"].map((c) => `l.${c} LIKE ? ESCAPE '\\'`).join(" OR ")})`);
    params.push(like, like, like, like, like);
  }
  if (source) { where.push("l.source = ?"); params.push(source); }
  if (person === "none") where.push("l.assigned_to IS NULL");
  else if (person) { where.push("l.assigned_to = ?"); params.push(person); }
  if (due) { where.push("l.follow_up != '' AND l.follow_up <= ?"); params.push(t); }

  const monthStart = Date.parse(`${t.slice(0, 7)}-01T00:00:00+05:30`);
  const order = show === "open" ? "l.follow_up = '', l.follow_up, l.created_at DESC" : "l.closed_at DESC";
  const [leads, people, n] = await Promise.all([
    all(`${LEAD_SELECT} WHERE ${where.join(" AND ")} ORDER BY ${order} LIMIT 300`, ...params),
    leadPeople(),
    get(
      `SELECT COUNT(*) FILTER (WHERE stage NOT IN ('won','lost')) AS open,
         COUNT(*) FILTER (WHERE stage = 'won') AS won, COUNT(*) FILTER (WHERE stage = 'lost') AS lost,
         COUNT(*) FILTER (WHERE stage = 'new') AS fresh, COUNT(*) FILTER (WHERE stage = 'talking') AS talking,
         COUNT(*) FILTER (WHERE stage NOT IN ('won','lost') AND follow_up != '' AND follow_up <= ?) AS due,
         COUNT(*) FILTER (WHERE stage = 'won' AND closed_at >= ?) AS month
       FROM leads`,
      t, monthStart
    ),
  ]);
  const filtered = q || source || person || due;

  return (
    <>
      <PageHead title="Sales" mark="leads" sub="People who may become clients. Keep each one moving until it is won or lost.">
        <div className="acts">
          <Link href="/leads/find" className="btn-sm btn-white">Find leads</Link>
          <Link href="/leads/new" className="btn">+ New lead</Link>
        </div>
      </PageHead>

      <div className="tiles">
        <div className={"tile" + (n.fresh ? " hot" : "")}><div className="n">{n.fresh}</div><div className="l">New, not contacted</div></div>
        <Link href="/leads?due=1" className={"tile" + (n.due ? " bad" : "")}>
          <div className="n">{n.due}</div><div className="l">To follow up now</div>
        </Link>
        <div className="tile"><div className="n">{n.talking}</div><div className="l">In talks</div></div>
        <div className="tile"><div className="n">{n.month}</div><div className="l">Won this month</div></div>
      </div>

      <LeadTabs on={show} counts={n} />

      <form className="bar" method="get">
        {show !== "open" && <input type="hidden" name="show" value={show} />}
        {due && <input type="hidden" name="due" value="1" />}
        <input type="search" name="q" defaultValue={q} placeholder="Name, phone, email or city" aria-label="Search leads" />
        <select name="source" defaultValue={source} aria-label="Filter by where they came from">
          <option value="">All sources</option>
          {SOURCES.map((s) => <option key={s}>{s}</option>)}
        </select>
        <select name="person" defaultValue={person || ""} aria-label="Filter by who handles it">
          <option value="">Everyone</option>
          <option value="none">Nobody yet</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <button className="btn-sm btn-white">Filter</button>
        {filtered ? <Link href={show === "open" ? "/leads" : `/leads?show=${show}`} className="linkbtn">Clear</Link> : null}
        {due && <span className="chip yellow">Only leads to follow up now</span>}
      </form>

      {show === "open" ? (
        <div className="board">
          {Object.entries(OPEN_STAGES).map(([stage, label]) => {
            const items = leads.filter((l) => l.stage === stage);
            return (
              <div className="col" key={stage}>
                <h3><span>{label}</span><span>{items.length}</span></h3>
                {items.length === 0 && <div className="empty">No leads</div>}
                {items.map((l) => (
                  <div className="tk" key={l.id}>
                    <Link href={`/leads/${l.id}`} className="t" style={{ display: "block" }}>{l.name}</Link>
                    <div className="muted lead-wrap">{[l.person, l.city, l.source].filter(Boolean).join(" · ")}</div>
                    {l.wants && <div className="muted">{wantsList(l).join(", ")}</div>}
                    <div className="f">
                      {l.assigned_to ? (
                        <span className="muted">{l.assignee}</span>
                      ) : (
                        <form action={takeLead}><Hidden id={l.id} /><button className="linkbtn">Take this lead</button></form>
                      )}
                      <FollowChip lead={l} />
                    </div>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="card">
          {leads.length === 0 ? (
            <p className="empty">{filtered ? "Nothing matches." : show === "won" ? "No leads won yet." : "No lost leads."}</p>
          ) : (
            <div className="tablewrap">
              <table>
                <thead>
                  <tr><th>Lead</th><th>Came from</th><th>Handled by</th><th>{show === "won" ? "Won on" : "Why"}</th><th></th></tr>
                </thead>
                <tbody>
                  {leads.map((l) => (
                    <tr key={l.id}>
                      <td><b>{l.name}</b><div className="muted">{[l.person, l.city].filter(Boolean).join(" · ")}</div></td>
                      <td>{l.source}</td>
                      <td>{l.assignee || <span className="muted">Nobody</span>}</td>
                      <td>
                        {show === "won" ? when(l.closed_at) : <><span className="chip grey">{l.lost_reason}</span><div className="muted">{when(l.closed_at)}</div></>}
                      </td>
                      <td><Link href={`/leads/${l.id}`} className="btn-sm btn-white">Open</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
      {leads.length === 300 && <p className="muted" style={{ marginTop: 12 }}>Showing the first 300. Use the search to find others.</p>}
    </>
  );
}
