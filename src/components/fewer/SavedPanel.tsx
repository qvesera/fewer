"use client";

import { useEffect, useState } from "react";
import { SlidingToggle } from "@/components/ui/sliding-toggle";
import { SavedGraphsPanel } from "./SavedGraphsPanel";
import { GalleryPanel } from "./GalleryPanel";
import { RecentlyDeletedPanel } from "./RecentlyDeletedPanel";

/**
 * Saved pane (T-412): the one section for everything kept rather than edited.
 *
 * Three tabs, same pattern as Graph Stats (T-411):
 * - Saved Graphs: the account's saved graphs (SavedGraphsPanel, which shows
 *   its own sign-in prompt for signed-out visitors),
 * - Gallery: the public community graphs and themes,
 * - Recently Deleted: the canvases Clear Canvas kept on this device (IndexedDB).
 *
 * All three tabs stay available to every tier and the panel renders each one's
 * own empty state, so the sidebar and a docked pane show the same thing.
 */
type SavedTab = "graphs" | "gallery" | "deleted";

const SAVED_TABS = [
  { value: "graphs", label: "Saved Graphs" },
  { value: "gallery", label: "Gallery" },
  { value: "deleted", label: "Recently Deleted" },
];

export interface SavedPanelProps {
  onRequireAuth: () => void;
  /** Bumped by the account menu's "Your saved graphs": land on that tab even
   *  when the pane was left on Gallery or Recently Deleted. */
  focusTrigger?: number;
}

export function SavedPanel({ onRequireAuth, focusTrigger = 0 }: SavedPanelProps) {
  const [tab, setTab] = useState<SavedTab>("graphs");

  useEffect(() => {
    if (focusTrigger > 0) setTab("graphs");
  }, [focusTrigger]);

  return (
    <div className="flex flex-col gap-2.5 w-full min-w-0">
      <SlidingToggle
        options={SAVED_TABS}
        value={tab}
        onValueChange={(v) => setTab(v as SavedTab)}
      />
      {tab === "graphs" && <SavedGraphsPanel onRequireAuth={onRequireAuth} />}
      {tab === "gallery" && <GalleryPanel />}
      {tab === "deleted" && <RecentlyDeletedPanel />}
    </div>
  );
}
