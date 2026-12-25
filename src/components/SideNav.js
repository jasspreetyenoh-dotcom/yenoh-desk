"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { logout } from "@/app/actions";

const Count = ({ n }) => (n > 0 ? <span className="badge" aria-label={`${n} unread`}>{n > 99 ? "99+" : n}</span> : null);

// The sidebar: a few groups instead of one long list, then the bell, the person and Log out.
// Clicking a group opens its first page and shows the rest; the small arrow only looks inside.
// The group you are in is always the open one, unless you close it.
// Notifications and Inbox show a live count of unread items: it updates on every page change,
// when you come back to the tab, and every minute.
export default function SideNav({ groups, name, role }) {
  const path = usePathname();
  const [unread, setUnread] = useState({});
  const [opened, setOpened] = useState({}); // groups opened or closed by hand on this page

  useEffect(() => setOpened({}), [path]);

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

  const here = (href) => path === href || path.startsWith(href + "/");
  const item = (href, label) => (
    <Link key={href} href={href} className={here(href) ? "on" : ""} aria-current={path === href ? "page" : undefined}>
      {label}
      <Count n={unread[href]} />
    </Link>
  );

  return (
    <>
      <nav className="nav" aria-label="Main">
        {groups.map(({ label, href, links }) => {
          if (!links) return item(href, label);
          const inside = links.some(([h]) => here(h));
          const open = opened[label] ?? inside;
          const id = `nav-${label.toLowerCase()}`;
          return (
            <div key={label} className={`nav-group${open ? " open" : ""}`}>
              <div className="nav-head">
                <Link
                  href={links[0][0]}
                  className={inside ? (open ? "in" : "on") : ""}
                  // Show the group's pages at once and fold the others, without waiting for the page to load.
                  onClick={() => setOpened(Object.fromEntries(groups.map((g) => [g.label, g.label === label])))}
                >
                  {label}
                  {!open && <Count n={links.reduce((sum, [h]) => sum + (unread[h] || 0), 0)} />}
                </Link>
                <button
                  type="button"
                  className="nav-arrow"
                  aria-expanded={open}
                  aria-controls={id}
                  aria-label={`${open ? "Hide" : "Show"} ${label} pages`}
                  onClick={() => setOpened((o) => ({ ...o, [label]: !open }))}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5l7 7-7 7" /></svg>
                </button>
              </div>
              <div className="nav-sub" id={id} hidden={!open}>
                {links.map(([h, l]) => item(h, l))}
              </div>
            </div>
          );
        })}
      </nav>

      <div className="who">
        <Link href="/notifications" className={"who-bell" + (here("/notifications") ? " on" : "")}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8" /><path d="M10 20a2 2 0 0 0 4 0" />
          </svg>
          <span className="who-word">Notifications</span>
          <Count n={unread["/notifications"]} />
        </Link>
        <div className="who-name">
          <b>{name}</b>
          <span className="muted">{role}</span>
        </div>
        <div className="who-links">
          <Link href="/account" className={"linkbtn" + (here("/account") ? " on" : "")}>Account</Link>
          <form action={logout}>
            <button className="linkbtn">Log out</button>
          </form>
        </div>
      </div>
    </>
  );
}
