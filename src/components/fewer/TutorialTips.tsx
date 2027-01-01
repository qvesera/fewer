"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Lightbulb, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useGraphStore } from "@/store/graphStore";
import { useDarkBackground } from "@/hooks/use-dark-background";
import { useTargetBox } from "@/hooks/use-target-box";
import { CONTEXTUAL_TIPS, type ContextualTip } from "@/lib/fewer/tutorial";
import { pickTip, type Box } from "@/lib/fewer/tutorialModel";

/**
 * One-time coach marks (T-415). Shown after the tour card is dismissed, one at
 * a time, and marked seen when displayed so a reload never re-nags.
 *
 * E2E builds start quiet (`NEXT_PUBLIC_E2E_STORE_HOOK=1`): the specs dismiss
 * the tutorial and immediately drive the same actions that trip a tip, and a
 * bubble landing mid-test is noise. A spec that wants tips opts in with
 * `localStorage.setItem("fewer-e2e-tips", "1")` before load.
 */
function e2eSuppressed(): boolean {
  if (process.env.NEXT_PUBLIC_E2E_STORE_HOOK !== "1") return false;
  try {
    return localStorage.getItem("fewer-e2e-tips") !== "1";
  } catch {
    return true;
  }
}

const TIP_WIDTH = 300;
const TIP_HEIGHT_ESTIMATE = 148;

/** Anchor near the target when there is one, else the bottom-left corner. */
function tipPosition(box: Box | null): React.CSSProperties {
  if (!box || typeof window === "undefined") {
    return { position: "fixed", left: 16, bottom: 16, width: TIP_WIDTH };
  }
  const left = Math.max(8, Math.min(box.left, window.innerWidth - TIP_WIDTH - 8));
  const below = box.top + box.height + 12;
  const fitsBelow = below + TIP_HEIGHT_ESTIMATE < window.innerHeight;
  const top = fitsBelow ? below : Math.max(8, box.top - TIP_HEIGHT_ESTIMATE);
  return { position: "fixed", left, top, width: TIP_WIDTH };
}

function TipPortal({ children }: { children: React.ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  return createPortal(children, document.body);
}

export function TutorialTips() {
  const [tip, setTip] = useState<ContextualTip | null>(null);
  const shownRef = useRef<string | null>(null);
  const darkCard = !useDarkBackground();

  useEffect(() => {
    if (e2eSuppressed()) return;
    const evaluate = () => {
      // One bubble at a time: do not swap it for another while it is on screen.
      if (shownRef.current) return;
      const s = useGraphStore.getState();
      const next = pickTip(
        CONTEXTUAL_TIPS,
        s as unknown as Record<string, unknown>,
        s.tutorialTipsSeen,
        !s.tutorialDismissed,
      );
      if (!next) return;
      shownRef.current = next.id;
      useGraphStore.getState().markTutorialTipSeen(next.id);
      setTip(next);
    };
    evaluate();
    return useGraphStore.subscribe(evaluate);
  }, []);

  const dismiss = useCallback(() => {
    shownRef.current = null;
    setTip(null);
  }, []);

  // Auto-hide; "Got it" is the deliberate path.
  useEffect(() => {
    if (!tip) return;
    const timer = window.setTimeout(dismiss, 12000);
    return () => window.clearTimeout(timer);
  }, [tip, dismiss]);

  const box = useTargetBox(tip?.featureSelector ?? null, !!tip);

  if (!tip) return null;

  return (
    <TipPortal>
      <div
        role="status"
        aria-live="polite"
        className={cn(
          "z-[2147483646] rounded-xl border border-primary/40 p-3 shadow-xl backdrop-blur-md",
          darkCard ? "bg-zinc-950/95 text-zinc-100" : "bg-white/95 text-zinc-900",
        )}
        style={{ ...tipPosition(box), pointerEvents: "auto" }}
      >
        <div className="flex items-start gap-2">
          <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold">{tip.title}</p>
            <p
              className={cn(
                "mt-0.5 text-2xs leading-relaxed",
                darkCard ? "text-zinc-100/70" : "text-zinc-900/70",
              )}
            >
              {tip.message}
            </p>
          </div>
          <button
            type="button"
            onClick={dismiss}
            aria-label="Dismiss tip"
            className="-mr-1 -mt-1 rounded p-2.5 min-hit opacity-40 transition-opacity hover:opacity-100"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
        <button
          type="button"
          onClick={dismiss}
          className="mt-2 w-full rounded-md bg-current/10 py-1 text-2xs font-medium transition-colors hover:bg-current/20"
        >
          Got it
        </button>
      </div>
    </TipPortal>
  );
}
