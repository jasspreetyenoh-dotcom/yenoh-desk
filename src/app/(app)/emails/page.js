import { all, get } from "@/lib/db";
import { requireOwner } from "@/lib/auth";
import { when } from "@/lib/samples-ui";
import { today } from "@/lib/time";
import { TEAM, OUTSIDE, BY_HAND, SEND_ERRORS, DAILY_LIMIT, switches, usedToday, mailIsSetUp, kindLabel } from "@/lib/emails";
import { saveSwitches, sendTest } from "@/app/email-actions";
import { PageHead } from "@/components/ui";

export const metadata = { title: "Auto emails · Yenoh Desk" };

const STATUS = {
  sent: ["green", "Sent"], sending: ["yellow", "Sending"], failed: ["red", "Not sent"], returned: ["red", "Came back"],
  spam: ["red", "Marked as spam"], limit: ["grey", "Skipped, daily limit"],
};

export default async function EmailsPage({ searchParams }) {
  const owner = await requireOwner();
  const q = await searchParams;
  const month = Date.now() - 30 * 864e5;
  const [on, used, totals, log] = await Promise.all([
    switches(),
    usedToday(),
    get(
      `SELECT COUNT(*) FILTER (WHERE status IN ('sent','returned','spam')) AS sent, COUNT(*) FILTER (WHERE status = 'returned') AS returned,
         COUNT(*) FILTER (WHERE status = 'spam') AS spam, COUNT(*) FILTER (WHERE status IN ('failed','limit')) AS missed FROM email_log WHERE at > ?`,
      month
    ),
    all("SELECT l.*, u.name AS who FROM email_log l LEFT JOIN users u ON u.id = l.user_id ORDER BY l.id DESC LIMIT 60"),
  ]);
  const example = { title: "Example website", day: today() };
  // Resend wants fewer than 4% returned. With very few mails one return means nothing yet.
  const bad = totals.spam > 0 || (totals.sent >= 25 && totals.returned / totals.sent >= 0.04);

  return (
    <>
      <PageHead title="Auto" mark="emails" sub="Every email Desk sends by itself. Switch each one on or off here." />
      {q.saved && <div className="msg ok">Saved.</div>}
      {q.tested && <div className="msg ok">Test sent to {owner.email}.</div>}
      {SEND_ERRORS[q.problem] && <div className="msg err">{SEND_ERRORS[q.problem]}</div>}
      {!mailIsSetUp() && <div className="msg">Email is not set up in Vercel yet (RESEND_API_KEY and MAIL_FROM), so nothing is sent.</div>}
      {bad && <div className="msg err">Too many emails came back or were marked as spam. Switch off the emails to visitors and clients until you know why, or Resend may stop the account.</div>}

      <div className="stack">
        <div className="stats">
          <div className="stat"><b>{used} of {DAILY_LIMIT()}</b><span>Used today, about (sent and received)</span></div>
          <div className="stat"><b>{totals.sent}</b><span>Sent in 30 days</span></div>
          <div className="stat"><b>{totals.returned}</b><span>Came back</span></div>
          <div className="stat"><b>{totals.spam}</b><span>Marked as spam</span></div>
          <div className="stat"><b>{totals.missed}</b><span>Not sent</span></div>
        </div>

        <form action={saveSwitches} id="switches">
          <div className="grid2" style={{ alignItems: "start" }}>
            <div className="card">
              <h2>To visitors, creatives and clients</h2>
              <p className="muted" style={{ marginBottom: 12 }}>These go to real people outside Yenoh. Send yourself a test first, then switch on what you want.</p>
              <div className="checks" style={{ gridTemplateColumns: "1fr" }}>
                {Object.entries(OUTSIDE).map(([k, m]) => (
                  <label key={k}><input type="checkbox" name={`on:${k}`} defaultChecked={on[k]} /> <span>{m.label}<br /><span className="muted">To {m.to}</span></span></label>
                ))}
              </div>
              <button className="btn">Save</button>
            </div>
            <div className="card">
              <h2>To your team</h2>
              <p className="muted" style={{ marginBottom: 12 }}>The bell in Desk always works. Each person can also stop all their emails on their Account page.</p>
              <div className="checks" style={{ gridTemplateColumns: "1fr" }}>
                {Object.entries(TEAM).map(([k, [label, to]]) => (
                  <label key={k}><input type="checkbox" name={`on:${k}`} defaultChecked={on[k]} /> <span>{label}<br /><span className="muted">To {to}</span></span></label>
                ))}
              </div>
              <button className="btn">Save</button>
            </div>
          </div>
        </form>

        <div className="card">
          <h2>What people get</h2>
          {Object.entries(OUTSIDE).map(([k, m]) => (
            <details key={k} className="note-item">
              <summary style={{ cursor: "pointer", fontWeight: 700 }}>{m.label}</summary>
              <p className="lead-text" style={{ margin: "10px 0" }}>{m.text(example)}</p>
              <form action={sendTest}>
                <input type="hidden" name="kind" value={k} />
                <button className="btn-sm btn-white">Send a test to me</button>
              </form>
            </details>
          ))}
          <h2 style={{ marginTop: 20 }}>Only when someone presses Send</h2>
          {Object.entries(BY_HAND).map(([k, [label, where]]) => (
            <p key={k} style={{ marginBottom: 6 }}>{label} <span className="muted">· {where}</span></p>
          ))}
        </div>

        <div className="card">
          <h2>Last emails</h2>
          {log.length === 0 ? (
            <p className="empty">Nothing sent yet.</p>
          ) : (
            <div className="tablewrap">
              <table>
                <thead><tr><th>When</th><th>To</th><th>What</th><th>Result</th></tr></thead>
                <tbody>
                  {log.map((l) => (
                    <tr key={l.id}>
                      <td>{when(l.at)}</td>
                      <td style={{ overflowWrap: "anywhere" }}>{l.to_email}</td>
                      <td>{l.subject}<br /><span className="muted">{kindLabel(l.kind)}{l.who ? ` · by ${l.who}` : ""}</span></td>
                      <td><span className={`chip ${STATUS[l.status]?.[0] ?? ""}`}>{STATUS[l.status]?.[1] ?? l.status}</span>{l.error && <><br /><span className="muted">{l.error}</span></>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="muted" style={{ marginTop: 10 }}>Kept for 60 days. Answers written in the Inbox are shown there, not here.</p>
        </div>
      </div>
    </>
  );
}
