import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ImportActionResult, ImportProgressFn, TextFileSource } from "@/lib/fewer/importFlow";
import type { ImportOptions } from "@/lib/fewer/importOptions";

// Mock boundaries, not the dialog steps or the Zustand store.
const toast = mock(() => {});
mock.module("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));
const importUrl = mock(async () => true);
const getResult = mock(() => ({ error: null, truncated: false }));
mock.module("@/hooks/use-github-import", () => ({
  useImport: () => ({ importUrl, getResult }),
}));
const watchAdd = mock(async () => true);
mock.module("@/hooks/use-watch", () => ({ useWatch: () => ({ add: watchAdd }) }));
// Matches runFolderImport's real signature: (options, dropped?, onProgress?).
const runFolderImport = mock<
  (
    _options: ImportOptions,
    _dropped?: unknown,
    _onProgress?: ImportProgressFn,
  ) => Promise<ImportActionResult>
>(async () => ({ ok: true, title: "Directory loaded", description: "root: 1 entries" }));
const runFileImport = mock<
  (source: TextFileSource, options: ImportOptions) => Promise<ImportActionResult>
>(async () => ({ ok: true, title: "Graph built from file", description: "root: 1 entries" }));
const runCloudImport = mock<() => Promise<ImportActionResult>>(async () => ({ ok: true, title: "Imported from cloud", description: "cloud: 1 entries" }));
const runArchiveImport = mock<() => Promise<ImportActionResult>>(async () => ({ ok: true, title: "Graph built from archive", description: "backup.zip: 1 entries" }));
mock.module("@/lib/fewer/importActionFolder", () => ({ runFolderImport }));
mock.module("@/lib/fewer/importActionFile", () => ({ runFileImport }));
mock.module("@/lib/fewer/importActionCloud", () => ({ runCloudImport }));
mock.module("@/lib/fewer/importActionArchive", () => ({ runArchiveImport }));

const { ImportFlowDialog } = await import("@/components/fewer/ImportFlowDialog");
const { useGraphStore } = await import("@/store/graphStore");
const { formatBytes } = await import("@/lib/fewer/stats");
const { DEFAULT_IMPORT_OPTIONS } = await import("@/lib/fewer/importOptions");
const initial = useGraphStore.getInitialState();

/** The format chip's rendered text: the mode ("Auto"/"Format") + the format. */
const chipText = () => screen.getByTestId("format-chip").textContent ?? "";

function renderDialog(props?: { open?: boolean; initialOrigin?: "folder" | "file" | "url" | "cloud" }) {
  const onOpenChange = mock(() => {});
  render(
    <ImportFlowDialog open={props?.open ?? true} onOpenChange={onOpenChange} initialOrigin={props?.initialOrigin ?? "folder"} />,
  );
  return onOpenChange;
}

beforeEach(() => {
  toast.mockClear();
  importUrl.mockClear();
  getResult.mockClear();
  getResult.mockReturnValue({ error: null, truncated: false });
  watchAdd.mockClear();
  runFolderImport.mockClear();
  runFileImport.mockClear();
  runCloudImport.mockClear();
  useGraphStore.setState({ ...initial, nodes: [], edges: [], advancedModeEnabled: false }, true);
});

afterEach(() => {
  cleanup();
  useGraphStore.setState(initial, true);
});
describe("ImportFlowDialog 3-step flow", () => {
  test("signed-out grid shows the local-only origins", () => {
    renderDialog();
    expect(screen.getByRole("radio", { name: /^folder/i })).toBeTruthy();
    expect(screen.getByRole("radio", { name: /^file/i })).toBeTruthy();
    // Archive is not an origin any more: it rides along inside the file origin.
    expect(screen.queryByRole("radio", { name: /^archive/i })).toBeNull();
    expect(screen.queryByRole("radio", { name: /^url/i })).toBeNull();
    expect(screen.queryByRole("radio", { name: /^cloud/i })).toBeNull();
  });

  test("signed-in grid shows all four origins", () => {
    useGraphStore.setState({ tier: "free" });
    renderDialog();
    expect(screen.getByRole("radio", { name: /^folder/i })).toBeTruthy();
    expect(screen.getByRole("radio", { name: /^file/i })).toBeTruthy();
    expect(screen.queryByRole("radio", { name: /^archive/i })).toBeNull();
    expect(screen.getByRole("radio", { name: /^url/i })).toBeTruthy();
    expect(screen.getByRole("radio", { name: /^cloud/i })).toBeTruthy();
  });

  test("the file picker's accept always lists archives (not gated by format mode)", () => {
    // The fold's one real trap: archive import is unconditional today, so the
    // merged picker must keep every archive extension in its accept attribute.
    renderDialog({ initialOrigin: "file" });
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input.accept).toContain(".zip");
    expect(input.accept).toContain(".7z");
    expect(input.accept).toContain(".csv");
    expect(input.accept).toContain(".txt");
  });

  test("step 1 Continue is gated on a ready file source", async () => {
    const interaction = userEvent.setup();
    renderDialog({ initialOrigin: "file" });
    expect((screen.getByRole("button", { name: /Continue/ }) as HTMLButtonElement).disabled).toBe(true);
    await interaction.type(screen.getByRole("textbox"), "root {{ child }}");
    await waitFor(() =>
      expect((screen.getByRole("button", { name: /Continue/ }) as HTMLButtonElement).disabled).toBe(false),
    );
    await interaction.click(screen.getByRole("button", { name: /Continue/ }));
    // Step 2 renders the Back + Continue row; Back is the definitive step-2 marker.
    expect(screen.getByRole("button", { name: /Back/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Continue/ })).toBeTruthy();
  });

  test("Back from step 2 preserves the typed file source", async () => {
    const interaction = userEvent.setup();
    renderDialog({ initialOrigin: "file" });
    await interaction.type(screen.getByRole("textbox"), "root {{ kept }}");
    await interaction.click(screen.getByRole("button", { name: /Continue/ }));
    expect(screen.getByRole("button", { name: /Back/ })).toBeTruthy();
    await interaction.click(screen.getByRole("button", { name: /Back/ }));
    // Back to step 1: the file textarea still holds the typed content.
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toContain("kept");
  });
});

describe("ImportFlowDialog state and step-3 import", () => {
  test("basic mode resets advanced options to defaults on open", () => {
    useGraphStore.setState({ advancedModeEnabled: false });
    const { rerender, unmount } = render(
      <ImportFlowDialog open={false} onOpenChange={() => {}} initialOrigin="folder" />,
    );
    useGraphStore.setState({
      importOptions: {
        ...useGraphStore.getState().importOptions,
        includeHidden: true,
        caseSensitiveExtensions: true,
      },
    });
    rerender(<ImportFlowDialog open={true} onOpenChange={() => {}} initialOrigin="folder" />);
    expect(useGraphStore.getState().importOptions.includeHidden).toBe(false);
    expect(useGraphStore.getState().importOptions.caseSensitiveExtensions).toBe(false);
    unmount();
  });

  test("step-3 folder summary shows No limit for unlimited depths", async () => {
    const interaction = userEvent.setup();
    useGraphStore.setState({
      importOptions: { ...useGraphStore.getState().importOptions, maxDepth: 0, displayMaxDepth: 0 },
    });
    renderDialog();
    await interaction.click(screen.getByRole("button", { name: /Continue/ }));
    await interaction.click(screen.getByRole("button", { name: /Continue/ }));
    // Step 3 renders the action button: "Choose folder" for the folder origin.
    expect(screen.getByRole("button", { name: /^(?:choose folder|import)$/i })).toBeTruthy();
    // Two "No limit" cells: scan depth + display depth summary rows.
    expect(screen.getAllByText("No limit").length).toBeGreaterThan(0);
  });

  test("folder import success toasts and closes the dialog", async () => {
    const interaction = userEvent.setup();
    const onOpenChange = renderDialog();
    await interaction.click(screen.getByRole("button", { name: /Continue/ }));
    await interaction.click(screen.getByRole("button", { name: /Continue/ }));
    // Step-3 primary button label is origin-aware ("Choose folder" for folder,
    // "Import" elsewhere), so match on either (T-433).
    await interaction.click(screen.getByRole("button", { name: /^(?:choose folder|import)$/i }));
    await waitFor(() => expect(runFolderImport).toHaveBeenCalled(), { timeout: 5000 });
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Directory loaded" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  test("folder picker cancel keeps step 3 with no error", async () => {
    const interaction = userEvent.setup();
    runFolderImport.mockResolvedValueOnce({ ok: false, cancelled: true, title: "Import cancelled" });
    renderDialog();
    await interaction.click(screen.getByRole("button", { name: /Continue/ }));
    await interaction.click(screen.getByRole("button", { name: /Continue/ }));
    await interaction.click(screen.getByRole("button", { name: /^(?:choose folder|import)$/i }));
    await waitFor(() => expect(runFolderImport).toHaveBeenCalled(), { timeout: 5000 });
    expect(toast).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Back/ })).toBeTruthy();
  });

  test("failed file import shows the inline error and stays open", async () => {
    const interaction = userEvent.setup();
    const onOpenChange = renderDialog({ initialOrigin: "file" });
    runFileImport.mockResolvedValueOnce({ ok: false, title: "Import failed", error: "Bad script" });
    await interaction.type(screen.getByRole("textbox"), "root {{ child }}");
    await interaction.click(screen.getByRole("button", { name: /Continue/ }));
    await interaction.click(screen.getByRole("button", { name: /Continue/ }));
    await interaction.click(screen.getByRole("button", { name: /^(?:choose folder|import)$/i }));
    await waitFor(() => expect(screen.getByText("Bad script")).toBeTruthy(), { timeout: 5000 });
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  test("pasting JSON with nothing selected detects JSON: the old mismatch is gone", async () => {
    const interaction = userEvent.setup();
    const onOpenChange = renderDialog({ initialOrigin: "file" });
    await act(async () => {
      fireEvent.change(screen.getByRole("textbox"), {
        target: {
          value: '{\n  "nodes": [{ "id": "r", "label": "show", "path": "show", "type": "folder" }],\n  "edges": []\n}',
        },
      });
    });
    // The chip reports the MODE (Auto) and what will be parsed, and no tile
    // had to be chosen, so none is revealed yet.
    expect(chipText()).toContain("Auto");
    expect(chipText()).toContain("Graph File");
    expect(screen.queryByRole("button", { name: /^Auto$/ })).toBeNull();

    await interaction.click(screen.getByRole("button", { name: /Continue/ }));
    await interaction.click(screen.getByRole("button", { name: /Continue/ }));
    expect(screen.getByText(/JSON payload/)).toBeTruthy();
    await interaction.click(screen.getByRole("button", { name: /^(?:choose folder|import)$/i }));
    await waitFor(() => expect(runFileImport).toHaveBeenCalled(), { timeout: 5000 });
    // The parser was handed the DETECTED format, not the tree default.
    expect(runFileImport.mock.calls[0]![0].format).toBe("json");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  test("Change reveals the override tiles, and Auto restores detection", async () => {
    const interaction = userEvent.setup();
    renderDialog({ initialOrigin: "file" });
    await act(async () => {
      // A single-column list has no delimiters, so it detects as tree.
      fireEvent.change(screen.getByRole("textbox"), { target: { value: "name\na.ts" } });
    });
    expect(chipText()).toContain("Auto");
    expect(chipText()).toContain("ASCII Tree");

    await interaction.click(screen.getByRole("button", { name: /^Change$/ }));
    // Auto first (back to detection), then every format the parser accepts, 
    // and Auto is the highlighted tile, never the detected format's.
    expect(screen.getByRole("button", { name: /^Auto$/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^CSV$/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Auto$/ }).className).toContain("border-primary");
    expect(screen.getByRole("button", { name: /^ASCII Tree$/ }).className).not.toContain(
      "border-primary",
    );

    await interaction.click(screen.getByRole("button", { name: /^CSV$/ }));
    // Overridden: the chip says Format, and CSV (not Auto) is highlighted.
    expect(chipText()).toContain("Format");
    expect(chipText()).toContain("CSV");
    expect(screen.getByRole("button", { name: /^CSV$/ }).className).toContain("border-primary");
    expect(screen.getByRole("button", { name: /^Auto$/ }).className).not.toContain(
      "border-primary",
    );
    // A non-export CSV needs no mapping gate here: a single column maps to
    // name by guess, so step 2 is reachable.
    expect(
      (screen.getByRole("button", { name: /Continue/ }) as HTMLButtonElement).disabled,
    ).toBe(false);

    await interaction.click(screen.getByRole("button", { name: /^Auto$/ }));
    // Auto is highlighted again: the detected format's tile never claims it.
    expect(screen.getByRole("button", { name: /^Auto$/ }).className).toContain("border-primary");
    expect(screen.getByRole("button", { name: /^ASCII Tree$/ }).className).not.toContain(
      "border-primary",
    );
    // "Done" collapses the tiles so the panel names the format in one place.
    await interaction.click(screen.getByRole("button", { name: /^Done$/ }));
    expect(chipText()).toContain("Auto");
    expect(chipText()).toContain("ASCII Tree");
  });

  test("picking an archive in the file origin switches to archive mode and imports it", async () => {
    const interaction = userEvent.setup();
    const onOpenChange = renderDialog({ initialOrigin: "file" });
    // No file yet: Continue stays disabled on the source step.
    expect(
      (screen.getByRole("button", { name: /Continue/ }) as HTMLButtonElement).disabled,
    ).toBe(true);

    const bytes = new Uint8Array([0x50, 0x4b, 0x05, 0x06, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(input, {
        target: { files: [new File([bytes], "backup.zip")] },
      });
    });
    // Archive mode: the chip replaces the format tiles and the paste box.
    expect(screen.getByText("backup.zip")).toBeTruthy();
    expect(screen.queryByText("Format")).toBeNull();
    expect(screen.queryByText(/Or paste content below/)).toBeNull();
    expect(
      (screen.getByRole("button", { name: /Continue/ }) as HTMLButtonElement).disabled,
    ).toBe(false);

    await interaction.click(screen.getByRole("button", { name: /Continue/ }));
    await interaction.click(screen.getByRole("button", { name: /Continue/ }));
    // Step 3's summary names the archive and its size as the source.
    expect(screen.getByText(`backup.zip (${formatBytes(22)})`)).toBeTruthy();
    await interaction.click(screen.getByRole("button", { name: /^(?:choose folder|import)$/i }));
    await waitFor(() => expect(runArchiveImport).toHaveBeenCalled(), { timeout: 5000 });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  test("a failed archive import shows the inline error and stays open", async () => {
    const interaction = userEvent.setup();
    const onOpenChange = renderDialog({ initialOrigin: "file" });
    runArchiveImport.mockResolvedValueOnce({
      ok: false,
      title: "Archive import failed",
      error: "Not a zip, tar, or .tar.gz archive.",
    });
    const bytes = new Uint8Array([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]);
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(input, {
        target: { files: [new File([bytes], "bundle.7z")] },
      });
    });
    await interaction.click(screen.getByRole("button", { name: /Continue/ }));
    await interaction.click(screen.getByRole("button", { name: /Continue/ }));
    await interaction.click(screen.getByRole("button", { name: /^(?:choose folder|import)$/i }));
    await waitFor(() =>
      expect(screen.getByText("Not a zip, tar, or .tar.gz archive.")).toBeTruthy(),
    );
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  test("Clear in archive mode drops back to the text panel", async () => {
    const interaction = userEvent.setup();
    renderDialog({ initialOrigin: "file" });
    const bytes = new Uint8Array([0x50, 0x4b, 0x05, 0x06, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(input, {
        target: { files: [new File([bytes], "backup.zip")] },
      });
    });
    expect(screen.getByText("backup.zip")).toBeTruthy();

    await interaction.click(screen.getByRole("button", { name: /^Clear$/i }));
    expect(screen.queryByText("backup.zip")).toBeNull();
    // Back on the text panel: detection is live again, so the chip says Auto.
    expect(chipText()).toContain("Auto");
  });

  test("file import offers only the options that can act on a pasted file", () => {
    useGraphStore.setState({ tier: "free" });
    renderDialog({ initialOrigin: "file" });
    // Give the source content so step 1 lets us advance to the options step.
    const textarea = document.querySelector("textarea") as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "root {{ child }}" } });
    fireEvent.click(screen.getByRole("button", { name: /Continue/ }));

    const panel = within(screen.getByTestId("import-options-panel"));
    // Display-layer controls: they apply to every origin.
    expect(panel.getByText("Max Display Depth")).toBeTruthy();
    expect(panel.getByLabelText("Show Files on Canvas")).toBeTruthy();
    // The dependency filter is the one scan-ish option that applies to content.
    expect(panel.getByLabelText("Include dependency & build folders")).toBeTruthy();
    // Everything a folder walk needs has nothing to do with a pasted file.
    expect(panel.queryByText("Max Scan Depth")).toBeNull();
    expect(panel.queryByLabelText("Include Hidden Files")).toBeNull();
    expect(panel.queryByLabelText("Skip Empty Folders")).toBeNull();
    expect(panel.queryByLabelText("Look Inside Archives")).toBeNull();
    expect(panel.queryByText("File Extensions")).toBeNull();
    expect(panel.queryByText("Symlinks")).toBeNull();
  });

  test("a folder import keeps the full option set", async () => {
    const interaction = userEvent.setup();
    useGraphStore.setState({ tier: "free" });
    renderDialog();
    // Folder needs no content to advance, so Continue lands on the options step.
    await interaction.click(screen.getByRole("button", { name: /Continue/ }));

    const panel = within(screen.getByTestId("import-options-panel"));
    expect(panel.getByText("Max Scan Depth")).toBeTruthy();
    expect(panel.getByText("Max Display Depth")).toBeTruthy();
    expect(panel.getByLabelText("Include Hidden Files")).toBeTruthy();
    expect(panel.getByLabelText("Include dependency & build folders")).toBeTruthy();
    expect(panel.getByLabelText("Skip Empty Folders")).toBeTruthy();
    expect(panel.getByLabelText("Look Inside Archives")).toBeTruthy();
    expect(panel.getByLabelText("Show Files on Canvas")).toBeTruthy();
    expect(panel.getByText("Symlinks")).toBeTruthy();
    expect(panel.getByText("File Extensions")).toBeTruthy();
  });

  test("successful url import requests a watch before closing", async () => {
    const interaction = userEvent.setup();
    useGraphStore.setState({ tier: "free" });
    renderDialog({ initialOrigin: "url" });
    // URL source renders a single URL input (placeholder), not a tabbed row.
    const urlInput = screen.getByPlaceholderText(/https:\/\//i);
    await interaction.type(urlInput, "https://example.com/list/");
    // Watch toggle appears once the URL is non-empty and not a GitHub repo.
    // Scope to the first switch (URL source): the hidden options panel has others.
    await fireEvent.click(screen.getAllByRole("switch")[0]);
    expect((screen.getAllByRole("switch")[0] as HTMLButtonElement).getAttribute("aria-checked")).toBe("true");
    await interaction.click(screen.getByRole("button", { name: /Continue/ }));
    await interaction.click(screen.getByRole("button", { name: /Continue/ }));
    await interaction.click(screen.getByRole("button", { name: /^(?:choose folder|import)$/i }));
    await waitFor(() => expect(importUrl).toHaveBeenCalledWith("https://example.com/list/", expect.anything()));
    await waitFor(() =>
      expect(watchAdd).toHaveBeenCalledWith("https://example.com/list/"),
    );
  });

  test("Look Inside Archives is hidden in basic mode", async () => {
    renderDialog();
    await userEvent.setup().click(screen.getByRole("button", { name: /Continue/ }));
    expect(screen.queryByLabelText(/Look Inside Archives/i)).toBeNull();
  });

  test("Look Inside Archives is present in advanced mode, off by default", async () => {
    // advancedImportFormats is a tier capability (granted at "free").
    useGraphStore.setState({ tier: "free" });
    const interaction = userEvent.setup();
    renderDialog();
    await interaction.click(screen.getByRole("button", { name: /Continue/ }));

    const toggle = await screen.findByLabelText(/Look Inside Archives/i);
    expect(toggle.getAttribute("data-state")).toBe("unchecked");

    await interaction.click(toggle);
    expect(
      screen.getByLabelText(/Look Inside Archives/i).getAttribute("data-state"),
    ).toBe("checked");
  });

  test("basic mode clamps a saved expandArchives preference back off", async () => {
    // A value synced from the cloud must not leak into an import whose switch
    // the user cannot see or change.
    useGraphStore.setState({
      importOptions: { ...DEFAULT_IMPORT_OPTIONS, expandArchives: true },
    });
    renderDialog();
    await userEvent.setup().click(screen.getByRole("button", { name: /Continue/ }));

    expect(useGraphStore.getState().importOptions.expandArchives).toBe(false);
  });

  test("the Archive Read Limit appears with Look Inside Archives and defaults to 64 MB (T-270)", async () => {
    useGraphStore.setState({ tier: "free", importOptions: { ...DEFAULT_IMPORT_OPTIONS } });
    const interaction = userEvent.setup();
    renderDialog();
    await interaction.click(screen.getByRole("button", { name: /Continue/ }));

    // Hidden while the archive switch is off: nothing would read the cap.
    expect(screen.queryByText("Archive Read Limit")).toBeNull();

    await interaction.click(await screen.findByLabelText(/Look Inside Archives/i));
    expect(await screen.findByText("Archive Read Limit")).toBeTruthy();
    expect(screen.getByText("64 MB")).toBeTruthy();
  });

  test("Enter on step 2 advances to step 3", async () => {
    const interaction = userEvent.setup();
    renderDialog();
    await interaction.click(screen.getByRole("button", { name: /Continue/ }));
    // Step 2 renders Back + Continue; step 3 renders Back + Choose folder/Import.
    expect(screen.getByRole("button", { name: /Back/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Continue/ })).toBeTruthy();
    act(() => {
      fireEvent.keyDown(screen.getByRole("dialog"), { key: "Enter" });
    });
    // Continue should be gone once step 3 renders.
    expect(screen.queryByRole("button", { name: /Continue/ })).toBeNull();
    expect(screen.getByRole("button", { name: /^(?:choose folder|import)$/i })).toBeTruthy();
  });
});

/** Step 1 → 2 → 3, leaving the dialog on the summary with the import button. */
async function gotoStep3(interaction: ReturnType<typeof userEvent.setup>) {
  await interaction.click(screen.getByRole("button", { name: /Continue/ }));
  await interaction.click(screen.getByRole("button", { name: /Continue/ }));
}

/** A promise whose settlement the test controls. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe("ImportFlowDialog import progress", () => {
  test("a determinate phase shows the percentage and aria-valuenow", async () => {
    const interaction = userEvent.setup();
    // Report progress from inside the action, then stay pending.
    runFolderImport.mockImplementationOnce(async (_options, _dropped, onProgress) => {
      onProgress?.({ phase: "Reading folder", processed: 250, total: 1000 });
      await new Promise(() => {});
      return { ok: true, title: "never" };
    });

    renderDialog();
    await gotoStep3(interaction);
    await interaction.click(screen.getByRole("button", { name: /^(?:choose folder|import)$/i }));

    await waitFor(() =>
      expect(screen.getByRole("progressbar", { name: /import progress/i })).toBeTruthy(),
    );
    // The bar and the phase/percentage are separate state writes, so the text
    // can land a render after the bar does. Asserting it directly raced under CI
    // load, and the failure pretty-printed the whole happy-dom tree into the job
    // log (70MB before the run was cancelled).
    await waitFor(() => {
      expect(screen.getByText("Reading folder")).toBeTruthy();
      expect(screen.getByText("25%")).toBeTruthy();
    });
    const bar = screen.getByRole("progressbar", { name: /import progress/i });
    expect(bar.getAttribute("aria-valuenow")).toBe("25");
    // Determinate = the real fill, never the indeterminate hatch (a hatch on a
    // determinate bar is what made the bar look ~30% done when it wasn't).
    expect(bar.querySelector(".gm-progress-indeterminate")).toBeNull();
  });

  test("a phase without a total stays indeterminate (no percentage)", async () => {
    const interaction = userEvent.setup();
    runFolderImport.mockImplementationOnce(async (_options, _dropped, onProgress) => {
      onProgress?.({ phase: "Finishing up" });
      await new Promise(() => {});
      return { ok: true, title: "never" };
    });

    renderDialog();
    await gotoStep3(interaction);
    await interaction.click(screen.getByRole("button", { name: /^(?:choose folder|import)$/i }));

    await waitFor(() => expect(screen.getByText("Finishing up")).toBeTruthy(), { timeout: 5000 });
    const bar = screen.getByRole("progressbar", { name: /import progress/i });
    // Radix omits aria-valuenow when value is undefined, that IS the ARIA
    // contract for an indeterminate progressbar.
    expect(bar.getAttribute("aria-valuenow")).toBeNull();
    expect(screen.queryByText(/%$/)).toBeNull();
    // The hatch spans the WHOLE track and is styled in CSS, so its resting state
    // (animation disabled, or missing) still reads as "unknown", not as a
    // percentage. A fixed-width segment parked at 0px looked like ~30% done.
    const hatch = bar.querySelector(".gm-progress-indeterminate");
    expect(hatch).toBeTruthy();
    expect(hatch!.className).toContain("inset-0");
    expect(hatch!.className).not.toMatch(/\bw-\d/);
  });

  test("the bar and phase disappear once the import finishes", async () => {
    const interaction = userEvent.setup();
    runFolderImport.mockImplementationOnce(async (_options, _dropped, onProgress) => {
      onProgress?.({ phase: "Reading folder", processed: 5, total: 10 });
      return { ok: true, title: "Directory loaded", description: "root: 1 entries" };
    });

    renderDialog();
    await gotoStep3(interaction);
    await interaction.click(screen.getByRole("button", { name: /^(?:choose folder|import)$/i }));

    await waitFor(() =>
      expect(screen.queryByRole("progressbar")).toBeNull(),
    );
  });
});

describe("ImportFlowDialog closing mid-import", () => {
  test("the dialog closes while an import is in flight and drops the late result", async () => {
    const interaction = userEvent.setup();
    const run = deferred<ImportActionResult>();
    runFolderImport.mockImplementationOnce(async () => run.promise);

    const onOpenChange = renderDialog();
    await gotoStep3(interaction);
    await interaction.click(screen.getByRole("button", { name: /^(?:choose folder|import)$/i }));
    await waitFor(() => expect(screen.getByRole("progressbar")).toBeTruthy());

    // Close mid-import: this used to be refused outright, which wedged the app
    // whenever a picker cancelled and left the promise pending forever.
    await interaction.click(screen.getByRole("button", { name: /^close$/i }));
    expect(onOpenChange).toHaveBeenCalledWith(false);

    // The orphaned run resolves after the close, it must stay inert.
    await act(async () => {
      run.resolve({ ok: true, title: "Directory loaded", description: "root: 1 entries" });
      await run.promise;
    });
    expect(toast).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalledWith(true);
  });

  test("late progress from an orphaned run never reappears", async () => {
    const interaction = userEvent.setup();
    const run = deferred<ImportActionResult>();
    runFolderImport.mockImplementationOnce(
      async (_options, _dropped, onProgress) => {
        const settled = await run.promise;
        // Fires AFTER the dialog was closed: the run token must swallow it.
        onProgress?.({ phase: "Building graph", processed: 1, total: 2 });
        return settled;
      },
    );

    renderDialog();
    await gotoStep3(interaction);
    await interaction.click(screen.getByRole("button", { name: /^(?:choose folder|import)$/i }));
    await waitFor(() => expect(screen.getByRole("progressbar")).toBeTruthy());

    await interaction.click(screen.getByRole("button", { name: /^close$/i }));
    // Closing clears the spinner and the bar immediately.
    expect(screen.queryByRole("progressbar")).toBeNull();

    await act(async () => {
      run.resolve({ ok: true, title: "Directory loaded" });
      await run.promise;
    });
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.queryByText("Building graph")).toBeNull();
    expect(toast).not.toHaveBeenCalled();
  });
});

/** Open the profile select (Radix) and pick a profile by its visible label. */
async function pickProfile(
  interaction: ReturnType<typeof userEvent.setup>,
  label: string,
) {
  await interaction.click(screen.getByRole("combobox", { name: "Import profile" }));
  await interaction.click(await screen.findByRole("option", { name: label }));
}

describe("ImportFlowDialog import profile (T-419)", () => {
  test("the picker shows Auto and lists the built-in profiles", async () => {
    const interaction = userEvent.setup();
    renderDialog();
    await interaction.click(screen.getByRole("button", { name: /Continue/ }));
    const trigger = screen.getByRole("combobox", { name: "Import profile" });
    expect(trigger.textContent).toContain("Auto");
    await interaction.click(trigger);
    for (const label of ["Auto", "Plain folder", "Obsidian vault", "Unity", "Unreal Engine"]) {
      expect(await screen.findByRole("option", { name: label })).toBeTruthy();
    }
  });

  test("picking a profile applies its base settings and remembers the id", async () => {
    const interaction = userEvent.setup();
    useGraphStore.setState({ advancedModeEnabled: true });
    renderDialog();
    await interaction.click(screen.getByRole("button", { name: /Continue/ }));
    await pickProfile(interaction, "Unreal Engine");
    await waitFor(() => expect(useGraphStore.getState().importOptions.profile).toBe("unreal"));
    expect(useGraphStore.getState().importOptions.maxDepth).toBe(8);
  });

  test("the step-3 summary names the active profile", async () => {
    const interaction = userEvent.setup();
    renderDialog();
    await interaction.click(screen.getByRole("button", { name: /Continue/ }));
    await pickProfile(interaction, "Unity");
    await interaction.click(screen.getByRole("button", { name: /Continue/ }));
    const row = screen.getByText("Profile").closest("div")!;
    expect(row.textContent).toContain("Unity");
  });
});

describe("ImportFlowDialog custom import profiles (T-420)", () => {
  test("a saved profile shows under Your profiles and applies its settings and ignores", async () => {
    const interaction = userEvent.setup();
    useGraphStore.setState({
      importProfiles: [
        {
          id: "custom:mine",
          name: "My pipeline",
          options: { maxDepth: 7 },
          ignoreFolders: ["tmp"],
          ignoreFiles: ["*.bak"],
        },
      ],
    });
    renderDialog();
    await interaction.click(screen.getByRole("button", { name: /Continue/ }));
    await pickProfile(interaction, "My pipeline");
    await waitFor(() =>
      expect(useGraphStore.getState().importOptions.profile).toBe("custom:mine"),
    );
    const applied = useGraphStore.getState().importOptions;
    expect(applied.maxDepth).toBe(7);
    expect(applied.ignoreFolders).toEqual(["tmp"]);
    expect(applied.ignoreFiles).toEqual(["*.bak"]);
  });
});
