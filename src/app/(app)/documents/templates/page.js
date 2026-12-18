import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { DOC_TYPES, TYPE_KEYS } from "@/lib/documents/types";
import { templateList } from "@/lib/documents/service";
import { ASSET_EXTENSIONS } from "@/lib/documents/sanitize";
import { createTemplate } from "@/app/document-actions";
import { PageHead } from "@/components/ui";
import { DocTabs } from "@/components/documents";

export const metadata = { title: "Templates · Yenoh Desk" };

export default async function TemplatesPage({ searchParams }) {
  await requireOwner();
  const { error } = await searchParams;
  const list = await templateList();

  return (
    <>
      <PageHead title="Document" mark="templates" sub="Upload each approved design separately. Only you (the owner) can see or change templates, the logo and the signature." />
      <DocTabs on="/documents/templates" owner />
      {error && <div className="msg err">Enter a name and choose a document type.</div>}

      <div className="cols2">
        <div className="card">
          <h2>Templates</h2>
          {list.length === 0 && <p className="empty">No templates yet.</p>}
          {list.map((t) => (
            <div className="row" key={t.id}>
              <div>
                <Link href={`/documents/templates/${t.id}`} className="t" style={{ textDecoration: "underline" }}>{t.name}</Link>
                <div className="muted">{DOC_TYPES[t.doc_type]?.title} · {t.used} document{t.used === 1 ? "" : "s"}</div>
              </div>
              <div className="chips">
                {t.archived ? <span className="chip grey">Archived</span> : t.active_version ? <span className="chip green">Active · v{t.active_version}</span> : <span className="chip soft">Not active yet</span>}
                {t.latest > (t.active_version || 0) && !t.archived && <span className="chip yellow">Draft v{t.latest}</span>}
              </div>
            </div>
          ))}
        </div>

        <div className="card">
          <h2>Add a template</h2>
          <form action={createTemplate}>
            <div className="fld">
              <label htmlFor="name">Name</label>
              <input id="name" name="name" type="text" required maxLength={100} placeholder="e.g. Internship certificate 2026" />
            </div>
            <div className="fld">
              <label htmlFor="doc_type">Document type</label>
              <select id="doc_type" name="doc_type" required defaultValue="">
                <option value="" disabled>Choose…</option>
                {TYPE_KEYS.map((k) => <option key={k} value={k}>{DOC_TYPES[k].title}</option>)}
              </select>
            </div>
            <div className="fld">
              <label htmlFor="files">Files (optional now, you can add them next)</label>
              <input id="files" name="files" type="file" multiple accept={[".html", ".htm", ...ASSET_EXTENSIONS.map((e) => "." + e)].join(",")} />
              <p className="muted">The .html file and everything it uses: logo, signature, artwork, fonts, CSS. Up to 2 MB each.</p>
            </div>
            <button className="btn-sm">Add template</button>
          </form>
        </div>
      </div>
    </>
  );
}
