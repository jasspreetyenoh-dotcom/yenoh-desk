import Link from "next/link";
import { requireDocuments } from "@/lib/auth";
import { today } from "@/lib/time";
import { DOC_TYPES, TYPE_KEYS, isDocType } from "@/lib/documents/types";
import { activeTemplatesFor, wordingFor } from "@/lib/documents/service";
import { all, get } from "@/lib/db";
import { createDocument } from "@/app/document-actions";
import { PageHead } from "@/components/ui";
import { DocTabs, DocFields } from "@/components/documents";

export const metadata = { title: "New document · Yenoh Desk" };

export default async function NewDocumentPage({ searchParams }) {
  const user = await requireDocuments();
  const owner = user.role === "owner";
  const { type, error, person } = await searchParams;

  if (!isDocType(type)) {
    const ready = new Set((await all("SELECT DISTINCT doc_type FROM doc_templates WHERE archived = 0 AND active_version_id IS NOT NULL")).map((r) => r.doc_type));
    return (
      <>
        <PageHead title="New" mark="document" sub="Step 1 of 4: choose the kind of document." />
        <DocTabs on="/documents/new" owner={owner} />
        <div className="doc-steps"><b>1 Choose</b><span>2 Details</span><span>3 Preview</span><span>4 Issue &amp; download</span></div>
        <div className="type-grid">
          {TYPE_KEYS.map((k) =>
            ready.has(k) ? (
              <Link key={k} href={`/documents/new?type=${k}`} className="type-card">
                <b>{DOC_TYPES[k].title}</b>
                <span className="muted">Ready</span>
              </Link>
            ) : (
              <div key={k} className="type-card off" aria-disabled="true">
                <b>{DOC_TYPES[k].title}</b>
                <span className="muted">{owner ? <Link href="/documents/templates" style={{ textDecoration: "underline" }}>Add a template first</Link> : "No template yet"}</span>
              </div>
            )
          )}
        </div>
      </>
    );
  }

  const templates = await activeTemplatesFor(type);
  const defaultWording = await wordingFor(type);
  // From someone's team page (owner): their name and job, and the first day from their offer letter or pay.
  const who = owner && Number(person)
    ? await get(
      `SELECT u.name, u.job_title, (SELECT start_on FROM pay_people WHERE user_id = u.id) AS paid_from, (SELECT end_on FROM pay_people WHERE user_id = u.id) AS last_day,
         (SELECT json_extract(data, '$.joining_date') FROM papers WHERE user_id = u.id AND kind = 'offer' ORDER BY id DESC LIMIT 1) AS joined
       FROM users u WHERE u.id = ?`, Number(person))
    : null;
  const known = who ? { recipient_name: who.name, role: who.job_title, start_date: who.joined || who.paid_from || "", end_date: who.last_day || "" } : {};
  return (
    <>
      <PageHead title={DOC_TYPES[type].title} sub="Step 2 of 4: enter the details. Only the details this document needs are shown." />
      <DocTabs on="/documents/new" owner={owner} />
      <div className="doc-steps"><span>1 Choose</span><b>2 Details</b><span>3 Preview</span><span>4 Issue &amp; download</span></div>
      {error && <div className="msg err" style={{ whiteSpace: "pre-line" }}>{error === "template" ? "Choose a template." : error}</div>}
      {templates.length === 0 ? (
        <div className="msg err">There is no active template for this document yet.</div>
      ) : (
        <div className="card" style={{ maxWidth: 860 }}>
          <form action={createDocument}>
            <input type="hidden" name="doc_type" value={type} />
            <div className="fld">
              <label htmlFor="template_id">Template</label>
              <select id="template_id" name="template_id" defaultValue={templates[0].id}>
                {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </div>
            <DocFields type={type} values={{ issue_date: today(), ...known }} defaultWording={defaultWording} />
            <div className="checks" style={{ gridTemplateColumns: "1fr" }}>
              <label><input type="checkbox" name="is_demo" /> This is a demo or test (marked DEMO on the PDF and the verification page)</label>
            </div>
            <div className="acts">
              <button className="btn">Save draft &amp; preview</button>
              <Link href="/documents/new" className="linkbtn">Choose another type</Link>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
