import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

// Mock boundaries, not the panel's steps or the Zustand store.
const toast = mock(() => {});
const onRequireAuth = mock(() => {});
mock.module("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));
const actualUseProfile = await import("@/hooks/use-profile");
mock.module("@/hooks/use-profile", () => ({
  ...actualUseProfile,
  useProfile: () => ({ first_name: "Ada", last_name: "Lovelace", username: "ada" }),
}));
// OS path resolution and the snapshot builder are store-side concerns with their
// own tests; the panel only needs a stable snapshot to send.
const SNAPSHOT = { nodes: [{ id: "n1", data: { label: "root" } }], edges: [] };
// bun's mock.module registry is process-wide: a partial factory also replaces the
// module for every later test file. Spread the real module and override only the
// functions this suite stubs (CustomNode imports two others from fileOps).
const actualFileOps = await import("@/lib/fewer/fileOps");
mock.module("@/lib/fewer/fileOps", () => ({
  ...actualFileOps,
  resolveRootLocalPath: async () => {},
}));
const actualSnapshot = await import("@/lib/fewer/snapshot");
// Capture the real builder before mocking: the mock factory below reads this
// namespace, which mock.module rewrites, so reading it lazily would recurse.
const realBuildSnapshot = actualSnapshot.buildSnapshot;
// Dirty-tracking tests need the real snapshot builder; save-path tests keep the
// fixed SNAPSHOT so their payload assertions stay simple.
let realSnapshotBuild = false;
mock.module("@/lib/fewer/snapshot", () => ({
  ...actualSnapshot,
  buildSnapshot: () => (realSnapshotBuild ? realBuildSnapshot() : SNAPSHOT),
  applySnapshot: () => {},
}));
mock.module("@/components/fewer/VersionHistoryDialog", () => ({ VersionHistoryDialog: () => null }));

const { SavedGraphsPanel } = await import("@/components/fewer/SavedGraphsPanel");
const { GraphMembersDialog } = await import("@/components/fewer/GraphMembersDialog");
const { invalidateSavedGraphsCache } = await import("@/lib/fewer/savedGraphsCache");
const { GRAPHS_CHANGED_EVENT } = await import("@/lib/fewer/memberModel");
const { useGraphStore } = await import("@/store/graphStore");
const initial = useGraphStore.getInitialState();

const requests: { url: string; init?: RequestInit }[] = [];
let graphs: unknown[] = [];
let trashRows: unknown[] = [];
let sharedRows: unknown[] = [];
let saveStatus = 200;
let saveBody: Record<string, unknown> = { id: "g-new" };
let shareStatus = 200;
let shareBody: Record<string, unknown> = { id: "s1" };
const originalFetch = globalThis.fetch;

const savedRow = (over: Record<string, unknown> = {}) => ({
  id: "g1",
  name: "G",
  data: SNAPSHOT,
  updated_at: new Date().toISOString(),
  ...over,
});

const oneNode = [{ id: "n1", position: { x: 0, y: 0 }, data: { label: "root", type: "folder" } }];

beforeEach(() => {
  // The listing cache is module scope and survives across tests (T-413).
  invalidateSavedGraphsCache();
  graphs = [];
  trashRows = [];
  sharedRows = [];
  saveStatus = 200;
  saveBody = { id: "g-new" };
  shareStatus = 200;
  shareBody = { id: "s1" };
  toast.mockClear();
  onRequireAuth.mockClear();
  realSnapshotBuild = false;
  requests.length = 0;
  useGraphStore.setState({ ...initial, nodes: [], edges: [] }, true);
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    requests.push({ url, init });
    if (url.startsWith("/api/share?")) return Response.json({}, { status: 404 });
    if (url === "/api/share" && init?.method === "POST") return Response.json(shareBody, { status: shareStatus });
    if (url === "/api/graphs" && init?.method === "POST") {
      if (saveStatus !== 200) return Response.json(saveBody, { status: saveStatus });
      const sent = JSON.parse(String(init.body)) as { id?: string; name: string };
      return Response.json({ graph: { id: sent.id ?? "g-new", name: sent.name } });
    }
    if (url === "/api/graphs?trash=1") return Response.json({ graphs: trashRows });
    if (url === "/api/graphs") return Response.json({ graphs, shared: sharedRows });
    if (url === "/api/graphs/g9/members") return Response.json({ role: "viewer", me: "u1", members: [{ user_id: "u1", role: "viewer" }], invites: [] });
    if (url === "/api/graphs/g1/members" && init?.method === "POST") return Response.json({ invite: { email: "new@x.com", role: "viewer" } });
    if (url === "/api/graphs/g1/members") return Response.json({ role: null, me: "u1", members: [], invites: [] });
    if (url.endsWith("/restore") && init?.method === "POST") return Response.json({ graph: { id: "g1" } });
    if (url.startsWith("/api/graphs/") && init?.method === "DELETE") return Response.json({ ok: true });
    throw new Error(`Unexpected fetch: ${url}`);
  }) as typeof fetch;
});

afterEach(() => {
  cleanup();
  realSnapshotBuild = false;
  globalThis.fetch = originalFetch;
  useGraphStore.setState(initial, true);
});

const saveButton = () => screen.getByRole("button", { name: /^Save$/ });

async function openSaveDialog() {
  fireEvent.click(saveButton());
  await waitFor(() => expect(screen.getByLabelText("Name")).toBeTruthy());
}

async function openShareDialog() {
  await waitFor(() => expect(screen.getByTitle("Share")).toBeTruthy());
  fireEvent.click(screen.getByTitle("Share"));
  // The invite list only renders once invite mode is chosen.
  await waitFor(() => expect(screen.getByRole("button", { name: /Invite only/ })).toBeTruthy());
  fireEvent.click(screen.getByRole("button", { name: /Invite only/ }));
  await waitFor(() => expect(screen.getByLabelText("Invited emails")).toBeTruthy());
}

describe("Saved graphs panel: save path", () => {
  test("a signed-out Save asks for auth instead of saving", async () => {
    render(<SavedGraphsPanel onRequireAuth={onRequireAuth} />);
    fireEvent.click(saveButton());
    expect(onRequireAuth).toHaveBeenCalledTimes(1);
    expect(requests.filter((r) => r.init?.method === "POST")).toHaveLength(0);
    expect(screen.queryByLabelText("Name")).toBeNull();
  });

  test("an empty canvas warns instead of opening the dialog", async () => {
    useGraphStore.setState({ tier: "free" });
    render(<SavedGraphsPanel onRequireAuth={onRequireAuth} />);
    fireEvent.click(saveButton());
    expect(toast).toHaveBeenCalledWith({ title: "Nothing to save", description: "Add cards to your canvas first." });
    expect(screen.queryByLabelText("Name")).toBeNull();
  });

  test("save posts the trimmed name and the snapshot, then confirms", async () => {
    useGraphStore.setState({ ...initial, nodes: oneNode, edges: [], tier: "free" }, true);
    render(<SavedGraphsPanel onRequireAuth={onRequireAuth} />);
    await openSaveDialog();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "  My Graph  " } });
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^Save$/ }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({ title: "Saved", description: '"My Graph" saved to your account.' }),
    );
    const post = requests.find((r) => r.url === "/api/graphs" && r.init?.method === "POST");
    expect(JSON.parse(String(post?.init?.body))).toEqual({ name: "My Graph", data: SNAPSHOT });
  });

  test("a failed save surfaces the API message and keeps the dialog open", async () => {
    saveStatus = 500;
    saveBody = { error: "Too many graphs" };
    useGraphStore.setState({ ...initial, nodes: oneNode, edges: [], tier: "free" }, true);
    render(<SavedGraphsPanel onRequireAuth={onRequireAuth} />);
    await openSaveDialog();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "My Graph" } });
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^Save$/ }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        title: "Could not save",
        description: "Too many graphs",
        variant: "destructive",
      }),
    );
    expect(screen.getByLabelText("Name")).toBeTruthy();
  });

  test("Save changes updates the open directory in place, with no dialog", async () => {
    useGraphStore.setState({ ...initial, nodes: oneNode, edges: [], tier: "free" }, true);
    // A row whose saved snapshot differs from the canvas forces a real write.
    graphs = [savedRow({ data: { nodes: [], edges: [] } })];
    render(<SavedGraphsPanel onRequireAuth={onRequireAuth} />);
    fireEvent.click(await screen.findByTitle("Load G"));
    await waitFor(() => expect(screen.getByRole("button", { name: /Save changes/ })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Save changes/ }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        title: "Graph updated",
        description: '"G" updated with a new version.',
      }),
    );
    expect(screen.queryByLabelText("Name")).toBeNull();
    const post = requests.find((r) => r.url === "/api/graphs" && r.init?.method === "POST");
    expect(JSON.parse(String(post?.init?.body))).toEqual({ id: "g1", name: "G", data: SNAPSHOT });
  });

  test("Save as copy names a new row and leaves the original alone", async () => {
    useGraphStore.setState({ ...initial, nodes: oneNode, edges: [], tier: "free" }, true);
    graphs = [savedRow()];
    render(<SavedGraphsPanel onRequireAuth={onRequireAuth} />);
    fireEvent.click(await screen.findByTitle("Load G"));
    await waitFor(() => expect(screen.getByLabelText("Save as copy")).toBeTruthy());
    fireEvent.click(screen.getByLabelText("Save as copy"));
    await waitFor(() => expect(screen.getByLabelText("Name")).toBeTruthy());
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("G (copy)");
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^Save copy$/ }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        title: "Saved a copy",
        description: '"G (copy)" is a new directory. The original is unchanged.',
      }),
    );
    const post = requests.find((r) => r.url === "/api/graphs" && r.init?.method === "POST");
    expect(JSON.parse(String(post?.init?.body))).toEqual({ name: "G (copy)", data: SNAPSHOT });
  });

  test("a React Flow re-measure after loading does not count as unsaved changes", async () => {
    realSnapshotBuild = true;
    const styledNode = { ...oneNode[0], style: { width: 220, height: 80 } };
    useGraphStore.setState({ ...initial, nodes: [styledNode], edges: [], tier: "free" }, true);
    const rowData = realBuildSnapshot();
    graphs = [savedRow({ data: rowData }), savedRow({ id: "g2", name: "H", data: rowData })];
    render(<SavedGraphsPanel onRequireAuth={onRequireAuth} />);
    fireEvent.click(await screen.findByTitle("Load G"));
    await waitFor(() => expect(screen.getByText(/All changes saved to/)).toBeTruthy());

    // React Flow measures the cards after load and stamps `measured` into a
    // fresh nodes array; nothing save-relevant changed.
    act(() => {
      const measured = useGraphStore.getState().nodes.map((n: Record<string, unknown>) => ({
        ...n,
        measured: { width: 220, height: 80 },
        style: { ...(n.style as Record<string, unknown>) },
      }));
      useGraphStore.setState({ nodes: measured });
    });
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByText(/Unsaved changes to/)).toBeNull();
    expect(screen.getByText(/All changes saved to/)).toBeTruthy();

    // Switching rows must open the next directory without the guard dialog.
    fireEvent.click(screen.getByTitle("Load H"));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({ title: "Loaded", description: '"H" loaded.' }),
    );
    expect(screen.queryByText(/has changes that are not saved yet/)).toBeNull();
  });

  test("a real edit still asks before another row replaces the canvas", async () => {
    realSnapshotBuild = true;
    useGraphStore.setState({ ...initial, nodes: oneNode, edges: [], tier: "free" }, true);
    const rowData = realBuildSnapshot();
    graphs = [savedRow({ data: rowData }), savedRow({ id: "g2", name: "H", data: rowData })];
    render(<SavedGraphsPanel onRequireAuth={onRequireAuth} />);
    fireEvent.click(await screen.findByTitle("Load G"));
    await waitFor(() => expect(screen.getByText(/All changes saved to/)).toBeTruthy());

    act(() => {
      useGraphStore.setState({
        nodes: [
          ...useGraphStore.getState().nodes,
          { id: "n2", position: { x: 0, y: 0 }, data: { label: "new", type: "folder" } },
        ],
      });
    });
    await waitFor(() => expect(screen.getByText(/Unsaved changes to/)).toBeTruthy());

    fireEvent.click(screen.getByTitle("Load H"));
    await waitFor(() => expect(screen.getByText(/has changes that are not saved yet/)).toBeTruthy());
  });
});

describe("Saved graphs panel: list actions", () => {
  test("row name, card count and time are always visible, not hover-only", async () => {
    useGraphStore.setState({ tier: "free" });
    graphs = [savedRow()];
    render(<SavedGraphsPanel onRequireAuth={onRequireAuth} />);
    const name = await screen.findByText("G");
    expect(name).toBeTruthy();
    expect(screen.getByText(/1 cards ·/)).toBeTruthy();
    // The details live in the row itself, outside the hover-only action overlay.
    expect(name.closest(".opacity-0")).toBeNull();
  });

  test("delete moves the row to Trash once the API confirms (T-283)", async () => {
    useGraphStore.setState({ tier: "free" });
    graphs = [savedRow()];
    render(<SavedGraphsPanel onRequireAuth={onRequireAuth} />);
    await waitFor(() => expect(screen.getByTitle("Delete")).toBeTruthy());
    fireEvent.click(screen.getByTitle("Delete"));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        title: "Moved to trash",
        description: '"G" can be restored from Trash for 30 days.',
      }),
    );
    const del = requests.find((r) => r.init?.method === "DELETE");
    expect(del?.url).toBe("/api/graphs/g1");
    // The row is gone from the live list but stays in Trash, collapsed behind
    // the toggle.
    await waitFor(() => expect(screen.getByTitle("Deleted saved graphs, kept for 30 days")).toBeTruthy());
    expect(screen.getByRole("button", { name: /Trash \(1\)/ })).toBeTruthy();
  });

  test("a row in Trash restores back into the live list", async () => {
    useGraphStore.setState({ tier: "free" });
    trashRows = [savedRow({ deleted_at: new Date().toISOString() })];
    render(<SavedGraphsPanel onRequireAuth={onRequireAuth} />);
    await waitFor(() => expect(screen.getByRole("button", { name: /Trash \(1\)/ })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Trash \(1\)/ }));
    await waitFor(() => expect(screen.getByTitle("Restore G")).toBeTruthy());
    fireEvent.click(screen.getByTitle("Restore G"));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({ title: "Restored", description: '"G" is back in your list.' }),
    );
    const restore = requests.find((r) => r.url === "/api/graphs/g1/restore");
    expect(restore?.init?.method).toBe("POST");
  });

  test("a shared graph shows its owner and role, and leaving drops the membership", async () => {
    useGraphStore.setState({ tier: "free" });
    sharedRows = [
      savedRow({ id: "g9", name: "Team roadmap", role: "viewer", owner_name: "Ada" }),
    ];
    render(<SavedGraphsPanel onRequireAuth={onRequireAuth} />);
    await waitFor(() => expect(screen.getByText("Shared with you")).toBeTruthy());
    expect(screen.getByText(/by Ada/)).toBeTruthy();
    expect(screen.getByTitle("You are Viewer on this graph")).toBeTruthy();
    fireEvent.click(screen.getByTitle("Leave Team roadmap"));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        title: "Left the graph",
        description: "You no longer have access to “Team roadmap”.",
      }),
    );
    const leave = requests.find((r) => r.url === "/api/graphs/g9/members/u1" && r.init?.method === "DELETE");
    expect(leave).toBeTruthy();
  });

  test("the people dialog lists members and sends an invite", async () => {
    useGraphStore.setState({ tier: "free" });
    graphs = [savedRow()];
    render(<SavedGraphsPanel onRequireAuth={onRequireAuth} />);
    await waitFor(() => expect(screen.getByTitle("People with access")).toBeTruthy());
    fireEvent.click(screen.getByTitle("People with access"));
    await waitFor(() => expect(screen.getByLabelText("Invite by email")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Invite by email"), { target: { value: " New@X.com " } });
    fireEvent.click(screen.getByRole("button", { name: /^Invite$/ }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        title: "Invite sent",
        description: "new@x.com was invited as Viewer.",
      }),
    );
    const post = requests.find((r) => r.url.endsWith("/members") && r.init?.method === "POST");
    expect(JSON.parse(String(post?.init?.body))).toEqual({ email: "new@x.com", role: "viewer" });
  });
});

describe("Saved graphs panel: share path", () => {
  test("an invite share normalises the list and posts it", async () => {
    useGraphStore.setState({ tier: "free" });
    graphs = [savedRow()];
    render(<SavedGraphsPanel onRequireAuth={onRequireAuth} />);
    await openShareDialog();
    fireEvent.change(screen.getByLabelText("Invited emails"), { target: { value: " A@X.com , b@x.com " } });
    fireEvent.click(screen.getByRole("button", { name: "Generate link" }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({ title: "Invites sent", description: "Emailed 2 invitees a private link." }),
    );
    const post = requests.find((r) => r.url === "/api/share" && r.init?.method === "POST");
    const body = JSON.parse(String(post?.init?.body));
    expect(body.invited_emails).toEqual(["a@x.com", "b@x.com"]);
    expect(body.access).toBe("invite");
    expect(body.in_gallery).toBe(false);
  });

  test("a malformed invite address blocks the request", async () => {
    useGraphStore.setState({ tier: "free" });
    graphs = [savedRow()];
    render(<SavedGraphsPanel onRequireAuth={onRequireAuth} />);
    await openShareDialog();
    fireEvent.change(screen.getByLabelText("Invited emails"), { target: { value: "a@x.com, nope" } });
    fireEvent.click(screen.getByRole("button", { name: "Generate link" }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Invalid email", description: '"nope" is not a valid email.', variant: "destructive" }),
      ),
    );
    expect(requests.filter((r) => r.url === "/api/share" && r.init?.method === "POST")).toHaveLength(0);
  });
});

describe("shared listing cache (T-413)", () => {
  test("one GET /api/graphs plus one Trash request per load, and a remount inside the TTL asks for nothing", async () => {
    useGraphStore.setState({ ...initial, tier: "free", nodes: [], edges: [] }, true);
    graphs = [savedRow({ id: "g1", name: "One" })];
    const first = render(<SavedGraphsPanel onRequireAuth={onRequireAuth} />);
    await waitFor(() => expect(screen.getByText("One")).toBeTruthy());
    // T-413: live + shared ride one request; Trash is the only second call.
    expect(requests.filter((r) => r.url === "/api/graphs")).toHaveLength(1);
    expect(requests.filter((r) => r.url === "/api/graphs?trash=1")).toHaveLength(1);

    first.unmount();
    cleanup();
    requests.length = 0;
    render(<SavedGraphsPanel onRequireAuth={onRequireAuth} />);
    await waitFor(() => expect(screen.getByText("One")).toBeTruthy());
    // No listing request on the remount (other suites can leak a signed-in
    // auth mock, which adds /api/profile and /api/e2ee calls: count only the
    // graph endpoints).
    expect(requests.filter((r) => r.url.startsWith("/api/graphs")).map((r) => r.url)).toEqual([]);
  });

  test("GRAPHS_CHANGED_EVENT forces a refetch even inside the TTL", async () => {
    useGraphStore.setState({ ...initial, tier: "free", nodes: [], edges: [] }, true);
    graphs = [savedRow({ id: "g1", name: "One" })];
    render(<SavedGraphsPanel onRequireAuth={onRequireAuth} />);
    await waitFor(() => expect(screen.getByText("One")).toBeTruthy());
    requests.length = 0;
    graphs = [savedRow({ id: "g1", name: "One" }), savedRow({ id: "g2", name: "Two" })];
    act(() => { window.dispatchEvent(new Event(GRAPHS_CHANGED_EVENT)); });
    await waitFor(() => expect(screen.getByText("Two")).toBeTruthy());
    expect(requests.filter((r) => r.url === "/api/graphs")).toHaveLength(1);
  });
});

describe("Saved graphs panel: shared rows never expose owner actions", () => {
  test("a shared row that reaches the owned list renders no owner controls and appears once", async () => {
    useGraphStore.setState({ tier: "free" });
    const sharedRow = savedRow({ id: "g9", name: "Team roadmap", role: "viewer", owner_name: "Ada" });
    graphs = [savedRow(), sharedRow];
    sharedRows = [sharedRow];
    render(<SavedGraphsPanel onRequireAuth={onRequireAuth} />);
    await waitFor(() => expect(screen.getByTitle("Share")).toBeTruthy());
    // One owned row: one of each owner-only action, none for the shared graph.
    expect(screen.getAllByTitle("Share")).toHaveLength(1);
    expect(screen.getAllByTitle("People with access")).toHaveLength(1);
    expect(screen.getAllByTitle("Delete")).toHaveLength(1);
    expect(screen.getAllByTitle("Rename")).toHaveLength(1);
    // The shared graph shows once, in its own list.
    expect(screen.getAllByText("Team roadmap")).toHaveLength(1);
    expect(screen.getByText("Shared with you")).toBeTruthy();
  });

  test("the people dialog offers no invite controls to a member", async () => {
    render(
      <GraphMembersDialog
        graph={savedRow({ id: "g9", name: "Team roadmap", role: "viewer", owner_name: "Ada" }) as never}
        onClose={() => {}}
      />,
    );
    await waitFor(() =>
      expect(screen.getByText(/Only the owner can invite people or change access/)).toBeTruthy(),
    );
    expect(screen.queryByLabelText("Invite by email")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Invite$/ })).toBeNull();
  });
});
