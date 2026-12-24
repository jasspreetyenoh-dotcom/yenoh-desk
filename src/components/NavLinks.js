"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

// The sidebar links. Notifications and Inbox show a live count of unread items:
// it updates on every page change, when you come back to the tab, and every minute.
export default function NavLinks({ links }) {
  const path = usePathname();
  const [unread, setUnread] = useState({});

  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      try {
        const res = await fetch("/api/notifications/count", { cache: "no-store" });
        if (!res.ok || !alive) return;
        const n = await res.json();
        setUnread({ "/notifications": n.count, "/inbox": n.mail });
      } catch {}
    };
    refresh();
    const timer = setInterval(refresh, 60000);
    const onFocus = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onFocus);
    window.addEventListener("desk:counts", refresh); // sent when something was just read
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onFocus);
      window.removeEventListener("desk:counts", refresh);
    };
  }, [path]);

  return (
    <nav className="nav">
      {links.map(([href, label]) => (
        <Link key={href} href={href} className={path === href || path.startsWith(href + "/") ? "on" : ""}>
          {label}
          {unread[href] > 0 && (
            <span className="badge" aria-label={`${unread[href]} unread`}>{unread[href] > 99 ? "99+" : unread[href]}</span>
          )}
        </Link>
      ))}
    </nav>
  );
}
