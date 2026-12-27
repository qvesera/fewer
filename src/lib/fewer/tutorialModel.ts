// Pure helpers for TutorialDialog and TutorialTips.
import type { ContextualTip, TutorialChecklistItem } from "@/lib/fewer/tutorial";

/** Should this item be marked done given the current store state? */
export function isStepComplete(
  state: Record<string, unknown>,
  item: TutorialChecklistItem,
  doneIds: string[],
): boolean {
  if (doneIds.includes(item.id)) return true;
  if (item.when) return item.when(state) === true;
  if (!item.watchState) return false;
  const { key, value } = item.watchState;
  const stateValue = state[key];
  if (value === null) {
    if (key === "selectedNodeIds" && Array.isArray(stateValue) && (stateValue as unknown[]).length > 0) return true;
    return false;
  }
  return stateValue === value;
}

/** Should the tutorial be dismissed (globally dismissed + no restart)? */
export function shouldAutoDismiss(dismissed: boolean, restartKey: number): boolean {
  return dismissed && restartKey === 0;
}

/** The step after `currentId`, or null at the end of the list. */
export function nextStepId(
  items: TutorialChecklistItem[],
  currentId: string,
): string | null {
  const idx = items.findIndex((item) => item.id === currentId);
  if (idx === -1 || idx >= items.length - 1) return null;
  return items[idx + 1].id;
}

/** The id to resume the wizard at: stored id if still present, else the first unfinished step. */
export function resolveStartStep(
  items: TutorialChecklistItem[],
  stepId: string | null,
  doneIds: string[],
): string {
  if (stepId && items.some((item) => item.id === stepId)) return stepId;
  const firstOpen = items.find((item) => !doneIds.includes(item.id));
  return (firstOpen ?? items[0]).id;
}

/* -------------------------------------------------------------------------- */
/*  Spotlight geometry                                                        */
/* -------------------------------------------------------------------------- */

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Clamp a target rect to the viewport. null when the target is unusable. */
export function clampBox(
  rect: Box,
  viewport: { width: number; height: number },
): Box | null {
  if (rect.width <= 0 || rect.height <= 0) return null;
  const left = Math.max(0, Math.min(rect.left, viewport.width));
  const top = Math.max(0, Math.min(rect.top, viewport.height));
  const right = Math.max(0, Math.min(rect.left + rect.width, viewport.width));
  const bottom = Math.max(0, Math.min(rect.top + rect.height, viewport.height));
  if (right - left <= 0 || bottom - top <= 0) return null;
  return { left, top, width: right - left, height: bottom - top };
}

/* -------------------------------------------------------------------------- */
/*  Contextual tips                                                           */
/* -------------------------------------------------------------------------- */

/**
 * The first unseen tip whose condition holds. `blocked` keeps tips quiet while
 * the tutorial card is on screen: one coach mark at a time.
 */
export function pickTip(
  tips: ContextualTip[],
  state: Record<string, unknown>,
  seenIds: string[],
  blocked: boolean,
): ContextualTip | null {
  if (blocked) return null;
  for (const tip of tips) {
    if (seenIds.includes(tip.id)) continue;
    if (tip.when(state)) return tip;
  }
  return null;
}

