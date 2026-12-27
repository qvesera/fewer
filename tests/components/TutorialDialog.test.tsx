/**
 * Characterization suite for TutorialDialog.
 * Tests state transitions through the store + portal renders.
 */
import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { act, cleanup, render, waitFor } from "@testing-library/react";

const toast = mock(() => {});
mock.module("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));

const { TutorialDialog } = await import("@/components/fewer/TutorialDialog");
const { useGraphStore } = await import("@/store/graphStore");
const initial = useGraphStore.getInitialState();

function seedStore(extra: Record<string, any> = {}) {
  act(() =>
    useGraphStore.setState({
      ...initial,
      tutorialBeginnerDone: [],
      tutorialGoalsDone: [],
      tutorialDismissed: false,
      tutorialStepId: null,
      tutorialTipsSeen: [],
      nodes: [], edges: [], tags: [],
      ...extra,
    }),
  );
}
function state() { return useGraphStore.getState(); }
function bodyText() { return document.body.textContent || ""; }
function clickByText(text: string) {
  const btn = Array.from(document.body.querySelectorAll("button")).find(
    (b) => b.textContent?.trim().includes(text),
  );
  if (btn) btn.click();
  return btn;
}

beforeEach(() => { toast.mockClear(); document.body.innerHTML = ""; seedStore(); });
afterEach(() => { cleanup(); document.body.innerHTML = ""; });

describe("TutorialDialog rendering", () => {
  test("renders welcome screen when not dismissed", async () => {
    render(<TutorialDialog />);
    await waitFor(() => {
      expect(bodyText()).toContain("Start Tutorial");
    });
  });

  test("dismissed + restartKey=0 → renders nothing", () => {
    seedStore({ tutorialDismissed: true });
    const { container } = render(<TutorialDialog />);
    expect(container.textContent).toBe("");
  });

  test("dismissed + restartKey > 0 → resets and renders", async () => {
    seedStore({ tutorialDismissed: true });
    render(<TutorialDialog restartKey={1} />);
    await waitFor(() => {
      expect(bodyText()).toContain("Start Tutorial");
    });
    expect(state().tutorialDismissed).toBe(false);
  });
});

describe("TutorialDialog actions", () => {
  test("Explore on my own → dismisses", async () => {
    render(<TutorialDialog />);
    await waitFor(() => expect(bodyText()).toContain("Start Tutorial"));
    clickByText("Explore on my own");
    expect(state().tutorialDismissed).toBe(true);
  });

  test("Start Tutorial → shows checklist, Skip tutorial visible", async () => {
    render(<TutorialDialog />);
    await waitFor(() => expect(bodyText()).toContain("Start Tutorial"));
    clickByText("Start Tutorial");
    await waitFor(() => {
      expect(bodyText()).toContain("Skip tutorial");
    });
  });

  test("Skip tutorial → dismisses", async () => {
    render(<TutorialDialog />);
    await waitFor(() => expect(bodyText()).toContain("Start Tutorial"));
    clickByText("Start Tutorial");
    await waitFor(() => expect(bodyText()).toContain("Skip tutorial"));
    clickByText("Skip tutorial");
    expect(state().tutorialDismissed).toBe(true);
  });

  test("restartKey > 0 resets tutorial state", () => {
    seedStore({ tutorialDismissed: true, tutorialBeginnerDone: ["step1"] });
    const { rerender } = render(<TutorialDialog restartKey={0} />);
    expect(state().tutorialDismissed).toBe(true);
    rerender(<TutorialDialog restartKey={1} />);
    expect(state().tutorialDismissed).toBe(false);
    expect(state().tutorialBeginnerDone).toEqual([]);
  });
});

describe("TutorialDialog goal browser", () => {
  const CORE = ["load-sample", "explore-nodes", "right-click", "search", "shortcuts", "export"];

  test("resumes at the stored step without the welcome card", async () => {
    seedStore({ tutorialStepId: "search" });
    render(<TutorialDialog />);
    await waitFor(() => {
      expect(bodyText()).toContain("Search the graph");
    });
    expect(bodyText()).not.toContain("Start Tutorial");
  });

  test("completing the core shows Try next and a quiet goals link, no counters", async () => {
    seedStore({ tutorialBeginnerDone: CORE, tutorialStepId: "export" });
    render(<TutorialDialog />);
    await waitFor(() => {
      expect(bodyText()).toContain("You're set");
    });
    expect(bodyText()).toContain("Try next");
    expect(bodyText()).toContain("What else I can do?");
    expect(bodyText()).toContain("Another");
    expect(bodyText()).not.toContain("More to try");
    expect(bodyText()).not.toContain("0/1");
    // Groups live behind the link, not on the completion view.
    expect(bodyText()).not.toContain("Shape it");
  });

  test("the goals view lists groups, drills into one, and goes back", async () => {
    seedStore({ tutorialBeginnerDone: CORE, tutorialStepId: "export" });
    render(<TutorialDialog />);
    await waitFor(() => expect(bodyText()).toContain("You're set"));

    act(() => { clickByText("What else I can do?"); });
    await waitFor(() => expect(bodyText()).toContain("Shape it"));
    expect(bodyText()).toContain("Edit, organise and export");
    expect(bodyText()).not.toContain("0 done");

    act(() => { clickByText("Shape it"); });
    await waitFor(() => expect(bodyText()).toContain("Group cards"));

    act(() => { clickByText("← Back"); });
    await waitFor(() => expect(bodyText()).toContain("Keep & share"));
  });

  test("a detected goal ticks tutorialGoalsDone, never the core list", async () => {
    seedStore({ tutorialBeginnerDone: CORE, tutorialStepId: "export" });
    render(<TutorialDialog />);
    await waitFor(() => expect(bodyText()).toContain("You're set"));
    act(() => { useGraphStore.setState({ groups: [{ id: "g1", title: "G", note: "", memberIds: ["a"] }] }); });
    await waitFor(() => expect(state().tutorialGoalsDone).toContain("groups"));
    expect(state().tutorialBeginnerDone).toEqual(CORE);
  });

  test("restarting the tour keeps goal ticks", async () => {
    seedStore({
      tutorialDismissed: true,
      tutorialBeginnerDone: ["search"],
      tutorialGoalsDone: ["groups"],
    });
    const { rerender } = render(<TutorialDialog restartKey={0} />);
    expect(state().tutorialDismissed).toBe(true);
    rerender(<TutorialDialog restartKey={1} />);
    expect(state().tutorialBeginnerDone).toEqual([]);
    expect(state().tutorialGoalsDone).toEqual(["groups"]);
  });

  test("the goals event opens the goal browser even after the tour was dismissed", async () => {
    seedStore({ tutorialDismissed: true, tutorialBeginnerDone: CORE, tutorialStepId: "export" });
    render(<TutorialDialog />);
    await waitFor(() => expect(bodyText()).toBe(""));
    act(() => {
      window.dispatchEvent(new Event("fewer-open-tutorial-goals"));
    });
    await waitFor(() => expect(bodyText()).toContain("What else I can do?"));
    expect(bodyText()).toContain("Shape it");
  });

  test("pro goals are hidden for non-Pro users", async () => {
    seedStore({ tutorialBeginnerDone: CORE, tutorialStepId: "export", tier: "free" });
    render(<TutorialDialog />);
    await waitFor(() => expect(bodyText()).toContain("You're set"));
    act(() => { clickByText("What else I can do?"); });
    await waitFor(() => expect(bodyText()).toContain("Shape it"));
    act(() => { clickByText("Shape it"); });
    await waitFor(() => expect(bodyText()).toContain("Group cards"));
    expect(bodyText()).not.toContain("Tag a card");
  });

  test("Show me runs the step's reveal when the target is not on screen", async () => {
    seedStore({ tutorialStepId: "search" });
    render(<TutorialDialog />);
    await waitFor(() => expect(bodyText()).toContain("Search the graph"));
    // No data-tutorial target exists in this DOM, so the fallback renders.
    act(() => { clickByText("Show me"); });
    expect(state().searchOpen).toBe(true);
  });

  test("auto-advances to the next step when the current step ticks", async () => {
    seedStore({ tutorialStepId: "load-sample" });
    render(<TutorialDialog />);
    await waitFor(() => expect(bodyText()).toContain("Load a sample project"));
    act(() => { useGraphStore.setState({ dataSource: "sample" }); });
    await waitFor(
      () => expect(state().tutorialBeginnerDone).toContain("load-sample"),
      { timeout: 2000 },
    );
    await waitFor(
      () => expect(state().tutorialStepId).toBe("explore-nodes"),
      { timeout: 2500 },
    );
  });
});

describe("TutorialDialog yields to panels it does not own", () => {
  const CORE = ["load-sample", "explore-nodes", "right-click", "search", "shortcuts", "export"];
  const card = () => document.querySelector("[data-tutorial-card]");

  test("hides while a tracked dialog is open and comes back when it closes", async () => {
    seedStore({ tutorialBeginnerDone: CORE, tutorialStepId: "export", importFlowOpen: true });
    render(<TutorialDialog />);
    await waitFor(() => expect(card()).toBeNull());
    expect(bodyText()).toBe("");

    act(() => { useGraphStore.setState({ importFlowOpen: false }); });
    await waitFor(() => expect(bodyText()).toContain("You're set"));
    expect(card()).not.toBeNull();
  });

  test("hides for the search palette too", async () => {
    seedStore({ tutorialBeginnerDone: CORE, tutorialStepId: "export", searchOpen: true });
    render(<TutorialDialog />);
    await waitFor(() => expect(card()).toBeNull());

    act(() => { useGraphStore.setState({ searchOpen: false }); });
    await waitFor(() => expect(bodyText()).toContain("You're set"));
  });

  test("Show me on a goal opens the panel, hides the card, and returns to the same view", async () => {
    seedStore({ tutorialBeginnerDone: CORE, tutorialStepId: "export" });
    render(<TutorialDialog />);
    await waitFor(() => expect(bodyText()).toContain("You're set"));

    act(() => { clickByText("What else I can do?"); });
    await waitFor(() => expect(bodyText()).toContain("Shape it"));
    act(() => { clickByText("Shape it"); });
    await waitFor(() => expect(bodyText()).toContain("Open your own data"));

    act(() => { clickByText("Open your own data"); });
    expect(state().importFlowOpen).toBe(true);
    await waitFor(() => expect(card()).toBeNull());

    act(() => { useGraphStore.setState({ importFlowOpen: false }); });
    await waitFor(() => expect(card()).not.toBeNull());
    expect(bodyText()).toContain("Shape it");
    expect(bodyText()).toContain("Open your own data");
  });

  test("ticks still land while the card is yielded", async () => {
    seedStore({ tutorialBeginnerDone: CORE, tutorialStepId: "export", importFlowOpen: true });
    render(<TutorialDialog />);
    await waitFor(() => expect(card()).toBeNull());

    act(() => { useGraphStore.setState({ dataSource: "directory" }); });
    await waitFor(() => expect(state().tutorialGoalsDone).toContain("import-source"));
  });

  test("goal views cap the card height, the wizard does not", async () => {
    seedStore({ tutorialStepId: "search" });
    render(<TutorialDialog />);
    await waitFor(() => expect(bodyText()).toContain("Search the graph"));
    expect(card()?.className).not.toContain("max-h-[min(60dvh,520px)]");
    cleanup();

    seedStore({ tutorialBeginnerDone: CORE, tutorialStepId: "export" });
    render(<TutorialDialog />);
    await waitFor(() => expect(bodyText()).toContain("You're set"));
    expect(card()?.className).not.toContain("max-h-[min(60dvh,520px)]");

    act(() => { clickByText("What else I can do?"); });
    await waitFor(() => expect(bodyText()).toContain("Shape it"));
    expect(card()?.className).toContain("max-h-[min(60dvh,520px)]");

    act(() => { clickByText("Shape it"); });
    await waitFor(() => expect(bodyText()).toContain("Group cards"));
    expect(card()?.className).toContain("max-h-[min(60dvh,520px)]");
  });
});
