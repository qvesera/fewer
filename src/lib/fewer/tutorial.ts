import type { ComponentType } from "react";
import {
  Sparkles,
  Layers,
  MousePointerClick,
  Search,
  Keyboard,
  Download,
  FolderOpen,
  Pencil,
  Command,
  LayoutGrid,
  EyeOff,
  Boxes,
  Tag,
  Palette,
  Cloud,
  Workflow,
  Columns2,
  FileCode,
} from "lucide-react";
import { leafCount, type PanelNode } from "./panelTree";

/* -------------------------------------------------------------------------- */
/*  Types                                                                     */
/* -------------------------------------------------------------------------- */

export type TutorialGroupId = "basics" | "shape" | "keep";

export type TutorialReveal =
  | "import"
  | "search"
  | "export"
  | "shortcuts"
  | "palette"
  | "layout"
  | "theme"
  | "rules"
  | "settings"
  | "account"
  | "share";

export interface TutorialChecklistItem {
  id: string;
  group: TutorialGroupId;
  label: string;
  description: string;
  icon: ComponentType<{ className?: string }>;
  /** Exact-match store watch (core steps). null = manual check. */
  watchState?: { key: string; value: unknown } | null;
  /** Predicate over store state plus `tutorialBaseline`. Wins over watchState. */
  when?: (state: Record<string, unknown>) => boolean;
  /** CSS selector for the spotlight ring. null = no highlight. */
  targetSelector?: string | null;
  /** What "Show me" does when the target is not on screen. */
  reveal?: TutorialReveal;
  /** Gated feature: badged for non-Pro users. */
  tier?: "pro";
  /** Keyboard-only goal: dropped on touch devices. */
  desktopOnly?: boolean;
}

export interface TutorialGroup {
  id: TutorialGroupId;
  title: string;
  docsHref: string;
  items: TutorialChecklistItem[];
}

/** Captured when the tutorial card opens: the "changed since" yardstick. */
export interface TutorialBaseline {
  dataSource: unknown;
  direction: unknown;
}

export interface ContextualTip {
  id: string;
  title: string;
  message: string;
  /** Anchor selector for the bubble, or null for a corner bubble. */
  featureSelector: string | null;
  when: (state: Record<string, unknown>) => boolean;
}

type S = Record<string, unknown>;

const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const baselineOf = (s: S): TutorialBaseline | null =>
  (s.tutorialBaseline as TutorialBaseline | null | undefined) ?? null;
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null;

function basicsItems(isTouch: boolean): TutorialChecklistItem[] {
  return [
    {
      id: "load-sample",
      group: "basics",
      label: "Load a sample project",
      description: isTouch
        ? "Tap 'Load Sample' to explore a pre-built directory tree"
        : "Click 'Load Sample' to explore a pre-built directory tree",
      icon: Sparkles,
      watchState: { key: "dataSource", value: "sample" },
      targetSelector: '[data-tutorial="sample-button"]',
      reveal: "import",
    },
    {
      id: "explore-nodes",
      group: "basics",
      label: "Explore folder & file nodes",
      description: isTouch
        ? "Tap any card to select it. Folders show children inside."
        : "Click any card to select it. Folders show children inside.",
      icon: Layers,
      watchState: { key: "selectedNodeIds", value: null },
      targetSelector: null,
    },
    {
      id: "right-click",
      group: "basics",
      label: isTouch ? "Long-press for actions" : "Right-click for actions",
      description: isTouch
        ? "Long-press a card for the menu. Explore file, folder and canvas actions"
        : "Right-click for the menu. Explore file, folder and canvas actions",
      icon: MousePointerClick,
      watchState: { key: "rightClickDetected", value: true },
      targetSelector: null,
    },
    {
      id: "search",
      group: "basics",
      label: "Search the graph",
      description: isTouch
        ? "Tap the search icon to find cards by name or path"
        : "Press Ctrl+F to find cards by name or path, or type a glob like *.svg",
      icon: Search,
      watchState: { key: "searchOpen", value: true },
      targetSelector: '[data-tutorial="palette"]',
      reveal: "search",
    },
    {
      id: "shortcuts",
      group: "basics",
      label: "View keyboard shortcuts",
      description: "Press Ctrl+I to see every shortcut in one place",
      icon: Keyboard,
      watchState: { key: "shortcutsOpen", value: true },
      targetSelector: null,
      desktopOnly: true,
      reveal: "shortcuts",
    },
    {
      id: "export",
      group: "basics",
      label: "Export your graph",
      description: isTouch
        ? "Tap Export to save the graph as an image, a script or data"
        : "Press Ctrl+E to export as an image, a script or data",
      icon: Download,
      watchState: { key: "exportOpen", value: true },
      targetSelector: '[data-tutorial="export"]',
      reveal: "export",
    },
  ];
}

function shapeItems(isTouch: boolean): TutorialChecklistItem[] {
  return [
    {
      id: "import-source",
      group: "shape",
      label: "Open your own data",
      description: isTouch
        ? "Import a folder, a file, a URL or a ZIP from the sidebar"
        : "Import a folder, a file, a URL, a repo or a ZIP from the sidebar",
      icon: FolderOpen,
      when: (s) => {
        const b = baselineOf(s);
        return b !== null && s.dataSource !== b.dataSource;
      },
      targetSelector: '[data-tutorial="import"]',
      reveal: "import",
    },
    {
      id: "edit-card",
      group: "shape",
      label: "Edit a card",
      description: isTouch
        ? "Long-press to rename, add or delete a card. Ctrl+Z undoes it"
        : "Press F2 to rename, Alt+N to add, Delete to remove. Ctrl+Z undoes any edit",
      icon: Pencil,
      when: (s) => s.renamingId !== null || arr(s.past).length > 0,
    },
    {
      id: "keyboard-nav",
      group: "shape",
      label: "Navigate by keyboard",
      description: "Arrow keys walk parent, child and sibling. Space fits the whole graph",
      icon: Keyboard,
      desktopOnly: true,
    },
    {
      id: "command-palette",
      group: "shape",
      label: "Open the command palette",
      description: "Press Ctrl+K to run any action or change a setting",
      icon: Command,
      when: (s) => s.commandPaletteOpen === true,
      targetSelector: '[data-tutorial="palette"]',
      reveal: "palette",
    },
    {
      id: "layout-organize",
      group: "shape",
      label: "Change the layout",
      description: "Ctrl+L cycles direction, Alt+R re-lays it out, Space fits it",
      icon: LayoutGrid,
      when: (s) => {
        const b = baselineOf(s);
        return b !== null && s.direction !== b.direction;
      },
      targetSelector: '[data-tutorial="layout"]',
      reveal: "layout",
    },
    {
      id: "hide-show",
      group: "shape",
      label: "Hide and reveal cards",
      description: "Press H to hide a card, Shift+H brings everything back",
      icon: EyeOff,
      when: (s) => arr(s.independentlyHiddenIds).length > 0,
      targetSelector: '[data-tutorial="hidden-chip"]',
    },
    {
      id: "groups",
      group: "shape",
      label: "Group cards",
      description: "Select two or more, right-click, then Group N Items",
      icon: Boxes,
      when: (s) => arr(s.groups).length > 0,
    },
    {
      id: "tags",
      group: "shape",
      label: "Tag a card",
      description: "Right-click a card, Tags, then pick or create one",
      icon: Tag,
      when: (s) =>
        arr(s.nodes).some(
          (n) => isRecord(n) && isRecord(n.data) && arr(n.data.tagIds).length > 0,
        ),
      tier: "pro",
    },
    {
      id: "export-script",
      group: "shape",
      label: "Export a script",
      description: "In Export, pick Script to rebuild these folders, or Changes to replay edits",
      icon: FileCode,
      when: (s) => {
        const fmt = (s.exportSettings as { format?: string } | undefined)?.format;
        return fmt === "script" || fmt === "changes";
      },
      targetSelector: '[data-tutorial="export"]',
      reveal: "export",
    },
  ];
}

function keepItems(): TutorialChecklistItem[] {
  return [
    {
      id: "save-account",
      group: "keep",
      label: "Save to your account",
      description: "Sign in, then press Alt+S to keep this graph across devices",
      icon: Cloud,
      when: (s) => s.currentDirectory !== null && s.currentDirectory !== undefined,
      reveal: "account",
    },
    {
      id: "share-link",
      group: "keep",
      label: "Share a link",
      description: "Share sends a link. The reader needs no account",
      icon: Sparkles,
      when: (s) => s.shareOpen === true,
      reveal: "share",
    },
    {
      id: "theme",
      group: "keep",
      label: "Change the theme",
      description: "Settings, Appearance, or open the theme editor to set every colour",
      icon: Palette,
      when: (s) => s.themeMode === "custom" || s.themeEditorOpen === true,
      reveal: "theme",
    },
    {
      id: "rules",
      group: "keep",
      label: "Automate with rules",
      description: "Rules tag or move cards for you. Run them from the sidebar",
      icon: Workflow,
      when: (s) => arr(s.ruleSets).length > 0,
      tier: "pro",
      reveal: "rules",
    },
    {
      id: "watch",
      group: "keep",
      label: "Watch a folder",
      description: "Settings, Watched: a daily email when a public index changes",
      icon: Search,
      tier: "pro",
      reveal: "settings",
    },
    {
      id: "panes",
      group: "keep",
      label: "Split the canvas",
      description: "Drag a section to a screen edge to compare two views side by side",
      icon: Columns2,
      when: (s) => {
        const tree = s.panelTree as PanelNode | undefined;
        return tree ? leafCount(tree) > 1 : false;
      },
      tier: "pro",
    },
  ];
}

/* -------------------------------------------------------------------------- */
/*  Public checklist accessors                                                */
/* -------------------------------------------------------------------------- */

function filterForDevice(
  items: TutorialChecklistItem[],
  isTouch: boolean,
): TutorialChecklistItem[] {
  return isTouch ? items.filter((item) => !item.desktopOnly) : items;
}

/** The core tour: 6 steps on desktop, 5 on touch. */
export function getBeginnerChecklist(isTouch = false): TutorialChecklistItem[] {
  return filterForDevice(basicsItems(isTouch), isTouch);
}

/** The core tour plus the optional groups, each device-filtered. */
export function getTutorialGroups(isTouch = false): TutorialGroup[] {
  return [
    {
      id: "basics",
      title: "Open & look around",
      docsHref: "/docs/getting-started",
      items: filterForDevice(basicsItems(isTouch), isTouch),
    },
    {
      id: "shape",
      title: "Shape it",
      docsHref: "/docs/graph-features",
      items: filterForDevice(shapeItems(isTouch), isTouch),
    },
    {
      id: "keep",
      title: "Keep & share",
      docsHref: "/docs/import-export",
      items: filterForDevice(keepItems(), isTouch),
    },
  ];
}

/* -------------------------------------------------------------------------- */
/*  Contextual tips (shown once, after the tour is dismissed)                 */
/* -------------------------------------------------------------------------- */

export const CONTEXTUAL_TIPS: ContextualTip[] = [
  {
    id: "multi-select",
    title: "Batch actions",
    message:
      "With two or more cards selected, right-click for rename, move, group, tag and delete.",
    featureSelector: null,
    when: (s) => arr(s.selectedNodeIds).length >= 2,
  },
  {
    id: "export-formats",
    title: "More than an image",
    message:
      "Export also writes a shell script that recreates these folders, and Changes that replays your edits on disk.",
    featureSelector: null,
    when: (s) => s.exportOpen === true,
  },
  {
    id: "group-pill",
    title: "Collapse a group",
    message: "The group header folds it to a pill. Drag the pill to move the whole group.",
    featureSelector: null,
    when: (s) => arr(s.groups).length > 0,
  },
  {
    id: "hidden-cards",
    title: "Nothing is deleted",
    message:
      "Hidden cards come back from the chip at the top right, or Shift+H for everything.",
    featureSelector: '[data-tutorial="hidden-chip"]',
    when: (s) => arr(s.independentlyHiddenIds).length > 0,
  },
  {
    id: "share-link-guest",
    title: "A link needs no account",
    message: "Signing in adds saved graphs, version history and synced settings.",
    featureSelector: null,
    when: (s) => s.shareOpen === true && s.tier === "guest",
  },
];

/* -------------------------------------------------------------------------- */
/*  Demo CSS keyframes                                                        */
/* -------------------------------------------------------------------------- */

export const DEMO_KEYFRAMES = `
@keyframes tutorial-pop-in {
  0% { opacity: 0; transform: translateY(24px) scale(0.95); }
  100% { opacity: 1; transform: translateY(0) scale(1); }
}
`;

/* -------------------------------------------------------------------------- */
/*  Constants                                                                 */
/* -------------------------------------------------------------------------- */

export const TUTORIAL_STORAGE_KEY = "fewer-tutorial-dismissed";
export const TUTORIAL_BEGINNER_DONE_KEY = "fewer-tutorial-beginner-done";
export const TUTORIAL_STEP_KEY = "fewer-tutorial-step";
export const TUTORIAL_TIPS_KEY = "fewer-tutorial-tips-seen";