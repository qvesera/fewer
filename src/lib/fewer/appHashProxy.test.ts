import { describe, expect, test } from "bun:test";
import { appHashTarget } from "./appHashProxy";

describe("landing hash forward", () => {
  test("app share hashes move to /app with the fragment intact", () => {
    expect(appHashTarget("#gm:tok")).toBe("/app#gm:tok");
    expect(appHashTarget("#gm:tok:KEY")).toBe("/app#gm:tok:KEY");
    expect(appHashTarget("#s:abc123")).toBe("/app#s:abc123");
    expect(appHashTarget("#s:abc123:KEY")).toBe("/app#s:abc123:KEY");
    expect(appHashTarget("#i:tok")).toBe("/app#i:tok");
    expect(appHashTarget("#t:theme-id")).toBe("/app#t:theme-id");
  });

  test("in-page anchors and unrelated hashes stay on the marketing page", () => {
    expect(appHashTarget("")).toBeNull();
    expect(appHashTarget("#features")).toBeNull();
    expect(appHashTarget("#faq")).toBeNull();
    expect(appHashTarget("#pricing")).toBeNull();
  });
});
