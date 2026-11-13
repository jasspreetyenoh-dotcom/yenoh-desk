import { NextResponse } from "next/server";
import { get } from "@/lib/db";
import { currentUser, isManager } from "@/lib/auth";

// Serves a person's reference photo. Only that person, the owner and the leads can see it.
export async function GET(_request, { params }) {
  const user = await currentUser();
  if (!user) return new NextResponse("Please log in", { status: 401 });

  const { userId } = await params;
  const id = Number(userId) || 0;
  const ref = await get("SELECT image FROM reference_photos WHERE user_id = ?", id);
  if (!ref || (id !== user.id && !isManager(user))) return new NextResponse("Not found", { status: 404 });
  return new Response(Buffer.from(ref.image), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, no-cache", "X-Content-Type-Options": "nosniff" },
  });
}
