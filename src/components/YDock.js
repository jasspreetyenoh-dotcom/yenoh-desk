"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import HelperBox from "./HelperBox";

// The Yenoh "Y" that stays in the corner. Hover (or tap) it and the quick actions for this
// person's role fly out of it one by one onto a curve around it, each its name followed by its icon.
// While a page is loading the Y draws itself (NavProgress sets html[data-nav]).
// Clicking it opens the box where people type what they want (HelperBox.js), for whoever has the AI helper.
// Left alone for a while it dozes: dims, shrinks a little and tips to the bottom right.
const DOZE_AFTER_MS = 6000;
const STEP = 50; // height between rows on the curve, in px
const BOW = 92; // how far the curve bows out to the left, in px
const HALF = 21; // from a row's right edge to the middle of its icon, in px
const SHOW = 4; // how many quick actions to show

// Usage is kept per person in this browser: opening a page counts 1, picking it from the Y counts 2.
// Older use slowly fades, so the Y follows what someone does these days.
const usageKey = (id) => `yd-usage-${id}`;
const readUsage = (id) => {
  try {
    return JSON.parse(localStorage.getItem(usageKey(id))) || {};
  } catch {
    return {};
  }
};
const bump = (id, page, by) => {
  try {
    const u = readUsage(id);
    for (const k in u) u[k] = Math.round(u[k] * 0.97 * 100) / 100;
    u[page] = (u[page] || 0) + by;
    localStorage.setItem(usageKey(id), JSON.stringify(u));
  } catch {}
};
const pageOf = (href) => href.split("#")[0];

// The 4 most used, in their usual order; untouched ones keep the default order behind them.
const pick = (actions, usage) =>
  actions
    .map((a, i) => ({ a, i, n: usage[pageOf(a[0])] || 0 }))
    .sort((p, q) => q.n - p.n || p.i - q.i)
    .slice(0, SHOW)
    .sort((p, q) => p.i - q.i)
    .map((p) => p.a);

// Simple line icons, drawn on a 24x24 grid.
const ICONS = {
  task: <><path d="M9 11l2 2 4-4" /><rect x="4" y="4" width="16" height="16" rx="3" /></>,
  repeat: <><path d="M4 12a8 8 0 0 1 13.7-5.6L20 9" /><path d="M20 4v5h-5" /><path d="M20 12a8 8 0 0 1-13.7 5.6L4 15" /><path d="M4 20v-5h5" /></>,
  day: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
  person: <><circle cx="10" cy="8" r="4" /><path d="M3 20a7 7 0 0 1 14 0" /><path d="M19 8v6M16 11h6" /></>,
  client: <><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /><path d="M3 13h18" /></>,
  lead: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" /></>,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 7 9-7" /></>,
  attendance: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /><path d="M9 15l2 2 4-4" /></>,
  chart: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>,
  screen: <><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M8 21h8M12 17v4" /></>,
  account: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
  doc: <><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5M9 13h6M9 17h4" /></>,
  bell: <><path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8" /><path d="M10 20a2 2 0 0 0 4 0" /></>,
};

// examples: what someone could type. null for people without the AI helper; the Y then only has the quick actions.
// pages: what they can open by typing its name, such as "open inbox".
export default function YDock({ actions: all, userId, examples, pages }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [talk, setTalk] = useState(false);
  const button = useRef(null);
  const [dozing, setDozing] = useState(false);
  const timer = useRef(null);
  const box = useRef(null);
  const wasOpen = useRef(false);
  const [actions, setActions] = useState(() => all.slice(0, SHOW));

  // Count this page as used, then re-pick the 4 shown.
  useEffect(() => {
    if (all.some((a) => pageOf(a[0]) === path)) bump(userId, path, 1);
    setActions(pick(all, readUsage(userId)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, userId]);

  const wake = () => {
    setDozing(false);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setDozing(true), DOZE_AFTER_MS);
  };

  useEffect(() => {
    wake();
    setOpen(false);
    return () => clearTimeout(timer.current);
  }, [path]);

  // Close on outside click or Escape (for touch, where there is no hover).
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => !box.current?.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const enter = () => {
    clearTimeout(timer.current);
    setDozing(false);
    if (!talk) setOpen(true);
  };
  const leave = () => {
    setOpen(false);
    wake();
  };

  // Rows sit on a curve around the Y: an even gap in height (so no pill runs into the next),
  // bowing out to the left like a circle, with the lowest row just above the Y.
  const n = actions.length;
  const top = 22 + STEP * (n - 1);
  const spots = actions.map((_, i) => {
    const y = -(22 + STEP * (n - 1 - i));
    return { x: -BOW * Math.sqrt(1 - (y / (top + 4)) ** 2), y };
  });

  const chat = () => {
    setOpen(false);
    setTalk(!talk);
  };
  const close = () => {
    setTalk(false);
    button.current?.focus({ preventScroll: true });
    leave();
  };

  return (
    <>
    {examples && <HelperBox open={talk} examples={examples} links={actions} pages={pages} onClose={close} />}
    <div
      ref={box}
      className={`ydock${open ? " ydock-open" : ""}${dozing && !open && !talk ? " ydock-doze" : ""}`}
      onMouseEnter={enter}
      onMouseLeave={leave}
      onFocus={enter}
      onBlur={(e) => !box.current?.contains(e.relatedTarget) && leave()}
    >
      <nav className="ydock-arc" aria-label="Quick actions">
        {/* keeps the pointer "inside" while it travels from the Y out to a row */}
        <span className="ydock-zone" style={{ width: (top + 40) * 2, height: (top + 40) * 2 }} />
        {actions.map(([href, label, icon], i) => (
          <Link
            key={href}
            href={href}
            className="ydock-row"
            style={{ "--i": i, "--n": n, "--x": `${spots[i].x}px`, "--y": `${spots[i].y}px`, right: -spots[i].x - HALF, top: spots[i].y - HALF }}
            tabIndex={open ? 0 : -1}
            onClick={() => {
              bump(userId, pageOf(href), 2);
              setOpen(false);
            }}
          >
            <span className="ydock-label">{label}</span>
            <span className="ydock-icon">
              <svg viewBox="0 0 24 24" aria-hidden="true">{ICONS[icon] || ICONS.task}</svg>
            </span>
          </Link>
        ))}
      </nav>
      <button
        ref={button}
        type="button"
        className="ydock-btn"
        aria-label={examples ? "Ask Desk" : "Quick actions"}
        aria-expanded={examples ? talk : open}
        // A tap also gives focus, and that opens it before the click comes. So look at how it was when the finger came down.
        onPointerDown={() => (wasOpen.current = open)}
        onClick={examples ? chat : (e) => ((e.detail ? wasOpen.current : open) ? leave() : enter())}
      >
        <svg className="loader-y" viewBox="0 0 100 100" aria-hidden="true">
          <path className="ly" pathLength="1" d="M20 22 C24 30, 40 55, 46 66 C50 73, 51 80, 50 86" />
          <path className="la" pathLength="1" d="M46 66 C58 50, 68 34, 76 20" />
          <path className="lh" d="M70 18 L78 19 L76 30" />
        </svg>
      </button>
    </div>
    </>
  );
}
