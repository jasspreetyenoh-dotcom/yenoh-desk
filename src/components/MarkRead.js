"use client";

import { useEffect } from "react";
import { markRead } from "@/app/mail-actions";

// Marks a conversation as read once it is really open on screen, then refreshes the sidebar count.
export default function MarkRead({ threadId, lastMessageId }) {
  useEffect(() => {
    markRead(threadId, lastMessageId)
      .then(() => window.dispatchEvent(new Event("desk:counts")))
      .catch(() => {});
  }, [threadId, lastMessageId]);
  return null;
}
