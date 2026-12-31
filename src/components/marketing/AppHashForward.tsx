"use client";

import { useEffect } from "react";
import { appHashTarget } from "@/lib/fewer/appHashProxy";

/**
 * Forwards a landing page opened with an app hash (`#gm:`, `#s:`, `#i:`,
 * `#t:`) to `/app`, keeping the fragment. `/` is the marketing page on every
 * host; the fragment never reaches the server, so the forward has to happen
 * here. In-page anchors (`#features`, `#faq`) are left alone.
 */
export function AppHashForward() {
  useEffect(() => {
    const target = appHashTarget(window.location.hash);
    if (target) window.location.replace(target);
  }, []);
  return null;
}
