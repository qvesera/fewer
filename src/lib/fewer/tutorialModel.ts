// Pure helpers for TutorialDialog and TutorialTips.
import { CORE_STEP_IDS, type ContextualTip, type TutorialChecklistItem } from "@/lib/fewer/tutorial";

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
/*  Goal browser                                                              */
/* -------------------------------------------------------------------------- */

/**
 * One suggestion for the completion view: the undone goal at `offset`,
 * wrapping around the undone list. null when every goal is done.
 */
export function pickSuggestion(
  items: TutorialChecklistItem[],
  doneIds: string[],
  offset = 0,
): TutorialChecklistItem | null {
  const undone = items.filter((item) => !doneIds.includes(item.id));
  if (undone.length === 0) return null;
  const idx = ((offset % undone.length) + undone.length) % undone.length;
  return undone[idx];
}

/**
 * One-time migration: the first version of the tutorial kept goal ticks in the
 * core done list. Split a stored list into core ids and goal ids so existing
 * progress survives the move to a separate goal list.
 */
export function splitTutorialProgress(
  storedCore: unknown,
  storedGoals: unknown,
): { core: string[]; goals: string[] } {
  const toIds = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  const coreIn = toIds(storedCore);
  const core = coreIn.filter((id) => CORE_STEP_IDS.includes(id));
  const moved = coreIn.filter((id) => !CORE_STEP_IDS.includes(id));
  return { core, goals: Array.from(new Set([...moved, ...toIds(storedGoals)])) };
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

export interface CardPlacement {
  left: number;
  top: number;
  width: number;
}

/** The anchored tour card's box: wide enough to read, never taller than needed. */
const CARD_WIDTH = 400;
const CARD_HEIGHT = 240;
const CARD_GAP = 16;
const CARD_EDGE = 8;

/**
 * Where the tour card sits when it can be anchored to the spotlit control: under
 * the target when there is room, above it otherwise, clamped inside the
 * viewport. null when there is no usable target, so the caller can fall back to
 * the bottom-centre card (a closed sidebar, a phone, a step with no selector).
 */
export function cardPlacement(
  box: Box | null,
  viewport: { width: number; height: number },
): CardPlacement | null {
  if (!box) return null;
  const width = Math.min(CARD_WIDTH, Math.max(0, viewport.width - CARD_EDGE * 2));
  const below = box.top + box.height + CARD_GAP;
  const above = box.top - CARD_HEIGHT - CARD_GAP;
  const top = below + CARD_HEIGHT <= viewport.height - CARD_EDGE
    ? below
    : Math.max(CARD_EDGE, above);
  const left = Math.max(CARD_EDGE, Math.min(box.left, viewport.width - width - CARD_EDGE));
  return { left, top, width };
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

