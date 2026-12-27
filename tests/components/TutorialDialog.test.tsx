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

describe("TutorialDialog resume and completion", () => {
  const CORE = ["load-sample", "explore-nodes", "right-click", "search", "shortcuts", "export"];

  test("resumes at the stored step without the welcome card", async () => {
    seedStore({ tutorialStepId: "search" });
    render(<TutorialDialog />);
    await waitFor(() => {
      expect(bodyText()).toContain("Search the graph");
    });
    expect(bodyText()).not.toContain("Start Tutorial");
  });

  test("completing the core shows the completion panel and keeps optional goals folded", async () => {
    seedStore({ tutorialBeginnerDone: CORE, tutorialStepId: "export" });
    render(<TutorialDialog />);
    await waitFor(() => {
      expect(bodyText()).toContain("You're set");
    });
    expect(bodyText()).toContain("More to try");
    // Optional groups stay folded until asked for.
    expect(bodyText()).not.toContain("Shape it");

    act(() => { clickByText("More to try"); });
    await waitFor(() => expect(bodyText()).toContain("Shape it"));

    act(() => { clickByText("Shape it"); });
    await waitFor(() => expect(bodyText()).toContain("Group cards"));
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
