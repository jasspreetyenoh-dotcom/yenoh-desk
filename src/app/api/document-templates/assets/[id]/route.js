import { get } from "@/lib/db";
import { currentUser } from "@/lib/auth";

// Shows one uploaded template file (logo, signature, artwork) to the owner. Never public.
export async function GET(_request, { params }) {
  const user = await currentUser();
  if (user?.role !== "owner") return new Response("Not found", { status: 404 });
  const { id } = await params;
  const a = await get("SELECT name, mime, data FROM doc_assets WHERE id = ?", Number(id) || 0);
  if (!a || !a.mime.startsWith("image/")) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(a.data), {
    headers: {
      "Content-Type": a.mime,
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
      // An SVG opened directly must not be able to run anything.
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox",
    },
  });
}
