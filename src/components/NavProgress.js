"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

// Instant feedback while Desk waits for the server: a yellow bar runs along the top the moment
// a link is clicked or a form is sent, and if the wait goes past half a second the Yenoh "Y"
// starts drawing in the corner. Both are started here in the browser, so they show even when
// the connection is slow and nothing has come back from the server yet.
const SHOW_MARK_AFTER_MS = 450;
const GIVE_UP_AFTER_MS = 20000;

export default function NavProgress() {
  const path = usePathname();
  const search = useSearchParams();
  const [state, setState] = useState("idle"); // idle | busy | slow | done
  const timers = useRef([]);
  const busy = useRef(false);

  const clear = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };

  const finish = () => {
    if (!busy.current) return;
    busy.current = false;
    clear();
    setState("done");
    timers.current.push(setTimeout(() => setState("idle"), 350));
  };

  const start = () => {
    clear();
    busy.current = true;
    setState("busy");
    timers.current.push(setTimeout(() => busy.current && setState("slow"), SHOW_MARK_AFTER_MS));
    timers.current.push(setTimeout(finish, GIVE_UP_AFTER_MS));
  };

  // Let the Y dock (YDock.js) know, so it can play the same drawing animation while we wait.
  useEffect(() => {
    document.documentElement.dataset.nav = state;
  }, [state]);

  // A finished page change (new address) ends the wait.
  useEffect(() => {
    finish();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, search]);

  useEffect(() => {
    const onClick = (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target.closest?.("a[href]");
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
      if (url.pathname === location.pathname && url.search === location.search) return; // same page, maybe a #jump
      start();
    };
    // Forms that save something stay on the same address when they finish, so the page
    // changing underneath (the server sends the updated page) also ends the wait.
    let watcher = null;
    const onSubmit = (e) => {
      const form = e.target;
      if (e.defaultPrevented || form.target === "_blank") return;
      const action = e.submitter?.getAttribute("formaction") || form.getAttribute("action") || "";
      if (/^\/api\//.test(action)) return; // file downloads, e.g. "Open as PDF"
      start();
      watcher?.disconnect();
      const t0 = performance.now();
      watcher = new MutationObserver(() => {
        if (performance.now() - t0 < 120) return;
        watcher.disconnect();
        finish();
      });
      const main = document.querySelector("main") || document.body;
      setTimeout(() => busy.current && watcher.observe(main, { childList: true, subtree: true, characterData: true }), 0);
    };
    document.addEventListener("click", onClick, true);
    document.addEventListener("submit", onSubmit, true);
    window.addEventListener("pageshow", finish);
    window.addEventListener("desk:answered", finish); // a form that got its answer without changing the address (AuthForms.js)
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("submit", onSubmit, true);
      window.removeEventListener("pageshow", finish);
      window.removeEventListener("desk:answered", finish);
      watcher?.disconnect();
      clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <div className={`navbar navbar-${state}`} aria-hidden="true" />
      <div className={`navmark${state === "slow" ? " navmark-on" : ""}`} role="status" aria-live="polite">
        {state === "slow" && (
          <>
            <svg className="loader-y" viewBox="0 0 100 100" aria-hidden="true">
              <path className="ly" pathLength="1" d="M20 22 C24 30, 40 55, 46 66 C50 73, 51 80, 50 86" />
              <path className="la" pathLength="1" d="M46 66 C58 50, 68 34, 76 20" />
              <path className="lh" d="M70 18 L78 19 L76 30" />
            </svg>
            <span className="sr">Loading</span>
          </>
        )}
      </div>
    </>
  );
}
