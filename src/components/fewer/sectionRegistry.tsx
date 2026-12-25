/**
 * Single source of truth for sidebar section metadata.
 * Used by Sidebar (docked in sidebar) and DockArea (docked as column) so both
 * render from the same catalog.
 *
 * Two separate questions, on purpose:
 * - `available` is the CAPABILITY gate (tier / sign-in). Only this gates a
 *   dock column: a panel the account can use always opens and shows its own
 *   empty state when there is nothing in it yet.
 * - `hasContent` is "is there anything to show right now". The sidebar keeps
 *   its "no empty section to scroll past" rule on this; a dock column ignores it.
 */
"use client";

import {
  HardDrive,
  FolderOpen,
  SlidersHorizontal,
  Spline,
  EyeOff,
  History,
  Tag as TagIcon,
  Workflow,
  Layers,
  Database,
  Images,
} from "lucide-react";
import type { AreaEditor } from "@/lib/fewer/panelLayout";
import { can } from "@/lib/fewer/tiers";

export interface SectionMeta {
  id: AreaEditor;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  /** Can this account use the section at all (tier / sign-in)? */
  available: (s: Record<string, any>) => boolean;
  /** Anything to show right now? Sidebar-only; dock columns render regardless. */
  hasContent: (s: Record<string, any>) => boolean;
  /** Short hint for the editor-type menu when `available` is false. */
  requires?: string;
}

export const SECTION_CATALOG: SectionMeta[] = [
  {
    id: "file",
    title: "File & Actions",
    icon: HardDrive,
    available: () => true,
    hasContent: () => true,
  },
  {
    id: "directories",
    title: "Your Directories",
    icon: FolderOpen,
    available: (s) => !!s.tier && s.tier !== "guest",
    hasContent: (s) => !!s.tier && s.tier !== "guest",
    requires: "Sign in",
  },
  {
    // T-278: public community gallery listing (graphs and themes). Browsing and
    // opening a graph are signed-out friendly; applying or saving a theme is
    // gated inside the panel. Async content, so `hasContent` is always true and
    // the panel renders its own empty/error state.
    id: "gallery",
    title: "Gallery",
    icon: Images,
    available: () => true,
    hasContent: () => true,
  },
  {
    id: "layout",
    title: "Layout",
    icon: SlidersHorizontal,
    available: () => true,
    hasContent: () => true,
  },
  {
    id: "edges",
    title: "Connections & Style",
    icon: Spline,
    available: () => true,
    hasContent: () => true,
  },
  {
    id: "hidden",
    title: "Hidden Cards",
    icon: EyeOff,
    available: () => true,
    hasContent: (s) => s.hiddenIds.length > 0 || (s.activeLeafHiddenIds ?? 0) > 0,
  },
  {
    // T-383: canvases Clear Canvas removed, kept on this device (IndexedDB)
    // and never uploaded. The sidebar only offers it while something is kept;
    // a dock column always opens and the panel says "Nothing here" when empty.
    id: "deleted",
    title: "Recently Deleted",
    icon: History,
    available: () => true,
    hasContent: (s) => (s.clearedSnapshots?.length ?? 0) > 0,
  },
  {
    id: "tags",
    title: "Tags",
    icon: TagIcon,
    available: (s) => can("tags", s.tier),
    hasContent: (s) => s.nodes.length > 0,
    requires: "Pro",
  },
  {
    // T-272: automation rules (if/then). Pro, like tags, because they tag.
    // Gated through can() like the sidebar and the palette, so the minimum
    // tier lives in one place (tiers.ts).
    id: "rules",
    title: "Rules",
    icon: Workflow,
    available: (s) => can("rules", s.tier),
    hasContent: (s) => can("rules", s.tier),
    requires: "Pro",
  },
  {
    id: "analytics",
    title: "Graph Analytics",
    icon: Layers,
    available: (s) => can("graphAnalytics", s.tier),
    hasContent: (s) => s.nodes.length > 0,
    requires: "Pro",
  },
  {
    // T-291: ranked folder/file bytes plus the card-sizing switch. Free in the
    // sidebar like File/Hidden; docking it follows the panel workspace tier.
    id: "usage",
    title: "Disk Usage",
    icon: Database,
    available: () => true,
    hasContent: (s) => s.nodes.length > 0 && !!s.hasSizes,
  },
];

/** Section ids that are always "in sidebar": too core to dock. */
export const NON_DOCKABLE_SECTIONS: Set<string> = new Set();

export function sectionMetaById(id: AreaEditor): SectionMeta | undefined {
  return SECTION_CATALOG.find((s) => s.id === id);
}

