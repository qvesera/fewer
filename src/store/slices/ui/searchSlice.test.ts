import { describe, expect, it, beforeEach } from "bun:test";
import { useGraphStore } from "@/store/graphStore";

// bun's src process ships no DOM; graphStore's persist layer expects the
// window/localStorage pair (same harness as selectionSlice.test.ts).
function makeStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
    clear: () => store.clear(),
  };
}
(globalThis as Record<string, unknown>).window = globalThis;
(globalThis as Record<string, unknown>).localStorage = makeStorage();

const s = () => useGraphStore.getState();

const nodes = [
  { id: "public", position: { x: 0, y: 0 }, data: { label: "public", path: "public", type: "folder" } },
  { id: "svg", position: { x: 0, y: 0 }, data: { label: "logo.svg", path: "public/logo.svg", type: "file", extension: "svg" } },
  { id: "png", position: { x: 0, y: 0 }, data: { label: "banner.png", path: "public/banner.png", type: "file", extension: "png" } },
];

beforeEach(() => {
  useGraphStore.setState({
    nodes: nodes as never,
    edges: [],
    hiddenIds: [],
    independentlyHiddenIds: [],
    autoHiddenIds: [],
    categoryHiddenIds: [],
    categoryFilter: [],
    tagFilterHiddenIds: [],
    searchQuery: "",
    searchFilter: false,
    searchHiddenIds: [],
  });
});

// The search filter (T-329): "filter" hides the files that do not match, so a
// `*.svg` query reads as "show me the svg files" instead of "dim them".
describe("search filter layer", () => {
  it("hides the non-matching files and keeps folders as anchors", () => {
    s().setSearchQuery("*.svg");
    s().toggleSearchFilter();
    expect(s().searchFilter).toBe(true);
    expect(s().searchHiddenIds).toEqual(["png"]);
    expect(s().hiddenIds).toEqual(["png"]);
  });

  it("follows the query keystroke by keystroke", () => {
    s().setSearchQuery("*.svg");
    s().toggleSearchFilter();
    s().setSearchQuery("banner");
    expect(s().searchHiddenIds).toEqual(["svg"]);
    expect(s().hiddenIds).toEqual(["svg"]);
  });

  it("releases its own ids when the query is cleared", () => {
    s().setSearchQuery("*.svg");
    s().toggleSearchFilter();
    s().setSearchQuery("");
    expect(s().searchFilter).toBe(false);
    expect(s().searchHiddenIds).toEqual([]);
    expect(s().hiddenIds).toEqual([]);
  });

  it("turning it off brings the cards back and leaves manual hides alone", () => {
    useGraphStore.setState({ hiddenIds: ["png"], independentlyHiddenIds: ["png"] });
    s().setSearchQuery("*.svg");
    s().toggleSearchFilter();
    expect(s().hiddenIds).toEqual(["png"]); // already hidden manually
    s().toggleSearchFilter();
    expect(s().searchFilter).toBe(false);
    expect(s().hiddenIds).toEqual(["png"]); // the manual hide survives
  });

  it("stays off with no query — there is nothing to filter by", () => {
    s().toggleSearchFilter();
    expect(s().searchFilter).toBe(false);
    expect(s().hiddenIds).toEqual([]);
  });
});
