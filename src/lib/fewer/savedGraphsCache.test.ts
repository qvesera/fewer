import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { GraphsBackend } from "./graphsData";
import type { SavedGraph, SharedGraph } from "./savedGraphs";
import {
  SAVED_GRAPHS_TTL_MS,
  invalidateSavedGraphsCache,
  loadSavedGraphs,
  peekSavedGraphs,
  savedGraphsAreFresh,
  subscribeSavedGraphs,
  writeSavedGraphsSnapshot,
} from "./savedGraphsCache";

const row = (id: string) => ({ id, name: id, data: { nodes: [], edges: [] } }) as unknown as SavedGraph;

let listAllCalls = 0;
let listTrashCalls = 0;

function backend(): GraphsBackend {
  return {
    listAll: async () => {
      listAllCalls++;
      return { graphs: [row("g1")], shared: [row("s1") as unknown as SharedGraph] };
    },
    listTrash: async () => {
      listTrashCalls++;
      return [row("t1")];
    },
  } as unknown as GraphsBackend;
}

beforeEach(() => {
  invalidateSavedGraphsCache();
  listAllCalls = 0;
  listTrashCalls = 0;
});

afterEach(() => invalidateSavedGraphsCache());

describe("savedGraphsCache (T-413)", () => {
  test("a fresh snapshot answers without a request", async () => {
    const first = await loadSavedGraphs(backend(), "pro");
    const second = await loadSavedGraphs(backend(), "pro");
    expect(listAllCalls).toBe(1);
    expect(listTrashCalls).toBe(1);
    expect(second).toBe(first);
    expect(second.graphs.map((g) => g.id)).toEqual(["g1"]);
    expect(second.shared.map((g) => g.id)).toEqual(["s1"]);
    expect(second.trash.map((g) => g.id)).toEqual(["t1"]);
    expect(savedGraphsAreFresh("pro")).toBe(true);
    expect(peekSavedGraphs("pro")).toBe(first);
  });

  test("concurrent loads share one listAll + listTrash pair", async () => {
    const [a, b] = await Promise.all([
      loadSavedGraphs(backend(), "pro"),
      loadSavedGraphs(backend(), "pro"),
    ]);
    expect(a).toBe(b);
    expect(listAllCalls).toBe(1);
    expect(listTrashCalls).toBe(1);
  });

  test("force refetches inside the TTL", async () => {
    await loadSavedGraphs(backend(), "pro");
    await loadSavedGraphs(backend(), "pro", { force: true });
    expect(listAllCalls).toBe(2);
  });

  test("an expired snapshot is refetched", async () => {
    await loadSavedGraphs(backend(), "pro");
    const realNow = Date.now;
    Date.now = () => realNow() + SAVED_GRAPHS_TTL_MS + 1;
    try {
      expect(savedGraphsAreFresh("pro")).toBe(false);
      await loadSavedGraphs(backend(), "pro");
      expect(listAllCalls).toBe(2);
    } finally {
      Date.now = realNow;
    }
  });

  test("a local mutation writes through and notifies subscribers", async () => {
    await loadSavedGraphs(backend(), "pro");
    const seen: string[] = [];
    const off = subscribeSavedGraphs((key) => seen.push(key));
    const snap = { graphs: [], shared: [], trash: [] };
    writeSavedGraphsSnapshot("pro", snap);
    expect(peekSavedGraphs("pro")).toBe(snap);
    expect(seen).toEqual(["pro"]);
    // Writing counts as fresh: the next load does not ask the server.
    await loadSavedGraphs(backend(), "pro");
    expect(listAllCalls).toBe(1);
    off();
    writeSavedGraphsSnapshot("pro", snap);
    expect(seen).toEqual(["pro"]);
  });

  test("invalidate clears one key or every key", async () => {
    await loadSavedGraphs(backend(), "pro");
    await loadSavedGraphs(backend(), "free");
    invalidateSavedGraphsCache("pro");
    expect(peekSavedGraphs("pro")).toBeUndefined();
    expect(peekSavedGraphs("free")).toBeDefined();
    invalidateSavedGraphsCache();
    expect(peekSavedGraphs("free")).toBeUndefined();
  });
});
