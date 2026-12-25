import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireDocuments } from "@/lib/auth";
import { DOC_TYPES, FIELDS, fieldsFor } from "@/lib/documents/types";
import { fmtLongDate } from "@/lib/documents/render";
import {
  getDocument, parseFields, auditFor, activeTemplatesFor, wordingFor, renderDocument, verifyUrlFor,
} from "@/lib/documents/service";
import {
  updateDocument, deleteDocumentDraft, issueDocumentAction, revokeDocument, duplicateDocument,
} from "@/app/document-actions";
import { PageHead, Hidden } from "@/components/ui";
import { emailDocument } from "@/app/email-actions";
import { SEND_ERRORS } from "@/lib/emails";
import ConfirmButton from "@/components/ConfirmButton";
import { DocTabs, DocFields, StatusChip, Problems, AuditList, RenderError, when } from "@/components/documents";
import { renderErrorText } from "@/lib/documents/browser";

export const metadata = { title: "Document · Yenoh Desk" };
export const maxDuration = 60; // making the preview and the PDF can take a few seconds

async function Preview({ doc }) {
  let out;
  try {
    out = await renderDocument(doc, { mode: "preview", png: true });
  } catch (e) {
    console.error("Preview failed", e);
    return <RenderError error={renderErrorText(e)} />;
  }
  const ok = out.report.problems.length === 0;
  return (
    <>
      <img className="doc-preview" src={`data:image/jpeg;base64,${out.png.toString("base64")}`} alt="Preview of the document" />
      <div className="acts" style={{ margin: "10px 0 14px" }}>
        <a className="linkbtn" href={`/api/documents/${doc.id}/preview`} target="_blank" rel="noopener">Open preview as PDF</a>
        <span className="muted">The QR code and the number are added when you issue.</span>
      </div>
      <Problems report={out.report} />
      <div className="card issue-box" id="issue">
        <h2>Step 4: Issue</h2>
        <p className="muted" style={{ marginBottom: 10 }}>
          Issuing gives it a number and a verification QR code, and saves the final PDF. After that the details cannot be changed; to correct it, revoke it and issue a new one.
        </p>
        <form action={issueDocumentAction}>
          <Hidden id={doc.id} />
          <div className="checks" style={{ gridTemplateColumns: "1fr" }}>
            <label><input type="checkbox" name="confirm" required disabled={!ok} /> I have checked the preview and the details are correct.</label>
          </div>
          <button className="btn" disabled={!ok}>Issue document</button>
        </form>
      </div>
    </>
  );
}

export default async function DocumentPage({ params, searchParams }) {
  const user = await requireDocuments();
  const { id } = await params;
  const { error, saved, issued, revoked, emailed, problem } = await searchParams;
  const doc = await getDocument(Number(id) || 0);
  if (!doc) notFound();
  const fields = parseFields(doc.fields);
  const type = DOC_TYPES[doc.doc_type];
  const history = await auditFor("document", doc.id);
  const errText = error === "template" ? "There is no active template for this document type." : error === "locked" ? "Issued documents cannot be changed." : error;

  const head = (
    <>
      <PageHead title={doc.recipient_name} sub={`${type.title} · template ${doc.template_name} (version ${doc.template_version})`}>
        <StatusChip status={doc.status} demo={doc.is_demo} />
      </PageHead>
      <DocTabs on="" owner={user.role === "owner"} />
      {errText && <div className="msg err" style={{ whiteSpace: "pre-line" }}>{errText}</div>}
      {saved && <div className="msg ok">Draft saved. Check the preview.</div>}
      {issued && <div className="msg ok">Issued as {doc.doc_number}. The PDF is ready to download.</div>}
      {revoked && <div className="msg ok">Revoked. The verification page now shows it as revoked.</div>}
    </>
  );

  if (doc.status === "draft") {
    const templates = await activeTemplatesFor(doc.doc_type);
    const defaultWording = await wordingFor(doc.doc_type);
    return (
      <>
        {head}
        <div className="doc-steps"><span>1 Choose</span><span>2 Details</span><b>3 Preview</b><span>4 Issue &amp; download</span></div>
        <div className="doc-cols">
          <div className="card">
            <h2>Details</h2>
            <form action={updateDocument}>
              <Hidden id={doc.id} />
              <div className="fld">
                <label htmlFor="template_id">Template</label>
                <select id="template_id" name="template_id" defaultValue={doc.template_id}>
                  {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </div>
              <DocFields type={doc.doc_type} values={fields} wording={fields.__wording} defaultWording={defaultWording} />
              <div className="checks" style={{ gridTemplateColumns: "1fr" }}>
                <label><input type="checkbox" name="is_demo" defaultChecked={!!doc.is_demo} /> This is a demo or test</label>
              </div>
              <button className="btn-sm">Save &amp; update preview</button>
            </form>
            <form action={deleteDocumentDraft} style={{ marginTop: 18 }}>
              <Hidden id={doc.id} />
              <ConfirmButton className="btn-sm btn-danger" message="Delete this draft? This cannot be undone.">Delete draft</ConfirmButton>
            </form>
          </div>
          <div id="preview">
            <Suspense fallback={<div className="card"><p className="muted">Making the preview…</p></div>}>
              <Preview doc={doc} />
            </Suspense>
          </div>
        </div>
        <div className="card" style={{ marginTop: 20 }}>
          <h2>History</h2>
          <AuditList rows={history} />
        </div>
      </>
    );
  }

  const verifyUrl = doc.verify_token ? verifyUrlFor(doc.verify_token) : "";
  return (
    <>
      {head}
      <div className="cols2">
        <div className="stack">
          <div className="card">
            <h2>{doc.doc_number || "Being issued…"}</h2>
            <table className="kv">
              <tbody>
                {fieldsFor(doc.doc_type).map((k) =>
                  fields[k] ? (
                    <tr key={k}>
                      <th>{FIELDS[k].label}</th>
                      <td style={{ whiteSpace: "pre-line" }}>{FIELDS[k].kind === "date" ? fmtLongDate(fields[k]) : fields[k]}</td>
                    </tr>
                  ) : null
                )}
                <tr><th>Created</th><td>{doc.created_by_name}, {when(doc.created_at)}</td></tr>
                {doc.issued_at && <tr><th>Issued</th><td>{doc.issued_by_name}, {when(doc.issued_at)}</td></tr>}
                {doc.revoked_at && <tr><th>Revoked</th><td>{doc.revoked_by_name}, {when(doc.revoked_at)}<br />Reason: {doc.revoke_reason}</td></tr>}
                {doc.pdf_sha256 && <tr><th>PDF fingerprint</th><td className="muted" style={{ overflowWrap: "anywhere" }}>SHA-256 {doc.pdf_sha256}</td></tr>}
              </tbody>
            </table>
          </div>
          {doc.status === "issued" && (
            <div className="card" id="revoke">
              <h2>Revoke</h2>
              <p className="muted" style={{ marginBottom: 10 }}>The document stays in the history, and its verification page will say it is no longer valid. This cannot be undone.</p>
              <form action={revokeDocument}>
                <Hidden id={doc.id} />
                <div className="fld">
                  <label htmlFor="reason">Reason (kept private, not shown on the verification page)</label>
                  <input id="reason" name="reason" type="text" required maxLength={300} />
                </div>
                <ConfirmButton className="btn-sm btn-danger" message="Revoke this document? Its verification page will show it as no longer valid.">Revoke document</ConfirmButton>
              </form>
            </div>
          )}
        </div>
        <div className="stack">
          <div className="card">
            <h2>Download</h2>
            {doc.pdf_size ? (
              <>
                <a className="btn" href={`/api/documents/${doc.id}/pdf`}>Download PDF</a>
                <p className="muted" style={{ marginTop: 10 }}>{doc.pdf_name} · {Math.round(doc.pdf_size / 1024)} KB · the stored PDF, unchanged since it was issued.</p>
              </>
            ) : (
              <p className="muted">The PDF is still being made. Reload in a moment.</p>
            )}
            {verifyUrl && (
              <p style={{ marginTop: 14, overflowWrap: "anywhere" }}>
                Verification page: <a href={verifyUrl} target="_blank" rel="noopener" style={{ textDecoration: "underline" }}>{verifyUrl}</a>
              </p>
            )}
            <form action={duplicateDocument} style={{ marginTop: 14 }}>
              <Hidden id={doc.id} />
              <button className="btn-sm btn-white">Copy into a new draft</button>
            </form>
          </div>
          {doc.status === "issued" && doc.pdf_size && !doc.is_demo ? (
            <div className="card" id="email">
              <h2>Email it to them</h2>
              {emailed && <div className="msg ok">Sent.</div>}
              {SEND_ERRORS[problem] && <div className="msg err">{SEND_ERRORS[problem]}</div>}
              <form action={emailDocument}>
                <Hidden id={doc.id} />
                <input type="hidden" name="ref" value={crypto.randomUUID()} />
                <div className="fld">
                  <label htmlFor="to">Their email (check it well)</label>
                  <input id="to" name="to" type="email" required maxLength={254} autoComplete="off" />
                </div>
                <ConfirmButton className="btn-sm" message={`Send the PDF for ${doc.recipient_name} to this address? It cannot be taken back.`}>Send the PDF</ConfirmButton>
              </form>
              <p className="muted" style={{ marginTop: 10 }}>Goes with the PDF and the verification link. Replies come to the Inbox.</p>
            </div>
          ) : null}
          <div className="card">
            <h2>History</h2>
            <AuditList rows={history} />
          </div>
          <Link href="/documents" className="linkbtn">Back to all documents</Link>
        </div>
      </div>
    </>
  );
}
