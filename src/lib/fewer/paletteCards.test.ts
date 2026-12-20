/**
 * Palette card rows (T-343, widened by T-344). The matcher is the launcher's own
 * `searchNodes`, so these tests only pin what it adds: the hidden-card rule, the
 * cap, and the ancestor-reveal plan for a hidden hit.
 */
import { describe, expect, test } from "bun:test";
import { PALETTE_CARD_LIMIT, cardJumpReveal, cardRows } from "./paletteCards";
import type { FewerEdge, FewerNode } from "./types";

function node(id: string, label: string, type: "folder" | "file" = "file", path = `/${label}`): FewerNode {
  return {
    id,
    type,
    position: { x: 0, y: 0 },
    data: { label, path, type, depth: 0 },
  } as unknown as FewerNode;
}

const edge = (id: string, source: string, target: string): FewerEdge =>
  ({ id, source, target }) as FewerEdge;

const NODES = [
  node("app", "App.tsx"),
  node("apptest", "app.test.ts"),
  node("hidden", "appHidden.ts"),
  node("src", "src", "folder"),
];

describe("cardRows", () => {
  test("an empty query shows no cards (commands own the cold palette)", () => {
    expect(cardRows(NODES, "  ", new Set())).toEqual([]);
  });

  test("matches the label through searchNodes and skips hidden cards", () => {
    const ids = cardRows(NODES, "app", new Set(["hidden"])).map((n) => n.id);
    expect(ids).toContain("app");
    expect(ids).not.toContain("hidden");
  });

  test("caps the rows", () => {
    expect(cardRows(NODES, "app", new Set(), 1).length).toBe(1);
    expect(cardRows(NODES, "a", new Set()).length).toBeLessThanOrEqual(PALETTE_CARD_LIMIT);
  });

  test("filter mode can list a hidden card, launch mode cannot", () => {
    const hidden = new Set(["hidden"]);
    expect(cardRows(NODES, "app", hidden, PALETTE_CARD_LIMIT, false).map((n) => n.id)).not.toContain("hidden");
    expect(cardRows(NODES, "app", hidden, PALETTE_CARD_LIMIT, true).map((n) => n.id)).toContain("hidden");
  });

  test("finds folders as well as files", () => {
    expect(cardRows(NODES, "src", new Set()).map((n) => n.id)).toEqual(["src"]);
  });
});

describe("cardJumpReveal", () => {
  test("nothing hidden means nothing to reveal", () => {
    expect(cardJumpReveal("app", [edge("e1", "src", "app")], new Set())).toEqual([]);
  });

  test("a hidden card is revealed", () => {
    expect(cardJumpReveal("app", [], new Set(["app"]))).toEqual(["app"]);
  });

  test("a hidden ancestor is revealed with the card, ancestor first", () => {
    const edges = [edge("e1", "src", "app"), edge("e2", "root", "src")];
    expect(cardJumpReveal("app", edges, new Set(["root", "src"]))).toEqual(["src", "root"]);
  });
});
