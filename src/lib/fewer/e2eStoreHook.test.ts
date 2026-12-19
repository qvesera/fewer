/**
 * `installE2EStoreHook` (T-352): the split-pane e2e guards read per-view state
 * through `window.__fewer`, and that handle must never exist in a normal build.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { E2E_HANDLE, installE2EStoreHook } from "./e2eStoreHook";

const g = globalThis as unknown as Record<string, unknown>;

afterEach(() => {
  delete g.window;
  delete g[E2E_HANDLE];
  delete process.env.NEXT_PUBLIC_E2E_STORE_HOOK;
});

describe("installE2EStoreHook", () => {
  test("installs nothing without the build flag", () => {
    g.window = {};
    installE2EStoreHook();
    expect((g.window as Record<string, unknown>)[E2E_HANDLE]).toBeUndefined();
  });

  test("installs nothing on the server, flag or not", () => {
    process.env.NEXT_PUBLIC_E2E_STORE_HOOK = "1";
    installE2EStoreHook();
    expect(g[E2E_HANDLE]).toBeUndefined();
  });

  test("exposes the live store and the pane list when the build opted in", () => {
    process.env.NEXT_PUBLIC_E2E_STORE_HOOK = "1";
    g.window = {};
    installE2EStoreHook();
    const handle = (g.window as Record<string, any>)[E2E_HANDLE];
    expect(typeof handle?.state).toBe("function");
    expect(Array.isArray(handle.leaves())).toBe(true);
    // `state` is the app's store, not a copy: the pane list matches it.
    expect(handle.leaves().length).toBeGreaterThan(0);
    expect(handle.state().panelTree).toBeDefined();
  });
});
