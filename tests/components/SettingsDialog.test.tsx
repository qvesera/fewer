import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TooltipProvider } from "@/components/ui/tooltip";

// Mock boundaries, not the dialog controls, inputs or Zustand actions.
let signedIn = false;
let mobile = false;
const user = { id: "test-user", email: "ada@example.org" };
const toast = mock(() => {});
mock.module("@/hooks/use-auth", () => ({ useAuth: () => ({ user: signedIn ? user : null, loading: false }) }));
mock.module("@/hooks/use-mobile", () => ({ useIsMobile: () => mobile }));
mock.module("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));
const originalFetch = globalThis.fetch;
const requests: { url: string; init?: RequestInit }[] = [];
let saveFails = false;
let deleteFails = false;
// T-313: a rejected voucher (409 = already redeemed) toasts instead of granting.
let voucherFails = false;
// Delete-account signs out via Supabase after scheduling; updateUser is the
// change-email path (not under test, but the dialog imports the client).
const signOut = mock(async () => ({ error: null }));
// bun's mock.module registry is process-wide: spread the real modules so later
// test files retain the full export shape (CustomNode imports fileOps; see
// layoutSlice.test.ts note for the rationale).
const actualSupabase = await import("@/lib/supabase");
mock.module("@/lib/supabase", () => ({
  ...actualSupabase,
  getBrowserSupabase: () => ({ auth: { signOut, updateUser: async () => ({ error: null }) } }),
}));
mock.module("@/components/fewer/WatchedIndexesPanel", () => ({ WatchedIndexesPanel: () => <div>Watched indexes</div> }));
const { SettingsDialog } = await import("@/components/fewer/SettingsDialog");
const { useGraphStore } = await import("@/store/graphStore");
const initial = useGraphStore.getInitialState();

beforeEach(() => {
  signedIn = false;
  mobile = false;
  saveFails = false;
  deleteFails = false;
  voucherFails = false;
  toast.mockClear();
  signOut.mockClear();
  requests.length = 0;
  localStorage.clear();
  useGraphStore.setState({ ...initial, settingsOpen: true, advancedModeEnabled: false, themeMode: "dark", nodes: [], edges: [], tier: "guest" }, true);
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    requests.push({ url, init });
    if (url === "/api/account") return Response.json(deleteFails ? { error: "Too many requests" } : {}, { status: deleteFails ? 429 : 200 });
    if (url === "/api/voucher/redeem") {
      return Response.json(
        voucherFails
          ? { error: "You have already redeemed this voucher." }
          : { ok: true, plan: "pro", proUntil: "2027-03-08T10:00:00.000Z", months: 3 },
        { status: voucherFails ? 409 : 200 },
      );
    }
    if (url !== "/api/profile") throw new Error(`Unexpected fetch: ${url}`);
    if (init?.method === "PUT") return Response.json(saveFails ? { error: "Username taken" } : {}, { status: saveFails ? 409 : 200 });
    return Response.json({ profile: { first_name: "Ada", last_name: "Lovelace", username: "ada", plan: "free" }, counts: { savedGraphs: 1, watchedIndexes: 0 } });
  }) as typeof fetch;
});
afterEach(() => {
  cleanup();
  globalThis.fetch = originalFetch;
  useGraphStore.setState(initial, true);
  localStorage.clear();
});

async function openAccount() {
  signedIn = true;
  useGraphStore.setState({ tier: "free" });
  render(<SettingsDialog />);
  act(() => window.dispatchEvent(new Event("fewer-open-settings-account")));
  await waitFor(() => expect((screen.getByLabelText("First name") as HTMLInputElement).value).toBe("Ada"));
}

/** Delete requires typing the account email, the double confirmation. */
function typeDeleteConfirmation(value = "ada@example.org") {
  fireEvent.change(within(screen.getByRole("alertdialog")).getByLabelText(/to confirm/i), {
    target: { value },
  });
}

describe("Settings dialog interactions", () => {
  test("keyboard tabs and Escape close use real controls", async () => {
    const interaction = userEvent.setup();
    render(<SettingsDialog />);
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "Account",
      "About",
      "Appearance",
      "Accessibility",
      "Advanced",
      "Help",
    ]);
    act(() => screen.getByRole("tab", { name: "Appearance" }).focus());
    await interaction.keyboard("{ArrowRight}");
    await waitFor(() => expect(screen.getByRole("tab", { name: "Accessibility" }).getAttribute("aria-selected")).toBe("true"));
    await interaction.keyboard("{Escape}");
    expect(useGraphStore.getState().settingsOpen).toBe(false);
  });

  test("mobile signed-out tabs hide Advanced; Cloud is sign-in, Watched is Pro", () => {
    mobile = true;
    const mounted = render(<SettingsDialog />);
    expect(screen.queryByRole("tab", { name: "Advanced" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Cloud accounts" })).toBeNull();
    signedIn = true;
    useGraphStore.setState({ tier: "free" });
    mounted.rerender(<SettingsDialog />);
    expect(screen.getByRole("tab", { name: "Cloud accounts" })).toBeTruthy();
    // Watch digests are Pro-only, so the tab is not offered on Free.
    expect(screen.queryByRole("tab", { name: "Watched indexes" })).toBeNull();
    useGraphStore.setState({ tier: "pro" });
    mounted.rerender(<SettingsDialog />);
    expect(screen.getByRole("tab", { name: "Watched indexes" })).toBeTruthy();
  });

  test("finding a setting by name jumps to its tab (T-436)", async () => {
    const interaction = userEvent.setup();
    render(<SettingsDialog />);
    await interaction.type(screen.getByLabelText("Find a setting"), "crown");
    // One matching row, named and tagged with the tab it lives on.
    expect(screen.getByText("Crown shyness")).toBeTruthy();
    expect(screen.getByText("1 setting")).toBeTruthy();
    // The tab panel steps aside while the results are on screen.
    expect(screen.queryByRole("tab", { name: "Appearance" })).toBeTruthy();
    await interaction.click(screen.getByRole("button", { name: /Crown shyness/ }));
    await waitFor(() =>
      expect(screen.getByRole("tab", { name: "Advanced" }).getAttribute("aria-selected")).toBe("true"),
    );
    // The query clears with the jump, so the tab's own rows are back.
    expect((screen.getByLabelText("Find a setting") as HTMLInputElement).value).toBe("");
  });

  test("a search with no match says so instead of showing an empty list", async () => {
    const interaction = userEvent.setup();
    render(<SettingsDialog />);
    await interaction.type(screen.getByLabelText("Find a setting"), "zzzz");
    expect(screen.getByText("No setting matches that.")).toBeTruthy();
  });

  test("theme buttons persist through real store actions", async () => {
    const interaction = userEvent.setup();
    render(<SettingsDialog />);
    for (const mode of ["light", "dark"]) {
      await interaction.click(screen.getByRole("button", { name: mode }));
      expect(useGraphStore.getState().themeMode).toBe(mode);
      expect(localStorage.getItem("fewer-theme")).toBe(mode);
    }
  });
});


describe("Account profile interactions", () => {
  test("account event loads profile; save normalizes fields and clears dirty state", async () => {
    await openAccount();
    expect((screen.getByRole("button", { name: "Save profile" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Username"), { target: { value: "ADA_NEW" } });
    fireEvent.click(screen.getByRole("button", { name: "Save profile" }));
    await waitFor(() => expect((screen.getByLabelText("Username") as HTMLInputElement).value).toBe("ada_new"));
    const put = requests.find((request) => request.init?.method === "PUT");
    expect(JSON.parse(String(put?.init?.body))).toEqual({ first_name: "Ada", last_name: "Lovelace", username: "ada_new" });
    expect((screen.getByRole("button", { name: "Save profile" }) as HTMLButtonElement).disabled).toBe(true);
    expect(toast).toHaveBeenCalledWith({ title: "Profile updated" });
  });

  test("invalid username reports error without sending PUT", async () => {
    await openAccount();
    fireEvent.change(screen.getByLabelText("Username"), { target: { value: "bad@name" } });
    fireEvent.click(screen.getByRole("button", { name: "Save profile" }));
    expect(requests.filter((request) => request.init?.method === "PUT")).toHaveLength(0);
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not save profile", variant: "destructive" }));
  });

  test("failed save retains edits and enables retry", async () => {
    await openAccount();
    saveFails = true;
    fireEvent.change(screen.getByLabelText("Username"), { target: { value: "another" } });
    fireEvent.click(screen.getByRole("button", { name: "Save profile" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: "Username taken" })));
    expect((screen.getByLabelText("Username") as HTMLInputElement).value).toBe("another");
    expect((screen.getByRole("button", { name: "Save profile" }) as HTMLButtonElement).disabled).toBe(false);
  });

  test("redeeming a voucher posts the normalized code and reports the grant", async () => {
    await openAccount();
    fireEvent.change(screen.getByLabelText("Voucher code"), { target: { value: " launch-2027 " } });
    fireEvent.click(screen.getByRole("button", { name: "Redeem" }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        title: "Voucher applied",
        description: "Pro is on for 3 months. Enjoy.",
      }),
    );
    const post = requests.find((request) => request.url === "/api/voucher/redeem");
    expect(JSON.parse(String(post?.init?.body))).toEqual({ code: "LAUNCH2027" });
    // The plan row follows the grant the server reported, without a refetch.
    await waitFor(() => expect(screen.getByText("Pro plan")).toBeTruthy());
    expect((screen.getByLabelText("Voucher code") as HTMLInputElement).value).toBe("");
  });

  test("a rejected voucher keeps the form and surfaces the server reason", async () => {
    voucherFails = true;
    await openAccount();
    fireEvent.change(screen.getByLabelText("Voucher code"), { target: { value: "LAUNCH2027" } });
    fireEvent.click(screen.getByRole("button", { name: "Redeem" }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Voucher not applied", variant: "destructive" }),
      ),
    );
    expect((screen.getByLabelText("Voucher code") as HTMLInputElement).value).toBe("LAUNCH2027");
  });

  test("unmount removes account-event listener", () => {
    const mounted = render(<SettingsDialog />);
    mounted.unmount();
    useGraphStore.setState({ settingsOpen: false });
    window.dispatchEvent(new Event("fewer-open-settings-account"));
    expect(useGraphStore.getState().settingsOpen).toBe(false);
  });
});

describe("Account danger zone", () => {
  test("confirmed deletion calls the API, signs out, and closes the dialog", async () => {
    await openAccount();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.getByRole("alertdialog")).toBeTruthy());
    typeDeleteConfirmation();
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete my account" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Deletion scheduled" })));
    const del = requests.find((request) => request.init?.method === "DELETE");
    expect(del?.url).toBe("/api/account");
    expect(signOut).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(useGraphStore.getState().settingsOpen).toBe(false));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  test("the delete action stays disabled until the email is typed", async () => {
    await openAccount();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.getByRole("alertdialog")).toBeTruthy());

    const action = () =>
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Delete my account",
      }) as HTMLButtonElement;

    // Nothing typed: an irreversible delete must not be one click away.
    expect(action().disabled).toBe(true);

    typeDeleteConfirmation("ada@example.or");
    expect(action().disabled).toBe(true);

    typeDeleteConfirmation();
    expect(action().disabled).toBe(false);
  });

  test("cancelling the confirmation sends no request", async () => {
    await openAccount();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.getByRole("alertdialog")).toBeTruthy());
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cancel" }));
    expect(requests.filter((request) => request.url === "/api/account")).toEqual([]);
    expect(signOut).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(useGraphStore.getState().settingsOpen).toBe(true);
    expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: "Deletion scheduled" }));
  });

  test("failed deletion surfaces the server error and keeps the dialog open", async () => {
    deleteFails = true;
    await openAccount();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.getByRole("alertdialog")).toBeTruthy());
    typeDeleteConfirmation();
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete my account" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not delete account", description: "Too many requests", variant: "destructive" })));
    expect(signOut).not.toHaveBeenCalled();
    expect(useGraphStore.getState().settingsOpen).toBe(true);
    const retry = within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete my account" }) as HTMLButtonElement;
    expect(retry.disabled).toBe(false);
  });
});

describe("Advanced tab controls", () => {
  async function openAdvanced(enabled = true) {
    signedIn = true;
    useGraphStore.setState({ advancedModeEnabled: enabled, tier: enabled ? "free" : "guest", maxDisplayDepth: 6, autoHideThreshold: 10, scrollAction: "pan" });
    const mounted = render(<SettingsDialog />);
    await userEvent.setup().click(screen.getByRole("tab", { name: "Advanced" }));
    expect(screen.getByRole("tab", { name: "Advanced" }).getAttribute("aria-selected")).toBe("true");
    return mounted;
  }

  // Existing labels are visual, not associated with the Radix thumbs. Scope
  // each query to its control row; don't mistake another unnamed slider for it.
  function slider(label: string) {
    const row = screen.getByText(label, { selector: "label" }).closest(".space-y-2");
    if (!row) throw new Error(`Missing slider row: ${label}`);
    return within(row as HTMLElement).getByRole("slider");
  }

  test("advanced sliders commit through real store actions", async () => {
    await openAdvanced();
    fireEvent.keyDown(slider("Max Depth"), { key: "ArrowRight" });
    expect(useGraphStore.getState().maxDisplayDepth).toBe(7);
    fireEvent.keyDown(slider("Auto-hide Limit"), { key: "ArrowLeft" });
    expect(useGraphStore.getState().autoHideThreshold).toBe(9);
    fireEvent.keyDown(slider("Width"), { key: "ArrowRight" });
    expect(useGraphStore.getState().nodeWidth).toBe(initial.nodeWidth + 10);
  });

  test("scroll-to-zoom switch toggles the store action", async () => {
    await openAdvanced();
    // Query by name: the Advanced tab has more than one switch (Auto-relayout
    // lives in Layout Policy), and "the only switch" is not a contract.
    const control = screen.getByRole("switch", { name: "Scroll to Zoom" });
    fireEvent.click(control);
    expect(useGraphStore.getState().scrollAction).toBe("zoom");
    expect(control.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(control);
    expect(useGraphStore.getState().scrollAction).toBe("pan");
  });

  test("auto-relayout switch toggles the store flag", async () => {
    await openAdvanced();
    const control = screen.getByRole("switch", { name: "Auto-relayout" });
    expect(control.getAttribute("aria-checked")).toBe("true"); // default on
    fireEvent.click(control);
    expect(useGraphStore.getState().autoRelayout).toBe(false);
    expect(control.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(control);
    expect(useGraphStore.getState().autoRelayout).toBe(true);
  });

  test("T-291: size-by-disk-usage switch needs sizes, then toggles the store flag", async () => {
    // openAdvanced() seeds an empty graph: nothing to size, so the switch is off-limits.
    await openAdvanced();
    const disabled = screen.getByRole("switch", { name: "Size cards by disk usage" }) as HTMLButtonElement;
    expect(disabled.disabled).toBe(true);

    cleanup();
    const nodes = [
      { id: "root", type: "folder", position: { x: 0, y: 0 }, data: { label: "root", path: "/root", type: "folder" } },
      { id: "f", type: "file", position: { x: 0, y: 0 }, data: { label: "a.bin", path: "/root/a.bin", type: "file", size: 2048 } },
    ];
    const edges = [{ id: "e1", source: "root", target: "f" }];
    useGraphStore.setState({ tier: "free", advancedModeEnabled: true, nodes, edges, diskUsageSizing: false });
    render(<SettingsDialog />);
    await userEvent.setup().click(screen.getByRole("tab", { name: "Advanced" }));

    const control = screen.getByRole("switch", { name: "Size cards by disk usage" }) as HTMLButtonElement;
    expect(control.disabled).toBe(false);
    fireEvent.click(control);
    expect(useGraphStore.getState().diskUsageSizing).toBe(true);
    expect(control.getAttribute("aria-checked")).toBe("true");
  });

  test("mobile retains advanced layout controls but hides canvas navigation", async () => {
    mobile = true;
    await openAdvanced();
    expect(screen.getByText("Layout Policy")).toBeTruthy();
    expect(screen.queryByText("Canvas Navigation")).toBeNull();
    // Layout Policy keeps its own switch on mobile; only the desktop
    // Canvas Navigation card goes away.
    expect(screen.getByRole("switch", { name: "Auto-relayout" })).toBeTruthy();
    expect(screen.queryByRole("switch", { name: "Scroll to Zoom" })).toBeNull();
  });

  test("basic mode hides layout policy and card metrics, not desktop navigation", async () => {
    await openAdvanced(false);
    expect(screen.queryByText("Layout Policy")).toBeNull();
    expect(screen.queryByText("Card Metrics")).toBeNull();
    expect(screen.queryByRole("slider")).toBeNull();
    expect(screen.getByText("Canvas Navigation")).toBeTruthy();
  });
});

describe("Settings help lives behind info tips (T-173)", () => {
  // Wrapped in the provider the app mounts (AppShell) so the tooltip opens
  // with the app's own zero delay.
  async function openAdvancedTab() {
    signedIn = true;
    useGraphStore.setState({
      advancedModeEnabled: true,
      tier: "free",
      maxDisplayDepth: 6,
      autoHideThreshold: 10,
      scrollAction: "pan",
    });
    render(
      <TooltipProvider delayDuration={0}>
        <SettingsDialog />
      </TooltipProvider>,
    );
    await userEvent.setup().click(screen.getByRole("tab", { name: "Advanced" }));
  }

  test("Layout Policy explainers are sr-only and their tips carry the same sentence", async () => {
    await openAdvancedTab();

    // The sentences leave the panel but not the DOM: off to screen readers'
    // eyes (sr-only), reachable from aria-describedby, read in order.
    const crown = screen.getByText(/Extra spacing between sibling branches/);
    expect(crown.className).toContain("sr-only");
    expect(document.getElementById("hint-crown-shyness")).toBeTruthy();
    expect(document.getElementById("hint-max-depth")).toBeTruthy();
    expect(screen.getByText(/Hide cards deeper than this level/).className).toContain("sr-only");

    // Controls that can carry it point at it...
    expect(screen.getByRole("switch", { name: "Auto-relayout" }).getAttribute("aria-describedby")).toBe(
      "hint-auto-relayout",
    );

    // ...and the tip is a labelled button that opens the same sentence.
    const tip = screen.getByRole("button", { name: "About Crown Shyness" });
    expect(tip.getAttribute("aria-describedby")).toBe("hint-crown-shyness");
    act(() => tip.focus());
    const content = await screen.findByRole("tooltip");
    expect(content.textContent).toContain("Extra spacing between sibling branches");
  });

  test("group footnotes live on the group's tip, not under the controls", async () => {
    await openAdvancedTab();
    // The old visible footnote under the Layout Policy rows is gone - only the
    // sr-only copy (for aria-describedby and the reading order) remains.
    expect(screen.getByText(/Organize and Sort always re-flow/).className).toContain("sr-only");
    // ...and the group header explains when asked.
    act(() => screen.getByRole("button", { name: "About Layout Policy" }).focus());
    const content = await screen.findByRole("tooltip");
    expect(content.textContent).toContain("Organize and Sort always re-flow");
  });
});
