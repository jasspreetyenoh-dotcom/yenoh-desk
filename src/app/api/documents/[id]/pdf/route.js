import { get } from "@/lib/db";
import { currentUser, canDocuments } from "@/lib/auth";
import { audit } from "@/lib/documents/service";

// Downloads the PDF stored when the document was issued. It never changes afterwards,
// even if the template is edited later. Revoked documents stay downloadable for the records.
export async function GET(_request, { params }) {
  const user = await currentUser();
  if (!canDocuments(user)) return new Response("Not found", { status: 404 });
  const { id } = await params;
  const doc = await get("SELECT id, status, pdf, pdf_name FROM documents WHERE id = ?", Number(id) || 0);
  if (!doc || !doc.pdf || !["issued", "revoked"].includes(doc.status)) return new Response("Not found", { status: 404 });
  await audit("document", doc.id, "downloaded PDF", user.id);
  const name = doc.status === "revoked" ? doc.pdf_name.replace(/\.pdf$/, "_REVOKED.pdf") : doc.pdf_name;
  return new Response(Buffer.from(doc.pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
