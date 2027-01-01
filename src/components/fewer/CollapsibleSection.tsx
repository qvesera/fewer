"use client";

import { createContext, useContext, useState, useEffect, useRef } from "react";
import { ChevronRight } from "lucide-react";
import { GripVertical } from "lucide-react";
import { cn } from "@/lib/utils";
import { InfoTip } from "./InfoTip";

/**
 * Open state of the enclosing CollapsibleSection, for a body that would rather
 * not do expensive work while nobody can see it. Defaults to true so a panel
 * rendered without the shell (a dock area) behaves normally.
 *
 * The shell keeps its children MOUNTED while folded (the collapse is a
 * grid-rows transition), so "closed" has to be told to a body, it can't be
 * inferred from the absence of children.
 */
const SectionOpenContext = createContext(true);

export function useSectionOpen(): boolean {
  return useContext(SectionOpenContext);
}

/**
 * Collapsible sidebar panel shell: ghost-button header (chevron + icon + title + optional badge) over a grid-rows animated body. Shared by Sidebar and any other panel that needs the same disclosure affordance.
 */
export function CollapsibleSection({
  title,
  icon: Icon,
  defaultOpen = false,
  open: controlledOpen,
  onOpenChange,
  badge,
  forceOpen,
  dragHandleProps,
  headerAction,
  info,
  children,
}: {
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  defaultOpen?: boolean;
  /** Controlled open state (optional). When set, the shell no longer owns it. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  badge?: string;
  forceOpen?: number;
  /** Small control rendered beside the header (e.g. "Show all"), outside the toggle. */
  headerAction?: React.ReactNode;
  /** When provided, renders a grip handle before the chevron for drag-to-dock/reorder. */
  dragHandleProps?: React.HTMLAttributes<HTMLButtonElement | HTMLDivElement>;
  /** A sentence explaining the section, shown on hover/focus of an info icon (T-172). */
  info?: React.ReactNode;
  children: React.ReactNode;
}) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = (next: boolean) => {
    if (controlledOpen === undefined) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };
  const sectionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (forceOpen !== undefined && forceOpen > 0) {
      if (controlledOpen === undefined) setUncontrolledOpen(true);
    }
  }, [forceOpen, controlledOpen]);

  return (
    <section 
      ref={sectionRef} 
      className="group/section w-full min-w-0 max-w-full shrink-0 overflow-hidden rounded-2xl border border-border/30 bg-card/10 transition-colors duration-200 hover:border-border/60 focus-within:border-border/80"
    >
      {/* The header splits so the info tip (T-172) is a sibling of the
          disclosure button, not another thing nested inside it: the clickable
          area keeps every child it had - grip, chevron, icon, title, badge -
          and the tip only sits inside the section's own padding. */}
      <div className="flex items-center">
      <div
        role="button"
        tabIndex={0}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpen(!open); } }}
        aria-expanded={open}
        className="flex flex-1 min-w-0 items-center gap-2 p-3 h-auto text-xs font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground hover:bg-transparent transition-colors rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary justify-start"
      >
        {dragHandleProps && (
          <button
            data-drag-handle
            aria-label={`Reorder ${title}`}
            {...dragHandleProps}
            onClick={(e) => e.stopPropagation()}
            className="relative cursor-grab active:cursor-grabbing shrink-0 -ml-1 p-0.5 rounded hover:bg-muted/50 touch-none opacity-0 transition-opacity group-hover/section:opacity-100 group-focus-within/section:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100 after:absolute after:content-[''] after:-inset-y-2.5 after:-left-2.5 after:right-0"
          >
            <GripVertical className="h-3.5 w-3.5 text-muted-foreground/50" />
          </button>
        )}
        <ChevronRight className={cn("h-3.5 w-3.5 transition-transform duration-200 text-muted-foreground/70 shrink-0", open && "rotate-90")} />
        <Icon className="h-4 w-4 shrink-0 text-primary/80" />
        <span className="truncate flex-1 text-left">{title}</span>
        {badge && (
          <span className="ml-auto shrink-0 rounded-full bg-secondary px-2 py-0.5 text-2xs font-medium text-secondary-foreground">
            {badge}
          </span>
        )}
      </div>
      {headerAction && <div className="shrink-0 pr-1">{headerAction}</div>}
      {info && (
        <div className="shrink-0 pr-2.5 opacity-0 transition-opacity group-hover/section:opacity-100 group-focus-within/section:opacity-100 [@media(hover:none)]:opacity-100">
          <InfoTip label={title}>{info}</InfoTip>
        </div>
      )}
      </div>
      <div
        className={cn(
          "grid w-full min-w-0 transition-[grid-template-rows,opacity,translate] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]",
          open 
            ? "grid-rows-[1fr] opacity-100 translate-y-0 pb-3" 
            : "grid-rows-[0fr] opacity-0 -translate-y-1 pointer-events-none pb-0"
        )}
      >
        <div className="w-full min-w-0 min-h-0 overflow-hidden px-3">
          <SectionOpenContext.Provider value={open}>
            <div className="flex flex-col gap-3 pt-1 w-full min-w-0">{children}</div>
          </SectionOpenContext.Provider>
        </div>
      </div>
    </section>
  );
}

/**
 * Mount/unmount wrapper for animated show/hide: renders children only while a
 * show/hide transition is in flight, sliding open via grid-template-rows.
 * `delay` staggers the entrance when several sections animate together.
 */
export function AnimatedConditional({
  show,
  delay = 0,
  children,
}: {
  show: boolean;
  delay?: number;
  children: React.ReactNode;
}) {
  const [shouldRender, setShouldRender] = useState(show);
  const [isAnimatingIn, setIsAnimatingIn] = useState(false);

  useEffect(() => {
    let timer: NodeJS.Timeout;

    if (show) {
      setShouldRender(true);
      const frame = requestAnimationFrame(() => {
        setIsAnimatingIn(true);
      });
      return () => cancelAnimationFrame(frame);
    } else {
      setIsAnimatingIn(false);
      timer = setTimeout(() => setShouldRender(false), 250);
      return () => clearTimeout(timer);
    }
  }, [show]);

  if (!shouldRender) return null;

  const active = show && isAnimatingIn;

  return (
    <div
      // Added `shrink-0` to the animated wrapper
      className={cn(
        "grid w-full min-w-0 shrink-0 transition-[grid-template-rows,opacity,scale] duration-250 ease-in-out",
        active
          ? "grid-rows-[1fr] opacity-100 scale-y-100"
          : "grid-rows-[0fr] opacity-0 scale-y-95 pointer-events-none"
      )}
      style={{ transitionDelay: active ? `${delay}ms` : "0ms" }}
    >
      <div className="w-full min-w-0 min-h-0 overflow-hidden">{children}</div>
    </div>
  );
}
