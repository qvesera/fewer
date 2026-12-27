import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

// Mock boundaries: auth, profile, toast, and fetch.
let signedIn = false;
let profileData = { first_name: "", last_name: "", username: "", plan: "free" as const };
const toast = mock(() => {});
mock.module("@/hooks/use-auth", () => ({
  useAuth: () => ({
    user: signedIn ? { id: "test-user", email: "ada@example.org" } : null,
    loading: false,
  }),
}));
const actualUseProfile = await import("@/hooks/use-profile");
mock.module("@/hooks/use-profile", () => ({
  ...actualUseProfile,
  useProfile: () => profileData,
}));
mock.module("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));

const originalFetch = globalThis.fetch;
let requests: { url: string; init?: RequestInit }[] = [];
let fetchResponses: Record<string, { status: number; body: unknown }> = {};

function stubFetch() {
  globalThis.fetch = Object.assign(async (url: string | URL | Request, init?: RequestInit) => {
    const u = typeof url === "string" ? url : url.toString();
    requests.push({ url: u, init });
    const match = fetchResponses[u.split("?")[0]];
    return new Response(JSON.stringify(match?.body ?? {}), {
      status: match?.status ?? 200,
      headers: { "Content-Type": "application/json" },
    });
  }, { preconnect: () => {} }) as unknown as typeof globalThis.fetch;
}

const { ThemeEditorDialog } = await import("@/components/fewer/ThemeEditorDialog");
const { useGraphStore } = await import("@/store/graphStore");
const initial = useGraphStore.getInitialState();

function openDialog() {
  act(() => useGraphStore.setState({ themeEditorOpen: true }));
}
function signIn() {
  signedIn = true;
}
/** The dialog root, or null when it is not on screen. */
function dialog(): HTMLElement | null {
  return document.querySelector("[data-theme-editor]");
}

beforeEach(() => {
  signedIn = false;
  profileData = { first_name: "", last_name: "", username: "", plan: "free" };
  toast.mockClear();
  requests = [];
  fetchResponses = {};
  stubFetch();
  useGraphStore.setState({ ...initial, themeEditorOpen: false, customTheme: initial.customTheme });
});

afterEach(() => {
  cleanup();
  globalThis.fetch = originalFetch;
  // setThemeMode writes theme classes and CSS variables onto <html>; the DOM is
  // shared across component suites, so put it back.
  document.documentElement.className = "";
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.style.cssText = "";
});

describe("ThemeEditorDialog", () => {
  test("renders nothing when closed", () => {
    const { container } = render(<ThemeEditorDialog />);
    expect(container.innerHTML).toBe("");
  });

  test("renders the floating dialog with the theme's name and a preview", () => {
    openDialog();
    render(<ThemeEditorDialog />);
    expect(dialog()).not.toBeNull();
    // the header names the theme on screen
    expect(screen.getByTitle("Themes").textContent).toContain("Default theme");
    // and the preview paints what the slots mean
    expect(document.querySelector('[data-part="folder0"]')).not.toBeNull();
    expect(screen.getByRole("tab", { name: "Canvas" })).toBeDefined();
  });

  test("minimize shows a dock pill and clicking it restores the dialog", async () => {
    const user = userEvent.setup();
    openDialog();
    render(<ThemeEditorDialog />);
    await user.click(screen.getByTitle("Minimize to dock"));
    expect(screen.getByText("Theme")).toBeDefined();
    await user.click(screen.getByText("Theme"));
    expect(dialog()).not.toBeNull();
  });

  test("tabs swap the slot list without a long scroll", async () => {
    const user = userEvent.setup();
    openDialog();
    render(<ThemeEditorDialog />);
    // Canvas tab first
    expect(screen.getByRole("button", { name: /Canvas Background/ })).toBeDefined();
    expect(screen.queryByRole("button", { name: /Folder Body/ })).toBeNull();

    await user.click(screen.getByRole("tab", { name: "Folder cards" }));
    expect(screen.getByRole("button", { name: /Folder Body/ })).toBeDefined();
    expect(screen.queryByRole("button", { name: /Canvas Background/ })).toBeNull();

    await user.click(screen.getByRole("tab", { name: "Depth" }));
    expect(screen.getByRole("button", { name: "Folder Top level" })).toBeDefined();
    expect(screen.getByRole("button", { name: "File Level 4 and deeper" })).toBeDefined();
  });

  test("selecting a slot opens the anchored editor; Escape closes it first", async () => {
    const user = userEvent.setup();
    openDialog();
    render(<ThemeEditorDialog />);
    const row = screen.getByRole("button", { name: /Primary Text/ });
    expect(row.getAttribute("aria-expanded")).toBe("false");

    await user.click(row);
    expect(row.getAttribute("aria-expanded")).toBe("true");
    expect(document.querySelector("#theme-slot-editor")).not.toBeNull();
    expect(screen.getByLabelText("Colour hex")).toBeDefined();

    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      // the empty editor renders nothing at all (no hint panel under the list)
      expect(document.querySelector("#theme-slot-editor")).toBeNull();
    });
    expect(row.getAttribute("aria-expanded")).toBe("false");
    // the dialog itself is still open
    expect(dialog()).not.toBeNull();
  });

  test("the opacity slider sets the slot's opacity", async () => {
    const user = userEvent.setup();
    openDialog();
    render(<ThemeEditorDialog />);
    await user.click(screen.getByRole("button", { name: /Connection Line/ }));
    const slider = screen.getByLabelText("Opacity") as HTMLInputElement;
    fireEvent.change(slider, { target: { value: "40" } });
    expect(useGraphStore.getState().customTheme.edge.opacity).toBe(0.4);
  });

  test("undo and redo step the whole theme", async () => {
    const user = userEvent.setup();
    openDialog();
    render(<ThemeEditorDialog />);
    await user.click(screen.getByRole("button", { name: /Primary Text/ }));
    fireEvent.change(screen.getByLabelText("Colour hex"), { target: { value: "123456" } });
    await waitFor(() => expect(useGraphStore.getState().customTheme.defaultText.color).toBe("#123456"));

    const undo = screen.getByRole("button", { name: "Undo" }) as HTMLButtonElement;
    const redo = screen.getByRole("button", { name: "Redo" }) as HTMLButtonElement;
    await waitFor(() => expect(undo.disabled).toBe(false));
    await user.click(undo);
    await waitFor(() =>
      expect(useGraphStore.getState().customTheme.defaultText.color).toBe(initial.customTheme.defaultText.color),
    );
    await waitFor(() => expect(redo.disabled).toBe(false));
    await user.click(redo);
    await waitFor(() => expect(useGraphStore.getState().customTheme.defaultText.color).toBe("#123456"));
  });

  test("the contrast audit lists failing pairs and Fix all repairs them", async () => {
    const user = userEvent.setup();
    openDialog();
    render(<ThemeEditorDialog />);
    expect(screen.getByText(/pair(s)? below target/)).toBeDefined();
    const before = useGraphStore.getState().customTheme.folderText.color;
    await user.click(screen.getByRole("button", { name: "Fix all" }));
    await waitFor(() => {
      expect(useGraphStore.getState().customTheme.folderText.color).not.toBe(before);
    });
  });

  test("saving with an empty name shows a validation toast", async () => {
    signIn();
    openDialog();
    render(<ThemeEditorDialog />);
    await userEvent.setup().click(screen.getByText("Save"));
    await waitFor(() => {
      expect(screen.getByText("Save to account")).toBeDefined();
    });
    await userEvent.setup().click(screen.getByText("Save to account"));
    await waitFor(() => {
      const calls = toast.mock.calls.flat();
      expect(calls.some((c: any) => c.title === "Could not save theme")).toBe(true);
    });
  });

  test("saving with a valid name posts to /api/themes and shows success toast", async () => {
    signIn();
    fetchResponses["/api/themes"] = {
      status: 200,
      body: { theme: { id: "new-1", name: "Sunset", theme: {} }, themes: [] },
    };
    fetchResponses["/api/themes/share"] = { status: 200, body: { shares: [] } };
    openDialog();
    render(<ThemeEditorDialog />);
    await userEvent.setup().click(screen.getByText("Save"));
    await waitFor(() => {
      expect(screen.getByPlaceholderText("Theme name\u2026")).toBeDefined();
    });
    await userEvent.setup().type(screen.getByPlaceholderText("Theme name\u2026"), "Sunset");
    await userEvent.setup().click(screen.getByText("Save to account"));
    await waitFor(() => {
      expect(requests.some((r) => r.url === "/api/themes" && r.init?.method === "POST")).toBe(true);
    });
    await waitFor(() => {
      const calls = toast.mock.calls.flat();
      expect(calls.some((c: any) => c.title === "Theme saved")).toBe(true);
    });
  });

  test("gallery profile gate fires the settings-account event when profile is incomplete", async () => {
    signIn();
    fetchResponses["/api/themes"] = {
      status: 200,
      body: { theme: { id: "new-1", name: "Test", theme: {} }, themes: [] },
    };
    fetchResponses["/api/themes/share"] = { status: 200, body: { shares: [] } };
    let accountEventFired = false;
    window.addEventListener("fewer-open-settings-account", () => {
      accountEventFired = true;
    });
    openDialog();
    render(<ThemeEditorDialog />);
    await userEvent.setup().click(screen.getByText("Save"));
    await waitFor(() => {
      expect(screen.getByPlaceholderText("Theme name\u2026")).toBeDefined();
    });
    await userEvent.setup().type(screen.getByPlaceholderText("Theme name\u2026"), "Gallery Theme");
    await userEvent.setup().click(screen.getByRole("checkbox"));
    await userEvent.setup().click(screen.getByText("Save & publish"));
    await waitFor(() => {
      expect(accountEventFired).toBe(true);
    });
    await waitFor(() => {
      const calls = toast.mock.calls.flat();
      expect(calls.some((c: any) => c.title === "Profile required")).toBe(true);
    });
  });

  test("a save failure shows a destructive toast", async () => {
    signIn();
    fetchResponses["/api/themes"] = { status: 500, body: { error: "Server crashed" } };
    fetchResponses["/api/themes/share"] = { status: 200, body: { shares: [] } };
    openDialog();
    render(<ThemeEditorDialog />);
    await userEvent.setup().click(screen.getByText("Save"));
    await waitFor(() => {
      expect(screen.getByPlaceholderText("Theme name\u2026")).toBeDefined();
    });
    await userEvent.setup().type(screen.getByPlaceholderText("Theme name\u2026"), "Bad Theme");
    await userEvent.setup().click(screen.getByText("Save to account"));
    await waitFor(() => {
      const calls = toast.mock.calls.flat();
      expect(calls.some((c: any) => c.title === "Could not save" && c.variant === "destructive")).toBe(true);
    });
  });

  test("the themes menu lists built-in presets", async () => {
    openDialog();
    render(<ThemeEditorDialog />);
    await userEvent.setup().click(screen.getByTitle("Themes"));
    await waitFor(() => {
      expect(screen.getByText("Catppuccin Mocha")).toBeDefined();
    });
  });

  test("picking a preset while in light mode applies it, names it, and clears the dirty dot", async () => {
    act(() => useGraphStore.getState().setThemeMode("light"));
    expect(document.documentElement.classList.contains("light")).toBe(true);
    openDialog();
    render(<ThemeEditorDialog />);
    const user = userEvent.setup();
    await user.click(screen.getByTitle("Themes"));
    await waitFor(() => {
      expect(screen.getByText("Catppuccin Mocha")).toBeDefined();
    });
    await user.click(screen.getByText("Catppuccin Mocha"));

    const s = useGraphStore.getState();
    expect(s.themeMode).toBe("custom");
    expect(s.customTheme.background.color).not.toBe(initial.customTheme.background.color);
    expect(document.documentElement.classList.contains("light")).toBe(false);
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.style.getPropertyValue("--background")).not.toBe("");
    // the header now names the preset, and it is not marked dirty
    expect(screen.getByTitle("Themes").textContent).toContain("Catppuccin Mocha");
    expect(screen.queryByLabelText("Unsaved changes")).toBeNull();
  });

  test("reset asks first, then applies the default custom theme", async () => {
    const user = userEvent.setup();
    act(() => useGraphStore.getState().setThemeMode("dark"));
    useGraphStore.setState({
      customTheme: { ...initial.customTheme, background: { color: "#123456", opacity: 1 } },
    });
    openDialog();
    render(<ThemeEditorDialog />);
    await user.click(screen.getByTitle("Reset to the default custom theme"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Reset" })).toBeDefined());
    // still untouched until confirmed
    expect(useGraphStore.getState().customTheme.background.color).toBe("#123456");
    await user.click(screen.getByRole("button", { name: "Reset" }));

    const s = useGraphStore.getState();
    expect(s.themeMode).toBe("custom");
    expect(s.customTheme.background.color).toBe(initial.customTheme.background.color);
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.style.getPropertyValue("--background")).not.toBe("");
  });

  test("depth colors: a slot is set from the editor and cleared back (T-385)", async () => {
    const user = userEvent.setup();
    openDialog();
    render(<ThemeEditorDialog />);
    await user.click(screen.getByRole("tab", { name: "Depth" }));
    await user.click(screen.getByRole("button", { name: "Folder Level 1" }));
    fireEvent.change(screen.getByLabelText("Colour hex"), { target: { value: "ff8800" } });
    await waitFor(() => {
      expect(useGraphStore.getState().customTheme.cardBgByLevel?.folder?.[1]?.color).toBe("#ff8800");
    });
    // the slot is painted onto the DOM as its own variable
    expect(document.documentElement.style.getPropertyValue("--fewer-folder-bg-l1")).not.toBe("");

    await user.click(screen.getByRole("button", { name: /Use Folder body/i }));
    await waitFor(() => {
      expect(useGraphStore.getState().customTheme.cardBgByLevel).toBeUndefined();
    });
    expect(document.documentElement.style.getPropertyValue("--fewer-folder-bg-l1")).toBe("");
  });

  test("hovering a row lights its parts without fading the preview root (T-408)", async () => {
    const user = userEvent.setup();
    openDialog();
    render(<ThemeEditorDialog />);
    await user.click(screen.getByRole("tab", { name: "Folder cards" }));
    const root = () => document.querySelector('[data-part="canvas"]') as HTMLElement;
    const title = () => document.querySelector('[data-part="folder0Title"]') as HTMLElement;
    const file = () => document.querySelector('[data-part="file"]') as HTMLElement;

    // nothing highlighted: nothing faded
    expect(root().className).not.toContain("opacity-40");
    expect(file().className).not.toContain("opacity-40");

    fireEvent.mouseEnter(screen.getByRole("button", { name: /Folder Text/ }));
    await waitFor(() => expect(title().className).toContain("outline-primary"));
    // the titles stay at full strength, their ancestors are not faded, and the
    // unrelated card is the part that sits back
    expect(title().className).not.toContain("opacity-40");
    expect(root().className).not.toContain("opacity-40");
    expect((document.querySelector('[data-part="folder0"]') as HTMLElement).className).not.toContain("opacity-40");
    expect(file().className).toContain("opacity-40");

    fireEvent.mouseLeave(screen.getByRole("button", { name: /Folder Text/ }));
    await waitFor(() => expect(file().className).not.toContain("opacity-40"));
    expect(title().className).not.toContain("outline-primary");
  });

  test("the selected slot stays outlined while another row is hovered", async () => {
    const user = userEvent.setup();
    openDialog();
    render(<ThemeEditorDialog />);
    await user.click(screen.getByRole("tab", { name: "Folder cards" }));
    const row = screen.getByRole("button", { name: /Folder Text/ });
    await user.click(row);
    // clicking focuses the row, which previews it; blur leaves the selection as
    // the only highlight, drawn in its quieter outline
    fireEvent.blur(row);
    const title = () => document.querySelector('[data-part="folder0Title"]') as HTMLElement;
    const icon = () => document.querySelector('[data-part="folder0Icon"]') as HTMLElement;
    await waitFor(() => expect(title().className).toContain("outline-primary/70"));

    // hovering a sibling row in the same tab previews it without erasing the
    // outline of the slot still selected in the editor
    fireEvent.mouseEnter(screen.getByRole("button", { name: /Folder Icon/ }));
    await waitFor(() => expect(icon().className).toContain("outline-primary"));
    // the hovered part is the bright outline, the selected one keeps its own
    expect(icon().className).not.toContain("outline-primary/70");
    expect(title().className).toContain("outline-primary/70");
    expect(icon().className).not.toContain("opacity-40");
  });

  test("the gradient editor edits both stops, swaps them, and Solid turns it off (T-408)", async () => {
    const user = userEvent.setup();
    openDialog();
    render(<ThemeEditorDialog />);
    await user.click(screen.getByRole("tab", { name: "Folder cards" }));
    await user.click(screen.getByRole("button", { name: /Folder Body/ }));

    // Gradient on: an end colour is suggested and both stops are listed.
    await user.click(screen.getByRole("tab", { name: /^gradient$/i }));
    await waitFor(() => expect(useGraphStore.getState().customTheme.folderBg.gradientTo).toBeTruthy());
    expect(screen.getByRole("button", { name: /^From\b/ })).toBeDefined();
    expect(screen.getByRole("button", { name: /^To\b/ })).toBeDefined();

    // To stop
    await user.click(screen.getByRole("button", { name: /^To\b/ }));
    fireEvent.change(screen.getByLabelText("To colour"), { target: { value: "112233" } });
    await waitFor(() => expect(useGraphStore.getState().customTheme.folderBg.gradientTo).toBe("#112233"));
    expect(useGraphStore.getState().customTheme.folderBg.color).toBe(initial.customTheme.folderBg.color);

    // From stop
    await user.click(screen.getByRole("button", { name: /^From\b/ }));
    fireEvent.change(screen.getByLabelText("From colour"), { target: { value: "445566" } });
    await waitFor(() => expect(useGraphStore.getState().customTheme.folderBg.color).toBe("#445566"));
    expect(useGraphStore.getState().customTheme.folderBg.gradientTo).toBe("#112233");

    // Swap
    await user.click(screen.getByRole("button", { name: "Swap the two gradient colours" }));
    await waitFor(() => {
      const s = useGraphStore.getState().customTheme.folderBg;
      expect(s.color).toBe("#112233");
      expect(s.gradientTo).toBe("#445566");
    });

    // Opacity is stated to cover both stops, and the stop picker has no alpha strip.
    expect(screen.getByLabelText("Opacity (both colours)")).toBeDefined();
    expect(document.querySelector(".react-colorful__alpha")).toBeNull();

    // Solid is the real off switch.
    await user.click(screen.getByRole("tab", { name: /^solid$/i }));
    await waitFor(() => expect(useGraphStore.getState().customTheme.folderBg.gradientTo).toBeUndefined());
    expect(screen.getByLabelText("Colour hex")).toBeDefined();
  });

  test("a depth slot takes a gradient too: seed, swap, then Solid clears only the gradient (T-409)", async () => {
    const user = userEvent.setup();
    openDialog();
    render(<ThemeEditorDialog />);
    await user.click(screen.getByRole("tab", { name: "Depth" }));
    const row = () => screen.getByRole("button", { name: "Folder Level 1" });
    await user.click(row());

    // Gradient on: the level slot is created from the flat body plus an end.
    await user.click(screen.getByRole("tab", { name: /^gradient$/i }));
    await waitFor(() => {
      const level = useGraphStore.getState().customTheme.cardBgByLevel?.folder?.[1];
      expect(level?.color).toBe(initial.customTheme.folderBg.color);
      expect(level?.gradientTo).toBeTruthy();
    });
    expect(row().textContent).toContain("Gradient");
    // the level's gradient is published as its own variable
    expect(document.documentElement.style.getPropertyValue("--fewer-folder-bg-l1-gradient")).not.toBe("");

    // Swap the two stops.
    const before = useGraphStore.getState().customTheme.cardBgByLevel!.folder![1]!;
    await user.click(screen.getByRole("button", { name: "Swap the two gradient colours" }));
    await waitFor(() => {
      const after = useGraphStore.getState().customTheme.cardBgByLevel!.folder![1]!;
      expect(after.color).toBe(before.gradientTo);
      expect(after.gradientTo).toBe(before.color);
    });

    // Solid drops the gradient but keeps the level colour.
    const kept = useGraphStore.getState().customTheme.cardBgByLevel!.folder![1]!.color;
    await user.click(screen.getByRole("tab", { name: /^solid$/i }));
    await waitFor(() => {
      const level = useGraphStore.getState().customTheme.cardBgByLevel?.folder?.[1];
      expect(level?.gradientTo).toBeUndefined();
      expect(level?.color).toBe(kept);
    });
    expect(document.documentElement.style.getPropertyValue("--fewer-folder-bg-l1-gradient")).toBe("");
    expect(row().textContent).not.toContain("Gradient");
  });

  test("Generate depth colours fills every level, edits pin one, Follow auto releases it (T-410)", async () => {
    const user = userEvent.setup();
    openDialog();
    render(<ThemeEditorDialog />);
    await user.click(screen.getByRole("tab", { name: "Depth" }));
    const level1 = () => screen.getByRole("button", { name: "Folder Level 1" });
    const level2 = () => screen.getByRole("button", { name: "Folder Level 2" });
    const autoBox = () => screen.getByRole("checkbox", { name: /Generate depth colours/i });

    // auto is off by default: rows inherit the flat body
    expect(level1().textContent).toContain("Inherits body");

    await user.click(autoBox());
    await waitFor(() => expect(useGraphStore.getState().customTheme.cardBgByLevel?.auto).toBe(true));
    // rows show generated colours with an Auto badge, and the level vars for export follow
    await waitFor(() => expect(level1().textContent).toContain("Auto"));
    expect(level1().textContent).not.toContain("Inherits body");
    expect(document.documentElement.style.getPropertyValue("--fewer-folder-bg-l1")).not.toBe("");

    // editing a level pins it as an override on top of auto
    await user.click(level1());
    fireEvent.change(screen.getByLabelText("Colour hex"), { target: { value: "112233" } });
    await waitFor(() => {
      const s = useGraphStore.getState().customTheme;
      expect(s.cardBgByLevel?.folder?.[1]?.color).toBe("#112233");
      expect(s.cardBgByLevel?.auto).toBe(true);
    });
    expect(level1().textContent).toContain("Custom");

    // Follow auto releases the override back to the generated colour
    await user.click(screen.getByRole("button", { name: "Follow auto" }));
    await waitFor(() => expect(useGraphStore.getState().customTheme.cardBgByLevel?.folder?.[1] ?? null).toBeNull());
    await waitFor(() => expect(level1().textContent).toContain("Auto"));

    // pin again (the editor is still open on this level), then switch auto off:
    // generated levels go, the override stays
    fireEvent.change(screen.getByLabelText("Colour hex"), { target: { value: "445566" } });
    await waitFor(() => expect(useGraphStore.getState().customTheme.cardBgByLevel?.folder?.[1]?.color).toBe("#445566"));
    await user.click(autoBox());
    await waitFor(() => expect(useGraphStore.getState().customTheme.cardBgByLevel?.auto).toBeUndefined());
    expect(level1().textContent).toContain("#445566");
    expect(level2().textContent).toContain("Inherits body");
    expect(document.documentElement.style.getPropertyValue("--fewer-folder-bg-l2")).toBe("");
  });
});
