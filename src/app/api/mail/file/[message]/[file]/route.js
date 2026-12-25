import { NextResponse } from "next/server";
import { get } from "@/lib/db";
import { currentUser } from "@/lib/auth";
import { can } from "@/lib/roles";
import { resend } from "@/lib/mail";

// Opens a file that came with a mail. Resend keeps the file and gives a link that works for a short time.
export async function GET(request, { params }) {
  const user = await currentUser();
  if (!can(user, "inbox")) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  const { message, file } = await params;
  const m = await get("SELECT resend_id, files FROM mail_messages WHERE id = ? AND direction = 'in'", Number(message) || 0);
  if (!m || !JSON.parse(m.files).some((f) => f.id === file)) return new NextResponse("File not found", { status: 404 });
  const r = await resend(`/emails/receiving/${encodeURIComponent(m.resend_id)}/attachments/${encodeURIComponent(file)}`);
  const url = r.data?.download_url;
  if (!r.ok || !/^https?:\/\//.test(url ?? "")) {
    return new NextResponse("Resend no longer has this file. It only keeps files for a limited time.", { status: 404 });
  }
  return new NextResponse(null, { status: 302, headers: { Location: url, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
