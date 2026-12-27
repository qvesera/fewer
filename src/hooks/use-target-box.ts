"use client";

import { useEffect, useState } from "react";
import { clampBox, type Box } from "@/lib/fewer/tutorialModel";

/**
 * Measures the element matching `selector` in viewport coordinates, clamped to
 * the viewport. null when the selector is empty, missing, or the element has
 * no box (e.g. `display: none`).
 *
 * ponytail: re-measures on scroll, resize, and a 500 ms poll instead of
 * ResizeObserver + MutationObserver, because the target may mount after the
 * caller subscribes. Upgrade to observers if the poll ever shows on a profile.
 */
export function useTargetBox(selector: string | null | undefined, active = true): Box | null {
  const [box, setBox] = useState<Box | null>(null);

  useEffect(() => {
    if (!active || !selector) {
      setBox(null);
      return;
    }
    let raf = 0;
    const measure = () => {
      raf = 0;
      const candidates =
        typeof document === "undefined" ? [] : document.querySelectorAll(selector);
      // Several elements may match (desktop and mobile triggers): take the
      // first one with a real box, so a `display: none` twin is skipped.
      let r: DOMRect | null = null;
      for (const el of candidates) {
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          r = rect;
          break;
        }
      }
      if (!r) {
        setBox(null);
        return;
      }
      const next = clampBox(
        { left: r.left, top: r.top, width: r.width, height: r.height },
        { width: window.innerWidth, height: window.innerHeight },
      );
      setBox((prev) =>
        prev && next &&
        prev.left === next.left && prev.top === next.top &&
        prev.width === next.width && prev.height === next.height
          ? prev
          : next,
      );
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    const id = window.setInterval(schedule, 500);
    return () => {
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      window.clearInterval(id);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [selector, active]);

  return box;
}
