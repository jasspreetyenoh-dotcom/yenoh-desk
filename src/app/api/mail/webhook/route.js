import { NextResponse } from "next/server";
import { receive, webhookIsValid } from "@/lib/mail";
import { markReturned } from "@/lib/emails";
import { notify, peopleWho } from "@/lib/notify";

// Resend calls this when a mail arrives (event "email.received"), and when one we sent came back
// ("email.bounced") or was marked as spam ("email.complained").
// Anything but a 200 makes Resend try again later, so a short problem never loses a mail.
export async function POST(request) {
  const raw = await request.text();
  if (raw.length > 1e6 || !webhookIsValid(raw, request.headers)) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  const event = JSON.parse(raw);
  if (["email.bounced", "email.complained"].includes(event.type) && event.data?.email_id) {
    // "Temporary" means Resend is still trying, for example because a mailbox is full.
    const m = event.data.bounce?.type === "Temporary" ? null : await markReturned(String(event.data.email_id), event.type);
    if (m) {
      const spam = event.type === "email.complained";
      await notify(m.user_id ? m.user_id : await peopleWho("inbox"), {
        kind: "mail-returned",
        title: spam ? `${m.to_email} marked our email as spam` : `Email to ${m.to_email} came back`,
        body: spam ? "Do not email them again." : "The address may be wrong. Please check it.",
        link: m.link ?? "/notifications",
        email: false,
      });
    }
    return NextResponse.json({ ok: true });
  }
  if (event.type !== "email.received" || !event.data?.email_id) return NextResponse.json({ ok: true, ignored: true });
  try {
    const r = await receive(String(event.data.email_id));
    return NextResponse.json({ ok: true, ...(r.ignored ? { ignored: true } : {}) });
  } catch (e) {
    console.error("Mail not saved:", e.message);
    return NextResponse.json({ error: "Try again later" }, { status: 500 });
  }
}
