/**
 * Characterization suite for TutorialTips (T-415): one-time coach marks that
 * appear after the tour is dismissed, one at a time, marked seen when shown.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { act, cleanup, render, waitFor } from "@testing-library/react";

const { TutorialTips } = await import("@/components/fewer/TutorialTips");
const { useGraphStore } = await import("@/store/graphStore");
const initial = useGraphStore.getInitialState();

function seed(extra: Record<string, any> = {}) {
  act(() =>
    useGraphStore.setState({
      ...initial,
      tutorialDismissed: true,
      tutorialTipsSeen: [],
      selectedNodeIds: [],
      groups: [],
      independentlyHiddenIds: [],
      exportOpen: false,
      shareOpen: false,
      tier: "free",
      ...extra,
    }),
  );
}
function state() {
  return useGraphStore.getState();
}
function bodyText() {
  return document.body.textContent || "";
}

beforeEach(() => {
  // Opt in even if the bundle was built with the e2e flag (which mutes tips).
  localStorage.setItem("fewer-e2e-tips", "1");
  document.body.innerHTML = "";
  seed();
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  localStorage.clear();
});

describe("TutorialTips", () => {
  test("shows a tripped tip once the tour is dismissed, and marks it seen", async () => {
    seed({ selectedNodeIds: ["a", "b"] });
    render(<TutorialTips />);
    await waitFor(() => expect(bodyText()).toContain("Batch actions"));
    expect(state().tutorialTipsSeen).toContain("multi-select");
  });

  test("stays quiet while the tutorial card is still open", async () => {
    seed({ tutorialDismissed: false, selectedNodeIds: ["a", "b"] });
    const { container } = render(<TutorialTips />);
    await act(async () => { await Promise.resolve(); });
    expect(container.textContent).toBe("");
    expect(state().tutorialTipsSeen).toEqual([]);
  });

  test("stays quiet when nothing tripped", async () => {
    const { container } = render(<TutorialTips />);
    await act(async () => { await Promise.resolve(); });
    expect(container.textContent).toBe("");
  });

  test("Got it dismisses the bubble and does not re-show the same tip", async () => {
    seed({ groups: [{ id: "g1" }] });
    render(<TutorialTips />);
    await waitFor(() => expect(bodyText()).toContain("Collapse a group"));
    const btn = Array.from(document.body.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Got it"),
    );
    expect(btn).toBeDefined();
    act(() => btn!.click());
    await waitFor(() => expect(bodyText()).not.toContain("Collapse a group"));
    expect(state().tutorialTipsSeen).toContain("group-pill");
  });

  test("shows one bubble at a time: a second trigger does not replace it", async () => {
    seed({ selectedNodeIds: ["a", "b"] });
    render(<TutorialTips />);
    await waitFor(() => expect(bodyText()).toContain("Batch actions"));
    act(() => { useGraphStore.setState({ groups: [{ id: "g1" }] }); });
    await act(async () => { await Promise.resolve(); });
    expect(bodyText()).toContain("Batch actions");
    expect(bodyText()).not.toContain("Collapse a group");
  });
});
