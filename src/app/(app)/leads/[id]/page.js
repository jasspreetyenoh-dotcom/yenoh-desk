import Link from "next/link";
import { notFound } from "next/navigation";
import { all, get } from "@/lib/db";
import { canPapers, requireCan } from "@/lib/auth";
import { can } from "@/lib/roles";
import { services, activeClients } from "@/lib/queries";
import { when } from "@/lib/samples-ui";
import { OPEN_STAGES, STAGES, LOST_REASONS, LOG_KINDS, isOpen, leadById, leadPeople, phoneDigits, sameContact, wantsList } from "@/lib/leads";
import { updateLead, logLead, moveLead, loseLead, winLead, takeLead } from "@/app/lead-actions";
import { PageHead, Hidden } from "@/components/ui";
import { FollowChip, LeadFields } from "@/components/leads";
import { NewPaper, PaperTable } from "@/components/papers";
import { CLIENT_KINDS } from "@/lib/papers/kinds";
import { listPapers } from "@/lib/papers/service";
import GooglePlace from "@/components/GooglePlace";

export const metadata = { title: "Lead · Yenoh Desk" };

const TONE = { new: "yellow", contacted: "soft", replied: "soft", talking: "soft", won: "green", lost: "grey" };
const EVENT = { ...LOG_KINDS, enquiry: "Sent another enquiry", email_in: "Email received", auto_email: "Automatic email sent", created: "", stage: "", follow: "", paper: "Paper" };

// Things the website, Desk or the lead did have nobody from the team. Otherwise that person was deleted.
const whoDid = (e, l) =>
  e.who ||
  (e.kind === "auto_email" ? "Desk"
    : e.kind === "enquiry" || (e.kind === "created" && /yenoh\.in form/.test(e.body)) ? "Website"
      : e.kind === "email_in" || e.kind === "paper" || (e.kind === "stage" && e.body === "Moved to Replied") ? l.person || l.name
        : "Someone who left");

export default async function LeadPage({ params, searchParams }) {
  const me = await requireCan("leads");
  const { id } = await params;
  const q = await searchParams;
  const l = await leadById(Number(id) || 0);
  if (!l) notFound();

  const [events, svc, chosen, people, clients, same, client, mails, papers] = await Promise.all([
    all(
      `SELECT e.*, u.name AS who FROM lead_events e LEFT JOIN users u ON u.id = e.user_id
       WHERE e.lead_id = ? ORDER BY e.id DESC LIMIT 200`,
      l.id
    ),
    services(),
    all("SELECT service_id FROM lead_services WHERE lead_id = ?", l.id),
    leadPeople(),
    activeClients(),
    sameContact(l),
    l.client_id ? get("SELECT id, name FROM clients WHERE id = ?", l.client_id) : null,
    !can(me, "inbox") ? [] : all("SELECT id, subject, last_at, last_dir, unread FROM mail_threads WHERE lead_id = ? ORDER BY last_at DESC LIMIT 10", l.id),
    canPapers(me) ? listPapers(CLIENT_KINDS, "AND p.lead_id = ?", l.id) : null,
  ]);
  // Keep whoever handles it in the list, even if they no longer work on leads.
  if (l.assigned_to && !people.some((p) => p.id === l.assigned_to)) people.push({ id: l.assigned_to, name: l.assignee });

  const open = isOpen(l.stage);
  const digits = phoneDigits(l.phone);
  const hello = `Hi ${l.person || l.name}, this is Yenoh.`;

  return (
    <>
      <PageHead title="Lead:" mark={l.name} sub={<Link href="/leads">← All leads</Link>}>
        <span className={`chip ${TONE[l.stage]}`}>{STAGES[l.stage]}</span>
      </PageHead>

      {q.added && <div className="msg ok">Lead added.</div>}
      {q.saved && <div className="msg ok">Saved.</div>}
      {q.logged && <div className="msg ok">Saved.</div>}
      {q.won && client && <div className="msg ok">Well done! {client.name} is now a client.{can(me, "clients") && <> <Link href={`/clients/${client.id}`} style={{ textDecoration: "underline" }}>Open their page</Link> to give the team the first work.</>}</div>}
      {q.error === "name" && <div className="msg err">Enter the name of the business or person.</div>}
      {q.error === "empty" && <div className="msg err">Write a note or change the follow-up date.</div>}
      {q.error === "date" && <div className="msg err">That date is not valid.</div>}
      {same.length > 0 && (
        <div className="msg">
          Same phone or email as:{" "}
          {same.slice(0, 5).map((s, i) => (
            <span key={s.id}>{i > 0 && ", "}<Link href={`/leads/${s.id}`} style={{ textDecoration: "underline" }}>{s.name}</Link> ({STAGES[s.stage]})</span>
          ))}
        </div>
      )}

      <div className="cols2">
        <div className="stack">
          <div className="card">
            <h2>Contact</h2>
            <div className="lead-wrap" style={{ marginBottom: 12 }}>
              {l.person && <div><b>{l.person}</b></div>}
              {l.phone && <div>{l.phone}</div>}
              {l.email && <div>{l.email}</div>}
              {!l.phone && !l.email && <div className="muted">No phone or email yet. Add one under Edit details.</div>}
              <div className="muted">{[l.city, `From ${l.source}`, l.budget && `Budget ${l.budget}`, `Added ${when(l.created_at)}`].filter(Boolean).join(" · ")}</div>
            </div>
            <div className="acts">
              {digits && (
                <a className="btn-sm" href={`https://wa.me/${digits}?text=${encodeURIComponent(hello)}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>
              )}
              {digits && <a className="btn-sm btn-white" href={`tel:+${digits}`}>Call</a>}
              {l.email && <a className="btn-sm btn-white" href={`mailto:${encodeURIComponent(l.email).replace("%40", "@")}`}>Email</a>}
            </div>
            {l.wants && (
              <div className="chips" style={{ marginTop: 14 }}>
                {wantsList(l).map((w) => <span className="chip soft" key={w}>{w}</span>)}
              </div>
            )}
            {l.details && <div className="note lead-text">{l.details}</div>}
          </div>

          <GooglePlace lead={l} show={q.maps === "1"} />

          {open && (
            <div className="card">
              <h2>What happened?</h2>
              <form action={logLead} key={events[0]?.id}>
                <Hidden id={l.id} />
                <div className="grid2">
                  <div className="fld">
                    <label htmlFor="kind">Type</label>
                    <select id="kind" name="kind" defaultValue={l.stage === "new" ? "call" : "note"}>
                      {Object.entries(LOG_KINDS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                    </select>
                  </div>
                  <div className="fld">
                    <label htmlFor="follow_up">Next follow-up (empty for none)</label>
                    <input id="follow_up" name="follow_up" type="date" defaultValue={l.follow_up} />
                  </div>
                </div>
                <div className="fld">
                  <label htmlFor="body">Note</label>
                  <textarea id="body" name="body" maxLength={2000} placeholder="e.g. Wants a price for 10 reels a month" />
                </div>
                <button className="btn-sm">Save</button>
              </form>
            </div>
          )}

          {papers && (papers.length > 0 || open) && (
            <div className="card">
              <h2>Proposals &amp; invoices</h2>
              {papers.length > 0 && <PaperTable rows={papers} client={false} />}
              {open && <div style={{ marginTop: papers.length ? 14 : 0 }}><NewPaper kinds={papers.length ? CLIENT_KINDS : ["proposal"]} who={`lead:${l.id}`} /></div>}
            </div>
          )}

          {mails.length > 0 && (
            <div className="card">
              <h2>Emails</h2>
              {mails.map((m) => (
                <div className="row" key={m.id}>
                  <div className="lead-wrap">
                    <Link href={`/inbox/${m.id}`} className="t">{m.subject || "(no subject)"}</Link>
                    <div className="muted">{m.last_dir === "in" ? "They wrote" : "You answered"} {when(m.last_at)}</div>
                  </div>
                  <Link href={`/inbox/${m.id}#reply`} className="btn-sm btn-white">{m.last_dir === "in" ? "Answer" : "Open"}</Link>
                </div>
              ))}
            </div>
          )}

          <div className="card">
            <h2>History</h2>
            {events.map((e) => (
              <div className="note-item" key={e.id}>
                <div className="meta">
                  {EVENT[e.kind] && <span className="chip soft">{EVENT[e.kind]}</span>}
                  <span>{when(e.at)}</span>
                  <span>{whoDid(e, l)}</span>
                </div>
                {e.body && <p>{e.body}</p>}
              </div>
            ))}
          </div>
        </div>

        <div className="stack">
          <div className="card">
            <h2>Where it stands</h2>
            <div className="chips" style={{ marginBottom: 14 }}>
              <span className={`chip ${TONE[l.stage]}`}>{STAGES[l.stage]}</span>
              {open && <FollowChip lead={l} />}
              {l.lost_reason && <span className="chip grey">{l.lost_reason}</span>}
            </div>
            <p style={{ marginBottom: 14 }}>
              Handled by <b>{l.assignee || "nobody yet"}</b>
              {client && <> · Client: {can(me, "clients") ? <Link href={`/clients/${client.id}`} style={{ textDecoration: "underline" }}>{client.name}</Link> : client.name}</>}
            </p>
            {!l.assigned_to && open && (
              <form action={takeLead} style={{ marginBottom: 14 }}><Hidden id={l.id} /><button className="btn-sm">Take this lead</button></form>
            )}
            {open ? (
              <>
                <span className="lbl">Move to</span>
                <div className="lead-steps">
                  {Object.entries(OPEN_STAGES).filter(([k]) => k !== l.stage).map(([k, label]) => (
                    <form action={moveLead} key={k}>
                      <Hidden id={l.id} />
                      <input type="hidden" name="stage" value={k} />
                      <button className="btn-sm btn-white">{label}</button>
                    </form>
                  ))}
                </div>
              </>
            ) : (
              <form action={moveLead}>
                <Hidden id={l.id} />
                <input type="hidden" name="stage" value="talking" />
                <button className="btn-sm btn-white">Open this lead again</button>
              </form>
            )}
          </div>

          {open && (
            <div className="card">
              <h2>Finish this lead</h2>
              <details className="lead-end">
                <summary className="btn-sm">Won</summary>
                <form action={winLead}>
                  <Hidden id={l.id} />
                  <div className="fld">
                    <label htmlFor="client_id">Client</label>
                    <select id="client_id" name="client_id" defaultValue={l.client_id || ""}>
                      <option value="">Make a new client: {l.name}</option>
                      {clients.map((c) => <option key={c.id} value={c.id}>Already a client: {c.name}</option>)}
                    </select>
                  </div>
                  <button className="btn-sm">Mark as won</button>
                </form>
              </details>
              <details className="lead-end">
                <summary className="btn-sm btn-danger">Lost</summary>
                <form action={loseLead}>
                  <Hidden id={l.id} />
                  <div className="fld">
                    <label htmlFor="reason">Why?</label>
                    <select id="reason" name="reason">
                      {LOST_REASONS.map((r) => <option key={r}>{r}</option>)}
                    </select>
                  </div>
                  <div className="fld">
                    <label htmlFor="note">Note (optional)</label>
                    <input id="note" name="note" type="text" maxLength={500} />
                  </div>
                  <button className="btn-sm btn-danger">Mark as lost</button>
                </form>
              </details>
            </div>
          )}

          <div className="card">
            <details key={l.updated_at}>
              <summary style={{ cursor: "pointer", fontWeight: 700 }}>Edit details</summary>
              <form action={updateLead} style={{ marginTop: 14 }}>
                <Hidden id={l.id} />
                <LeadFields lead={l} services={svc} has={new Set(chosen.map((r) => r.service_id))} people={people} />
                <button className="btn-sm">Save changes</button>
              </form>
            </details>
          </div>
        </div>
      </div>
    </>
  );
}
