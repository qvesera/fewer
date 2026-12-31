import { afterEach, describe, it, expect } from "bun:test";
import { applyUserSettings, captureUserSettings, settingsChanged } from "./userSettings";
import { useGraphStore } from "@/store/graphStore";
import { parseLayoutStorage } from "./panelLayout";
import { DEFAULT_IMPORT_OPTIONS } from "./importOptions";
import { sanitizeRuleSets } from "./rules";
import { sanitizeImportProfiles } from "./importProfileDoc";

const DEFAULT_EXPORT = { format: "json" as const, quality: 80, transparentBackground: false, includeStats: false, includeBranding: false };

function makeStore(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    themeMode: "dark",
    direction: "LR",
    edgeStyle: "curved",
    edgeAnimated: false,
    edgeAnimatedSelectedOnly: false,
    edgeStrokeStyle: "solid",
    edgeAnimatedStrokeStyle: "solid",
    edgeWidth: 2,
    cornerRadius: 8,
    nodeWidth: 180,
    nodeHeight: 60,
    sortKey: "name",
    sortDir: "asc",
    showMiniMap: true,
    miniMapPosition: "bottom-right",
    miniMapSize: 150,
    miniMapX: 0,
    miniMapY: 0,
    scrollAction: "pan",
    showFiles: true,
    maxDisplayDepth: 0,
    autoHideThreshold: 0,
    advancedModeEnabled: false,
    includeFiles: true,
    importOptions: DEFAULT_IMPORT_OPTIONS,
    exportSettings: DEFAULT_EXPORT,
    sidebarOpen: true,
    advancedOpen: false,
    sidebarSide: "left",
    panelTree: { kind: "leaf", area: { id: "test-graph", width: 480, editor: "graph" }, primary: true },
    viewSettings: {},
    tier: "pro",
    ...overrides,
  };
}

function minimalSettings(overrides: Record<string, unknown> = {}) {
  return {
    version: 1,
    themeMode: "dark" as const,
    direction: "LR" as const,
    edgeStyle: "curved" as const,
    edgeAnimated: false,
    edgeAnimatedSelectedOnly: false,
    edgeStrokeStyle: "solid" as const,
    edgeAnimatedStrokeStyle: "solid" as const,
    edgeWidth: 2,
    cornerRadius: 8,
    nodeWidth: 180,
    nodeHeight: 60,
    sortKey: "name" as const,
    sortDir: "asc" as const,
    showMiniMap: true,
    miniMapPosition: "bottom-right",
    miniMapSize: 150,
    miniMapX: 0,
    miniMapY: 0,
    scrollAction: "pan" as const,
    showFiles: true,
    maxDisplayDepth: 0,
    autoHideThreshold: 0,
    advancedModeEnabled: false,
    includeFiles: true,
    importOptions: DEFAULT_IMPORT_OPTIONS,
    exportSettings: DEFAULT_EXPORT,
    sidebarOpen: true,
    advancedOpen: false,
    ...overrides,
  };
}

// These cases apply cloud settings, which WRITE live store state: direction,
// node and card size, the panel tree, view settings. Without this reset the
// store keeps them for every later test file in the same process, and a
// downstream geometry case (leafPositions' TB sibling spread) then asserts
// against LR. Reset to the pristine state per test.
afterEach(() => {
  useGraphStore.setState(useGraphStore.getInitialState(), true);
});

describe("userSettings panelLayout", () => {
  it("applyUserSettings sets panelTree from cloud payload", () => {
    // Seed tier so the panel gate allows the tree install.
    useGraphStore.setState({ tier: "pro" });
    applyUserSettings(minimalSettings({
      panelLayout: {
        sidebarSide: "right",
        panelTree: {
          kind: "split",
          dir: "h",
          ratio: 0.5,
          first: { kind: "leaf", area: { id: "g1", width: 400, editor: "graph" }, primary: true },
          second: { kind: "leaf", area: { id: "t1", width: 250, editor: "tags" }, primary: false },
        },
        viewSettings: { g1: { edgeStyle: "angled" } },
      },
    }));

    const state = useGraphStore.getState();
    expect(state.sidebarSide).toBe("right");
    expect(state.panelTree.kind).toBe("split");
    expect(state.viewSettings["g1"]?.edgeStyle).toBe("angled");
  });

  it("applyUserSettings skips invalid panelTree gracefully", () => {
    // Reset to default first (prior test set split)
    useGraphStore.getState().resetPanelLayout();
    applyUserSettings(minimalSettings({
      panelLayout: {
        sidebarSide: "left",
        panelTree: { kind: "banana" } as never,
      },
    }));
    // parseTree returns null → panel layout left untouched (still default)
    const state = useGraphStore.getState();
    expect(state.panelTree.kind).toBe("leaf");
  });

  it("settingsChanged detects panelLayout differences via store fields", () => {
    // settingsChanged uses pick() which reads sidebarSide/panelTree/viewSettings
    const a = makeStore();
    const b = makeStore({ sidebarSide: "right" });
    expect(settingsChanged(a, b)).toBe(true);
  });

  it("settingsChanged returns false for identical stores", () => {
    const a = makeStore();
    const b = makeStore();
    expect(settingsChanged(a, b)).toBe(false);
  });

  it("settingsChanged ignores per-leaf positions (view state, drag must not sync)", () => {
    // ponytail: one check covers pick()'s strip: the diff and POST body share it.
    const a = makeStore({ viewSettings: { leaf1: { edgeStyle: "angled" } } });
    const b = makeStore({
      viewSettings: { leaf1: { edgeStyle: "angled", positions: { n1: { x: 10, y: 20 } } } },
    });
    expect(settingsChanged(a, b)).toBe(false);
  });

  it("captureUserSettings strips positions from panelLayout payload", () => {
    useGraphStore.setState({
      viewSettings: { leaf1: { edgeStyle: "angled", positions: { n1: { x: 10, y: 20 } } } },
    });
    const settings = captureUserSettings();
    expect(settings.panelLayout?.viewSettings?.["leaf1"]).not.toHaveProperty("positions");
    expect(settings.panelLayout?.viewSettings?.["leaf1"]?.edgeStyle).toBe("angled");
  });

  it("applyUserSettings preserves device-local positions", () => {
    useGraphStore.setState({
      viewSettings: { leaf1: { positions: { n1: { x: 5, y: 6 } } } },
    });
    applyUserSettings(minimalSettings({
      panelLayout: {
        sidebarSide: "left",
        panelTree: { kind: "leaf", area: { id: "leaf1", width: 480, editor: "graph" }, primary: true },
        viewSettings: { leaf1: { edgeStyle: "angled" } },
      },
    }));
    const vs = useGraphStore.getState().viewSettings["leaf1"];
    expect(vs?.edgeStyle).toBe("angled");
    expect(vs?.positions).toEqual({ n1: { x: 5, y: 6 } });
  });

  it("parseLayoutStorage roundtrips panelLayout payload", () => {
    const serialized = JSON.stringify({
      sidebarSide: "left",
      panelTree: { kind: "leaf", area: { id: "a1", width: 300, editor: "tags" }, primary: true },
      viewSettings: { a1: { edgeStyle: "angled" } },
    });
    const parsed = parseLayoutStorage(serialized);
    expect(parsed).not.toBeNull();
    expect(parsed!.sidebarSide).toBe("left");
    expect(parsed!.panelTree.kind).toBe("leaf");
    expect(parsed!.viewSettings?.["a1"]?.edgeStyle).toBe("angled");
  });
});
describe("ruleSets persistence (T-272 child 2)", () => {
  it("captures the store's rule sets so they ride the settings payload", () => {
    const stored = sanitizeRuleSets(
      [
        {
          name: "S",
          rules: [
            {
              name: "R",
              if: [{ field: "label", op: "glob", value: "*.png" }],
              then: [{ type: "add-tag", label: "Images" }],
            },
          ],
        },
      ],
      { makeId: () => "fixed" },
    );
    useGraphStore.setState({ ruleSets: stored });
    const captured = captureUserSettings();
    expect(captured.ruleSets).toHaveLength(1);
    expect(captured.ruleSets![0].name).toBe("S");
    expect(captured.ruleSets![0].rules[0].then).toMatchObject([{ type: "add-tag", label: "Images" }]);
  });

  it("applies a saved rule set, sanitizing whatever the payload carried", () => {
    applyUserSettings(
      minimalSettings({
        ruleSets: [
          {
            id: "s",
            name: "Saved",
            rules: [
              {
                id: "r",
                name: "R",
                enabled: true,
                when: ["manual"],
                if: [{ field: "label", op: "contains", value: "x" }],
                then: [{ type: "add-tag", label: "X" }],
              },
              {
                id: "bad",
                name: "Bad",
                when: ["manual"],
                if: [{ field: "nope", op: "equals", value: "x" }],
                then: [{ type: "explode", label: "x" }],
              },
            ],
          },
        ],
      }) as never,
    );
    const sets = useGraphStore.getState().ruleSets;
    expect(sets).toHaveLength(1);
    expect(sets[0].rules[0].if).toMatchObject([{ field: "label", op: "contains", value: "x" }]);
    // Unknown field/action types are dropped; the row survives mid-edit.
    expect(sets[0].rules[1]).toMatchObject({ id: "bad", if: [], then: [] });
  });

  it("an older blob without ruleSets leaves the device's rule sets alone", () => {
    const kept = sanitizeRuleSets([{ name: "Local" }], { makeId: () => "k" });
    useGraphStore.setState({ ruleSets: kept });
    applyUserSettings(minimalSettings());
    expect(useGraphStore.getState().ruleSets).toEqual(kept);
  });

  it("settingsChanged notices a rule change so the account sync runs", () => {
    const prev = makeStore({ ruleSets: [] });
    const next = makeStore({ ruleSets: sanitizeRuleSets([{ name: "S" }], { makeId: () => "x" }) });
    expect(settingsChanged(prev, next)).toBe(true);
    expect(settingsChanged(next, next)).toBe(false);
  });
});

describe("importProfiles persistence (T-420)", () => {
  it("captures the store's custom profiles so they ride the settings payload", () => {
    const stored = sanitizeImportProfiles([
      {
        id: "custom:a",
        name: "Mine",
        options: { maxDepth: 7 },
        ignoreFolders: ["tmp"],
        ignoreFiles: [],
      },
    ]);
    useGraphStore.setState({ importProfiles: stored });
    const captured = captureUserSettings();
    expect(captured.importProfiles).toHaveLength(1);
    expect(captured.importProfiles![0]).toMatchObject({ id: "custom:a", name: "Mine" });
  });

  it("applies saved profiles from the cloud payload, sanitized", () => {
    applyUserSettings(
      minimalSettings({
        importProfiles: [
          {
            id: "custom:a",
            name: "Saved",
            options: { maxDepth: 99, bogus: true },
            ignoreFolders: ["x"],
            ignoreFiles: "not an array",
          },
        ],
      }) as never,
    );
    const list = useGraphStore.getState().importProfiles;
    expect(list).toHaveLength(1);
    expect(list[0].options).toEqual({ maxDepth: 10 });
    expect(list[0].ignoreFolders).toEqual(["x"]);
    expect(list[0].ignoreFiles).toEqual([]);
  });

  it("an older blob without importProfiles leaves the device's profiles alone", () => {
    const kept = sanitizeImportProfiles([{ id: "custom:k", name: "Local" }]);
    useGraphStore.setState({ importProfiles: kept });
    applyUserSettings(minimalSettings());
    expect(useGraphStore.getState().importProfiles).toEqual(kept);
  });

  it("settingsChanged notices a profile change so the account sync runs", () => {
    const prev = makeStore({ importProfiles: [] });
    const next = makeStore({
      importProfiles: sanitizeImportProfiles([{ id: "custom:a", name: "S" }]),
    });
    expect(settingsChanged(prev, next)).toBe(true);
    expect(settingsChanged(next, next)).toBe(false);
  });
});
