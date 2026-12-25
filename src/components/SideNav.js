"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { logout } from "@/app/actions";

const Count = ({ n }) => (n > 0 ? <span className="badge" aria-label={`${n} unread`}>{n > 99 ? "99+" : n}</span> : null);

const OPEN_AFTER = 150; // ms on a group before it opens, so passing over the menu opens nothing
const FOLD_AFTER = 280; // ms after the mouse has left the menu
const NEXT_NAME = 48; // px, room for the name of the next group
// Only a real mouse on the wide layout: taps, and the phone menu, work by clicking.
const hovers = (e) => e.pointerType === "mouse" && window.matchMedia("(min-width: 961px)").matches;

// The sidebar: a few groups instead of one long list, then the bell, the person and Log out.
// Resting the mouse on a group opens it. Clicking it goes to its first page; the small arrow
// opens and closes it for keyboards. The group you are in is always open, unless you close it.
// While the mouse is in the menu nothing folds by itself, so no link moves away from under it.
// Notifications and Inbox show a live count of unread items: it updates on every page change,
// after every action, when you come back to the tab, and every half minute while the tab is on screen.
// The same question brings what is new since last time, which Toasts.js shows as a pop-up. The last
// one seen is kept per person in this browser, so a reload or a second tab does not repeat it.
const ASK_EVERY = 30000;
const seenKey = (id) => `yd-seen-${id}`;
const readSeen = (id) => {
  try {
    const v = localStorage.getItem(seenKey(id));
    return v === null ? null : Number(v);
  } catch {
    return null;
  }
};

export default function SideNav({ groups, name, role, userId }) {
  const path = usePathname();
  const [unread, setUnread] = useState({});
  const [opened, setOpened] = useState({}); // groups opened or closed by hand on this page
  const [held, setHeld] = useState([]); // groups kept open while the mouse is in the menu
  const openTimer = useRef();
  const foldTimer = useRef();
  const openedAt = useRef(0); // when the mouse last opened a group
  const mouseY = useRef(null); // where the mouse is in the menu
  const seen = useRef(null); // the newest notification this tab knows about
  const [ring, setRing] = useState(0); // goes up when something arrives: the bell swings

  useEffect(() => setOpened({}), [path]);
  useEffect(() => () => { clearTimeout(openTimer.current); clearTimeout(foldTimer.current); }, []);

  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      if (document.visibilityState !== "visible") return; // asked again when the tab is opened
      try {
        const stored = readSeen(userId);
        const after = stored === null && seen.current === null ? null : Math.max(stored ?? 0, seen.current ?? 0);
        const res = await fetch("/api/notifications/count" + (after === null ? "" : `?after=${after}`), { cache: "no-store" });
        if (!res.ok || !alive) return;
        const n = await res.json();
        setUnread({ "/notifications": n.count, "/inbox": n.mail });
        // Two answers can cross; only the first one to bring a notification shows it.
        const isNew = n.last > Math.max(readSeen(userId) ?? 0, seen.current ?? 0);
        seen.current = Math.max(n.last, seen.current ?? 0);
        try {
          localStorage.setItem(seenKey(userId), String(Math.max(seen.current, readSeen(userId) ?? 0)));
        } catch {}
        if (isNew && n.fresh.length > 0) {
          setRing((r) => r + 1);
          window.dispatchEvent(new CustomEvent("desk:fresh", { detail: { fresh: n.fresh, total: n.total } }));
        }
      } catch {}
    };
    refresh();
    const timer = setInterval(refresh, ASK_EVERY);
    const onFocus = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onFocus);
    window.addEventListener("desk:counts", refresh); // sent when something was just read
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onFocus);
      window.removeEventListener("desk:counts", refresh);
    };
  }, [path, userId, groups]); // groups is new after every action on the server, so the counts follow it

  const here = (href) => path === href || path.startsWith(href + "/");
  const item = (href, label) => (
    <Link key={href} href={href} className={here(href) ? "on" : ""} aria-current={path === href ? "page" : undefined}>
      {label}
      <Count n={unread[href]} />
    </Link>
  );

  const isInside = (g) => !!g.links?.some(([h]) => here(h));
  const isOpen = (g) => held.includes(g.label) || (opened[g.label] ?? isInside(g));
  const hold = (labels) => setHeld((now) => [...new Set([...now, ...labels])]);

  const enterMenu = (e) => {
    clearTimeout(foldTimer.current);
    if (hovers(e)) hold(groups.filter((g) => g.links && isOpen(g)).map((g) => g.label));
  };
  const leaveMenu = () => {
    mouseY.current = null;
    foldTimer.current = setTimeout(() => setHeld([]), FOLD_AFTER);
  };
  const enterGroup = (e, g) => {
    clearTimeout(openTimer.current);
    if (!hovers(e) || isOpen(g)) return;
    openTimer.current = setTimeout(() => {
      openedAt.current = Date.now();
      hold([g.label]);
    }, OPEN_AFTER);
  };
  const toggle = (label, open) => {
    clearTimeout(openTimer.current);
    // The mouse opened it on the way to the arrow: that click meant "open", so leave it open.
    if (open && Date.now() - openedAt.current < 500) return;
    setHeld((now) => now.filter((l) => l !== label));
    setOpened((o) => ({ ...o, [label]: !open }));
  };

  // On a small screen the pages may have opened below the edge of the menu: glide up to show them
  // and the next group's name, but never so far that another group comes under the mouse.
  const showPages = (e, open) => {
    if (!open || e.target !== e.currentTarget || e.propertyName !== "grid-template-rows") return;
    const nav = e.target.closest(".nav");
    const end = e.target.getBoundingClientRect().bottom;
    const need = end + NEXT_NAME - nav.getBoundingClientRect().bottom;
    const safe = mouseY.current === null ? need : end - mouseY.current - 2;
    if (need > 0 && safe > 0) nav.scrollBy({ top: Math.min(need, safe) });
  };

  return (
    <>
      <nav className="nav" aria-label="Main" onPointerEnter={enterMenu} onPointerMove={(e) => { mouseY.current = hovers(e) ? e.clientY : null; }} onPointerLeave={leaveMenu}>
        {groups.map((group) => {
          const { label, href, links } = group;
          if (!links) return item(href, label);
          const inside = isInside(group);
          const open = isOpen(group);
          const id = `nav-${label.toLowerCase()}`;
          return (
            <div
              key={label}
              className={`nav-group${open ? " open" : ""}`}
              onPointerEnter={(e) => enterGroup(e, group)}
              onPointerLeave={() => clearTimeout(openTimer.current)}
            >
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
                  onClick={() => toggle(label, open)}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5l7 7-7 7" /></svg>
                </button>
              </div>
              <div className="nav-sub" id={id} onTransitionEnd={(e) => showPages(e, open)}>
                <div className="nav-pages">{links.map(([h, l]) => item(h, l))}</div>
              </div>
            </div>
          );
        })}
      </nav>

      <div className="who">
        <Link href="/notifications" className={"who-bell" + (here("/notifications") ? " on" : "")}>
          <svg key={ring} className={ring ? "ring" : undefined} viewBox="0 0 24 24" aria-hidden="true">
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
