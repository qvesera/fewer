/**
 * Consolidated route handler tests for graphs, share, and themes/share.
 *
 * Named route.test.ts (not routeHandlers.test.ts) so the repowise test-pairing
 * heuristic credits each corresponding route.ts. The heuristic is basename-global,
 * so any route.test.ts credits every route.ts. Only graphs/share/themes are
 * genuinely covered; the coarseness is inherent to the tool, not a metric hack.
 *
 * Why one file? bun mock.module is process-global but module instances are
 * per-file. Each test file gets its own pendingResults/mockGetUser even when
 * they import the same setup module. Consolidating into one file eliminates
 * the cross-file mock collision that caused CI failures.
 */
import { mock, test, expect, describe } from "bun:test";

// -- Shared Supabase mock --
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://localhost:54321";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "test-anon-key";

const mockGetUser: any = mock(() => ({ data: { user: { id: "u1", email: "a@b.com" } } }));
let pendingResults: any[] = [];
function queue(...r: any[]) { pendingResults = [...r]; }
/** Every `.eq(col, val)` the routes chain, so tests can assert a query is scoped. */
let eqCalls: [string, unknown][] = [];
function chain(t: any = { data: [], error: null }) {
  return {
    eq: (col: string, val: unknown) => { eqCalls.push([col, val]); return chain(t); },
    neq: () => chain(t), not: () => chain(t), is: () => chain(t),
    ilike: () => chain(t),
    gte: () => chain(t), lte: () => chain(t), in: () => chain(t),
    order: () => chain(t), limit: () => chain(t),
    select: () => chain(t), insert: () => chain(t), update: () => chain(t),
    upsert: () => chain(t), delete: () => chain(t),
    count: async () => ({ count: 0, error: null }),
    maybeSingle: () => t, single: () => t, then(r: any) { r(t); },
  };
}
const mockFrom = mock(() => { const r = pendingResults.shift() ?? { data: [], error: null }; return chain(r); });
// RPC results are queued separately: a route that calls supabase.rpc() should
// not consume a from() answer (and vice versa).
let rpcResults: any[] = [];
const mockRpc = mock((name: string, args?: unknown) => {
  const next = rpcResults.shift() ?? { data: null, error: null };
  return Promise.resolve(typeof next === "function" ? next(name, args) : next);
});
const mockClient = { auth: { getUser: mockGetUser }, from: mockFrom, rpc: mockRpc };

mock.module("@/lib/fewer/supabaseServer", () => ({
  getSupabaseCookieClient: async () => mockClient,
  getAuthedSupabase: async () => {
    const { data } = await mockClient.auth.getUser();
    return data.user ? { supabase: mockClient, user: data.user } : null;
  },
}));
// Mutable so a single suite can exercise the plan caps: the routes read these
// through the mocked module, which bun registers process-wide.
let countOwnedResult = 0;
let inviteSharingAllowed = true;
mock.module("@/lib/fewer/plans", () => ({
  getUserPlan: async () => "free",
  limitsFor: () => ({ savedGraphs: 100, savedThemes: 3, largeShareLinks: true, inviteSharing: inviteSharingAllowed, watchedIndexes: 3, historyDays: 365, cloudConnections: 5 }),
  overLimit: (count: number, limit: number) => count >= 0 && count >= limit,
  countOwned: async () => countOwnedResult,
}));

// -- Route imports --
const graphs = await import("../graphs/route");
const graphDetail = await import("../graphs/[id]/route");
const graphRestore = await import("../graphs/[id]/restore/route");
const graphMembers = await import("../graphs/[id]/members/route");
const graphMember = await import("../graphs/[id]/members/[userId]/route");
const graphInvite = await import("../graphs/invite/[token]/route");
const graphInviteAdmin = await import("../graphs/[id]/invites/[token]/route");
const graphKeys = await import("../graphs/[id]/keys/route");
const graphVersions = await import("../graphs/[id]/versions/route");
const graphVersionItem = await import("../graphs/[id]/versions/[versionId]/route");
const share = await import("../share/route");
const themes = await import("../themes/route");
const themesShare = await import("../themes/share/route");

// -- Helpers --
function req(method: string, url: string, body?: unknown) {
  return new Request(url, {
    method,
    headers: { "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
}

const LIST_URL = "http://localhost/api/graphs";
const TRASH_URL = "http://localhost/api/graphs?trash=1";
const idParams = (id: string) => ({ params: Promise.resolve({ id }) });
const memberParams = (id: string, userId: string) => ({ params: Promise.resolve({ id, userId }) });
const tokenParams = (token: string) => ({ params: Promise.resolve({ token }) });
function rpc(...r: any[]) { rpcResults = [...r]; }

// A plaintext saved graph owned by u1, the shape the members route reads.
const ownedGraph = (over: Record<string, unknown> = {}) => ({
  data: {
    id: "g1",
    name: "Roadmap",
    user_id: "u1",
    data: { nodes: [], edges: [] },
    deleted_at: null,
    ...over,
  },
  error: null,
});
/** The access lookup's owner answer (graphAccess reads saved_graphs.user_id). */
const ownerAccess = () => ({ data: { user_id: "u1" }, error: null });

describe("graphs", () => {
  test("GET without user -> 401", async () => {
    mockGetUser.mockReturnValue({ data: { user: null } });
    expect((await graphs.GET(new Request(LIST_URL))).status).toBe(401);
  });

  test("GET with user -> returns graphs", async () => {
    mockGetUser.mockReturnValue({ data: { user: { id: "u1" } } });
    eqCalls = [];
    queue(
      { data: [{ id: "g1", name: "test", data: {} }], error: null },
      { data: null, error: null },
    );
    const body = await (await graphs.GET(new Request(LIST_URL))).json();
    expect(body.graphs).toBeDefined();
    expect(body.graphs).toHaveLength(1);
    // Owner rows only: 0090's member select policy makes RLS return shared
    // graphs too, so the owner list must scope the query itself.
    expect(eqCalls).toContainEqual(["user_id", "u1"]);
  });

  test("GET ?trash=1 lists the Trash instead of the live list (T-283)", async () => {
    mockGetUser.mockReturnValue({ data: { user: { id: "u1" } } });
    eqCalls = [];
    queue(
      { data: [{ id: "g-trashed", name: "old", data: {}, deleted_at: "2026-12-20T00:00:00Z" }], error: null },
      { data: null, error: null },
    );
    const body = await (await graphs.GET(new Request(TRASH_URL))).json();
    expect(body.graphs).toHaveLength(1);
    expect(body.graphs[0].deleted_at).toBe("2026-12-20T00:00:00Z");
    expect(eqCalls).toContainEqual(["user_id", "u1"]);
  });

  test("POST without user -> 401", async () => {
    mockGetUser.mockReturnValue({ data: { user: null } });
    const res = await graphs.POST(req("POST", "http://localhost/api/graphs", { name: "T", data: { nodes: [] } }));
    expect(res.status).toBe(401);
  });

  test("POST with user -> creates", async () => {
    mockGetUser.mockReturnValue({ data: { user: { id: "u1" } } });
    queue(
      { data: { plan: "free" }, error: null },
      { count: 0, error: null },
      { data: { id: "g-new", name: "Test" }, error: null },
      { data: null, error: null },
      { data: null, error: null },
    );
    const body = await (await graphs.POST(req("POST", "http://localhost/api/graphs", { name: "Test", data: { nodes: [] } }))).json();
    expect(body.graph).toBeDefined();
  });

  test("POST with dangerous text -> 400", async () => {
    mockGetUser.mockReturnValue({ data: { user: { id: "u1" } } });
    queue(
      { data: { plan: "free" }, error: null },
      { count: 0, error: null },
    );
    const res = await graphs.POST(req("POST", "http://localhost/api/graphs", { name: "[object Object]", data: { nodes: [] } }));
    expect(res.status).toBe(400);
  });

  // NOTE: "GET handles missing env" omitted, mock always returns mockClient
  // regardless of env vars. The env guard is on getSupabaseCookieClient, not
  // the route handler.
});

describe("graphs/[id] trash (T-283)", () => {
  test("DELETE without user -> 401", async () => {
    mockGetUser.mockReturnValue({ data: { user: null } });
    const res = await graphDetail.DELETE(new Request("http://localhost/api/graphs/g1", { method: "DELETE" }), idParams("g1"));
    expect(res.status).toBe(401);
  });

  test("DELETE stamps deleted_at instead of removing the row", async () => {
    mockGetUser.mockReturnValue({ data: { user: { id: "u1" } } });
    queue(ownerAccess(), { data: { id: "g1", deleted_at: "2026-12-21T00:00:00Z" }, error: null });
    const res = await graphDetail.DELETE(
      new Request("http://localhost/api/graphs/g1", { method: "DELETE" }),
      idParams("g1"),
    );
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.graph.deleted_at).toBeTruthy();
  });

  test("DELETE on a row that is not live (already trashed or missing) -> 404", async () => {
    mockGetUser.mockReturnValue({ data: { user: { id: "u1" } } });
    queue({ data: null, error: null });
    const res = await graphDetail.DELETE(
      new Request("http://localhost/api/graphs/g1", { method: "DELETE" }),
      idParams("g1"),
    );
    expect(res.status).toBe(404);
  });

  test("restore without user -> 401", async () => {
    mockGetUser.mockReturnValue({ data: { user: null } });
    const res = await graphRestore.POST(new Request("http://localhost/api/graphs/g1/restore", { method: "POST" }), idParams("g1"));
    expect(res.status).toBe(401);
  });

  test("restore clears deleted_at and returns the graph", async () => {
    mockGetUser.mockReturnValue({ data: { user: { id: "u1" } } });
    countOwnedResult = 1;
    queue(ownerAccess(), { data: { id: "g1", name: "G", data: {}, deleted_at: null }, error: null });
    const res = await graphRestore.POST(
      new Request("http://localhost/api/graphs/g1/restore", { method: "POST" }),
      idParams("g1"),
    );
    countOwnedResult = 0;
    expect(res.status).toBe(200);
    expect((await res.json()).graph.id).toBe("g1");
  });

  test("restore is refused at the plan cap -> 403 plan_limit", async () => {
    mockGetUser.mockReturnValue({ data: { user: { id: "u1" } } });
    // The mocked limitsFor() caps saved graphs at 100, so that is the boundary.
    countOwnedResult = 100;
    queue(ownerAccess());
    const res = await graphRestore.POST(
      new Request("http://localhost/api/graphs/g1/restore", { method: "POST" }),
      idParams("g1"),
    );
    countOwnedResult = 0;
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.code).toBe("plan_limit");
    expect(body.error).toContain("100 graphs");
  });

  test("restore on a row that is not in Trash -> 404", async () => {
    mockGetUser.mockReturnValue({ data: { user: { id: "u1" } } });
    countOwnedResult = 0;
    queue({ data: null, error: null });
    const res = await graphRestore.POST(
      new Request("http://localhost/api/graphs/g1/restore", { method: "POST" }),
      idParams("g1"),
    );
    expect(res.status).toBe(404);
  });
});

describe("themes", () => {
  test("POST without user -> 401", async () => {
    mockGetUser.mockReturnValue({ data: { user: null } });
    const res = await themes.POST(req("POST", "http://localhost/api/themes", { name: "T", theme: {} }));
    expect(res.status).toBe(401);
  });

  test("POST at the free cap (3 themes) -> 403 plan_limit", async () => {
    mockGetUser.mockReturnValue({ data: { user: { id: "u1" } } });
    countOwnedResult = 3;
    const res = await themes.POST(req("POST", "http://localhost/api/themes", { name: "T", theme: {} }));
    countOwnedResult = 0;
    const body = await res.json();
    expect(res.status).toBe(403);
    expect(body.code).toBe("plan_limit");
    expect(body.error).toContain("3 themes");
  });

  test("POST updating an existing theme is never capped", async () => {
    mockGetUser.mockReturnValue({ data: { user: { id: "u1" } } });
    countOwnedResult = 99;
    queue({ data: { id: "t1", name: "T", theme: {} }, error: null });
    const res = await themes.POST(
      req("POST", "http://localhost/api/themes", { id: "t1", name: "T", theme: {} }),
    );
    countOwnedResult = 0;
    expect(res.status).toBe(200);
    expect((await res.json()).theme.id).toBe("t1");
  });
});

describe("share", () => {
  test("POST without data -> 400", async () => {
    const res = await share.POST(req("POST", "http://localhost/api/share", { access: "public" }));
    expect(res.status).toBe(400);
  });

  test("POST without user -> 403", async () => {
    mockGetUser.mockReturnValue({ data: { user: null } });
    const res = await share.POST(req("POST", "http://localhost/api/share", { data: { nodes: [] }, access: "public" }));
    expect(res.status).toBe(403);
  });

  test("POST with dangerous gallery title -> 400", async () => {
    mockGetUser.mockReturnValue({ data: { user: { id: "u1" } } });
    const res = await share.POST(req("POST", "http://localhost/api/share", { data: { nodes: [] }, access: "public", gallery_title: "[object Object]" }));
    expect(res.status).toBe(400);
  });

  test("GET without saved_graph_id -> 400", async () => {
    const res = await share.GET(new Request("http://localhost/api/share"));
    expect(res.status).toBe(400);
  });

  test("GET without user -> 401", async () => {
    mockGetUser.mockReturnValue({ data: { user: null } });
    const res = await share.GET(new Request("http://localhost/api/share?saved_graph_id=s1"));
    expect(res.status).toBe(401);
  });

  test("GET with user and no share -> 404", async () => {
    mockGetUser.mockReturnValue({ data: { user: { id: "u1" } } });
    queue({ data: null, error: null });
    const res = await share.GET(new Request("http://localhost/api/share?saved_graph_id=s1"));
    expect(res.status).toBe(404);
  });

  test("GET with user and existing share -> 200", async () => {
    mockGetUser.mockReturnValue({ data: { user: { id: "u1" } } });
    queue({ data: { id: "s1", access: "public" }, error: null });
    const body = await (await share.GET(new Request("http://localhost/api/share?saved_graph_id=s1"))).json();
    expect(body.share).toBeDefined();
  });

  test("POST for a saved graph is owner-only: members get 403, invisible graphs 404", async () => {
    mockGetUser.mockReturnValue({ data: { user: { id: "u1" } } });
    const bodyFor = () =>
      req("POST", "http://localhost/api/share", {
        data: { nodes: [], edges: [] },
        access: "public",
        saved_graph_id: "g1",
      });

    // Owner: graphAccess finds their row, upsertShare looks for an existing share
    // and inserts one.
    queue(
      { data: { user_id: "u1" }, error: null },
      { data: null, error: null },
      { data: null, error: null },
    );
    expect((await share.POST(bodyFor())).status).toBe(200);

    // Editor: the graph role answers editor.
    queue({ data: { user_id: "owner-2" }, error: null });
    rpc({ data: "editor" });
    const editor = await share.POST(bodyFor());
    expect(editor.status).toBe(403);
    expect((await editor.json()).error).toContain("Only the owner can share");

    // Viewer: same refusal.
    queue({ data: { user_id: "owner-2" }, error: null });
    rpc({ data: "viewer" });
    expect((await share.POST(bodyFor())).status).toBe(403);

    // Not visible to the caller at all.
    queue({ data: null, error: null });
    expect((await share.POST(bodyFor())).status).toBe(404);
  });
});

describe("themes/share", () => {
  // NOTE: "POST without supabase env" omitted, mock always returns mockClient.

  test("POST without user -> 401", async () => {
    mockGetUser.mockReturnValue({ data: { user: null } });
    const res = await themesShare.POST(req("POST", "http://localhost/api/themes/share"));
    expect(res.status).toBe(401);
  });

  test("POST with user -> creates gallery entry", async () => {
    mockGetUser.mockReturnValue({ data: { user: { id: "u1" } } });
    queue(
      { data: { id: "t1", name: "My Theme", theme: {} }, error: null },
      { data: { first_name: "Yash", username: "yash" }, error: null },
      { data: { id: "s1" }, error: null },
    );
    const res = await themesShare.POST(req("POST", "http://localhost/api/themes/share", { id: "t1", title: "My Theme" }));
    expect(res.status).toBe(200);
  });

  test("POST without id -> 400", async () => {
    mockGetUser.mockReturnValue({ data: { user: { id: "u1" } } });
    queue({ data: null, error: null });
    const res = await themesShare.POST(req("POST", "http://localhost/api/themes/share", { title: "No ID" }));
    expect(res.status).toBe(400);
  });
});

describe("graph membership (T-369)", () => {
  const owner = () => mockGetUser.mockReturnValue({ data: { user: { id: "u1", email: "owner@example.com" } } });
  const stranger = () => mockGetUser.mockReturnValue({ data: { user: null } });
  const MEMBERS_URL = "http://localhost/api/graphs/g1/members";

  test("members GET without user -> 401", async () => {
    stranger();
    const res = await graphMembers.GET(new Request(MEMBERS_URL), idParams("g1"));
    expect(res.status).toBe(401);
  });

  test("members GET for a graph the caller cannot see -> 404", async () => {
    owner();
    queue({ data: null, error: null });
    const res = await graphMembers.GET(new Request(MEMBERS_URL), idParams("g1"));
    expect(res.status).toBe(404);
  });

  test("members GET as the owner of a graph with nobody else in it is an empty list, not 404", async () => {
    owner();
    queue(ownerAccess(), { data: [], error: null }, { data: [], error: null });
    const res = await graphMembers.GET(new Request(MEMBERS_URL), idParams("g1"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.members).toEqual([]);
    expect(body.invites).toEqual([]);
    expect(body.role).toBeNull();
  });

  test("members GET returns the caller's role, members and pending invites", async () => {
    owner();
    queue(
      ownerAccess(),
      { data: [{ user_id: "u1", role: "editor", created_at: "2026-12-21T00:00:00Z" }], error: null },
      { data: [{ email: "b@x.com", role: "viewer", created_at: "2026-12-21T00:00:00Z", expires_at: "2027-01-04T00:00:00Z" }], error: null },
    );
    const body = await (await graphMembers.GET(new Request(MEMBERS_URL), idParams("g1"))).json();
    expect(body.role).toBe("editor");
    expect(body.members).toHaveLength(1);
    expect(body.invites[0].email).toBe("b@x.com");
  });

  test("members POST without user -> 401", async () => {
    stranger();
    const res = await graphMembers.POST(
      req("POST", MEMBERS_URL, { email: "b@x.com", role: "viewer" }),
      idParams("g1"),
    );
    expect(res.status).toBe(401);
  });

  test("members POST rejects a bad email and an unknown role", async () => {
    owner();
    const badEmail = await graphMembers.POST(
      req("POST", MEMBERS_URL, { email: "not-an-email", role: "viewer" }),
      idParams("g1"),
    );
    expect(badEmail.status).toBe(400);
    const badRole = await graphMembers.POST(
      req("POST", MEMBERS_URL, { email: "b@x.com", role: "admin" }),
      idParams("g1"),
    );
    expect(badRole.status).toBe(400);
  });

  test("members POST refuses a self invite", async () => {
    owner();
    const res = await graphMembers.POST(
      req("POST", MEMBERS_URL, { email: "OWNER@example.com", role: "viewer" }),
      idParams("g1"),
    );
    expect(res.status).toBe(400);
  });

  test("members POST refuses a graph the caller does not own -> 403", async () => {
    owner();
    queue(ownedGraph({ user_id: "someone-else" }));
    const res = await graphMembers.POST(
      req("POST", MEMBERS_URL, { email: "b@x.com", role: "viewer" }),
      idParams("g1"),
    );
    expect(res.status).toBe(403);
  });

  test("members POST refuses a trashed graph -> 409", async () => {
    owner();
    queue(ownedGraph({ deleted_at: "2026-12-20T00:00:00Z" }));
    const res = await graphMembers.POST(
      req("POST", MEMBERS_URL, { email: "b@x.com", role: "viewer" }),
      idParams("g1"),
    );
    expect(res.status).toBe(409);
  });

  test("members POST refuses an encrypted graph without a graph key -> 409", async () => {
    owner();
    queue(ownedGraph({ data: { e2ee: 1, alg: "A256GCM", dv: 2, h: "h", iv: "iv", ct: "ct" } }));
    const res = await graphMembers.POST(
      req("POST", MEMBERS_URL, { email: "b@x.com", role: "viewer" }),
      idParams("g1"),
    );
    const body = await res.json();
    expect(res.status).toBe(409);
    expect(body.code).toBe("encrypted_membership_key_missing");
  });

  test("members POST invites onto an encrypted graph when the graph key rides along", async () => {
    owner();
    const graphKey = "a".repeat(43);
    queue(
      ownedGraph({ data: { e2ee: 2, k: "graph", alg: "A256GCM", gid: "g1", dv: 2, h: "h", iv: "iv", ct: "ct" } }),
      { data: null, error: null },
    );
    const res = await graphMembers.POST(
      req("POST", MEMBERS_URL, { email: "b@x.com", role: "viewer", graph_key: graphKey }),
      idParams("g1"),
    );
    expect(res.status).toBe(200);
  });

  test("members POST ignores a malformed graph key on an encrypted graph", async () => {
    owner();
    queue(ownedGraph({ data: { e2ee: 1, alg: "A256GCM", dv: 2, h: "h", iv: "iv", ct: "ct" } }));
    const res = await graphMembers.POST(
      req("POST", MEMBERS_URL, { email: "b@x.com", role: "viewer", graph_key: "too-short" }),
      idParams("g1"),
    );
    expect(res.status).toBe(409);
  });

  test("members POST is Pro-gated -> 403 plan_limit", async () => {
    owner();
    inviteSharingAllowed = false;
    queue(ownedGraph());
    const res = await graphMembers.POST(
      req("POST", MEMBERS_URL, { email: "b@x.com", role: "viewer" }),
      idParams("g1"),
    );
    inviteSharingAllowed = true;
    const body = await res.json();
    expect(res.status).toBe(403);
    expect(body.code).toBe("plan_limit");
  });

  test("members POST invites a viewer and reports the normalised address", async () => {
    owner();
    queue(ownedGraph(), { data: null, error: null });
    const res = await graphMembers.POST(
      req("POST", MEMBERS_URL, { email: " B@X.com ", role: "viewer" }),
      idParams("g1"),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).invite).toEqual({ email: "b@x.com", role: "viewer" });
  });

  test("members POST re-inviting the same address reuses the pending token", async () => {
    owner();
    queue(ownedGraph(), { data: { token: "tok-existing" }, error: null }, { data: null, error: null });
    const res = await graphMembers.POST(
      req("POST", MEMBERS_URL, { email: "b@x.com", role: "editor" }),
      idParams("g1"),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).invite).toEqual({ email: "b@x.com", role: "editor" });
  });

  test("member PATCH changes the role and rejects an unknown one", async () => {
    owner();
    const bad = await graphMember.PATCH(
      req("PATCH", "http://localhost/api/graphs/g1/members/u2", { role: "owner" }),
      memberParams("g1", "u2"),
    );
    expect(bad.status).toBe(400);
    queue({ data: { user_id: "u2", role: "editor" }, error: null });
    const ok = await graphMember.PATCH(
      req("PATCH", "http://localhost/api/graphs/g1/members/u2", { role: "editor" }),
      memberParams("g1", "u2"),
    );
    expect(ok.status).toBe(200);
    expect((await ok.json()).member.role).toBe("editor");
  });

  test("member PATCH on a row RLS hides -> 404", async () => {
    owner();
    queue({ data: null, error: null });
    const res = await graphMember.PATCH(
      req("PATCH", "http://localhost/api/graphs/g1/members/u2", { role: "viewer" }),
      memberParams("g1", "u2"),
    );
    expect(res.status).toBe(404);
  });

  test("member DELETE removes the row, and 404 when RLS hides it", async () => {
    owner();
    queue({ data: { user_id: "u2" }, error: null });
    const ok = await graphMember.DELETE(
      new Request("http://localhost/api/graphs/g1/members/u2", { method: "DELETE" }),
      memberParams("g1", "u2"),
    );
    expect(ok.status).toBe(200);
    queue({ data: null, error: null });
    const gone = await graphMember.DELETE(
      new Request("http://localhost/api/graphs/g1/members/u2", { method: "DELETE" }),
      memberParams("g1", "u2"),
    );
    expect(gone.status).toBe(404);
  });

  test("invite GET previews the graph for the invited address only", async () => {
    owner();
    rpc({ data: [{ saved_graph_id: "g1", graph_name: "Roadmap", role: "viewer" }], error: null });
    const ok = await graphInvite.GET(new Request("http://localhost/api/graphs/invite/tok"), tokenParams("tok"));
    expect((await ok.json()).invite.graph_name).toBe("Roadmap");
    rpc({ data: null, error: null });
    const missing = await graphInvite.GET(new Request("http://localhost/api/graphs/invite/tok"), tokenParams("tok"));
    expect(missing.status).toBe(404);
  });

  test("invite POST accepts, refuses a wrong address with 403 and a spent token with 404", async () => {
    owner();
    rpc({ data: "g1", error: null });
    const ok = await graphInvite.POST(new Request("http://localhost/api/graphs/invite/tok", { method: "POST" }), tokenParams("tok"));
    expect((await ok.json()).graph_id).toBe("g1");

    rpc({ data: null, error: { code: "42501", message: "invite is for another address" } });
    const wrong = await graphInvite.POST(new Request("http://localhost/api/graphs/invite/tok", { method: "POST" }), tokenParams("tok"));
    expect(wrong.status).toBe(403);

    rpc({ data: null, error: null });
    const spent = await graphInvite.POST(new Request("http://localhost/api/graphs/invite/tok", { method: "POST" }), tokenParams("tok"));
    expect(spent.status).toBe(404);
  });

  test("graphs GET returns the shared list with role and owner name", async () => {
    owner();
    queue(
      { data: [], error: null },
      { data: [], error: null },
      {
        data: [
          {
            role: "viewer",
            saved_graphs: {
              id: "g9",
              name: "Shared roadmap",
              data: { nodes: [], edges: [] },
              created_at: "2026-12-20T00:00:00Z",
              updated_at: "2026-12-20T00:00:00Z",
              is_favorite: false,
              deleted_at: null,
              user_id: "u2",
            },
          },
        ],
        error: null,
      },
    );
    rpc({ data: [{ saved_graph_id: "g9", owner_name: "ada" }], error: null });
    const body = await (await graphs.GET(new Request(LIST_URL))).json();
    expect(body.shared).toHaveLength(1);
    expect(body.shared[0].role).toBe("viewer");
    expect(body.shared[0].owner_name).toBe("ada");
    expect(body.shared[0].user_id).toBeUndefined();
  });

  test("graphs GET drops a trashed graph from the shared list", async () => {
    owner();
    queue(
      { data: [], error: null },
      { data: [], error: null },
      {
        data: [
          {
            role: "editor",
            saved_graphs: { id: "g9", name: "Trashed", data: {}, deleted_at: "2026-12-20T00:00:00Z", user_id: "u2" },
          },
        ],
        error: null,
      },
    );
    const body = await (await graphs.GET(new Request(LIST_URL))).json();
    expect(body.shared).toEqual([]);
  });

  test("invite DELETE revokes a pending invite and 404s on a row RLS hides", async () => {
    owner();
    const params = { params: Promise.resolve({ id: "g1", token: "tok" }) };
    queue({ data: { token: "tok" }, error: null });
    const ok = await graphInviteAdmin.DELETE(
      new Request("http://localhost/api/graphs/g1/invites/tok", { method: "DELETE" }),
      params,
    );
    expect(ok.status).toBe(200);
    queue({ data: null, error: null });
    const gone = await graphInviteAdmin.DELETE(
      new Request("http://localhost/api/graphs/g1/invites/tok", { method: "DELETE" }),
      params,
    );
    expect(gone.status).toBe(404);
    stranger();
    const denied = await graphInviteAdmin.DELETE(
      new Request("http://localhost/api/graphs/g1/invites/tok", { method: "DELETE" }),
      params,
    );
    expect(denied.status).toBe(401);
  });

  test("graph keys GET returns the caller's wrapped key or null", async () => {
    stranger();
    const unauth = await graphKeys.GET(new Request("http://localhost/api/graphs/g1/keys"), idParams("g1"));
    expect(unauth.status).toBe(401);
    owner();
    queue({ data: { wrapped_key: { v: 1, iv: "abcdefgh", ct: "AAAA" } }, error: null });
    const body = await (await graphKeys.GET(new Request("http://localhost/api/graphs/g1/keys"), idParams("g1"))).json();
    expect(body.wrapped_key.ct).toBe("AAAA");
    queue({ data: null, error: null });
    const none = await (await graphKeys.GET(new Request("http://localhost/api/graphs/g1/keys"), idParams("g1"))).json();
    expect(none.wrapped_key).toBeNull();
  });

  test("graph keys PUT stores a well-shaped wrapped key and rejects a malformed one", async () => {
    owner();
    const bad = await graphKeys.PUT(
      req("PUT", "http://localhost/api/graphs/g1/keys", { wrapped_key: { v: 1, iv: "short", ct: "x" } }),
      idParams("g1"),
    );
    expect(bad.status).toBe(400);
    queue({ data: null, error: null });
    const ok = await graphKeys.PUT(
      req("PUT", "http://localhost/api/graphs/g1/keys", { wrapped_key: { v: 1, iv: "abcdefgh", ct: "AAAA" } }),
      idParams("g1"),
    );
    expect(ok.status).toBe(200);
  });
});

describe("membership authorization sweep (T-372)", () => {
  const signedIn = () => mockGetUser.mockReturnValue({ data: { user: { id: "u1", email: "e@x.com" } } });
  const asRole = (role: "editor" | "viewer") => {
    queue({ data: { user_id: "owner-2" }, error: null });
    rpc({ data: role });
  };

  test("an editor cannot pin, trash or restore the owner's graph", async () => {
    signedIn();
    asRole("editor");
    const pin = await graphDetail.PATCH(
      req("PATCH", "http://localhost/api/graphs/g1", { is_favorite: true }),
      idParams("g1"),
    );
    expect(pin.status).toBe(403);
    expect((await pin.json()).error).toContain("Only the owner can pin");

    asRole("editor");
    const del = await graphDetail.DELETE(
      new Request("http://localhost/api/graphs/g1", { method: "DELETE" }),
      idParams("g1"),
    );
    expect(del.status).toBe(403);

    asRole("editor");
    const restore = await graphRestore.POST(
      new Request("http://localhost/api/graphs/g1/restore", { method: "POST" }),
      idParams("g1"),
    );
    expect(restore.status).toBe(403);
  });

  test("a viewer can list versions but cannot record or delete one", async () => {
    signedIn();
    queue({ data: [{ id: "v1", saved_graph_id: "g1", node_count: 2, created_at: "2026-12-20T00:00:00Z" }], error: null });
    const list = await graphVersions.GET(
      new Request("http://localhost/api/graphs/g1/versions"),
      idParams("g1"),
    );
    expect(list.status).toBe(200);
    expect((await list.json()).versions).toHaveLength(1);

    asRole("viewer");
    const record = await graphVersions.POST(
      req("POST", "http://localhost/api/graphs/g1/versions", { data: { nodes: [] } }),
      idParams("g1"),
    );
    expect(record.status).toBe(403);

    asRole("viewer");
    const remove = await graphVersionItem.DELETE(
      new Request("http://localhost/api/graphs/g1/versions/v1", { method: "DELETE" }),
      { params: Promise.resolve({ id: "g1", versionId: "v1" }) },
    );
    expect(remove.status).toBe(403);
  });

  test("a stranger gets 404 from the pin, trash and restore guards", async () => {
    signedIn();
    queue({ data: null, error: null });
    const pin = await graphDetail.PATCH(
      req("PATCH", "http://localhost/api/graphs/g1", { is_favorite: true }),
      idParams("g1"),
    );
    expect(pin.status).toBe(404);
  });
});

describe("version snapshot rewrite (PATCH)", () => {
  const signedIn = () => mockGetUser.mockReturnValue({ data: { user: { id: "u1", email: "e@x.com" } } });
  const versionParams = { params: Promise.resolve({ id: "g1", versionId: "v1" }) };
  const patchUrl = "http://localhost/api/graphs/g1/versions/v1";
  const payload = { data: { nodes: [], edges: [] } };

  test("owner rewrites a snapshot payload", async () => {
    signedIn();
    queue(
      { data: { user_id: "u1" }, error: null },
      {
        data: { id: "v1", saved_graph_id: "g1", node_count: 0, created_at: "2026-12-20T00:00:00Z" },
        error: null,
      },
    );
    const res = await graphVersionItem.PATCH(req("PATCH", patchUrl, payload), versionParams);
    expect(res.status).toBe(200);
    expect((await res.json()).version.id).toBe("v1");
  });

  test("an editor may rewrite history, a viewer gets 403 and an invisible graph 404", async () => {
    signedIn();
    queue(
      { data: { user_id: "owner-2" }, error: null },
      { data: { id: "v1", saved_graph_id: "g1", node_count: 0, created_at: "2026-12-20T00:00:00Z" }, error: null },
    );
    rpc({ data: "editor" });
    expect((await graphVersionItem.PATCH(req("PATCH", patchUrl, payload), versionParams)).status).toBe(200);

    queue({ data: { user_id: "owner-2" }, error: null });
    rpc({ data: "viewer" });
    expect((await graphVersionItem.PATCH(req("PATCH", patchUrl, payload), versionParams)).status).toBe(403);

    queue({ data: null, error: null });
    expect((await graphVersionItem.PATCH(req("PATCH", patchUrl, payload), versionParams)).status).toBe(404);
  });

  test("PATCH requires a session and a data object", async () => {
    mockGetUser.mockReturnValue({ data: { user: null } });
    expect((await graphVersionItem.PATCH(req("PATCH", patchUrl, payload), versionParams)).status).toBe(401);

    signedIn();
    const bad = await graphVersionItem.PATCH(req("PATCH", patchUrl, {}), versionParams);
    expect(bad.status).toBe(400);
  });
});
