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
  ChevronRight,
} from "lucide-react";
import { MinimizedDialogPill, useDialogDrag } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useGraphStore, isAnyDialogOpen } from "@/store/graphStore";
import { useDarkBackground } from "@/hooks/use-dark-background";
import {
  DEMO_KEYFRAMES,
  FEWER_OPEN_TUTORIAL_GOALS,
  getBeginnerChecklist,
  getGoalGroups,
  type TutorialChecklistItem,
  type TutorialGroup,
  type TutorialGroupId,
  type TutorialReveal,
} from "@/lib/fewer/tutorial";
import { useDevice } from "@/hooks/use-device";
import {
  isStepComplete,
  nextStepId,
  pickSuggestion,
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
  onToggle,
}: {
  item: TutorialChecklistItem;
  done: boolean;
  /** Overlay renders a dark inverted card (light page background). */
  darkCard: boolean;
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
/*  Goal browser rows                                                         */
/* -------------------------------------------------------------------------- */

/** One goal: a flat row, no checkbox. The row opens the reveal when it has one. */
function GoalRow({
  item,
  done,
  darkCard,
  onOpen,
}: {
  item: TutorialChecklistItem;
  done: boolean;
  darkCard: boolean;
  onOpen?: () => void;
}) {
  const Icon = item.icon;
  const content = (
    <>
      <span
        className={cn(
          "flex h-6 w-6 shrink-0 items-center justify-center rounded-md",
          darkCard ? "bg-white/5" : "bg-zinc-950/5",
        )}
      >
        <Icon className="h-3 w-3 text-primary" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-medium">{item.label}</span>
        <span
          className={cn(
            "mt-0.5 line-clamp-2 block text-2xs",
            darkCard ? "text-zinc-100/60" : "text-zinc-900/60",
          )}
        >
          {item.description}
        </span>
      </span>
      {done ? (
        <span className="flex shrink-0 items-center gap-1 text-2xs opacity-60">
          <Check className="h-3 w-3 text-green-400" aria-hidden="true" />
          <span className="sr-only">Done</span>
        </span>
      ) : onOpen ? (
        <span className="shrink-0 text-2xs opacity-60">Show me ›</span>
      ) : null}
    </>
  );

  if (!onOpen) {
    return <div className="flex items-start gap-2.5 px-1 py-1.5">{content}</div>;
  }
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "flex w-full items-center gap-2.5 rounded-lg px-1 py-1.5 text-left transition-colors",
        darkCard ? "hover:bg-white/5" : "hover:bg-zinc-950/5",
      )}
    >
      {content}
    </button>
  );
}

/** One group on the goal browser's first screen. */
function GroupRow({
  group,
  doneCount,
  onOpen,
}: {
  group: TutorialGroup;
  doneCount: number;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center gap-3 rounded-lg border border-current/10 px-2.5 py-2 text-left transition-colors hover:bg-current/5"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-semibold">{group.title}</span>
        <span className="mt-0.5 block text-2xs opacity-60">{group.blurb}</span>
      </span>
      {doneCount > 0 && (
        <span className="shrink-0 text-2xs tabular-nums opacity-60">
          {`${doneCount} done`}
        </span>
      )}
      <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-50" aria-hidden="true" />
    </button>
  );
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

type TutorialView = "wizard" | "done" | "goals" | "group";

export function TutorialDialog({ restartKey = 0 }: { restartKey?: number }) {
  const { isTouch, isMobile } = useDevice();
  const basics = useMemo(() => getBeginnerChecklist(isTouch), [isTouch]);
  const userIsPro = useGraphStore((s) => s.tier === "pro");
  const groups = useMemo(() => getGoalGroups(isTouch, userIsPro), [isTouch, userIsPro]);
  const allGoalItems = useMemo(() => groups.flatMap((g) => g.items), [groups]);

  const doneList = useGraphStore((s) => s.tutorialBeginnerDone);
  const goalsDone = useGraphStore((s) => s.tutorialGoalsDone);
  const tutorialDismissed = useGraphStore((s) => s.tutorialDismissed);
  const tutorialStepId = useGraphStore((s) => s.tutorialStepId);

  const [open, setOpen] = useState(true);
  const [started, setStarted] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [forceOpen, setForceOpen] = useState(false);
  const [view, setView] = useState<TutorialView>("wizard");
  const [openGroupId, setOpenGroupId] = useState<TutorialGroupId | null>(null);
  const [goalsBack, setGoalsBack] = useState<"done" | "wizard">("done");
  const [suggestionOffset, setSuggestionOffset] = useState(0);
  const { ref, offset, onDragStart, resetOffset } = useDialogDrag();

  // Invert against the real page background: dark card on light pages,
  // light card on dark pages: including custom themes, which carry no
  // Tailwind `dark`/`light` class on <html>. (Hook must run before the
  // early returns below.)
  const darkCard = !useDarkBackground();

  // The card steps aside while a dialog (or the search palette, or the mobile
  // sidebar drawer) owns the screen, and returns to the same view when it
  // closes. The component stays mounted so ticks and auto-advance keep
  // running while it is out of sight.
  const yieldToPanel = useGraphStore(
    (s) => isAnyDialogOpen(s) || s.searchOpen || (isMobile && s.sidebarOpen),
  );

  // Restart when restartKey changes
  useEffect(() => {
    if (restartKey > 0) {
      useGraphStore.getState().resetTutorial();
      setOpen(true);
      setStarted(false);
      setMinimized(false);
      setForceOpen(false);
      setView("wizard");
      setOpenGroupId(null);
      setSuggestionOffset(0);
      resetOffset();
    }
  }, [restartKey, resetOffset]);

  // "What else I can do" from outside (sidebar, Settings, command palette):
  // open the goal browser directly, without replaying the core tour.
  useEffect(() => {
    const handleOpenGoals = () => {
      const s = useGraphStore.getState();
      const coreNow = basics.every((i) => s.tutorialBeginnerDone.includes(i.id));
      setForceOpen(true);
      setOpen(true);
      setMinimized(false);
      setStarted(true);
      setGoalsBack(coreNow ? "done" : "wizard");
      setView("goals");
      setOpenGroupId(null);
    };
    window.addEventListener(FEWER_OPEN_TUTORIAL_GOALS, handleOpenGoals);
    return () => window.removeEventListener(FEWER_OPEN_TUTORIAL_GOALS, handleOpenGoals);
  }, [basics]);

  // Un-minimize on any genuine open transition (e.g. the restart button reopens).
  useEffect(() => {
    if (open) setMinimized(false);
  }, [open]);

  // Auto-detect both lists in one pass per store change: core ticks land in
  // tutorialBeginnerDone, goal ticks in tutorialGoalsDone.
  useEffect(() => {
    const unsubscribe = useGraphStore.subscribe((state) => {
      const plain = state as unknown as Record<string, unknown>;
      for (const item of basics) {
        if (state.tutorialBeginnerDone.includes(item.id)) continue;
        if (isStepComplete(plain, item, state.tutorialBeginnerDone)) {
          useGraphStore.getState().markTutorialBeginnerStep(item.id);
        }
      }
      for (const item of allGoalItems) {
        if (state.tutorialGoalsDone.includes(item.id)) continue;
        if (isStepComplete(plain, item, state.tutorialGoalsDone)) {
          useGraphStore.getState().markTutorialGoal(item.id);
        }
      }
    });
    return () => unsubscribe();
  }, [basics, allGoalItems]);

  const resuming = tutorialStepId !== null || doneList.length > 0;
  const showWelcome = !started && !resuming;

  const currentId = resolveStartStep(basics, tutorialStepId, doneList);
  const stepIndex = Math.max(0, basics.findIndex((i) => i.id === currentId));
  const current = basics[stepIndex];
  const coreDone = basics.every((i) => doneList.includes(i.id));
  const doneCount = basics.filter((i) => doneList.includes(i.id)).length;

  const openGroup = groups.find((g) => g.id === openGroupId) ?? null;
  const activeView: TutorialView =
    view === "goals"
      ? "goals"
      : view === "group" && openGroup
        ? "group"
        : coreDone
          ? "done"
          : "wizard";

  const suggestion = pickSuggestion(allGoalItems, goalsDone, suggestionOffset);

  const openGoals = (back: "done" | "wizard") => {
    setGoalsBack(back);
    setOpenGroupId(null);
    setView("goals");
  };

  // Spotlight on the current step's control, when it is on screen.
  const box = useTargetBox(
    showWelcome || activeView !== "wizard" || minimized ? null : current?.targetSelector,
    true,
  );

  const manualNavAtRef = useRef(0);
  const prevDoneRef = useRef<string[]>([]);

  // Auto-advance when the visible step's tick lands.
  useEffect(() => {
    const prev = prevDoneRef.current;
    prevDoneRef.current = doneList;
    if (showWelcome || activeView !== "wizard") return;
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
  }, [doneList, current, basics, activeView, showWelcome]);

  const handleDismiss = () => {
    useGraphStore.getState().setTutorialDismissed();
    setOpen(false);
    setForceOpen(false);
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

  // A panel that is not the tutorial's own owns the screen: get out of its way.
  if (yieldToPanel) {
    return null;
  }
  // If dismissed or local closed (and not minimized: pill renders below), show nothing.
  if (!open && !minimized) {
    return null;
  }
  if (!forceOpen && shouldAutoDismiss(tutorialDismissed, restartKey)) {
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
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 backdrop-blur-md p-4"
          // Parent `body` gets `pointer-events: none` while any Radix modal
          // dialog is open (outside-click shielding). This portal lives
          // outside that tree, so re-enable clicks to keep z + click priority
          // identical.
          style={{ pointerEvents: "auto" }}
        >
  <div
    ref={ref}
    className="w-full max-w-[380px] max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain rounded-3xl border border-primary/40 bg-card/90 p-6 shadow-2xl shadow-primary/25 backdrop-blur-2xl transition-[colors,transform] animate-in fade-in zoom-in-95 duration-200"
    style={offset ? { transform: `translate(${offset.x}px, ${offset.y}px)` } : undefined}
  >
    
    {/* Header & Logo */}
    <div className="flex items-start justify-between gap-3 mb-4">
      <Logo size={44} showText className="[&>img]:shadow-lg [&>img]:shadow-orange-500/20" />
      {/* A welcome card covering a small viewport is a wall: let it be moved
          out of the way or tucked into the pill, like the checklist card. */}
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onPointerDown={onDragStart}
          aria-label="Drag tutorial to move it"
          title="Drag to move"
          className="cursor-grab touch-none rounded p-2.5 min-hit text-muted-foreground/40 transition-colors hover:text-muted-foreground active:cursor-grabbing"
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
          className="rounded p-2.5 min-hit text-muted-foreground/40 transition-colors hover:text-foreground"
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

      <button
        type="button"
        onClick={() => {
          setStarted(true);
          openGoals("wizard");
        }}
        className="block w-full py-1 text-center text-2xs text-muted-foreground/60 hover:text-foreground transition-colors"
      >
        Already know the basics? What else I can do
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
          className="pointer-events-none fixed z-[39] rounded-xl border-2 border-primary ring-4 ring-primary/25 transition-[left,top,width,height] duration-200 motion-safe:animate-pulse"
          style={{
            left: box.left - 4,
            top: box.top - 4,
            width: box.width + 8,
            height: box.height + 8,
          }}
        />
      )}

      <div
        data-tutorial-card=""
        className={cn(
          "fixed bottom-5 left-1/2 -translate-x-1/2 w-[calc(100vw-2rem)] sm:w-[400px] overflow-y-auto overscroll-contain rounded-2xl border border-primary/50 p-4 shadow-2xl shadow-primary/25 backdrop-blur-xl animate-[tutorial-pop-in_0.45s_cubic-bezier(0.16,1,0.3,1)]",
          // The goal browser is a list, not a step: cap it so it stays a card
          // instead of a full-height slab over the canvas.
          activeView === "goals" || activeView === "group"
            ? "max-h-[min(60dvh,520px)]"
            : "max-h-[calc(100dvh-2.5rem)]",
          darkCard ? "bg-zinc-950/95 text-zinc-100" : "bg-white/95 text-zinc-900",
        )}
        style={{
          // Below the dialog layer (overlay and content are z-50): an
          // untracked dialog still paints over the card.
          zIndex: 40,
          pointerEvents: "auto",
          transform: offset ? `translate(${offset.x}px, ${offset.y}px)` : undefined,
        }}
        ref={ref}
      >
        <div className="flex items-center justify-between gap-2 mb-3">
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
            className="rounded p-2.5 min-hit text-current opacity-40 transition-opacity hover:opacity-100"
            title="Minimize"
          >
            <Minus className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            className="rounded p-2.5 min-hit text-current opacity-40 transition-opacity hover:opacity-100"
            aria-label="Close tutorial"
            title="Close"
          >
            <X className="h-3 w-3" />
          </button>
        </div>

        {activeView === "wizard" && (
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
        )}

        {activeView === "done" && (
          /* ── Completion ── */
          <div className="space-y-3">
            <div>
              <p className="text-xs font-bold">You&apos;re set</p>
              <p className="mt-0.5 text-2xs opacity-60">
                The core moves are done. Everything else is optional.
              </p>
            </div>

            {suggestion && (
              <div className="rounded-lg border border-current/10 p-2">
                <p className="mb-1 px-1 text-2xs font-semibold uppercase tracking-wider opacity-50">
                  Try next
                </p>
                <GoalRow
                  item={suggestion}
                  done={false}
                  darkCard={darkCard}
                  onOpen={
                    suggestion.reveal
                      ? () => runReveal(suggestion.reveal!)
                      : undefined
                  }
                />
                <div className="mt-1 flex justify-end px-1">
                  <button
                    type="button"
                    onClick={() => setSuggestionOffset((o) => o + 1)}
                    className="rounded px-1.5 py-0.5 text-2xs font-medium opacity-60 transition-opacity hover:opacity-100"
                  >
                    Another
                  </button>
                </div>
              </div>
            )}

            <Button
              type="button"
              size="sm"
              className="w-full text-2xs bg-gradient-to-r from-primary to-primary text-primary-foreground"
              onClick={handleDismiss}
            >
              <Check className="h-3 w-3 mr-1" />
              Done
            </Button>

            <div className="flex items-center justify-center gap-2 text-2xs">
              <button
                type="button"
                onClick={() => useGraphStore.getState().setShortcutsOpen(true)}
                className="opacity-60 transition-opacity hover:opacity-100 hover:underline"
              >
                Shortcuts
              </button>
              <span aria-hidden="true" className="opacity-30">·</span>
              <button
                type="button"
                onClick={() => window.open("/docs", "_blank", "noreferrer")}
                className="opacity-60 transition-opacity hover:opacity-100 hover:underline"
              >
                Docs
              </button>
              <span aria-hidden="true" className="opacity-30">·</span>
              <button
                type="button"
                onClick={() => openGoals("done")}
                className="opacity-60 transition-opacity hover:opacity-100 hover:underline"
              >
                What else I can do?
              </button>
            </div>
          </div>
        )}

        {activeView === "goals" && (
          /* ── Goal browser: group list ── */
          <div className="space-y-3" aria-live="polite">
            <button
              type="button"
              onClick={() => setView(goalsBack)}
              className="text-2xs opacity-60 transition-opacity hover:opacity-100"
            >
              ← Back
            </button>
            <p className="text-xs font-bold">What else I can do?</p>
            <div className="space-y-1.5">
              {groups.map((group) => (
                <GroupRow
                  key={group.id}
                  group={group}
                  doneCount={group.items.filter((i) => goalsDone.includes(i.id)).length}
                  onOpen={() => {
                    setOpenGroupId(group.id);
                    setView("group");
                  }}
                />
              ))}
            </div>
          </div>
        )}

        {activeView === "group" && openGroup && (
          /* ── Goal browser: one group ── */
          <div className="space-y-3" aria-live="polite">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setView("goals")}
                className="text-2xs opacity-60 transition-opacity hover:opacity-100"
              >
                ← Back
              </button>
              <a
                href={openGroup.docsHref}
                target="_blank"
                rel="noreferrer"
                className="text-2xs opacity-60 transition-opacity hover:opacity-100"
              >
                Read the guide
              </a>
            </div>
            <p className="text-xs font-bold">{openGroup.title}</p>
            <div className="space-y-0.5">
              {openGroup.items.map((item) => (
                <GoalRow
                  key={item.id}
                  item={item}
                  done={goalsDone.includes(item.id)}
                  darkCard={darkCard}
                  onOpen={item.reveal ? () => runReveal(item.reveal!) : undefined}
                />
              ))}
            </div>
          </div>
        )}

        {activeView === "wizard" && (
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
                  onClick={() => handleMarkDone(current.id)}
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