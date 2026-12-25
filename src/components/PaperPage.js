// One paper: a draft is a form with its preview next to it, a finished one shows the PDF, the private link,
// their answer, the money and what can be made next. Used by /papers/[id] and /offers/[id].
import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { get, all } from "@/lib/db";
import { canPaper, requireUser } from "@/lib/auth";
import { can } from "@/lib/roles";
import { fmtDate, today } from "@/lib/time";
import { METHODS, rupees } from "@/lib/payMath";
import { phoneDigits } from "@/lib/phone";
import { SEND_ERRORS } from "@/lib/emails";
import { when } from "@/lib/samples-ui";
import { renderErrorText } from "@/lib/documents/browser";
import { ANSWERS, NEXT, PAPERS, canAnswer, paperPath, paperTitle } from "@/lib/papers/kinds";
import { businessDetails, canDelete, chainOf, getPaper, linkOf, notReady, paperLog, paymentsOf, previewPaper } from "@/lib/papers/service";
import { addPayment, cancelPaper, changePaper, emailPaper, linkClient, makePaper, nextPaper, removePaper, removePayment, savePaper, writeAnswer } from "@/app/paper-actions";
import { winLead } from "@/app/lead-actions";
import { activeClients } from "@/lib/queries";
import { Hidden, PageHead } from "./ui";
import ConfirmButton from "./ConfirmButton";
import CopyLink from "./CopyLink";
import { RenderError } from "./documents";
import { Chain, PaperChip, PaperFields, PaperTabs, Pages } from "./papers";

const PROBLEMS = { ...SEND_ERRORS, closed: "This paper cannot be emailed now.", cold: "This lead came from the Lead finder and never wrote to Yenoh, so emailing them could close our email account. Send the link on WhatsApp instead." };

async function Preview({ p }) {
  let out;
  try {
    out = await previewPaper(p);
  } catch (e) {
    console.error("Paper preview failed", e);
    return <RenderError error={renderErrorText(e)} />;
  }
  const missing = notReady(p, await businessDetails()), ok = !missing.length && !out.problems.length;
  return (
    <div className="stack">
      <Pages n={out.images.length} src={(n) => `data:image/jpeg;base64,${out.images[n - 1].toString("base64")}`} />
      {out.problems.map((x) => <div className="msg err" key={x}>{x}</div>)}
      <div className="card issue-box" id="make">
        <h2>Ready?</h2>
        {missing.length > 0 ? (
          <><p>Still missing:</p><ul className="plain">{missing.map((m) => <li key={m}>{m}</li>)}</ul></>
        ) : (
          <form action={makePaper}>
            <Hidden id={p.id} />
            <p style={{ marginBottom: 10 }}>It gets its number and a private link. After this, nothing in it can change. Nothing is sent until you share the link.</p>
            <div className="checks" style={{ gridTemplateColumns: "1fr" }}><label><input type="checkbox" name="sure" required /> I saved my changes and checked the preview</label></div>
            <button className="btn" disabled={!ok}>Make it final</button>
          </form>
        )}
      </div>
    </div>
  );
}

const Log = ({ rows }) => (
  <div className="card">
    <h2>History</h2>
    {rows.map((r) => (
      <div className="note-item" key={r.id}><div className="meta"><span>{when(r.at)}</span>{r.who && <span>{r.who}</span>}</div><p style={{ whiteSpace: "pre-line" }}>{r.what}</p></div>
    ))}
  </div>
);

const Delete = ({ p }) => (
  <form action={removePaper}><Hidden id={p.id} /><ConfirmButton className="btn-sm btn-danger" message="Delete this for good? It cannot be undone.">Delete {p.status === "draft" ? "draft" : "test"}</ConfirmButton></form>
);

function Money({ p, payments }) {
  const left = p.total - p.paid;
  return (
    <div className="card" id="money">
      <h2>Money</h2>
      <div className="paper-money"><div><b>{rupees(p.total)}</b>Total</div><div><b>{rupees(p.paid)}</b>Received</div><div><b style={left > 0 ? { color: "var(--red)" } : undefined}>{rupees(left)}</b>Left</div></div>
      {payments.map((y) => (
        <div className="row" key={y.id}>
          <div><div className="t">{rupees(y.amount)}</div><div className="muted">{fmtDate(y.paid_on)} · {y.method}{y.ref && ` · ${y.ref}`}</div></div>
          <form action={removePayment}><Hidden id={p.id} /><input type="hidden" name="payment_id" value={y.id} /><ConfirmButton className="linkbtn" message={`Remove this payment of ${rupees(y.amount)}?`}>Remove</ConfirmButton></form>
        </div>
      ))}
      {p.status === "sent" && left > 0 && (
        <form action={addPayment} key={p.paid} style={{ marginTop: 14 }}>
          <Hidden id={p.id} /><input type="hidden" name="paid" value={p.paid} />
          <div className="grid2">
            <div className="fld"><label htmlFor="amount">Money received (₹)</label><input id="amount" name="amount" type="text" inputMode="numeric" required defaultValue={!p.paid && p.data.advance ? p.data.advance : left} /></div>
            <div className="fld"><label htmlFor="paid_on">On</label><input id="paid_on" name="paid_on" type="date" required max={today()} defaultValue={today()} /></div>
            <div className="fld"><label htmlFor="method">How</label><select id="method" name="method">{METHODS.map((m) => <option key={m}>{m}</option>)}</select></div>
            <div className="fld"><label htmlFor="ref">Payment number (optional)</label><input id="ref" name="ref" type="text" maxLength={60} autoComplete="off" /></div>
          </div>
          <button className="btn-sm">Write it down</button>
        </form>
      )}
    </div>
  );
}

const message = (p, link) => {
  const left = p.total - p.paid, hi = `Hi ${p.data.person || p.name},`;
  if (p.kind === "invoice")
    return p.due < today() && left > 0
      ? `${hi} a small reminder from Yenoh: ${rupees(left)} is left on invoice ${p.number}, due ${fmtDate(p.due)}.\n\nYou can see it and pay here:\n${link}`
      : `${hi} here is invoice ${p.number} from Yenoh:\n${link}`;
  return `${hi} here is your ${PAPERS[p.kind].title.toLowerCase()} from Yenoh:\n${link}\n\nYou can read it and answer on that page.`;
};

export default async function PaperPage({ id, search, base }) {
  const user = await requireUser();
  const p = await getPaper(Number(id) || 0);
  if (!p) notFound();
  if (!canPaper(user, p.kind)) redirect("/");
  if (!paperPath(p).startsWith(base)) redirect(paperPath(p));
  const { error, saved, made, emailed, problem, paid, login } = search;
  const [log, chain, payments, clients, client, lead, member, pages, newer] = await Promise.all([
    paperLog(p.id), chainOf(p), paymentsOf(p.id), p.kind === "offer" ? [] : activeClients(),
    p.client_id ? get("SELECT id, name FROM clients WHERE id = ?", p.client_id) : null,
    p.lead_id ? get("SELECT id, name, stage, client_id FROM leads WHERE id = ?", p.lead_id) : null,
    p.user_id ? get("SELECT u.id, u.name, u.email, (SELECT id FROM pay_people WHERE user_id = u.id) AS pay_id FROM users u WHERE u.id = ?", p.user_id) : null,
    get("SELECT COUNT(*) AS n FROM paper_pages WHERE paper_id = ?", p.id),
    all("SELECT id, kind, number FROM papers WHERE replaces_id = ? ORDER BY id DESC LIMIT 1", p.id),
  ]);
  const title = paperTitle(p.kind, p.data), link = linkOf(p), digits = phoneDigits(p.data.phone ?? "");

  const head = (
    <>
      <PageHead title={`${title}:`} mark={p.name || "no name yet"} sub={[p.number, client && (can(user, "clients") ? <Link key="c" href={`/clients/${client.id}`} style={{ textDecoration: "underline" }}>{client.name}</Link> : client.name), lead && !client && (can(user, "leads") ? <Link key="l" href={`/leads/${lead.id}`} style={{ textDecoration: "underline" }}>Lead: {lead.name}</Link> : `Lead: ${lead.name}`)].filter(Boolean).flatMap((x, i) => (i ? [" · ", x] : [x]))}>
        <PaperChip p={p} />
      </PageHead>
      <PaperTabs on={p.kind === "offer" ? "/offers" : "/papers"} user={user} />
      <Chain rows={chain} here={p.id} />
      {error && <div className="msg err" style={{ whiteSpace: "pre-line" }}>{error}</div>}
      {saved && <div className="msg ok">Saved. Check the preview.</div>}
      {made && <div className="msg ok">Ready. Now share the link with them.</div>}
      {paid && <div className="msg ok">Written down.</div>}
    </>
  );

  if (p.status === "draft" || p.status === "issuing")
    return (
      <>
        {head}
        <div className="doc-cols">
          <div className="card">
            {p.status === "issuing" ? <p>It is being made. Reload in a moment.</p> : (
              <>
                <form action={savePaper} key={p.updated_at}>
                  <Hidden id={p.id} />
                  <PaperFields kind={p.kind} data={p.data} />
                  <div className="checks" style={{ gridTemplateColumns: "1fr" }}><label><input type="checkbox" name="is_test" defaultChecked={!!p.is_test} /> Only a test (no real number, can be deleted later)</label></div>
                  <button className="btn-sm">Save &amp; update preview</button>
                </form>
                <div style={{ marginTop: 18 }}><Delete p={p} /></div>
              </>
            )}
          </div>
          <div id="preview"><Suspense key={p.updated_at} fallback={<div className="card"><p className="muted">Making the preview…</p></div>}><Preview p={p} /></Suspense></div>
        </div>
      </>
    );

  const alive = p.status !== "cancelled";
  return (
    <>
      {head}
      <div className="cols2">
        <div className="stack">
          {member && login === "sent" && <div className="msg ok">{member.name} is on the team. Their login and first password were sent to {member.email}. Wrong address? <Link href={`/team/${member.id}`} style={{ textDecoration: "underline" }}>Open their page</Link> and untick Active right away.</div>}
          {member && login === "no" && <div className="msg err">{member.name} is on the team, but no email went out. <Link href={`/team/${member.id}`} style={{ textDecoration: "underline" }}>Open their page</Link>, set a new password there and give it to them yourself.</div>}
          {p.status === "changes" && <div className="msg err">They want a change:<div style={{ fontWeight: 500, whiteSpace: "pre-line", marginTop: 4 }}>{p.answer_note}</div></div>}
          {p.status === "accepted" && <div className="msg ok">{p.answer_by ? "Accepted. Written down by your team." : `Accepted online by ${p.answer_name}, ${when(p.answered_at)}. Their name and the time are on the PDF.`}</div>}
          {p.status === "declined" && <div className="msg">They said no.{p.answer_note && <div style={{ fontWeight: 500, whiteSpace: "pre-line", marginTop: 4 }}>{p.answer_note}</div>}</div>}
          {!alive && <div className="msg">Cancelled. {p.cancel_reason}{newer[0]?.number && <> <Link href={paperPath(newer[0])} style={{ textDecoration: "underline" }}>Open the new one</Link></>}</div>}
          <Pages n={Number(pages.n)} src={(n) => `/api/papers/${p.id}/page/${n}?v=${p.has_signed ? 2 : 1}`} />
        </div>
        <div className="stack">
          {p.kind === "offer" && p.status === "accepted" && !p.is_test && (
            <div className="card">
              <h2>Next step</h2>
              {!member ? <><p style={{ marginBottom: 12 }}>Make their Desk login. The name, email and job are filled in from this letter.</p><Link className="btn-sm" href={`/team?offer=${p.id}#add`}>Add to the team</Link></>
                : !member.pay_id ? <><p style={{ marginBottom: 12 }}><Link href={`/team/${member.id}`} style={{ textDecoration: "underline" }}>{member.name}</Link> is on the team. Now set up their pay.</p><Link className="btn-sm" href={`/pay/people/new?user=${member.id}`}>Set up pay</Link></>
                  : <p><Link href={`/team/${member.id}`} style={{ textDecoration: "underline" }}>{member.name}</Link> is on the team, and their pay is set up.</p>}
            </div>
          )}
          {alive && NEXT[p.kind].length > 0 && p.status !== "declined" && (
            <div className="card">
              <h2>Next step</h2>
              {p.status === "accepted" && lead && can(user, "leads") && !lead.client_id && !["won", "lost"].includes(lead.stage) && (
                <form action={winLead} style={{ marginBottom: 14 }}><Hidden id={lead.id} /><p style={{ marginBottom: 10 }}>They said yes. Mark the lead as won, and Desk makes the client.</p><button className="btn-sm">Won: make the client</button></form>
              )}
              <div className="acts">
                {NEXT[p.kind].map((k, i) => (
                  <form action={nextPaper} key={k}><Hidden id={p.id} /><input type="hidden" name="kind" value={k} /><button className={`btn-sm ${i || p.kind === "invoice" ? "btn-white" : ""}`}>{p.kind === "invoice" ? "Make the next invoice" : `Make the ${PAPERS[k].title.toLowerCase()}`}</button></form>
                ))}
              </div>
              <p className="muted" style={{ marginTop: 10 }}>{p.kind === "invoice" ? "Copies this one for the next month, with new dates." : "Everything from this paper is filled in. You can change it before you share it."}</p>
            </div>
          )}
          {p.kind === "invoice" && alive && <Money p={p} payments={payments} />}
          {alive && p.status !== "declined" && (
            <div className="card" id="send">
              <h2>{p.kind === "invoice" && p.due < today() && p.paid < p.total ? "Remind them" : "Share it"}</h2>
              <CopyLink link={link} />
              <div className="acts" style={{ margin: "12px 0" }}>
                <a className="btn-sm" href={`https://wa.me/${digits}?text=${encodeURIComponent(message(p, link))}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>
                <a className="btn-sm btn-white" href={`/api/papers/${p.id}/pdf`}>Download PDF</a>
              </div>
              <p className="muted">Anyone with this link can read it, so send it only to them.</p>
              {emailed && <div className="msg ok" style={{ marginTop: 12 }}>Email sent.</div>}
              {PROBLEMS[problem] && <div className="msg err" style={{ marginTop: 12 }}>{PROBLEMS[problem]}</div>}
              {!p.is_test && (
                <form action={emailPaper} style={{ marginTop: 14 }}>
                  <Hidden id={p.id} /><input type="hidden" name="ref" value={crypto.randomUUID()} />
                  <div className="fld"><label htmlFor="to">Or email it with the PDF</label><input id="to" name="to" type="email" required maxLength={254} defaultValue={p.data.email} autoComplete="off" /></div>
                  <ConfirmButton className="btn-sm btn-white" message={`Send this ${title.toLowerCase()} to that address? It cannot be taken back.`}>Send email</ConfirmButton>
                </form>
              )}
            </div>
          )}
          {!alive && <div className="card"><a className="btn-sm btn-white" href={`/api/papers/${p.id}/pdf`}>Download PDF</a></div>}
          {p.kind !== "offer" && !p.client_id && clients.length > 0 && (
            <div className="card">
              <h2>Which client is it?</h2>
              <form action={linkClient}><Hidden id={p.id} /><div className="fld"><label htmlFor="client_id">Already a client</label><select id="client_id" name="client_id">{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div><button className="btn-sm btn-white">Put it there</button></form>
            </div>
          )}
          <div className="card">
            <h2>Change something</h2>
            <form action={changePaper}><Hidden id={p.id} /><button className="btn-sm btn-white">Make a new version</button></form>
            <p className="muted" style={{ margin: "8px 0 0" }}>{["sent", "changes", "declined"].includes(p.status) ? "Copies it into a draft. When you make that one final, this one is cancelled by itself." : "Copies it into a new draft. This one stays as it is."}</p>
            {canAnswer(p, today()) && (
              <details style={{ marginTop: 14 }}><summary style={{ cursor: "pointer", fontWeight: 700 }}>They answered another way</summary>
                <form action={writeAnswer} style={{ marginTop: 10 }}><Hidden id={p.id} />
                  <div className="fld"><label htmlFor="answer">They said</label><select id="answer" name="answer">{Object.entries(ANSWERS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
                  <div className="fld"><label htmlFor="note">Note (e.g. “Yes on WhatsApp”)</label><input id="note" name="note" type="text" maxLength={500} /></div>
                  <button className="btn-sm btn-white">Write it down</button>
                </form>
              </details>
            )}
            {alive && (
              <details style={{ marginTop: 14 }}><summary style={{ cursor: "pointer", fontWeight: 700 }}>Cancel it</summary>
                <form action={cancelPaper} style={{ marginTop: 10 }}><Hidden id={p.id} />
                  <div className="fld"><label htmlFor="reason">Why? (only your team sees this)</label><input id="reason" name="reason" type="text" required maxLength={300} /></div>
                  <ConfirmButton className="btn-sm btn-danger" message="Cancel this paper? The link stops working. This cannot be undone.">Cancel this paper</ConfirmButton>
                </form>
              </details>
            )}
            {canDelete(p) && <div style={{ marginTop: 14 }}><Delete p={p} /></div>}
          </div>
          <Log rows={log} />
        </div>
      </div>
    </>
  );
}
