"use client";

import { useState } from "react";

// Shows a sample link with Copy, Open and "Send on WhatsApp" buttons.
export default function CopyLink({ link, whatsappText }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      const t = document.createElement("textarea");
      t.value = link;
      document.body.appendChild(t);
      t.select();
      document.execCommand("copy");
      t.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };
  return (
    <div className="copylink">
      <code>{link}</code>
      <div className="acts">
        <button type="button" className="btn-sm" onClick={copy}>{copied ? "Copied ✓" : "Copy link"}</button>
        <a className="btn-sm btn-white" href={link} target="_blank" rel="noopener noreferrer">Open</a>
        {whatsappText && (
          <a className="btn-sm btn-white" href={`https://wa.me/?text=${encodeURIComponent(whatsappText)}`} target="_blank" rel="noopener noreferrer">
            Send on WhatsApp
          </a>
        )}
      </div>
    </div>
  );
}
