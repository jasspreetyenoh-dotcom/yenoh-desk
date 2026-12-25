// What a client or a new team member sees behind their private link. No login.
import QRCode from "qrcode";
import { get } from "@/lib/db";
import { today } from "@/lib/time";
import { rupees, upiLink } from "@/lib/payMath";
import { when } from "@/lib/samples-ui";
import { PAPERS, canAnswer, isClosed, longDate, paperTitle } from "@/lib/papers/kinds";
import { businessDetails, paperByToken } from "@/lib/papers/service";
import { answerPaper } from "../actions";
import PaperOpened from "@/components/PaperOpened";
import { Pages } from "@/components/papers";

export const metadata = { title: "Yenoh", robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const Shell = ({ children }) => <main className="pub"><div className="pub-top"><img src="/yenoh-logo.png" alt="Yenoh" /></div>{children}</main>;

async function Pay({ p }) {
  const left = p.total - p.paid;
  if (left <= 0) return <div className="msg ok">Paid in full. Thank you!</div>;
  const b = await businessDetails(), now = !p.paid && p.data.advance ? p.data.advance : left;
  const upi = b.upi ? upiLink({ upi: b.upi, name: b.account_name || b.signer, amount: now, note: `Yenoh ${p.number}` }) : "";
  const qr = upi && (await QRCode.toDataURL(upi, { margin: 1, width: 540, errorCorrectionLevel: "M" }));
  return (
    <div className="card">
      <h2>{rupees(now)} {now < left ? "to start" : "to pay"}</h2>
      <p style={{ marginBottom: 14 }}>{p.paid > 0 ? `We received ${rupees(p.paid)} of ${rupees(p.total)}. ` : now < left ? `The total is ${rupees(p.total)}. ` : ""}Please pay by {longDate(p.due)}.</p>
      <div className="pub-qr">
        {qr && <img src={qr} alt="UPI QR code" />}
        <div>
          {upi && <p style={{ marginBottom: 10 }}>Scan with any UPI app{", or "}<a href={upi} style={{ textDecoration: "underline", fontWeight: 700 }}>open your UPI app</a> on this phone.</p>}
          {b.account && <p>{b.account_name}<br />{b.bank && <>{b.bank}<br /></>}Account {b.account}<br />IFSC {b.ifsc}</p>}
          <p className="muted" style={{ marginTop: 8 }}>Write {p.number} as the payment note.</p>
        </div>
      </div>
    </div>
  );
}

function Answer({ p, token, missing }) {
  const signs = PAPERS[p.kind].signed, title = PAPERS[p.kind].title.toLowerCase();
  const hidden = (answer) => <><input type="hidden" name="token" value={token} /><input type="hidden" name="answer" value={answer} /></>;
  return (
    <div className="card" id="answer">
      <h2>{p.kind === "offer" ? "Will you join us?" : "Shall we start?"}</h2>
      {missing === "name" && <div className="msg err">Write your full name and tick the box.</div>}
      {missing === "note" && <div className="msg err">Write what you want to change.</div>}
      <form action={answerPaper}>
        {hidden("accepted")}
        <div className="fld"><label htmlFor="name">Your full name</label><input id="name" name="name" type="text" required minLength={2} maxLength={80} autoComplete="name" /></div>
        <div className="checks"><label><input type="checkbox" name="agree" required /> <span>{signs ? `I have read this ${title} and I agree to it. My typed name counts as my signature.` : `I have read this ${title} and I accept it.`}</span></label></div>
        <button className="btn">{signs ? "Accept and sign" : "Accept"}</button>
      </form>
      <details><summary>Ask for a change</summary>
        <form action={answerPaper}>{hidden("changes")}<div className="fld"><label htmlFor="note">What should be different?</label><textarea id="note" name="note" required maxLength={1000} /></div><button className="btn-sm btn-white">Send</button></form>
      </details>
      <details><summary>No, thank you</summary>
        <form action={answerPaper}>{hidden("declined")}<div className="fld"><label htmlFor="why">Why? (optional)</label><textarea id="why" name="note" maxLength={1000} /></div><button className="btn-sm btn-white">Say no</button></form>
      </details>
    </div>
  );
}

export default async function PublicPaper({ params, searchParams }) {
  const { token } = await params;
  const { thanks, missing } = await searchParams;
  const p = await paperByToken(token);
  if (!p) return <Shell><h1>This link does not work</h1><p>Check that you copied all of it, or ask Yenoh for a new one.</p></Shell>;
  if (p.status === "cancelled") {
    const next = await get("SELECT token FROM papers WHERE replaces_id = ? AND token IS NOT NULL AND status NOT IN ('issuing','cancelled') ORDER BY id DESC LIMIT 1", p.id);
    return <Shell><h1>This is not valid anymore</h1>{next ? <><p style={{ marginBottom: 18 }}>There is a newer version.</p><a className="btn" href={`/p/${next.token}`}>Open the new one</a></> : <p>Yenoh cancelled it. Please ask us if you have a question.</p>}</Shell>;
  }
  const t = today(), pages = await get("SELECT COUNT(*) AS n FROM paper_pages WHERE paper_id = ?", p.id);
  const open = canAnswer(p, t);
  return (
    <Shell>
      <PaperOpened token={token} />
      <h1>{paperTitle(p.kind, p.data)}</h1>
      <p className="muted">For {p.name} · {p.number}{p.is_test ? " · TEST" : ""}</p>
      <div style={{ marginTop: 16 }}>
        {p.status === "accepted" && <div className="msg ok">{thanks ? "Thank you! " : ""}{p.answer_by ? "Accepted." : `Accepted by ${p.answer_name}, ${when(p.answered_at)}. Your signed copy is in the PDF.`}</div>}
        {p.status === "changes" && <div className="msg">{thanks ? "Thank you. " : ""}We got your request for a change and will send you a new version. You can still accept this one.</div>}
        {p.status === "declined" && <div className="msg">Thank you for telling us.</div>}
        {isClosed(p, t) && ["sent", "changes"].includes(p.status) && <div className="msg">The time to accept this is over. Please ask Yenoh for a new one.</div>}
        {open && p.valid_until && <p>You can accept it until {longDate(p.valid_until)}.</p>}
      </div>
      <div className="acts">
        <a className="btn-sm" href={`/p/${token}/pdf`}>Download PDF</a>
        {open && <a className="btn-sm btn-white" href="#answer">Go to the answer</a>}
      </div>
      <Pages n={Number(pages.n)} src={(n) => `/p/${token}/page-image/${n}?v=${p.has_signed ? 2 : 1}`} />
      {p.kind === "invoice" && <div style={{ marginTop: 20 }}><Pay p={p} /></div>}
      {open && <Answer p={p} token={token} missing={missing} />}
    </Shell>
  );
}
