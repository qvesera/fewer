import { describe, expect, it, beforeEach } from "bun:test";
import { useGraphStore } from "@/store/graphStore";
import { buildBatchActions } from "./batchActions";

const noopToast = () => {};
const base = { toast: noopToast, selectedIds: ["a", "b"], canSetParent: false };

// Feature keys gate menus on tier, and the store starts with no tier (guest),
// which hides tier-gated actions like `group`. Seed free so the canonical list
// is the one signed-in web users and every shell user see. Copy Paths is
// shell-only, so the web list (the default here) has no `copy-paths` entry.
beforeEach(() => {
  useGraphStore.setState({ tier: "free" as const });
});

describe("buildBatchActions", () => {
  it("exposes one canonical action list shared by all menus", () => {
    const actions = buildBatchActions(base);
    expect(actions.map((a) => a.id)).toEqual([
      "rename",
      "copy",
      "cut",
      "duplicate",
      "hide",
      "show",
      "collapse",
      "expand",
      "group",
      "move-to-folder",
      "unparent",
      "delete",
    ]);
  });

  it("the group action groups the live selection and records one undo op", () => {
    const ids = ["n1", "n2", "n3"];
    useGraphStore.setState({
      nodes: ids.map((id) => ({
        id,
        type: "file",
        position: { x: 0, y: 0 },
        data: { label: id, path: id, type: "file" },
      })) as never,
      edges: [],
      groups: [],
      selectedNodeIds: ids,
      past: [],
      future: [],
    });
    const pastBefore = useGraphStore.getState().past.length;

    const group = buildBatchActions({ ...base, selectedIds: ids }).find((a) => a.id === "group");
    expect(group?.label).toBe("Group 3 Items");
    group?.run();

    const state = useGraphStore.getState();
    expect(state.groups).toHaveLength(1);
    expect(state.groups[0].memberIds).toEqual(ids);
    expect(state.past).toHaveLength(pastBefore + 1);
  });

  it("marks only destructive actions as danger", () => {
    const actions = buildBatchActions(base);
    expect(actions.filter((a) => a.danger).map((a) => a.id)).toEqual(["delete"]);
  });

  it("offers organize into folders once the selection has a file card (T-273)", () => {
    const ids = ["f1", "f2"];
    useGraphStore.setState({
      nodes: ids.map((id) => ({
        id,
        type: "file",
        position: { x: 0, y: 0 },
        data: { label: id, path: `${id}.png`, type: "file", extension: "png", category: "image" },
      })) as never,
      edges: [],
      tags: [],
      selectedNodeIds: ids,
      past: [],
      future: [],
      viewSettings: {},
    });
    const toasts: unknown[] = [];
    const actions = buildBatchActions({ toast: (t) => toasts.push(t), selectedIds: ids });
    expect(actions.map((a) => a.id)).toContain("organize-by-tag");
    expect(actions.map((a) => a.id)).toContain("organize-by-type");

    actions.find((a) => a.id === "organize-by-type")!.run();
    expect(useGraphStore.getState().nodes.some((n) => n.data.type === "folder")).toBe(true);
    expect(toasts[0]).toMatchObject({ title: "Organized by type" });

    // A folder-only selection has no leaf card to group: the actions stay out.
    const foldersOnly = useGraphStore.getState().nodes.filter((n) => n.data.type === "folder").map((n) => n.id);
    expect(
      buildBatchActions({ toast: noopToast, selectedIds: foldersOnly }).map((a) => a.id),
    ).not.toContain("organize-by-tag");
  });

  it("labels the delete action with the selection count", () => {
    const del = buildBatchActions({ ...base, selectedIds: ["a", "b", "c"] }).find(
      (a) => a.id === "delete",
    );
    expect(del?.label).toBe("Delete 3 Items");
  });

  it("hides via the leaf layer when an active leaf is set", () => {
    useGraphStore.setState({ activeLeafId: "leaf1", selectedNodeIds: ["a", "b"] });
    const live = useGraphStore.getState();
    let calledWith: string[] = [];
    const orig = live.hideNodesForLeaf;
    (live as unknown as { hideNodesForLeaf: (l: string, ids: string[]) => void }).hideNodesForLeaf = (
      _l,
      ids,
    ) => {
      calledWith = ids;
    };
    const hide = buildBatchActions({ ...base }).find((a) => a.id === "hide");
    hide?.run();
    expect(calledWith).toEqual(["a", "b"]);
    (live as unknown as { hideNodesForLeaf: typeof orig }).hideNodesForLeaf = orig;
  });

  it("collapse and expand only touch folders (global fallback, no active leaf)", () => {
    useGraphStore.setState({ activeLeafId: null });
    const id = useGraphStore.getState().addNode(null, "Folder", "folder");
    useGraphStore.setState({ selectedNodeIds: [id] });
    const collapse = buildBatchActions({ ...base }).find((a) => a.id === "collapse");
    collapse?.run();
    expect(useGraphStore.getState().nodes.find((n) => n.id === id)?.data.collapsed).toBe(true);
    const expand = buildBatchActions({ ...base }).find((a) => a.id === "expand");
    expand?.run();
    expect(useGraphStore.getState().nodes.find((n) => n.id === id)?.data.collapsed).toBe(false);
  });

  it("collapse routes through toggleCollapseForLeaf when a leaf is active", () => {
    useGraphStore.setState({ activeLeafId: "test-leaf", selectedNodeIds: [] });
    const id = useGraphStore.getState().addNode(null, "Folder", "folder");
    useGraphStore.setState({ selectedNodeIds: [id] });
    const collapse = buildBatchActions({ ...base }).find((a) => a.id === "collapse");
    collapse?.run();
    const leafSettings = useGraphStore.getState().viewSettings["test-leaf"];
    expect(leafSettings?.collapsedFolderIds).toContain(id);
    // global flag should NOT be set
    expect(useGraphStore.getState().nodes.find((n) => n.id === id)?.data.collapsed).toBeFalsy();
    const expand = buildBatchActions({ ...base }).find((a) => a.id === "expand");
    expand?.run();
    expect(useGraphStore.getState().viewSettings["test-leaf"]?.collapsedFolderIds).not.toContain(id);
    useGraphStore.setState({ activeLeafId: null });
  });
});
