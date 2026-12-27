"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import {
  Check,
  X,
  BookOpen,
  GripHorizontal,
  Minus,
  ChevronDown,
  ChevronRight,
  Crown,
} from "lucide-react";
import { MinimizedDialogPill, useDialogDrag } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useGraphStore } from "@/store/graphStore";
import { useDarkBackground } from "@/hooks/use-dark-background";
import {
  DEMO_KEYFRAMES,
  getTutorialGroups,
  type TutorialBaseline,
  type TutorialChecklistItem,
  type TutorialReveal,
} from "@/lib/fewer/tutorial";
import { useDevice } from "@/hooks/use-device";
import {
  isStepComplete,
  nextStepId,
  resolveStartStep,
  shouldAutoDismiss,
} from "@/lib/fewer/tutorialModel";
import { useTargetBox } from "@/hooks/use-target-box";
import { Logo } from "./Logo";

/* -------------------------------------------------------------------------- */
/*  Checklist item                                                            */
/* -------------------------------------------------------------------------- */

function ChecklistItem({
  item,
  done,
  darkCard,
  pro = false,
  onToggle,
}: {
  item: TutorialChecklistItem;
  done: boolean;
  /** Overlay renders a dark inverted card (light page background). */
  darkCard: boolean;
  /** Show the Pro badge (gated goal, user is not Pro). */
  pro?: boolean;
  onToggle: () => void;
}) {
  const Icon = item.icon;
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onToggle(); }}
      className={cn(
        "w-full flex items-center gap-3 rounded-lg border p-3 text-left transition-colors",
        done
          ? "border-green-400/30 bg-green-500/10"
          : darkCard
            ? "border-white/10 bg-white/5 hover:bg-white/10"
            : "border-zinc-950/10 bg-zinc-950/5 hover:bg-zinc-950/10",
      )}
    >
      <div
        className={cn(
          "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border",
          done
            ? "border-green-400/30 bg-green-500/10"
            : darkCard
              ? "border-white/10 bg-white/5"
              : "border-zinc-950/10 bg-zinc-950/5",
        )}
      >
        {done ? (
          <Check className="h-4 w-4 text-green-400" />
        ) : (
          <Icon className="h-4 w-4 text-primary" />
        )}
      </div>
      <div className="flex-1 min-w-0">
        <div
          className={cn(
            "text-xs font-medium",
            done && "line-through",
            done && (darkCard ? "text-green-300" : "text-green-600"),
          )}
        >
          {item.label}
          {pro && item.tier === "pro" && (
            <span className="ml-1.5 inline-flex items-center gap-0.5 align-middle rounded-full bg-primary/15 px-1.5 py-0.5 text-2xs font-semibold text-primary">
              <Crown className="h-2.5 w-2.5" />
              Pro
            </span>
          )}
        </div>
        <div
          className={cn(
            "text-2xs mt-0.5",
            darkCard ? "text-zinc-100/60" : "text-zinc-900/60",
          )}
        >
          {item.description}
        </div>
      </div>
    </button>
  );
}

/** Runs the "Show me" action for a step whose target is not on screen. */
function runReveal(key: TutorialReveal): void {
  const s = useGraphStore.getState();
  switch (key) {
    case "import": s.setImportFlowOpen(true); break;
    case "search": s.setSearchOpen(true); break;
    case "export": s.setExportOpen(true); break;
    case "shortcuts": s.setShortcutsOpen(true); break;
    case "palette": s.setCommandPaletteOpen(true); break;
    case "layout":
      s.setSidebarOpen(true);
      break;
    case "rules":
      s.setSidebarOpen(true);
      s.triggerRulesPanelExpand();
      break;
    case "theme": s.setThemeEditorOpen(true); break;
    case "settings": s.setSettingsOpen(true); break;
    case "account":
      if (s.tier === "guest") s.setAuthOpen(true);
      else s.setSettingsOpen(true);
      break;
    case "share": s.setShareOpen(true); break;
  }
}

/* -------------------------------------------------------------------------- */
/*  Portal wrapper: renders children to document.body                        */
/* -------------------------------------------------------------------------- */

function Portal({ children }: { children: React.ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  return createPortal(children, document.body);
}

/* -------------------------------------------------------------------------- */
/*  Main Tutorial Dialog                                                      */
/* -------------------------------------------------------------------------- */

export function TutorialDialog({ restartKey = 0 }: { restartKey?: number }) {
  const { isTouch } = useDevice();
  const groups = useMemo(() => getTutorialGroups(isTouch), [isTouch]);
  const basics = groups[0].items;
  const optionalGroups = groups.slice(1);
  const allItems = useMemo(() => groups.flatMap((g) => g.items), [groups]);

  const doneList = useGraphStore((s) => s.tutorialBeginnerDone);
  const tutorialDismissed = useGraphStore((s) => s.tutorialDismissed);
  const tutorialStepId = useGraphStore((s) => s.tutorialStepId);
  const userIsPro = useGraphStore((s) => s.tier === "pro");

  const [open, setOpen] = useState(true);
  const [started, setStarted] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [showOptional, setShowOptional] = useState(false);
  const [expandedGroup, setExpandedGroup] = useState<string | null>(null);
  const { ref, offset, onDragStart } = useDialogDrag();

  // Invert against the real page background: dark card on light pages,
  // light card on dark pages: including custom themes, which carry no
  // Tailwind `dark`/`light` class on <html>. (Hook must run before the
  // early returns below.)
  const darkCard = !useDarkBackground();

  // Yardstick for the "changed since you opened this" goals (import, layout).
  const baselineRef = useRef<TutorialBaseline | null>(null);
  useEffect(() => {
    const s = useGraphStore.getState();
    baselineRef.current = { dataSource: s.dataSource, direction: s.direction };
  }, [restartKey]);

  // Restart when restartKey changes
  useEffect(() => {
    if (restartKey > 0) {
      useGraphStore.getState().resetTutorial();
      setOpen(true);
      setStarted(false);
      setShowOptional(false);
      setMinimized(false);
    }
  }, [restartKey]);

  // Un-minimize on any genuine open transition (e.g. the restart button reopens).
  useEffect(() => {
    if (open) setMinimized(false);
  }, [open]);

  // Auto-detect every goal (core and optional) in one pass per store change.
  useEffect(() => {
    const unsubscribe = useGraphStore.subscribe((state) => {
      const augmented = {
        ...(state as unknown as Record<string, unknown>),
        tutorialBaseline: baselineRef.current,
      };
      for (const item of allItems) {
        if (state.tutorialBeginnerDone.includes(item.id)) continue;
        if (isStepComplete(augmented, item, state.tutorialBeginnerDone)) {
          useGraphStore.getState().markTutorialBeginnerStep(item.id);
        }
      }
    });
    return () => unsubscribe();
  }, [allItems]);

  const resuming = tutorialStepId !== null || doneList.length > 0;
  const showWelcome = !started && !resuming;

  const currentId = resolveStartStep(basics, tutorialStepId, doneList);
  const stepIndex = Math.max(0, basics.findIndex((i) => i.id === currentId));
  const current = basics[stepIndex];
  const coreDone = basics.every((i) => doneList.includes(i.id));
  const doneCount = basics.filter((i) => doneList.includes(i.id)).length;
  const optionalItems = optionalGroups.flatMap((g) => g.items);
  const optionalDone = optionalItems.filter((i) => doneList.includes(i.id)).length;

  // Spotlight on the current step's control, when it is on screen.
  const box = useTargetBox(
    showWelcome || coreDone || minimized ? null : current?.targetSelector,
    true,
  );

  const manualNavAtRef = useRef(0);
  const prevDoneRef = useRef<string[]>([]);

  // Auto-advance when the visible step's tick lands.
  useEffect(() => {
    const prev = prevDoneRef.current;
    prevDoneRef.current = doneList;
    if (showWelcome || coreDone) return;
    if (!current) return;
    const justDone = doneList.includes(current.id) && !prev.includes(current.id);
    if (!justDone) return;
    const next = nextStepId(basics, current.id);
    if (!next) return; // last core step: the completion panel takes over
    const timer = window.setTimeout(() => {
      if (Date.now() - manualNavAtRef.current < 800) return;
      useGraphStore.getState().setTutorialStepId(next);
    }, 600);
    return () => window.clearTimeout(timer);
  }, [doneList, current, basics, coreDone, showWelcome]);

  const handleDismiss = () => {
    useGraphStore.getState().setTutorialDismissed();
    setOpen(false);
  };

  const handleStart = () => {
    setStarted(true);
  };

  const handleMarkDone = (id: string) => {
    const s = useGraphStore.getState();
    if (s.tutorialBeginnerDone.includes(id)) s.unmarkTutorialBeginnerStep(id);
    else s.markTutorialBeginnerStep(id);
  };

  const nav = (id: string | null) => {
    manualNavAtRef.current = Date.now();
    useGraphStore.getState().setTutorialStepId(id);
  };
  const goNext = () => {
    const next = nextStepId(basics, current.id);
    if (next) nav(next);
  };
  const goBack = () => {
    if (stepIndex > 0) nav(basics[stepIndex - 1].id);
  };

  // If dismissed or local closed (and not minimized: pill renders below), show nothing.
  if (!open && !minimized) {
    return null;
  }
  if (shouldAutoDismiss(useGraphStore.getState().tutorialDismissed, restartKey)) {
    return null;
  }

  /* ── Minimized ── */
  if (minimized) {
    return (
      <Portal>
        {/* Same pointer-events override as above: stay clickable while a Radix
            modal dialog has shielded `body` with `pointer-events: none`. */}
        <div style={{ pointerEvents: "auto" }}>
          <MinimizedDialogPill
            icon={<BookOpen className="h-3.5 w-3.5" />}
            label="Tutorial"
            onRestore={() => setMinimized(false)}
          />
        </div>
      </Portal>
    );
  }

  /* ── Welcome screen ── */
  if (showWelcome) {
    return (
      <Portal>
        <style suppressHydrationWarning>{DEMO_KEYFRAMES}</style>
        <div
          className="fixed inset-0 z-[2147483647] flex items-center justify-center bg-black/60 backdrop-blur-md p-4"
          // Parent `body` gets `pointer-events: none` while any Radix modal
          // dialog is open (outside-click shielding). This portal lives
          // outside that tree, so re-enable clicks to keep z + click priority
          // identical.
          style={{ pointerEvents: "auto" }}
        >
  <div
    ref={ref}
    className="w-full max-w-[380px] max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain rounded-3xl border border-primary/40 bg-card/90 p-6 shadow-2xl shadow-primary/25 backdrop-blur-2xl transition-all animate-in fade-in zoom-in-95 duration-200"
    style={offset ? { transform: `translate(${offset.x}px, ${offset.y}px)` } : undefined}
  >
    
    {/* Header & Logo */}
    <div className="flex items-start justify-between gap-3 mb-4">
      <Logo size={44} showText className="[&>img]:shadow-lg [&>img]:shadow-orange-500/20" />
      {/* A welcome card covering a small viewport is a wall: let it be moved
          out of the way or tucked into the pill, like the checklist card. */}
      <div className="flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          onPointerDown={onDragStart}
          aria-label="Drag tutorial to move it"
          title="Drag to move"
          className="cursor-grab touch-none rounded p-1.5 text-muted-foreground/40 transition-colors hover:text-muted-foreground active:cursor-grabbing"
        >
          <GripHorizontal className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setMinimized(true);
          }}
          aria-label="Minimize tutorial"
          title="Minimize"
          className="rounded p-1.5 text-muted-foreground/40 transition-colors hover:text-foreground"
        >
          <Minus className="h-4 w-4" />
        </button>
      </div>
    </div>

    {/* Body Text */}
    <p className="text-sm leading-relaxed text-foreground mb-3">
      See a folder as a graph: every file and subfolder on one canvas.
    </p>
    <ul className="mb-4 space-y-1.5 text-xs leading-relaxed text-muted-foreground">
      <li><span className="font-medium text-foreground">Open it:</span> a folder, a file, a URL or an archive, then search and zoom.</li>
      <li><span className="font-medium text-foreground">Shape it:</span> rename, group, tag and reflow the layout.</li>
      <li><span className="font-medium text-foreground">Keep it:</span> export as image, script or data, save it, or share a link.</li>
    </ul>
    <p className="mb-5 text-2xs leading-relaxed text-muted-foreground/80">
      Nothing is uploaded unless you pick a cloud source or sign in.
    </p>

    {/* Actions */}
    <div className="space-y-2.5">
      <Button
        type="button"
        onClick={handleStart}
        size="sm"
        className="w-full h-10 rounded-xl gap-2 bg-gradient-to-r from-primary to-primary font-medium text-primary-foreground shadow-md shadow-orange-500/15 hover:opacity-90 active:scale-[0.96] transition-[colors,transform]"
      >
        <BookOpen className="h-4 w-4" />
        Start Tutorial
      </Button>

      <button
        type="button"
        onClick={handleDismiss}
        className="w-full py-1 text-xs text-muted-foreground/70 hover:text-foreground font-medium transition-colors text-center"
      >
        Explore on my own
      </button>

      <a
        href="/docs"
        target="_blank"
        rel="noreferrer"
        className="block w-full text-center text-2xs text-muted-foreground/60 hover:text-foreground transition-colors"
      >
        Read the docs
      </a>
    </div>

  </div>
</div>
      </Portal>
    );
  }

  /* ── Tour card / completion ── */
  return (
    <Portal>
      <style suppressHydrationWarning>{DEMO_KEYFRAMES}</style>

      {box && !coreDone && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-[2147483646] rounded-xl border-2 border-primary ring-4 ring-primary/25 transition-all duration-200 motion-safe:animate-pulse"
          style={{
            left: box.left - 4,
            top: box.top - 4,
            width: box.width + 8,
            height: box.height + 8,
          }}
        />
      )}

      <div
        className={cn(
          "fixed bottom-5 left-1/2 -translate-x-1/2 w-[calc(100vw-2rem)] sm:w-[400px] max-h-[calc(100dvh-2.5rem)] overflow-y-auto overscroll-contain rounded-2xl border border-primary/50 p-4 shadow-2xl shadow-primary/25 backdrop-blur-xl animate-[tutorial-pop-in_0.45s_cubic-bezier(0.16,1,0.3,1)]",
          darkCard ? "bg-zinc-950/95 text-zinc-100" : "bg-white/95 text-zinc-900",
        )}
        style={{
          zIndex: 2147483647,
          pointerEvents: "auto",
          transform: offset ? `translate(${offset.x}px, ${offset.y}px)` : undefined,
        }}
        ref={ref}
      >
        <div className="flex items-center justify-between mb-3">
          <div
            className="flex items-center gap-2 cursor-grab touch-none select-none active:cursor-grabbing"
            onPointerDown={onDragStart}
            title="Drag to move"
          >
            {/* The whole title row drags; the grip is what says so. */}
            <GripHorizontal className="h-3.5 w-3.5 -mr-1 opacity-40" />
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/15">
              <BookOpen className="h-3.5 w-3.5 text-primary" />
            </div>
            <span className="text-xs font-bold">Tutorial</span>
          </div>
          <button
            type="button"
            onClick={() => {
              // minimize = close + remember: drop open so a later reopen
              // (restart button) is a real false->true transition.
              setOpen(false)
              setMinimized(true)
            }}
            className="rounded p-1 text-current opacity-40 transition-opacity hover:opacity-100"
            title="Minimize"
          >
            <Minus className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            className="rounded p-1 text-current opacity-40 transition-opacity hover:opacity-100"
          >
            <X className="h-3 w-3" />
          </button>
        </div>

        <div className="mb-3 flex items-center gap-2">
          <div className="flex-1 h-1.5 rounded-full bg-current/20 overflow-hidden">
            <div
              className="h-full rounded-full transition-[width] duration-500 bg-gradient-to-r from-primary to-primary"
              style={{ width: `${(doneCount / basics.length) * 100}%` }}
            />
          </div>
          <span className="text-2xs tabular-nums opacity-60">
            {`${doneCount}/${basics.length}`}
          </span>
        </div>

        {coreDone ? (
          /* ── Completion ── */
          <div className="space-y-3">
            <div>
              <p className="text-xs font-bold">You&apos;re set</p>
              <p className="mt-0.5 text-2xs opacity-60">
                You know the core moves. Everything else is optional.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="flex-1 text-2xs !border-current/20 !bg-transparent !text-current hover:!bg-current/10 hover:!text-current"
                onClick={() => useGraphStore.getState().setShortcutsOpen(true)}
              >
                Shortcuts
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="flex-1 text-2xs !border-current/20 !bg-transparent !text-current hover:!bg-current/10 hover:!text-current"
                onClick={() => window.open("/docs", "_blank", "noreferrer")}
              >
                Docs
              </Button>
              <Button
                type="button"
                size="sm"
                className="flex-1 text-2xs bg-gradient-to-r from-primary to-primary text-primary-foreground"
                onClick={handleDismiss}
              >
                <Check className="h-3 w-3 mr-1" />
                Close
              </Button>
            </div>

            <button
              type="button"
              aria-expanded={showOptional}
              onClick={() => setShowOptional((v) => !v)}
              className="flex w-full items-center gap-1.5 rounded-lg border border-current/10 px-2.5 py-2 text-left text-2xs font-semibold transition-colors hover:bg-current/5"
            >
              {showOptional ? (
                <ChevronDown className="h-3 w-3 opacity-60" />
              ) : (
                <ChevronRight className="h-3 w-3 opacity-60" />
              )}
              <span>More to try</span>
              <span className="ml-auto tabular-nums opacity-60">
                {`${optionalDone}/${optionalItems.length}`}
              </span>
            </button>
            {showOptional && (
              <div className="space-y-2">
                {optionalGroups.map((group) => {
                  const groupDone = group.items.filter((i) => doneList.includes(i.id)).length;
                  const expanded = expandedGroup === group.id;
                  return (
                    <div key={group.id} className="rounded-lg border border-current/10">
                      <button
                        type="button"
                        aria-expanded={expanded}
                        onClick={() => setExpandedGroup(expanded ? null : group.id)}
                        className="flex w-full items-center gap-1.5 px-2.5 py-2 text-left text-2xs font-semibold transition-colors hover:bg-current/5"
                      >
                        {expanded ? (
                          <ChevronDown className="h-3 w-3 opacity-60" />
                        ) : (
                          <ChevronRight className="h-3 w-3 opacity-60" />
                        )}
                        <span>{group.title}</span>
                        <span className="ml-auto tabular-nums opacity-60">
                          {`${groupDone}/${group.items.length}`}
                        </span>
                      </button>
                      {expanded && (
                        <div className="space-y-2 px-2 pb-2">
                          {group.items.map((item) => (
                            <div key={item.id}>
                              <ChecklistItem
                                item={item}
                                done={doneList.includes(item.id)}
                                darkCard={darkCard}
                                pro={!userIsPro}
                                onToggle={() => handleMarkDone(item.id)}
                              />
                              {item.reveal && !doneList.includes(item.id) && (
                                <button
                                  type="button"
                                  onClick={() => runReveal(item.reveal!)}
                                  className="mt-1 ml-11 text-2xs underline-offset-2 opacity-60 transition-opacity hover:underline hover:opacity-100"
                                >
                                  Show me
                                </button>
                              )}
                            </div>
                          ))}
                          <a
                            href={group.docsHref}
                            target="_blank"
                            rel="noreferrer"
                            className="block pl-11 text-2xs opacity-60 transition-opacity hover:opacity-100"
                          >
                            Read the guide
                          </a>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          /* ── Step-through wizard ── */
          <div className="space-y-3">
            <div aria-live="polite">
              <ChecklistItem
                item={current}
                done={doneList.includes(current.id)}
                darkCard={darkCard}
                onToggle={() => handleMarkDone(current.id)}
              />
            </div>
            {current.reveal && !box && (
              <button
                type="button"
                onClick={() => runReveal(current.reveal!)}
                className="w-full rounded-lg border border-current/10 py-1.5 text-2xs font-medium opacity-70 transition-opacity hover:bg-current/5 hover:opacity-100"
              >
                Show me
              </button>
            )}
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="flex-1 text-2xs !border-current/20 !bg-transparent !text-current hover:!bg-current/10 hover:!text-current"
                disabled={stepIndex === 0}
                onClick={goBack}
              >
                ← Back
              </Button>
              {stepIndex < basics.length - 1 ? (
                <Button
                  type="button"
                  size="sm"
                  className="flex-1 text-2xs bg-gradient-to-r from-primary to-primary text-primary-foreground"
                  onClick={goNext}
                >
                  Next →
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  className="flex-1 text-2xs bg-gradient-to-r from-primary to-primary text-primary-foreground"
                  onClick={handleDismiss}
                >
                  <Check className="h-3 w-3 mr-1" />
                  Done
                </Button>
              )}
            </div>
            {stepIndex < basics.length - 1 && (
              <button
                type="button"
                onClick={goNext}
                className="w-full text-center text-2xs text-current opacity-50 transition-opacity hover:opacity-100"
              >
                Skip step
              </button>
            )}
            <button
              type="button"
              onClick={handleDismiss}
              className="w-full text-center text-2xs text-current opacity-50 transition-opacity hover:opacity-100"
            >
              Skip tutorial
            </button>
          </div>
        )}
      </div>
    </Portal>
  );
}