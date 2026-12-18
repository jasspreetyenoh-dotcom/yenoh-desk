import { requireOwner } from "@/lib/auth";
import { all } from "@/lib/db";
import { DOC_TYPES, TYPE_KEYS, FIELDS, SYSTEM_TOKENS } from "@/lib/documents/types";
import { saveWording } from "@/app/document-actions";
import { PageHead } from "@/components/ui";
import { DocTabs } from "@/components/documents";

export const metadata = { title: "Default wording · Yenoh Desk" };

export default async function WordingPage({ searchParams }) {
  await requireOwner();
  const { saved } = await searchParams;
  const custom = Object.fromEntries((await all("SELECT doc_type, wording FROM doc_type_wording")).map((r) => [r.doc_type, r.wording]));
  const tokens = [...Object.keys(FIELDS), "document_title"].map((k) => `{{${k}}}`).join("  ");

  return (
    <>
      <PageHead title="Default" mark="wording" sub="The starting text for each document type. Staff can still change it on each document." />
      <DocTabs on="/documents/wording" owner />
      <div className="note" style={{ marginBottom: 18 }}>
        Details you can use: <code>{tokens}</code>. Put optional parts inside <code>[[ ]]</code>: they are left out when a detail inside is empty,
        for example <code>[[ in the {"{{department}}"} team]]</code>. Templates show this text where they have <code>{"{{body}}"}</code>.
        <span className="muted"> ({Object.keys(SYSTEM_TOKENS).length} more values such as the number and QR code are filled in by the system.)</span>
      </div>
      <div className="stack" style={{ maxWidth: 860 }}>
        {TYPE_KEYS.map((k) => (
          <div className="card" key={k} id={k}>
            <form action={saveWording}>
              <input type="hidden" name="doc_type" value={k} />
              <div className="fld">
                <label htmlFor={`w-${k}`}>{DOC_TYPES[k].title} {custom[k] ? <span className="chip soft">Changed</span> : <span className="muted">default</span>}</label>
                <textarea id={`w-${k}`} name="wording" maxLength={3000} style={{ minHeight: 100 }} defaultValue={custom[k] ?? DOC_TYPES[k].wording} />
              </div>
              <div className="acts">
                <button className="btn-sm">Save</button>
                {custom[k] && <button className="btn-sm btn-white" name="reset" value="1">Back to the original</button>}
                {saved === k && <span className="chip green">Saved</span>}
              </div>
            </form>
          </div>
        ))}
      </div>
    </>
  );
}
