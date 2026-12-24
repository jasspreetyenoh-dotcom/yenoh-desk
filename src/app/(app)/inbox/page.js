import Link from "next/link";
import { all, get } from "@/lib/db";
import { requireManager } from "@/lib/auth";
import { when } from "@/lib/samples-ui";
import { inboxAddresses, inboxReady } from "@/lib/mail";
import { checkMail, markAllMailRead } from "@/app/mail-actions";
import { PageHead } from "@/components/ui";

export const metadata = { title: "Inbox · Yenoh Desk" };

const TABS = {
  waiting: ["To answer", "t.done = 0 AND t.last_dir = 'in'"],
  answered: ["Answered", "t.done = 0 AND t.last_dir = 'out'"],
  done: ["Done", "t.done = 1"],
};
const PER_PAGE = 40;

export default async function InboxPage({ searchParams }) {
  await requireManager();
  const sp = await searchParams;
  const tab = Object.hasOwn(TABS, sp.show ?? "") ? sp.show : "waiting";
  const q = String(sp.q ?? "").trim().slice(0, 80);
  const page = Math.max(1, Math.min(500, Number.parseInt(sp.page, 10) || 1));

  // A search looks through every tab.
  const where = q
    ? `(t.contact_email LIKE ?1 ESCAPE '\\' OR t.contact_name LIKE ?1 ESCAPE '\\' OR EXISTS
        (SELECT 1 FROM mail_messages m WHERE m.thread_id = t.id AND (m.subject LIKE ?1 ESCAPE '\\' OR m.body LIKE ?1 ESCAPE '\\')))`
    : TABS[tab][1];
  const params = q ? [`%${q.replace(/[\\%_]/g, "\\$&")}%`] : [];
  const [threads, n] = await Promise.all([
    all(
      `SELECT t.*, l.name AS lead,
         (SELECT COUNT(*) FROM mail_messages m WHERE m.thread_id = t.id) AS size,
         (SELECT COUNT(*) FROM mail_messages m WHERE m.thread_id = t.id AND m.files != '[]') AS files,
         (SELECT COUNT(*) FROM mail_messages m WHERE m.thread_id = t.id AND m.direction = 'out' AND m.status IN ('refused','unsure')) AS failed
       FROM mail_threads t LEFT JOIN leads l ON l.id = t.lead_id
       WHERE ${where} ORDER BY t.last_at DESC, t.id DESC LIMIT ${PER_PAGE + 1} OFFSET ${(page - 1) * PER_PAGE}`,
      ...params
    ),
    get(
      `SELECT COUNT(*) FILTER (WHERE ${TABS.waiting[1]}) AS waiting, COUNT(*) FILTER (WHERE ${TABS.answered[1]}) AS answered,
         COUNT(*) FILTER (WHERE ${TABS.done[1]}) AS done, COUNT(*) FILTER (WHERE t.unread = 1) AS unread FROM mail_threads t`
    ),
  ]);
  const ready = inboxReady();
  const link = (p) => `/inbox?${new URLSearchParams({ ...(q ? { q } : { show: tab }), page: String(p) })}`;

  return (
    <>
      <PageHead title="Email" mark="inbox" sub={`Mail sent to ${inboxAddresses().join(", ")}. Read it and answer from here.`}>
        {ready && (
          <div className="acts" style={{ marginBottom: 16 }}>
            {n.unread > 0 && <form action={markAllMailRead}><button className="btn-sm btn-white">Mark all as read</button></form>}
            <form action={checkMail}><button className="btn-sm btn-white">Check for new mail</button></form>
          </div>
        )}
      </PageHead>

      {!ready && (
        <div className="msg">
          The Inbox is not switched on yet. The owner needs to add <code>RESEND_INBOX_KEY</code> and <code>RESEND_WEBHOOK_SECRET</code> in
          Desk's Vercel settings. The steps are in the README under "Inbox".
        </div>
      )}
      {sp.finished && <div className="msg ok">Moved to Done. It comes back if they write again.</div>}
      {sp.added && (
        <div className="msg ok">
          {Number(sp.added) > 0 ? `${Number(sp.added)} ${Number(sp.added) === 1 ? "email" : "emails"} added.` : "No new mail."}
          {sp.more && " There is more. Press the button again to load older mail."}
        </div>
      )}
      {sp.failed && <div className="msg err">{Number(sp.failed) || 0} could not be loaded. Press "Check for new mail" to try them again.</div>}
      {sp.error === "key" && <div className="msg err">Resend refused the key. RESEND_INBOX_KEY must be a key with full access.</div>}
      {sp.error === "resend" && <div className="msg err">Resend did not answer. Try again in a minute.</div>}

      <nav className="doc-tabs" aria-label="Inbox">
        {Object.entries(TABS).map(([key, [label]]) => (
          <Link key={key} href={key === "waiting" ? "/inbox" : `/inbox?show=${key}`} className={!q && tab === key ? "on" : ""}>{label} ({n[key]})</Link>
        ))}
      </nav>
      <form className="bar" method="get">
        <input type="search" name="q" defaultValue={q} placeholder="Name, email or words" aria-label="Search all mail" />
        <button className="btn-sm btn-white">Search</button>
        {q && <Link href="/inbox" className="linkbtn">Clear</Link>}
      </form>

      <div className="card" style={{ padding: 0 }}>
        {threads.length === 0 && (
          <div className="empty" style={{ padding: 20 }}>
            {q ? "Nothing matches." : tab === "waiting" ? "Nothing to answer." : tab === "answered" ? "Nothing here yet." : "Nothing marked done yet."}
          </div>
        )}
        {threads.slice(0, PER_PAGE).map((t) => (
          <Link href={`/inbox/${t.id}`} key={t.id} className={"notif notif-row" + (t.unread ? " unread" : "")}>
            <span className="notif-dot" aria-hidden="true" />
            <span className="notif-main" style={{ flex: 1 }}>
              <span className="mail-top">
                <span className="notif-title">{t.contact_name || t.contact_email}{t.size > 1 && <span className="muted"> ({t.size})</span>}</span>
                <span className="muted">{when(t.last_at)}</span>
              </span>
              <span className="lead-wrap">{t.subject || "(no subject)"}{t.unread ? <span className="sr"> unread</span> : null}</span>
              <span className="muted lead-wrap">{t.last_dir === "out" && "You: "}{t.snippet}</span>
              {(t.lead || t.files > 0 || t.failed > 0) && (
                <span className="chips" style={{ marginTop: 4 }}>
                  {t.failed > 0 && <span className="chip red">Answer not confirmed</span>}
                  {t.lead && <span className="chip soft">Lead: {t.lead}</span>}
                  {t.files > 0 && <span className="chip grey">Has files</span>}
                </span>
              )}
            </span>
          </Link>
        ))}
      </div>
      {(page > 1 || threads.length > PER_PAGE) && (
        <div className="acts" style={{ marginTop: 14 }}>
          {page > 1 && <Link href={link(page - 1)} className="btn-sm btn-white">Newer</Link>}
          {threads.length > PER_PAGE && <Link href={link(page + 1)} className="btn-sm btn-white">Older</Link>}
        </div>
      )}
    </>
  );
}
