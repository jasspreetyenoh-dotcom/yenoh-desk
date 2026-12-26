"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { WORDS_KEY } from "./NewWork";

// The line on top of Today: type or paste, and the New work page makes the jobs. The words go along in this browser
// only, so what a client wrote is never in an address.
export default function QuickWork() {
  const router = useRouter();
  const [text, setText] = useState("");
  const go = (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    try {
      sessionStorage.setItem(WORDS_KEY, text);
    } catch {}
    router.push("/tasks/new");
  };
  return (
    <form className="quick" onSubmit={go}>
      <input
        type="text" value={text} onChange={(e) => setText(e.target.value)} maxLength={3000} aria-label="Type or paste new work" autoComplete="off"
        placeholder="Type or paste: 2 posts for Sharma Sweets by Friday"
        onPaste={(e) => {
          // An input makes one line of it; the lines say where one piece of work ends.
          const words = e.clipboardData.getData("text");
          if (!words.includes("\n")) return;
          e.preventDefault();
          try {
            sessionStorage.setItem(WORDS_KEY, `${text} ${words}`.trim());
          } catch {}
          router.push("/tasks/new");
        }}
      />
      <button className="btn-sm">Make jobs</button>
    </form>
  );
}
