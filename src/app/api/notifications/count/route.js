import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { can } from "@/lib/roles";
import { all, get } from "@/lib/db";
import { unreadCount } from "@/lib/notify";
import { unreadMail } from "@/lib/mail";
import { popBody } from "@/lib/notices";

const POP = 3; // up to this many get their own pop-up; more become one pop-up for all

// Used by the sidebar to show how many unread notifications the logged-in person has,
// and how many unread conversations are in the Inbox (only for people who use it).
// With ?after=<id> it also returns the unread notifications that arrived after that one, for the pop-up.
export async function GET(req) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ count: 0 }, { status: 401 });
  const asked = new URL(req.url).searchParams.get("after") ?? "";
  const after = /^\d{1,15}$/.test(asked) ? Number(asked) : null;
  const [count, mail, news] = await Promise.all([
    unreadCount(user.id),
    can(user, "inbox") ? unreadMail() : 0,
    after === null
      ? get("SELECT COALESCE(MAX(id), 0) AS last FROM notifications WHERE user_id = ?", user.id)
      : all("SELECT id, kind, title, substr(body, 1, 200) AS body FROM notifications WHERE user_id = ? AND read = 0 AND id > ? ORDER BY id DESC LIMIT 100", user.id, after),
  ]);
  const body = after === null
    ? { count, mail, last: news.last, fresh: [], total: 0 }
    : { count, mail, last: news[0]?.id ?? after, fresh: news.slice(0, POP).map((n) => ({ ...n, body: popBody(n) })), total: news.length };
  return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
}
