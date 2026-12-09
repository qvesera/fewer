import { test, expect } from "bun:test";
import { clearPendingPasskey, readPendingPasskey, writePendingPasskey } from "./pendingPasskey";

test("reads empty before anything is written", () => {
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