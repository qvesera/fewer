/**
 * Single source of truth for sidebar section metadata.
 * Used by Sidebar (docked in sidebar) and DockArea (docked as column) so both
 * render from the same catalog. Availability is checked at render time, 
 * columns show an "unavailable" empty state instead of vanishing.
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
} from "lucide-react";
import type { AreaEditor } from "@/lib/fewer/panelLayout";
import { can } from "@/lib/fewer/tiers";

export interface SectionMeta {
  id: AreaEditor;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  /** Check availability against live store state snapshot. */
  available: (s: Record<string, any>) => boolean;
}

export const SECTION_CATALOG: SectionMeta[] = [
  {
    id: "file",
    title: "File & Actions",
    icon: HardDrive,
    available: () => true,
  },
  {
    id: "directories",
    title: "Your Directories",
    icon: FolderOpen,
    available: (s) => !!s.tier && s.tier !== "guest",
  },
  {
    id: "layout",
    title: "Layout",
    icon: SlidersHorizontal,
    available: () => true,
  },
  {
    id: "edges",
    title: "Connections & Style",
    icon: Spline,
    available: () => true,
  },
  {
    id: "hidden",
    title: "Hidden Cards",
    icon: EyeOff,
    available: (s) => s.hiddenIds.length > 0 || (s.activeLeafHiddenIds ?? 0) > 0,
  },
  {
    // T-383: canvases Clear Canvas removed, kept on this device (IndexedDB)
    // and never uploaded. Only offered while something is actually kept.
    id: "deleted",
    title: "Recently Deleted",
    icon: History,
    available: (s) => (s.clearedSnapshots?.length ?? 0) > 0,
  },
  {
    id: "tags",
    title: "Tags",
    icon: TagIcon,
    available: (s) => s.tier === "pro" && s.nodes.length > 0,
  },
  {
    // T-272: automation rules (if/then). Pro, like tags, because they tag.
    // Gated through can() like the sidebar and the palette, so the minimum
    // tier lives in one place (tiers.ts).
    id: "rules",
    title: "Rules",
    icon: Workflow,
    available: (s) => can("rules", s.tier),
  },
  {
    id: "analytics",
    title: "Graph Analytics",
    icon: Layers,
    available: (s) => s.tier === "pro" && s.nodes.length > 0,
  },
  {
    // T-291: ranked folder/file bytes plus the card-sizing switch. Free in the
    // sidebar like File/Hidden; docking it follows the panel workspace tier.
    id: "usage",
    title: "Disk Usage",
    icon: Database,
    available: (s) => s.nodes.length > 0 && !!s.hasSizes,
  },
];

/** Section ids that are always "in sidebar": too core to dock. */
export const NON_DOCKABLE_SECTIONS: Set<string> = new Set();

export function sectionMetaById(id: AreaEditor): SectionMeta | undefined {
  return SECTION_CATALOG.find((s) => s.id === id);
}

