import { test, expect } from "bun:test";
import { clearPendingPasskey, readPendingPasskey, writePendingPasskey } from "./pendingPasskey";

// bun's src test process ships no window/localStorage: stub both here instead of
// relying on another suite having done it (that ordering broke once and took the
// whole suite red with it).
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

test("reads empty before anything is written", () => {
  clearPendingPasskey();
  expect(readPendingPasskey()).toBe(false);
});

test("write then read round trips", () => {
  writePendingPasskey();
  expect(readPendingPasskey()).toBe(true);
  clearPendingPasskey();
  expect(readPendingPasskey()).toBe(false);
});

test("clearing an unset key does not throw", () => {
  expect(() => clearPendingPasskey()).not.toThrow();
  expect(readPendingPasskey()).toBe(false);
});
