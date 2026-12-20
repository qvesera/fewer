import { describe, expect, test } from "bun:test";
import { NODE_DRAG_MIME, dragIds, hasNodeDrag, readNodeDrag, writeNodeDrag } from "./dragPayload";

/** Minimal DataTransfer stand-in: a Map with the two methods we use. */
function fakeDataTransfer(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial));
  return {
    store,
    effectAllowed: "none",
    types: Object.keys(initial),
    getData: (type: string) => store.get(type) ?? "",
    setData: (type: string, value: string) => {
      store.set(type, value);
    },
  } as unknown as DataTransfer & { store: Map<string, string> };
}

describe("card drag payload", () => {
  test("round-trips the card id and label", () => {
    const dt = fakeDataTransfer();
    writeNodeDrag(dt, { id: "n-1", label: "src" });
    expect(dt.effectAllowed).toBe("move");
    expect(readNodeDrag(dt)).toEqual({ id: "n-1", label: "src", ids: ["n-1"] });
  });

  test("a multi-selection travels as one set, the dragged card first (T-363)", () => {
    const dt = fakeDataTransfer();
    writeNodeDrag(dt, { id: "b", label: "b", ids: ["b", "a", "c"] });
    expect(readNodeDrag(dt)).toEqual({ id: "b", label: "b", ids: ["b", "a", "c"] });
  });

  test("the set is normalized: dragged id first, deduped, junk dropped", () => {
    const dt = fakeDataTransfer({
      [NODE_DRAG_MIME]: JSON.stringify({ id: "b", label: "b", ids: ["a", "b", "a", "", 7] }),
    });
    expect(readNodeDrag(dt)!.ids).toEqual(["b", "a"]);
  });

  test("a payload written before multi-drag reads as a single card", () => {
    const dt = fakeDataTransfer({ [NODE_DRAG_MIME]: '{"id":"n-1","label":"src"}' });
    const payload = readNodeDrag(dt)!;
    expect(payload.ids).toEqual(["n-1"]);
    expect(dragIds(payload)).toEqual(["n-1"]);
  });

  test("an empty or foreign drag reads as null", () => {
    expect(readNodeDrag(fakeDataTransfer())).toBeNull();
    expect(readNodeDrag(fakeDataTransfer({ "text/plain": "hello" }))).toBeNull();
    expect(readNodeDrag(null)).toBeNull();
    // Malformed JSON must not throw mid-drop.
    expect(readNodeDrag(fakeDataTransfer({ [NODE_DRAG_MIME]: "{not json" }))).toBeNull();
    // A payload without an id is not a card.
    expect(readNodeDrag(fakeDataTransfer({ [NODE_DRAG_MIME]: '{"label":"x"}' }))).toBeNull();
  });

  test("a missing label falls back to the id", () => {
    const dt = fakeDataTransfer({ [NODE_DRAG_MIME]: '{"id":"n-2"}' });
    expect(readNodeDrag(dt)).toEqual({ id: "n-2", label: "n-2", ids: ["n-2"] });
  });

  test("hasNodeDrag answers from the drag types, without parsing", () => {
    expect(hasNodeDrag(fakeDataTransfer({ [NODE_DRAG_MIME]: "{}" }))).toBe(true);
    expect(hasNodeDrag(fakeDataTransfer({ "text/plain": "x" }))).toBe(false);
    expect(hasNodeDrag(null)).toBe(false);
  });

  test("a refused setData is swallowed", () => {
    const hostile = {
      setData: () => {
        throw new Error("blocked");
      },
    } as unknown as DataTransfer;
    expect(() => writeNodeDrag(hostile, { id: "a", label: "a" })).not.toThrow();
  });
});
