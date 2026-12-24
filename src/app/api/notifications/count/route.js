import { NextResponse } from "next/server";
import { currentUser, isManager } from "@/lib/auth";
import { unreadCount } from "@/lib/notify";
import { unreadMail } from "@/lib/mail";

// Used by the sidebar to show how many unread notifications the logged-in person has,
// and how many unread conversations are in the Inbox (owner and leads only).
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ count: 0 }, { status: 401 });
  const [count, mail] = await Promise.all([unreadCount(user.id), isManager(user) ? unreadMail() : 0]);
  return NextResponse.json({ count, mail }, { headers: { "Cache-Control": "no-store" } });
}
