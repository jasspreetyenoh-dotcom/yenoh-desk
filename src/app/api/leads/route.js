import { NextResponse } from "next/server";
import { addWebsiteLead, isWebsiteRequest } from "@/lib/leads";

// The yenoh.in contact form sends each enquiry here so it shows up on the Leads page.
// Only the website may call it: both projects hold the same LEADS_SECRET.
export async function POST(request) {
  if (!isWebsiteRequest(request)) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  const text = await request.text();
  if (text.length > 20000) return NextResponse.json({ error: "Too long" }, { status: 413 });
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "Not valid" }, { status: 400 });
  }
  const saved = await addWebsiteLead(body?.inquiry);
  if (!saved.ok) return NextResponse.json({ error: "Name, email and id are needed" }, { status: 400 });
  return NextResponse.json({ ok: true, id: saved.id });
}
