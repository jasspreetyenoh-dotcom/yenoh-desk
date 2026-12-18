import Link from "next/link";
import { requireDocuments } from "@/lib/auth";
import { DOC_TYPES, TYPE_KEYS } from "@/lib/documents/types";
import { searchDocuments } from "@/lib/documents/service";
import { PageHead } from "@/components/ui";
import { DocTabs, StatusChip, when } from "@/components/documents";

export const metadata = { title: "Documents · Yenoh Desk" };

export default async function DocumentsPage({ searchParams }) {
  const user = await requireDocuments();
  const { q = "", type = "", status = "", deleted } = await searchParams;
  const rows = await searchDocuments({ q, type, status });

  return (
    <>
      <PageHead title="Certificates &" mark="letters" sub="Choose a template, enter the details, preview, issue, then download the PDF.">
        <Link href="/documents/new" className="btn">New document</Link>
      </PageHead>
      <DocTabs on="/documents" owner={user.role === "owner"} />
      {deleted && <div className="msg ok">Draft deleted.</div>}

      <form className="bar" action="/documents">
        <input type="text" name="q" defaultValue={q} placeholder="Search name, number or type" style={{ minWidth: 260 }} aria-label="Search" />
        <select name="type" defaultValue={type} aria-label="Document type">
          <option value="">All types</option>
          {TYPE_KEYS.map((k) => <option key={k} value={k}>{DOC_TYPES[k].title}</option>)}
        </select>
        <select name="status" defaultValue={status} aria-label="Status">
          <option value="">Any status</option>
          <option value="draft">Draft</option>
          <option value="issued">Issued</option>
          <option value="revoked">Revoked</option>
        </select>
        <button className="btn-sm btn-white">Search</button>
        {(q || type || status) && <Link href="/documents" className="linkbtn">Clear</Link>}
      </form>

      <div className="card">
        {rows.length === 0 ? (
          <p className="empty">{q || type || status ? "Nothing matches that search." : "No documents yet. Start with New document."}</p>
        ) : (
          <div className="scroll">
            <table>
              <thead>
                <tr><th>Recipient</th><th>Document</th><th>Number</th><th>Status</th><th>Date</th><th></th></tr>
              </thead>
              <tbody>
                {rows.map((d) => (
                  <tr key={d.id}>
                    <td><Link href={`/documents/${d.id}`} style={{ fontWeight: 600, textDecoration: "underline" }}>{d.recipient_name}</Link></td>
                    <td>{DOC_TYPES[d.doc_type]?.title}<div className="muted">{d.template_name}</div></td>
                    <td>{d.doc_number || <span className="muted">—</span>}</td>
                    <td><StatusChip status={d.status} demo={d.is_demo} /></td>
                    <td className="muted">{when(d.revoked_at || d.issued_at || d.created_at)}</td>
                    <td>
                      {d.status !== "draft" && d.pdf_name ? (
                        <a className="btn-sm btn-white" href={`/api/documents/${d.id}/pdf`}>Download PDF</a>
                      ) : (
                        <Link className="btn-sm btn-white" href={`/documents/${d.id}`}>Open</Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
