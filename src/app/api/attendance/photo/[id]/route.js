import { NextResponse } from "next/server";
import { get } from "@/lib/db";
import { currentUser } from "@/lib/auth";
import { can } from "@/lib/roles";

// Serves one attendance selfie. Only the person in the photo, and people who check attendance, can see it.
export async function GET(_request, { params }) {
  const user = await currentUser();
  if (!user) return new NextResponse("Please log in", { status: 401 });

  const { id } = await params;
  const photo = await get("SELECT user_id, image FROM attendance_photos WHERE id = ?", Number(id) || 0);
  if (!photo || (photo.user_id !== user.id && !can(user, "team"))) {
    // Same answer for "missing" and "not yours", so nobody can probe which photos exist.
    return new NextResponse("Not found", { status: 404 });
  }
  return new Response(Buffer.from(photo.image), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" },
  });
}
