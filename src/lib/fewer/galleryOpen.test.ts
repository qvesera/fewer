import { describe, expect, it } from "bun:test";
import { fetchGalleryGraph, parseGalleryGraphPayload } from "./galleryOpen";

const okFetch = (body: unknown, status = 200) =>
  (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe("parseGalleryGraphPayload", () => {
  it("keeps nodes, edges and a localRootPath string", () => {
    const parsed = parseGalleryGraphPayload({
      data: { nodes: [{ id: "n1" }], edges: [], localRootPath: "/tmp/root" },
    });
    expect(parsed).toEqual({
      ok: true,
      data: { nodes: [{ id: "n1" }], edges: [], localRootPath: "/tmp/root" },
    });
  });

  it("nulls a missing localRootPath", () => {
    const parsed = parseGalleryGraphPayload({ data: { nodes: [], edges: [] } });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.data.localRootPath).toBeNull();
  });

  it("rejects a payload without nodes or edges and surfaces the server error", () => {
    expect(parseGalleryGraphPayload({ error: "Share link not found or expired" })).toEqual({
      ok: false,
      error: "Share link not found or expired",
    });
    expect(parseGalleryGraphPayload({ data: { nodes: "nope", edges: [] } }).ok).toBe(false);
    expect(parseGalleryGraphPayload(null).ok).toBe(false);
  });
});

describe("fetchGalleryGraph", () => {
  it("returns the payload for a public share row", async () => {
    const result = await fetchGalleryGraph(
      "abc-123",
      okFetch({ data: { nodes: [{ id: "n1" }, { id: "n2" }], edges: [] } }),
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.nodes).toHaveLength(2);
  });

  it("passes the id percent-encoded and reports a 404 message", async () => {
    let url = "";
    const fetchImpl = (async (input: RequestInfo | URL) => {
      url = String(input);
      return new Response(JSON.stringify({ error: "Share link not found or expired" }), { status: 404 });
    }) as unknown as typeof fetch;
    const result = await fetchGalleryGraph("a b", fetchImpl);
    expect(url).toBe("/api/share/a%20b");
    expect(result).toEqual({ ok: false, error: "Share link not found or expired" });
  });

  it("falls back to a status message when the error body is not JSON", async () => {
    const fetchImpl = (async () => new Response("oops", { status: 500 })) as unknown as typeof fetch;
    expect(await fetchGalleryGraph("id", fetchImpl)).toEqual({ ok: false, error: "Failed to load (500)" });
  });

  it("reports a network failure and an empty id without fetching", async () => {
    const failing = (async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch;
    expect(await fetchGalleryGraph("id", failing)).toEqual({ ok: false, error: "Could not reach the server" });
    expect(await fetchGalleryGraph("", failing)).toEqual({ ok: false, error: "Missing graph id" });
  });
});
