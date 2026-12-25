import { get } from "@/lib/db";
import { paperByToken } from "@/lib/papers/service";

export async function GET(_request, { params }) {
  const { token, n } = await params;
  const p = await paperByToken(token);
  const row = p && p.status !== "cancelled" ? await get("SELECT image FROM paper_pages WHERE paper_id = ? AND page = ?", p.id, Number(n) || 0) : null;
  if (!row) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(row.image), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=600", "X-Robots-Tag": "noindex", "X-Content-Type-Options": "nosniff" } });
}
