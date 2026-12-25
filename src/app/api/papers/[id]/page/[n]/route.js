import { get } from "@/lib/db";
import { currentUser, canPaper } from "@/lib/auth";

export async function GET(_request, { params }) {
  const { id, n } = await params;
  const user = await currentUser();
  const row = user && (await get("SELECT p.kind, g.image FROM paper_pages g JOIN papers p ON p.id = g.paper_id WHERE g.paper_id = ? AND g.page = ?", Number(id) || 0, Number(n) || 0));
  if (!row || !canPaper(user, row.kind)) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(row.image), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=600", "X-Content-Type-Options": "nosniff" } });
}
