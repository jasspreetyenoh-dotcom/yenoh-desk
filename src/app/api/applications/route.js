import { NextResponse } from "next/server";
import { isWebsiteRequest } from "@/lib/leads";
import { autoEmail } from "@/lib/emails";

// The website calls this after it has saved a "Join as Creative" application, so the person gets a thank-you email.
// Nothing about the application is kept in Desk. The application itself arrives by email, as before.
export async function POST(request) {
  if (!isWebsiteRequest(request)) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  const body = await request.json().catch(() => null);
  const id = String(body?.id ?? "").slice(0, 80);
  if (!id || !body?.email) return NextResponse.json({ error: "Id and email are needed" }, { status: 400 });
  const r = await autoEmail("creative-thanks", { to: body.email, ref: `application:${id}` });
  return NextResponse.json({ ok: true, sent: r.ok });
}
