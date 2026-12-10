import { describe, expect, test } from "bun:test";
import { formatBytes } from "./bytes";

const GB = 1024 ** 3;
const TB = 1024 ** 4;
const PB = 1024 ** 5;

describe("formatBytes — the app's one size scale", () => {
  test.each([
    [0, ""],
    [-5, ""],
    [Number.NaN, ""],
    [1, "1 B"],
    [1023, "1023 B"],
    [1024, "1.0 KB"],
    [1536, "1.5 KB"],
    [1024 ** 2, "1.0 MB"],
    // The bug this scale exists for: 2 GB read "2000.0 MB" on a card.
    [2 * GB, "2.0 GB"],
    [2 * TB, "2.0 TB"],
    [2 * PB, "2.0 PB"],
    // Past PB it keeps the PB unit instead of indexing off the end of the table
    // (the old stats array stopped at TB and rendered "undefined").
    [1024 * PB, "1024.0 PB"],
  ])("formats %s bytes as %p", (bytes, text) => {
    expect(formatBytes(bytes)).toBe(text);
  });
});
