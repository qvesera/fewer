/**
 * Sidebar section ordering: pure helpers, bun-testable, no DOM.
 *
 * DEFAULT_SIDEBAR_ORDER matches the original hardcoded JSX order in Sidebar.tsx,
 * so existing users see zero visual change on upgrade.
 */
export type { AreaEditor } from "./panelLayout";
import type { AreaEditor } from "./panelLayout";

export const DEFAULT_SIDEBAR_ORDER: AreaEditor[] = [
  "file",
  "directories",
  "gallery",
  "layout",
  "edges",
  "tags",
  "rules",
  "analytics",
  "usage",
  "hidden",
  "deleted",
];

export const VALID_SECTION_IDS = new Set<string>(DEFAULT_SIDEBAR_ORDER);

/**
 * Sections folded under the sidebar's "More panels" disclosure (T-407): the
 * Pro tools and tuning controls, kept out of the beginner-facing list. Hidden
 * Cards and Recently Deleted stay primary because they only render when they
 * have content, so they add no noise and are recovery affordances.
 */
export const MORE_PANEL_IDS: ReadonlySet<AreaEditor> = new Set([
  "edges",
  "tags",
  "rules",
  "analytics",
  "usage",
]);

/** True when a section belongs in the "More panels" group. */
export function isMorePanel(id: AreaEditor): boolean {
  return MORE_PANEL_IDS.has(id);
}

export interface SidebarGroups {
  primary: AreaEditor[];
  more: AreaEditor[];
}

/** Split an ordered list of section ids into the primary rows and the More
 *  panels group, keeping the user's order inside each group. */
export function partitionSidebarOrder(order: AreaEditor[]): SidebarGroups {
  const primary: AreaEditor[] = [];
  const more: AreaEditor[] = [];
  for (const id of order) (isMorePanel(id) ? more : primary).push(id);
  return { primary, more };
}

/**
 * Reorder `id` inside its own group: move it within the group's sequence,
 * then rebuild the full order with the group's slots refilled in sequence, so
 * a drag in one group can never shift a section in the other.
 */
export function moveSectionInGroup(
  order: AreaEditor[],
  id: AreaEditor,
  toIndex: number,
): AreaEditor[] {
  const inGroup = (x: AreaEditor) => isMorePanel(x) === isMorePanel(id);
  const groupIds = order.filter(inGroup);
  if (!groupIds.includes(id)) return order;
  const moved = moveSection(groupIds, id, toIndex);
  if (moved === groupIds) return order;
  let next = 0;
  return order.map((x) => (inGroup(x) ? moved[next++] : x));
}

/**
 * Normalise a saved sidebar order: drop unknown ids, collapse dupes,
 * and re-append any sections missing from the array (new sections in
 * a later release still appear).
 */
export function normalizeSidebarOrder(saved: unknown): AreaEditor[] {
  if (!Array.isArray(saved)) return [...DEFAULT_SIDEBAR_ORDER];
  const seen = new Set<string>();
  const ordered: AreaEditor[] = [];
  for (const id of saved) {
    if (typeof id !== "string" || !VALID_SECTION_IDS.has(id) || seen.has(id)) continue;
    seen.add(id);
    ordered.push(id as AreaEditor);
  }
  // ponytail: place a missing id right after its nearest present default
  // predecessor ("rules" lands next to "tags"); with none present, append.
  for (const id of DEFAULT_SIDEBAR_ORDER) {
    if (seen.has(id)) continue;
    const target = DEFAULT_SIDEBAR_ORDER.indexOf(id);
    let insertAt = ordered.length;
    for (let i = target - 1; i >= 0; i--) {
      const idx = ordered.indexOf(DEFAULT_SIDEBAR_ORDER[i]);
      if (idx !== -1) {
        insertAt = idx + 1;
        break;
      }
    }
    ordered.splice(insertAt, 0, id);
    seen.add(id);
  }
  return ordered;
}

/** Move an id to a new index in the order array. */
export function moveSection(
  order: AreaEditor[],
  id: AreaEditor,
  toIndex: number,
): AreaEditor[] {
  const fromIndex = order.indexOf(id);
  if (fromIndex === -1 || fromIndex === toIndex) return order;
  const next = [...order];
  const [removed] = next.splice(fromIndex, 1);
  next.splice(Math.max(0, Math.min(next.length, toIndex)), 0, removed);
  return next;
}

export interface SectionRect {
  id: string;
  top: number;
  bottom: number;
}

/**
 * Given a sorted array of section rects and a pointer Y, return the index
 * the dragged item should be inserted at.  Uses midpoint crossing: dragging
 * past the centre of a section swaps the order.
 */
export function insertIndexForY(rects: SectionRect[], y: number): number {
  for (let i = 0; i < rects.length; i++) {
    const mid = (rects[i].top + rects[i].bottom) / 2;
    if (y < mid) return i;
  }
  return rects.length;
}
