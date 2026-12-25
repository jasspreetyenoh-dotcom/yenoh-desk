import Link from "next/link";
import { all } from "@/lib/db";
import { requireCan } from "@/lib/auth";
import { syncSamples, sampleState, PAGES_URL } from "@/lib/samples";
import { refreshSamples } from "@/app/sample-actions";
import { PageHead } from "@/components/ui";
import { STATE_CHIP, when } from "@/lib/samples-ui";

export const metadata = { title: "Samples · Yenoh Desk" };

export default async function SamplesPage({ searchParams }) {
  await requireCan("samples");
  const q = await searchParams;
  const list = await syncSamples(); // picks up samples that were just pushed to yenoh-pages
  const showArchived = q.show === "archived";
  const rows = await all(
    `SELECT s.*, c.name AS client,
       (SELECT COUNT(*) FROM sample_views v WHERE v.sample_id = s.id) AS opens,
       (SELECT COUNT(DISTINCT visitor) FROM sample_views v WHERE v.sample_id = s.id) AS people,
       (SELECT MAX(at) FROM sample_views v WHERE v.sample_id = s.id) AS last_open,
       (SELECT COUNT(*) FROM sample_comments m WHERE m.sample_id = s.id AND m.resolved = 0) AS notes
     FROM samples s LEFT JOIN clients c ON c.id = s.client_id
     WHERE s.archived = ?
     ORDER BY s.on_pages DESC, COALESCE((SELECT MAX(at) FROM sample_views v WHERE v.sample_id = s.id), s.created_at) DESC`,
    showArchived ? 1 : 0
  );
  const host = PAGES_URL().replace(/^https?:\/\//, "");

  return (
    <>
      <PageHead title="Website" mark="samples" sub={`Design samples clients open on ${host}. Set who can open each one and see their feedback.`}>
        <form action={refreshSamples}>
          <button className="btn-sm btn-white">Check for new samples</button>
        </form>
      </PageHead>

      {!list.ok && <div className="msg err">Could not read the list from {host}: {list.error}</div>}
      {q.synced && list.ok && <div className="msg ok">Up to date with {host}.</div>}
      {q.archived && <div className="msg ok">Sample archived. Its link no longer opens.</div>}

      <div className="stack">
        <div className="card">
          {rows.length === 0 ? (
            <p className="empty">
              {showArchived
                ? "No archived samples."
                : `No samples yet. When a new folder is pushed to the yenoh-pages repo, it shows up here within a minute.`}
            </p>
          ) : (
            <div className="tablewrap">
              <table>
                <thead>
                  <tr>
                    <th>Sample</th>
                    <th>Client</th>
                    <th>Link</th>
                    <th>Opened</th>
                    <th>Feedback</th>
                    <th>Approved</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((s) => {
                    const [tone, label] = STATE_CHIP[sampleState({ ...s, archived: 0 })];
                    return (
                      <tr key={s.id}>
                        <td>
                          <b>{s.title || s.slug}</b>
                          <div className="muted" style={{ fontSize: 13 }}>/{s.slug}</div>
                        </td>
                        <td>{s.client || <span className="muted">Not set</span>}</td>
                        <td><span className={`chip ${tone}`}>{label}</span></td>
                        <td>
                          {s.opens > 0 ? (
                            <>
                              {s.opens} {s.opens === 1 ? "time" : "times"}
                              <div className="muted" style={{ fontSize: 13 }}>Last {when(s.last_open)}</div>
                            </>
                          ) : (
                            <span className="muted">Not yet</span>
                          )}
                        </td>
                        <td>{s.notes > 0 ? <span className="chip yellow">{s.notes} open</span> : <span className="muted">None</span>}</td>
                        <td>{s.approved_at ? <span className="chip green">✓ {s.approved_name}</span> : <span className="muted">Not yet</span>}</td>
                        <td>
                          <Link href={`/samples/${s.id}`} className="btn-sm btn-white">Manage</Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <p className="muted" style={{ fontSize: 14 }}>
          {showArchived ? <Link href="/samples">← Back to samples</Link> : <Link href="/samples?show=archived">Show archived samples</Link>}
          {" · "}To add a sample, put its folder in <code>yenoh-pages/public/sites/</code> and push. Desk adds it here by itself.
        </p>
      </div>
    </>
  );
}
