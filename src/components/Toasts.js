"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { openNotification } from "@/app/actions";
import NoticeIcon from "./NoticeIcon";

// The pop-up at the top right when a notification arrives. SideNav asks the server for news and
// sends "desk:fresh". A pop-up slides in, stays about 3 seconds (the yellow line shows how long),
// and slides out. It waits while someone points at it or tabs to it. Clicking it opens the item.
// The yellow line is also the clock: when its animation ends, the pop-up leaves (see .toast-bar).
const INTRO_MS = 1900; // let the opening Y finish first

// Hold the pop-up only when the mouse really moves on it. A mouse that was already resting in that
// corner must not keep it there.
const point = (e) => {
  if (e.pointerType !== "mouse") return;
  const d = e.currentTarget.dataset;
  const at = `${e.clientX},${e.clientY}`;
  if (d.at && d.at !== at) d.held = "";
  d.at = at;
};
const letGo = (e) => {
  delete e.currentTarget.dataset.at;
  delete e.currentTarget.dataset.held;
};

export default function Toasts() {
  const [items, setItems] = useState([]);
  const path = usePathname();
  const router = useRouter();
  const pathNow = useRef(path);
  useEffect(() => { pathNow.current = path; }, [path]);

  useEffect(() => {
    const onFresh = ({ detail: { fresh, total } }) => {
      // Many at once, for example first thing in the morning: one pop-up for all of them.
      const next = total > fresh.length
        ? [{ id: `sum-${fresh[0].id}`, kind: "bell", title: `${total} new notifications`, body: fresh.map((n) => n.title).join("\n") }]
        : fresh;
      const intro = document.documentElement.dataset.intro === "show" ? Math.max(0, INTRO_MS - performance.now()) : 0;
      setTimeout(() => setItems((now) => [...next.map((n, i) => ({ ...n, i })), ...now]), intro);
      if (pathNow.current === "/notifications") router.refresh();
    };
    window.addEventListener("desk:fresh", onFresh);
    return () => window.removeEventListener("desk:fresh", onFresh);
  }, [router]);

  const leave = (id) => setItems((now) => now.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
  const gone = (id) => setItems((now) => now.filter((t) => t.id !== id));

  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((n) => (
        <div
          key={n.id}
          className={"toast-slot" + (n.leaving ? " out" : "")}
          style={{ "--i": n.i }}
          onAnimationEnd={(e) => e.animationName === "toast-shut" && gone(n.id)}
        >
          <div className="toast-fit">
            <div className="toast" onPointerMove={point} onPointerLeave={letGo}>
              <form
                action={typeof n.id === "number" ? openNotification : () => router.push("/notifications")}
                onSubmit={() => leave(n.id)}
              >
                {typeof n.id === "number" && <input type="hidden" name="id" value={n.id} />}
                <button className="nt-open">
                  <NoticeIcon kind={n.kind} />
                  <span className="nt-main">
                    <span className="nt-title">{n.title}</span>
                    {n.body && <span className="nt-body">{n.body}</span>}
                  </span>
                </button>
              </form>
              <button type="button" className="toast-x" aria-label="Close" onClick={() => leave(n.id)}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
              <span className="toast-bar" aria-hidden="true" onAnimationEnd={() => leave(n.id)} />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
