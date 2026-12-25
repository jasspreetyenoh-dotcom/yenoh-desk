import Link from "next/link";
import { all } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { addDays, fmtDate, today } from "@/lib/time";
import { NOTICE_GROUPS, allKinds, kindsIn, noticeLook } from "@/lib/notices";
import { openNotification, markAllRead, toggleNotification } from "@/app/actions";
import { PageHead, Hidden } from "@/components/ui";
import NoticeIcon from "@/components/NoticeIcon";

export const metadata = { title: "Notifications · Yenoh Desk" };

const STEP = 40; // how many to show at a time
const CLOCK = { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" };

// "Just now", "12 min ago", then the clock time. The day is already in the heading above.
function when(ms) {
  const min = Math.floor((Date.now() - ms) / 60000);
  if (min < 1) return "Just now";
  if (min < 60) return `${min} min ago`;
  return new Date(ms).toLocaleTimeString("en-IN", CLOCK);
}

function dayName(day, t) {
  if (day === t) return "Today";
  if (day === addDays(t, -1)) return "Yesterday";
  return fmtDate(day, { weekday: "long", day: "numeric", month: "short" });
}

// Which kinds a filter covers. The last group also takes any kind that has no group yet.
function filterFor(show) {
  if (show === "unread") return { sql: " AND read = 0", args: [] };
  const group = NOTICE_GROUPS.find((g) => g.toLowerCase() === show);
  if (!group) return { sql: "", args: [] };
  const last = group === NOTICE_GROUPS.at(-1);
  const kinds = last ? allKinds.filter((k) => noticeLook(k).group !== group) : kindsIn(group);
  return { sql: ` AND kind ${last ? "NOT IN" : "IN"} (${kinds.map(() => "?").join(",")})`, args: kinds };
}

export default async function NotificationsPage({ searchParams }) {
  const user = await requireUser();
  const sp = await searchParams;
  const pages = Math.min(Math.max(parseInt(sp.pages, 10) || 1, 1), 25);
  const wanted = filterFor(sp.show);
  const show = wanted.sql ? sp.show : "all";
  const t = today();

  const [rows, kinds] = await Promise.all([
    all(`SELECT * FROM notifications WHERE user_id = ?${wanted.sql} ORDER BY id DESC LIMIT ?`, user.id, ...wanted.args, pages * STEP + 1),
    all("SELECT kind, SUM(read = 0) AS unread FROM notifications WHERE user_id = ? GROUP BY kind", user.id),
  ]);
  const items = rows.slice(0, pages * STEP);
  const unread = kinds.reduce((sum, k) => sum + Number(k.unread), 0);
  const groups = NOTICE_GROUPS.filter((g) => kinds.some((k) => noticeLook(k.kind).group === g));

  const days = [];
  for (const n of items) {
    if (days.at(-1)?.day !== n.day) days.push({ day: n.day, items: [] });
    days.at(-1).items.push(n);
  }

  const tab = (key, label) => (
    <Link key={key} href={key === "all" ? "/notifications" : `/notifications?show=${key}`} className={show === key ? "on" : ""} aria-current={show === key ? "page" : undefined}>
      {label}
    </Link>
  );

  return (
    <>
      <PageHead title="Your" mark="notifications" sub={unread ? `${unread} unread. Click one to open it.` : "You have read everything."}>
        {unread > 0 && (
          <form action={markAllRead}>
            <button className="btn-sm btn-white">Mark all as read</button>
          </form>
        )}
      </PageHead>

      {kinds.length > 0 && (
        <nav className="doc-tabs" aria-label="Filter notifications">
          {tab("all", "All")}
          {tab("unread", `Unread (${unread})`)}
          {groups.length > 1 && groups.map((g) => tab(g.toLowerCase(), g))}
        </nav>
      )}

      {items.length === 0 && (
        <div className="card nt-none">
          <NoticeIcon kind={kinds.length ? "approved" : "bell"} />
          <b>{kinds.length ? "Nothing here" : "Nothing yet"}</b>
          <span className="muted">
            {kinds.length === 0 ? "New tasks, reviews and reminders will show up here." : show === "unread" ? "You are all caught up." : "Try another filter."}
          </span>
        </div>
      )}

      {days.map(({ day, items: list }) => (
        <section key={day} className="nt-day">
          <h2>{dayName(day, t)}</h2>
          <div className="card">
            {list.map((n) => (
              <div key={n.id} className={"nt" + (n.read ? "" : " unread")}>
                <form action={openNotification}>
                  <Hidden id={n.id} />
                  <button className="nt-open">
                    <NoticeIcon kind={n.kind} />
                    <span className="nt-main">
                      <span className="nt-title">{n.title}</span>
                      {n.body && <span className="nt-body">{n.body}</span>}
                      <span className="nt-when">{when(n.created_at)}</span>
                    </span>
                  </button>
                </form>
                <form action={toggleNotification}>
                  <Hidden id={n.id} />
                  <input type="hidden" name="read" value={n.read ? 0 : 1} />
                  <button className="nt-mark" title={n.read ? "Mark as unread" : "Mark as read"} aria-label={`${n.read ? "Mark as unread" : "Mark as read"}: ${n.title}`}>
                    <span className="nt-dot" />
                  </button>
                </form>
              </div>
            ))}
          </div>
        </section>
      ))}

      {rows.length > items.length && (
        <Link className="btn-sm btn-white" scroll={false} href={`/notifications?${show === "all" ? "" : `show=${show}&`}pages=${pages + 1}`}>Show older</Link>
      )}
    </>
  );
}
