/**
 * The one card-geometry contract (T-285): the layout, the minimap painter, the
 * SVG/PNG export renderer and the selection-bounds math all resolve a card's
 * footprint through `cardSize`. The regression these tests pin: an unmeasured
 * card (a share link, a saved `.fwr`, an export straight from the store) must
 * get the SAME footprint the canvas would have measured, not each chain's own
 * private fallback.
 */
import { describe, expect, test } from "bun:test";
import { CARD_SIZE, COLLAPSED_CARD_HEIGHT, cardSize, isFolderCard } from "./cardSize";
import { getNodeDimensions, LAYOUT_DIMENSIONS } from "./layout";
import { nodeRenderedSize } from "./groups";
import { COLLAPSED_PILL_HEIGHT, type FewerNode } from "./types";

function node(over: Record<string, unknown> = {}): FewerNode {
  return {
    id: "n1",
    position: { x: 0, y: 0 },
    data: { label: "src", path: "/src", type: "folder", depth: 0 },
    ...over,
  } as unknown as FewerNode;
}

const file = () => node({ id: "f1", data: { label: "a.ts", path: "/a.ts", type: "file", depth: 1 } });

describe("cardSize", () => {
  test("the contract's defaults: folders 240x200, files 220x58", () => {
    expect(CARD_SIZE.folder).toEqual({ width: 240, height: 200 });
    expect(CARD_SIZE.file).toEqual({ width: 220, height: 58 });
    expect(LAYOUT_DIMENSIONS).toEqual({ width: 220, height: 58 });
  });

  test("an unmeasured folder card is the contract size, not 0x0", () => {
    expect(cardSize(node())).toEqual({ w: 240, h: 200 });
  });

  test("an unmeasured file card is the contract size", () => {
    expect(cardSize(file())).toEqual({ w: 220, h: 58 });
  });

  test("precedence: styled width, measured height, then the node's own size", () => {
    const measured = node({ measured: { width: 300, height: 260 } });
    expect(cardSize(measured)).toEqual({ w: 300, h: 260 });
    // A styled width wins over the measured one (the user set it); height trusts
    // the DOM box it actually rendered at.
    expect(cardSize(node({ measured: { width: 300, height: 260 }, style: { width: 280, height: 240 } })))
      .toEqual({ w: 280, h: 260 });
    // A node's own width/height (React Flow copies the measured box there) wins
    // over the contract but loses to `measured`.
    expect(cardSize(node({ width: 260, height: 220 }))).toEqual({ w: 260, h: 220 });
  });

  test("the caller's store default is the fallback for an unmeasured card", () => {
    expect(cardSize(node(), { defaultWidth: 280, defaultHeight: 240 })).toEqual({ w: 280, h: 240 });
    expect(cardSize(file(), { defaultWidth: 280, defaultHeight: 240 })).toEqual({ w: 280, h: 240 });
    // …but never over a measured or styled box.
    expect(cardSize(node({ measured: { width: 300, height: 260 } }), { defaultWidth: 280 }))
      .toEqual({ w: 300, h: 260 });
  });

  test("an explicit style size wins; the defaults are per kind", () => {
    const styled = node({ style: { width: 260, height: 240 } });
    expect(cardSize(styled)).toEqual({ w: 260, h: 240 });
    expect(cardSize(node({ id: "f1", data: { type: "file" }, style: { width: 260 } })))
      .toEqual({ w: 260, h: 58 });
    // A real measured box wins over the styled height, whatever the kind.
    expect(cardSize(node({ id: "f2", data: { type: "file" }, style: { height: 70 }, measured: { width: 220, height: 36 } })))
      .toEqual({ w: 220, h: 36 });
  });

  test("a collapsed pill's styled 38px beats its stale 200px measurement", () => {
    // React Flow keeps the last measurement after the card shrinks to one line,
    // so without this rule a collapsed card reported its expanded height.
    const pill = node({ style: { width: 240, height: COLLAPSED_PILL_HEIGHT }, measured: { width: 240, height: 200 } });
    expect(cardSize(pill).h).toBe(COLLAPSED_PILL_HEIGHT);
  });

  test("a collapsed card is one line tall whatever its stored height says", () => {
    expect(cardSize(node({ style: { width: 240, height: 200 } }), { collapsed: true }))
      .toEqual({ w: 240, h: COLLAPSED_CARD_HEIGHT });
    expect(COLLAPSED_CARD_HEIGHT).toBe(COLLAPSED_PILL_HEIGHT);
    expect(cardSize(node({ measured: { width: 240, height: 200 } }), { collapsed: true }).h)
      .toBe(COLLAPSED_PILL_HEIGHT);
  });

  test("the folder test accepts either the data type or the node type", () => {
    expect(isFolderCard(node())).toBe(true);
    expect(isFolderCard(node({ data: undefined, type: "folder" }))).toBe(true);
    expect(isFolderCard(file())).toBe(false);
  });
});

describe("one contract, every caller", () => {
  // The bug the contract exists to kill: two chains, two answers for the same
  // unmeasured card, so the export drew sizes the canvas never laid out.
  const cases: FewerNode[] = [
    node(),
    file(),
    node({ measured: { width: 300, height: 260 } }),
    node({ style: { width: 280, height: 240 } }),
    node({ id: "f2", data: { type: "file" }, style: { width: 260, height: 70 } }),
  ];

  test("layout, group bounds and the contract agree on every card", () => {
    for (const n of cases) {
      const c = cardSize(n);
      expect(getNodeDimensions(n)).toEqual(c);
      expect(nodeRenderedSize(n)).toEqual(c);
    }
  });
});
