import { test, expect } from "bun:test";
import { clampDialogOffset, DIALOG_EDGE } from "./dialogDrag";

const VP = { width: 1000, height: 800 };

// rect is the card AS MEASURED, i.e. with the current offset already applied —
// so the helper returns the offset that brings DIALOG_EDGE px back on screen.
test("a fully visible card is left where it is (no state churn)", () => {
  const rect = { left: 300, top: 200, right: 700, bottom: 500 };
  expect(clampDialogOffset({ x: 0, y: 0 }, rect, VP)).toEqual({ x: 0, y: 0 });
  expect(clampDialogOffset({ x: 40, y: -20 }, rect, VP)).toEqual({ x: 40, y: -20 });
});

test("a card dragged past the right edge comes back with a 48px grip", () => {
  const offset = { x: 200, y: 0 };
  const rect = { left: 1200, top: 200, right: 1500, bottom: 500 };
  const next = clampDialogOffset(offset, rect, VP);
  // The box moves by (next - offset), so that is what its edges follow.
  expect(rect.left + (next.x - offset.x)).toBe(VP.width - DIALOG_EDGE);
  expect(next.y).toBe(0);
});

test("a card dragged past the bottom edge comes back with a 48px grip", () => {
  const offset = { x: 0, y: 300 };
  const rect = { left: 300, top: 900, right: 700, bottom: 1200 };
  const next = clampDialogOffset(offset, rect, VP);
  expect(rect.top + (next.y - offset.y)).toBe(VP.height - DIALOG_EDGE);
  expect(next.x).toBe(0);
});

test("a card off the top-left corner is pulled back inside", () => {
  const offset = { x: -400, y: -260 };
  const rect = { left: -300, top: -200, right: -20, bottom: -10 };
  const next = clampDialogOffset(offset, rect, VP);
  expect(rect.right + (next.x - offset.x)).toBe(DIALOG_EDGE); // right edge on the grip
  expect(rect.bottom + (next.y - offset.y)).toBe(DIALOG_EDGE);
});

test("a sliver still counts as reachable, and rounding keeps offsets integral", () => {
  const sliver = { left: -10, top: 100, right: 60, bottom: 300 }; // 60px > 48
  expect(clampDialogOffset({ x: 0, y: 0 }, sliver, VP)).toEqual({ x: 0, y: 0 });
  const half = { left: 5.4, top: 10.6, right: 200, bottom: 300 };
  expect(clampDialogOffset({ x: 12.7, y: 3.2 }, half, VP)).toEqual({ x: 13, y: 3 });
});
