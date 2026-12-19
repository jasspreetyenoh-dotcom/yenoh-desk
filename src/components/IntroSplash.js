"use client";

import { useEffect, useState } from "react";
import LoaderMark from "./LoaderMark";

// A short intro, like the one on yenoh.in, shown the first time Desk is opened in a browser tab.
// The tiny script in layout.js decides before the page paints whether to show it (data-intro),
// so there is no flash. Later opens in the same tab skip it.
//
// The intro is timed from when the page started opening, not from when Desk's scripts finished
// loading, so on a slow connection it does not add extra waiting on top. If the scripts never
// load at all, the stylesheet still hides it after a few seconds (see .splash in globals.css).
const INTRO_MS = 1250; // the Y draws, then the full logo fades in

export default function IntroSplash() {
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (document.documentElement.dataset.intro !== "show") return;
    try {
      sessionStorage.setItem("yd-intro", "1");
    } catch {}
    const wait = Math.max(150, INTRO_MS - performance.now());
    const timer = setTimeout(() => setLeaving(true), wait);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className={"splash" + (leaving ? " splash-out" : "")} aria-hidden="true">
      <LoaderMark full />
    </div>
  );
}
