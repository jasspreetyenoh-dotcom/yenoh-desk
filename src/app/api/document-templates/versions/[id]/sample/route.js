import { get } from "@/lib/db";
import { currentUser } from "@/lib/auth";
import { getVersion, renderVersionSample } from "@/lib/documents/service";
import { renderErrorText } from "@/lib/documents/browser";

export const maxDuration = 60;

// A template version filled with sample details, as a PDF. Owner only.
export async function GET(request, { params }) {
  const user = await currentUser();
  if (user?.role !== "owner") return new Response("Not found", { status: 404 });
  const { id } = await params;
  const v = await getVersion(Number(id) || 0);
  if (!v) return new Response("Not found", { status: 404 });
  const t = await get("SELECT doc_type FROM doc_templates WHERE id = ?", v.template_id);
  const long = new URL(request.url).searchParams.get("long") === "1";
  let out;
  try {
    out = await renderVersionSample(v, t.doc_type, { long });
  } catch (e) {
    console.error("PDF preview failed", e);
    const r = renderErrorText(e);
    return new Response(`${r.why}\n\nTechnical detail: ${r.detail}`, { status: 500, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  return new Response(out.pdf, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="TEMPLATE_CHECK_v${v.version}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
