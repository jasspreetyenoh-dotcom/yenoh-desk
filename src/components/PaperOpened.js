"use client";

import { useEffect } from "react";
import { markOpened } from "@/app/p/actions";

// Tells Desk the link was really opened in a browser.
export default function PaperOpened({ token }) {
  useEffect(() => {
    markOpened(token).catch(() => {});
  }, [token]);
  return null;
}
