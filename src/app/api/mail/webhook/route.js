import { NextResponse } from "next/server";
import { receive, webhookIsValid } from "@/lib/mail";

// Resend calls this when a mail arrives (event "email.received").
// Anything but a 200 makes Resend try again later, so a short problem never loses a mail.
export async function POST(request) {
  const raw = await request.text();
  if (raw.length > 1e6 || !webhookIsValid(raw, request.headers)) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  const event = JSON.parse(raw);
  if (event.type !== "email.received" || !event.data?.email_id) return NextResponse.json({ ok: true, ignored: true });
  try {
    const r = await receive(String(event.data.email_id));
    return NextResponse.json({ ok: true, ...(r.ignored ? { ignored: true } : {}) });
  } catch (e) {
    console.error("Mail not saved:", e.message);
    return NextResponse.json({ error: "Try again later" }, { status: 500 });
  }
}
