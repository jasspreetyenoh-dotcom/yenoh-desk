import Link from "next/link";
import { notFound } from "next/navigation";
import { all, get } from "@/lib/db";
import { requireCan } from "@/lib/auth";
import { can } from "@/lib/roles";
import { activeClients } from "@/lib/queries";
import { sampleState, sampleLink } from "@/lib/samples";
import { STATE_CHIP, when } from "@/lib/samples-ui";
import { updateSample, setCommentDone, clearApproval, setArchived } from "@/app/sample-actions";
import { PageHead, Hidden } from "@/components/ui";
import { emailSample } from "@/app/email-actions";
import { SEND_ERRORS } from "@/lib/emails";
import CopyLink from "@/components/CopyLink";
import ConfirmButton from "@/components/ConfirmButton";

export const metadata = { title: "Sample · Yenoh Desk" };

const pageName = (p) => (p === "/" || p === "/index.html" ? "Home page" : decodeURIComponent(p.replace(/^\//, "").replace(/\.html$/, "")));
const DEVICE = { desktop: "Desktop", tablet: "Tablet", phone: "Phone" };

export default async function SamplePage({ params, searchParams }) {
  const me = await requireCan("samples");
  const mayEmail = can(me, "clients"); // the client's address is on that form
  const { id } = await params;
  const q = await searchParams;
  const s = await get("SELECT * FROM samples WHERE id = ?", Number(id) || 0);
  if (!s) notFound();

  const [clients, notes, views, totals, mails] = await Promise.all([
    activeClients(),
    all(
      `SELECT m.*, u.name AS done_by FROM sample_comments m LEFT JOIN users u ON u.id = m.resolved_by
       WHERE m.sample_id = ? ORDER BY m.resolved, m.id`,
      s.id
    ),
    all("SELECT * FROM sample_views WHERE sample_id = ? ORDER BY at DESC LIMIT 50", s.id),
    get(
      `SELECT COUNT(*) AS opens, COUNT(DISTINCT visitor) AS people, MIN(at) AS first, MAX(at) AS last
       FROM sample_views WHERE sample_id = ?`,
      s.id
    ),
    !mayEmail ? [] : all("SELECT to_email, status, at FROM email_log WHERE about = ? AND kind = 'sample-link' ORDER BY id DESC LIMIT 5", `sample:${s.id}`),
  ]);
  // Keep the current client in the list even if they were made inactive.
  if (s.client_id && !clients.some((c) => c.id === s.client_id)) {
    const c = await get("SELECT * FROM clients WHERE id = ?", s.client_id);
    if (c) clients.push(c);
  }
  const visitorNo = new Map();
  for (const v of [...views].reverse()) if (v.visitor && !visitorNo.has(v.visitor)) visitorNo.set(v.visitor, visitorNo.size + 1);

  const link = sampleLink(s.slug);
  const state = sampleState(s);
  const [tone, label] = STATE_CHIP[state];
  const open = notes.filter((n) => !n.resolved);
  const done = notes.filter((n) => n.resolved);
  const canEmail = !s.archived && ["ok", "pin"].includes(state);
  const changed = done.length > 0 && open.length === 0;
  const clientEmail = clients.find((c) => c.id === s.client_id)?.email || mails[0]?.to_email || "";

  return (
    <>
      <PageHead title="Sample:" mark={s.title || s.slug} sub={<><Link href="/samples">← All samples</Link></>}>
        <span className={`chip ${tone}`}>{label}</span>
      </PageHead>

      {q.saved && <div className="msg ok">Saved.</div>}
      {q.error === "pin" && <div className="msg err">The PIN must be 4 to 20 characters.</div>}
      {q.error === "date" && <div className="msg err">That expiry date is not valid.</div>}
      {state === "missing" && !s.archived && (
        <div className="msg err">This sample's folder is no longer on pages.yenoh.in, so its link does not open.</div>
      )}
      {s.archived ? <div className="msg err">This sample is archived. Its link does not open.</div> : null}

      <div className="stack">
        <div className="card">
          <h2>Link for the client</h2>
          <CopyLink
            link={link}
            whatsappText={`Hi! Here is your website sample from Yenoh:\n${link}${s.pin_hash ? "\nPIN: (we will send it separately)" : ""}\n\nYou can leave feedback right on the page, and tap Approve when you are happy.`}
          />
          {s.pin_hash && <p className="muted" style={{ marginTop: 10, fontSize: 14 }}>This link asks for a PIN. Send the PIN in a separate message.</p>}
        </div>

        {mayEmail && (
          <div className="card" id="email">
            <h2>Email it to the client</h2>
            {q.emailed && <div className="msg ok">Sent.</div>}
            {q.problem && <div className="msg err">{q.problem === "closed" ? "The link does not open now, so nothing was sent." : q.problem === "empty" ? "Write a message first." : SEND_ERRORS[q.problem]}</div>}
            {canEmail ? (
              <details open={Boolean(q.problem)}>
                <summary style={{ cursor: "pointer" }}>Write the email</summary>
                <form action={emailSample} style={{ marginTop: 12 }}>
                  <Hidden id={s.id} />
                  <input type="hidden" name="ref" value={crypto.randomUUID()} />
                  <div className="grid2">
                    <div className="fld">
                      <label htmlFor="to">To</label>
                      <input id="to" name="to" type="email" required maxLength={254} defaultValue={clientEmail} />
                    </div>
                    <div className="fld">
                      <label htmlFor="subject">Subject</label>
                      <input id="subject" name="subject" type="text" maxLength={200} defaultValue={changed ? "Your website sample is updated" : "Your website sample from Yenoh"} />
                    </div>
                  </div>
                  <div className="fld">
                    <label htmlFor="body">Message</label>
                    <textarea
                      id="body" name="body" required maxLength={5000} style={{ minHeight: 190 }}
                      defaultValue={`Hi,\n\n${changed ? "We made the changes you asked for. Have a look here:" : "Here is your website sample from Yenoh:"}\n${link}${s.pin_hash ? "\nIt asks for a PIN. We will send it separately." : ""}\n\nYou can leave notes right on the page, and press Approve when you are happy.\n\nYenoh\nyenoh.in`}
                    />
                  </div>
                  <button className="btn-sm">Send</button>
                </form>
              </details>
            ) : (
              <p className="muted">The link is not open right now, so it cannot be emailed.</p>
            )}
            {mails.map((m) => (
              <p className="muted" key={m.at} style={{ marginTop: 8, fontSize: 14 }}>{m.status === "sent" ? "Sent" : m.status === "returned" ? "Came back" : m.status === "spam" ? "Marked as spam" : "Not sent"}: {m.to_email}, {when(m.at)}</p>
            ))}
          </div>
        )}

        <div className="stats">
          <div className="stat"><b>{totals.opens}</b><span>Times opened</span></div>
          <div className="stat"><b>{totals.people}</b><span>Different devices</span></div>
          <div className="stat"><b>{open.length}</b><span>Open notes</span></div>
          <div className="stat">
            <b>{s.approved_at ? "Yes" : "Not yet"}</b>
            <span>{s.approved_at ? `Approved by ${s.approved_name}, ${when(s.approved_at)}` : "Approved"}</span>
          </div>
        </div>

        <div className="grid2" style={{ alignItems: "start" }}>
          <div className="card">
            <h2>Feedback from the client</h2>
            {open.length === 0 && <p className="empty">No open notes.</p>}
            {open.map((n) => (
              <div className="note-item" key={n.id}>
                <div className="meta">
                  <b style={{ color: "var(--ink)" }}>{n.name}</b>
                  <span>{when(n.at)}</span>
                  <span className="chip soft">{pageName(n.page)}</span>
                  {n.x == null ? <span className="chip">General</span> : <span className="chip">Pinned{n.view ? ` · ${DEVICE[n.view] || n.view}` : ""}</span>}
                </div>
                <p>{n.body}</p>
                <form action={setCommentDone}>
                  <Hidden id={n.id} />
                  <input type="hidden" name="done" value="1" />
                  <button className="btn-sm">Mark done</button>
                </form>
              </div>
            ))}
            {done.length > 0 && (
              <details style={{ marginTop: 14 }}>
                <summary className="muted">Done ({done.length})</summary>
                {done.map((n) => (
                  <div className="note-item" key={n.id} style={{ opacity: 0.7 }}>
                    <div className="meta">
                      <b>{n.name}</b>
                      <span>{when(n.at)}</span>
                      <span>· done{n.done_by ? ` by ${n.done_by}` : ""} {when(n.resolved_at)}</span>
                    </div>
                    <p>{n.body}</p>
                    <form action={setCommentDone}>
                      <Hidden id={n.id} />
                      <input type="hidden" name="done" value="0" />
                      <button className="linkbtn">Open again</button>
                    </form>
                  </div>
                ))}
              </details>
            )}
            <p className="muted" style={{ fontSize: 13, marginTop: 12 }}>Notes marked done disappear from the client's view.</p>
          </div>

          <div className="card">
            <h2>Settings</h2>
            <form action={updateSample}>
              <Hidden id={s.id} />
              <div className="fld">
                <label htmlFor="title">Name shown to the client</label>
                <input id="title" name="title" type="text" maxLength={120} defaultValue={s.title} required />
              </div>
              <div className="fld">
                <label htmlFor="client_id">Client</label>
                <select id="client_id" name="client_id" defaultValue={s.client_id || ""}>
                  <option value="">Not set (new lead)</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div className="checks" style={{ marginBottom: 14 }}>
                <label>
                  <input type="checkbox" name="active" defaultChecked={!!s.active} /> Link is on (untick to pause it)
                </label>
              </div>
              <div className="fld">
                <label htmlFor="expires_on">Stops working after (optional)</label>
                <input id="expires_on" name="expires_on" type="date" defaultValue={s.expires_on} />
              </div>
              <div className="fld">
                <label htmlFor="pin">{s.pin_hash ? "Change PIN (leave empty to keep it)" : "PIN (optional, 4 to 20 characters)"}</label>
                <input id="pin" name="pin" type="text" inputMode="numeric" autoComplete="off" maxLength={20} placeholder={s.pin_hash ? "••••" : "No PIN"} />
              </div>
              {s.pin_hash && (
                <div className="checks" style={{ marginBottom: 14 }}>
                  <label><input type="checkbox" name="remove_pin" /> Remove the PIN</label>
                </div>
              )}
              <div className="fld">
                <label htmlFor="note">Private note for the team</label>
                <textarea id="note" name="note" rows={2} maxLength={1000} defaultValue={s.note} />
              </div>
              <button className="btn">Save</button>
              <p className="muted" style={{ fontSize: 13, marginTop: 10 }}>
                A client who already has the sample open can keep viewing it for up to 2 hours after you pause it or add a PIN.
              </p>
            </form>
          </div>
        </div>

        <div className="grid2" style={{ alignItems: "start" }}>
          <div className="card">
            <h2>Who opened it</h2>
            {views.length === 0 ? (
              <p className="empty">Not opened yet.</p>
            ) : (
              <>
                <p className="muted" style={{ fontSize: 14, marginBottom: 8 }}>
                  First opened {when(totals.first)}. A refresh within 10 minutes counts as the same visit.
                </p>
                <div className="tablewrap">
                  <table>
                    <thead>
                      <tr><th>When</th><th>Device</th><th>Visitor</th><th>Country</th></tr>
                    </thead>
                    <tbody>
                      {views.map((v) => (
                        <tr key={v.id}>
                          <td>{when(v.at)}</td>
                          <td>{DEVICE[v.device] || "—"}</td>
                          <td>{v.visitor ? `Device ${visitorNo.get(v.visitor)}` : "—"}</td>
                          <td>{v.country || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>

          <div className="card">
            <h2>Approval</h2>
            {s.approved_at ? (
              <>
                <p>
                  <span className="chip green">Approved</span> by <b>{s.approved_name}</b> on {when(s.approved_at)}
                </p>
                {s.approved_note && <p style={{ marginTop: 8, whiteSpace: "pre-wrap" }}>“{s.approved_note}”</p>}
                <form action={clearApproval} style={{ marginTop: 12 }}>
                  <Hidden id={s.id} />
                  <ConfirmButton className="btn-sm btn-white" message="Clear this approval? The client will see the Approve button again.">
                    Clear approval (new version)
                  </ConfirmButton>
                </form>
              </>
            ) : (
              <p className="empty">The client has not approved this design yet.</p>
            )}

            <h2 style={{ marginTop: 22 }}>Archive</h2>
            <p className="muted" style={{ fontSize: 14, marginBottom: 10 }}>
              Archiving hides the sample here and stops its link. Its notes and visits are kept.
            </p>
            <form action={setArchived}>
              <Hidden id={s.id} />
              <input type="hidden" name="archived" value={s.archived ? "0" : "1"} />
              {s.archived ? (
                <button className="btn-sm">Bring back</button>
              ) : (
                <ConfirmButton className="btn-sm btn-danger" message="Archive this sample? Its link will stop working.">
                  Archive sample
                </ConfirmButton>
              )}
            </form>
          </div>
        </div>
      </div>
    </>
  );
}
