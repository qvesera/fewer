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
  EyeOff,
  Tag as TagIcon,
  Workflow,
  Layers,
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
    title: "Files & Import",
    icon: HardDrive,
    available: () => true,
    hasContent: () => true,
  },
  {
    // T-412: one pane for everything kept rather than edited. Saved Graphs,
    // Gallery and Recently Deleted are its three tabs (SavedPanel); the Gallery
    // is open to signed-out visitors and each tab renders its own empty state,
    // so there is no tier gate on the section itself.
    id: "directories",
    title: "Saved",
    icon: FolderOpen,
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
    id: "hidden",
    title: "Hidden Cards",
    icon: EyeOff,
    available: () => true,
    hasContent: (s) => s.hiddenIds.length > 0 || (s.activeLeafHiddenIds ?? 0) > 0,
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
    // T-411: Graph Stats absorbed Disk Usage (one single-column panel: counts,
    // categories, tags, the disk-usage ranking and the sizing switch). Free,
    // and free of a tier gate like the Disk Usage pane was: a graph with
    // nodes has something to show.
    id: "analytics",
    title: "Graph Stats",
    icon: Layers,
    available: () => true,
    hasContent: (s) => s.nodes.length > 0,
  },
];

/** Section ids that are always "in sidebar": too core to dock. */
export const NON_DOCKABLE_SECTIONS: Set<string> = new Set();

export function sectionMetaById(id: AreaEditor): SectionMeta | undefined {
  return SECTION_CATALOG.find((s) => s.id === id);
}

