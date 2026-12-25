import Link from "next/link";
import { notFound } from "next/navigation";
import { all, get } from "@/lib/db";
import { requireCan } from "@/lib/auth";
import { can } from "@/lib/roles";
import { when } from "@/lib/samples-ui";
import { STAGES } from "@/lib/leads";
import { splitQuote, replyTarget, replySubject, replyStart, others, isOurs, canRetry, inboxReady } from "@/lib/mail";
import { sendReply, retryReply, dropReply, setDone, linkLead, leadFromMail } from "@/app/mail-actions";
import { PageHead, Hidden } from "@/components/ui";
import MarkRead from "@/components/MarkRead";

export const metadata = { title: "Email · Yenoh Desk" };

// Plain text with its web links made clickable. The full address stays visible.
function Text({ children }) {
  return children.split(/(https?:\/\/[^\s<>"')\]]+)/g).map((part, i) =>
    i % 2 ? <a key={i} href={part} target="_blank" rel="noopener noreferrer nofollow" style={{ textDecoration: "underline" }}>{part}</a> : part
  );
}
const size = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n > 0 ? `${Math.max(1, Math.round(n / 1024))} KB` : "");

export default async function ThreadPage({ params, searchParams }) {
  const user = await requireCan("inbox");
  const seesLeads = can(user, "leads");
  const { id } = await params;
  const q = await searchParams;
  const t = await get("SELECT * FROM mail_threads WHERE id = ?", Number(id) || 0);
  if (!t) notFound();
  const [messages, lead, leads] = await Promise.all([
    all(
      `SELECT * FROM (SELECT m.*, u.name AS who FROM mail_messages m LEFT JOIN users u ON u.id = m.user_id
       WHERE m.thread_id = ? ORDER BY m.at DESC, m.id DESC LIMIT 200) ORDER BY at, id`,
      t.id
    ),
    seesLeads && t.lead_id ? get("SELECT id, name, stage FROM leads WHERE id = ?", t.lead_id) : null,
    !seesLeads ? [] : all("SELECT id, name, person FROM leads WHERE stage NOT IN ('won','lost') ORDER BY name LIMIT 300"),
  ]);
  const incoming = messages.filter((m) => m.direction === "in");
  const last = incoming.at(-1);
  const target = last ? replyTarget(last) : "";
  const also = last ? others(last) : [];
  const canReply = last && !isOurs(target);

  return (
    <>
      {t.unread ? <MarkRead threadId={t.id} lastMessageId={Math.max(...incoming.map((m) => m.id))} /> : null}
      <PageHead title="Email:" mark={t.contact_name || t.contact_email} sub={<Link href="/inbox">← Inbox</Link>}>
        <form action={setDone}>
          <Hidden id={t.id} />
          <input type="hidden" name="done" value={t.done ? "0" : "1"} />
          <button className="btn-sm btn-white">{t.done ? "Move back to inbox" : "Mark as done"}</button>
        </form>
      </PageHead>

      {q.sent && <div className="msg ok">Sent.</div>}
      {q.error === "empty" && <div className="msg err">Write your answer first.</div>}
      {q.error === "send" && <div className="msg err">We could not confirm that your answer was sent. It is saved below, so you can try again.</div>}
      {q.error === "self" && <div className="msg err">This mail came from Yenoh's own address, so there is nobody to answer.</div>}
      {q.error === "off" && <div className="msg err">The Inbox is not switched on yet, so answers cannot be sent.</div>}

      <div className="cols2">
        <div className="stack">
          <div className="card">
            <h2 className="lead-wrap">{t.subject || "(no subject)"}</h2>
            {messages.map((m) => {
              const [now, quoted] = splitQuote(m.body);
              const files = JSON.parse(m.files);
              const out = m.direction === "out";
              return (
                <div className={"note-item" + (out ? " mail-out" : "")} key={m.id}>
                  <div className="meta">
                    <b style={{ color: "var(--ink)" }}>{out ? m.who || m.from_name || "Yenoh" : m.from_name || m.from_email}</b>
                    {!out && m.from_name && <span className="lead-wrap">{m.from_email}</span>}
                    {out && <span className="lead-wrap">to {[...JSON.parse(m.to_list), ...JSON.parse(m.cc_list)].join(", ")}</span>}
                    <span>{when(m.at)}</span>
                    {m.suspicious ? <span className="chip red">May be fake: sender not proven</span> : null}
                    {out && m.status === "sending" && <span className="chip yellow">Sending</span>}
                    {out && m.status === "refused" && <span className="chip red">Not sent</span>}
                    {out && m.status === "unsure" && <span className="chip red">Not confirmed</span>}
                  </div>
                  <p>{now ? <Text>{now}</Text> : <span className="muted">(no text)</span>}</p>
                  {quoted && (
                    <details><summary className="muted" style={{ cursor: "pointer" }}>Show earlier mail</summary><p className="muted">{quoted}</p></details>
                  )}
                  {files.length > 0 && (
                    <div className="acts" style={{ marginBottom: 8 }}>
                      {files.map((f) => (
                        <a key={f.id} className="btn-sm btn-white mail-file" href={`/api/mail/file/${m.id}/${encodeURIComponent(f.id)}`} target="_blank" rel="noopener noreferrer">
                          {f.name}{f.size ? ` (${size(f.size)})` : ""}
                        </a>
                      ))}
                    </div>
                  )}
                  {out && m.error && <p style={{ color: "var(--red)" }}>{m.error}</p>}
                  {out && m.status !== "sent" && (
                    <div className="acts">
                      {canRetry(m) && <form action={retryReply}><Hidden id={m.id} /><button className="btn-sm">Try again</button></form>}
                      {m.status === "refused" && <form action={dropReply}><Hidden id={m.id} /><button className="linkbtn">Delete this answer</button></form>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {canReply && (
            <div className="card" id="reply">
              <h2>Answer</h2>
              <form action={sendReply} key={messages.length}>
                <Hidden id={t.id} />
                <input type="hidden" name="message" value={last.id} />
                <input type="hidden" name="ref" value={crypto.randomUUID()} />
                <p className="lead-wrap" style={{ marginBottom: 12 }}>To <b>{target}</b></p>
                {also.length > 0 && (
                  <div className="checks" style={{ gridTemplateColumns: "1fr" }}>
                    <label className="lead-wrap"><input type="checkbox" name="cc" /> Also send to {also.join(", ")}</label>
                  </div>
                )}
                <div className="fld">
                  <label htmlFor="subject">Subject</label>
                  <input id="subject" name="subject" type="text" maxLength={300} defaultValue={replySubject(last)} />
                </div>
                <div className="fld">
                  <label htmlFor="body">Your answer</label>
                  <textarea id="body" name="body" required maxLength={20000} style={{ minHeight: 190 }} defaultValue={replyStart(last, t.contact_name, user.name)} />
                </div>
                <button className="btn" disabled={!inboxReady()}>Send</button>
              </form>
            </div>
          )}
        </div>

        {seesLeads && (
          <div className="stack">
            <div className="card">
              <h2>Lead</h2>
              {lead ? (
                <>
                  <p style={{ marginBottom: 12 }}>
                    <Link href={`/leads/${lead.id}`} style={{ textDecoration: "underline", fontWeight: 700 }}>{lead.name}</Link>{" "}
                    <span className="chip soft">{STAGES[lead.stage]}</span>
                  </p>
                  <form action={linkLead}><Hidden id={t.id} /><button className="linkbtn">Not this lead? Unlink</button></form>
                </>
              ) : (
                <>
                  <p className="muted" style={{ marginBottom: 12 }}>This person is not a lead yet.</p>
                  <form action={leadFromMail}><Hidden id={t.id} /><button className="btn-sm">Make a lead</button></form>
                  {leads.length > 0 && (
                    <details style={{ marginTop: 14 }}>
                      <summary className="muted" style={{ cursor: "pointer" }}>Already have this lead?</summary>
                      <form action={linkLead} style={{ marginTop: 10 }}>
                        <Hidden id={t.id} />
                        <div className="fld">
                          <label htmlFor="lead_id">Lead</label>
                          <select id="lead_id" name="lead_id">
                            {leads.map((l) => <option key={l.id} value={l.id}>{l.name}{l.person ? ` (${l.person})` : ""}</option>)}
                          </select>
                        </div>
                        <button className="btn-sm btn-white">Link</button>
                      </form>
                    </details>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
