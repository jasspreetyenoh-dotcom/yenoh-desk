import { get } from "@/lib/db";
import { currentUser, canDocuments } from "@/lib/auth";
import { renderDocument } from "@/lib/documents/service";
import { renderErrorText } from "@/lib/documents/browser";

export const maxDuration = 60;

// A draft as a PDF, marked "PREVIEW – NOT ISSUED", with no number and no working QR code.
export async function GET(_request, { params }) {
  const user = await currentUser();
  if (!canDocuments(user)) return new Response("Not found", { status: 404 });
  const { id } = await params;
  const doc = await get("SELECT * FROM documents WHERE id = ?", Number(id) || 0);
  if (!doc || doc.status !== "draft") return new Response("Not found", { status: 404 });
  let out;
  try {
    out = await renderDocument(doc, { mode: "preview", pdf: true });
  } catch (e) {
    console.error("PDF preview failed", e);
    const r = renderErrorText(e);
    return new Response(`${r.why}\n\nTechnical detail: ${r.detail}`, { status: 500, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  return new Response(out.pdf, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="PREVIEW_${doc.id}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
