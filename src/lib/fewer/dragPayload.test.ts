import { describe, expect, test } from "bun:test";
import { NODE_DRAG_MIME, hasNodeDrag, readNodeDrag, writeNodeDrag } from "./dragPayload";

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
    expect(readNodeDrag(dt)).toEqual({ id: "n-1", label: "src" });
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
    expect(readNodeDrag(dt)).toEqual({ id: "n-2", label: "n-2" });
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
