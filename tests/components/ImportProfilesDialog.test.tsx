import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DEFAULT_IMPORT_OPTIONS, type ImportOptions } from "@/lib/fewer/importOptions";

const { ImportProfilesDialog } = await import("@/components/fewer/ImportProfilesDialog");
const { useGraphStore } = await import("@/store/graphStore");
const { sanitizeImportProfiles, buildImportProfileDocument } = await import(
  "@/lib/fewer/importProfileDoc"
);
const initial = useGraphStore.getInitialState();

const opts = (over: Partial<ImportOptions> = {}): ImportOptions => ({
  ...DEFAULT_IMPORT_OPTIONS,
  ...over,
});

function renderDialog(options: ImportOptions = opts({ profile: "unity" })) {
  const onOpenChange = mock((_open: boolean) => {});
  const onSelect = mock((_id: string) => {});
  render(
    <ImportProfilesDialog
      open
      onOpenChange={onOpenChange}
      options={options}
      onSelect={onSelect}
    />,
  );
  return { onOpenChange, onSelect };
}

const savedProfiles = () => useGraphStore.getState().importProfiles as ReturnType<typeof sanitizeImportProfiles>;

beforeEach(() => {
  useGraphStore.setState({ ...initial, importProfiles: [] }, true);
});

afterEach(() => {
  cleanup();
  useGraphStore.setState(initial, true);
});

describe("ImportProfilesDialog", () => {
  test("saves the current settings as a profile without a built-in's ignores and applies it", async () => {
    const interaction = userEvent.setup();
    const { onSelect } = renderDialog(
      opts({ profile: "unity", maxDepth: 7, ignoreFolders: ["MyNoise"], ignoreFiles: ["*.bak"] }),
    );

    await interaction.type(screen.getByLabelText(/Save current settings as a profile/), "Unity setup");
    await interaction.click(screen.getByRole("button", { name: /^Save$/ }));

    const list = savedProfiles();
    expect(list).toHaveLength(1);
    expect(list[0].name).toBe("Unity setup");
    expect(list[0].id.startsWith("custom:")).toBe(true);
    // The active built-in's own ignores are materialised, plus the form's extras.
    expect(list[0].ignoreFolders).toContain("Library");
    expect(list[0].ignoreFolders).toContain("MyNoise");
    expect(list[0].ignoreFiles).toEqual(["*.bak"]);
    expect(list[0].options.maxDepth).toBe(7);
    expect(onSelect).toHaveBeenCalledWith(list[0].id);
  });

  test("update refreshes a saved profile from the form, rename and delete work", async () => {
    const interaction = userEvent.setup();
    useGraphStore.setState({
      importProfiles: sanitizeImportProfiles([
        { id: "custom:a", name: "Mine", options: { maxDepth: 5 }, ignoreFolders: ["old"], ignoreFiles: [] },
      ]),
    });
    const { onSelect } = renderDialog(opts({ profile: "custom:a", maxDepth: 9, ignoreFolders: ["new"] }));

    await interaction.click(screen.getByRole("button", { name: "Update Mine from current settings" }));
    expect(savedProfiles()[0].options.maxDepth).toBe(9);
    expect(savedProfiles()[0].ignoreFolders).toEqual(["new"]);

    await interaction.click(screen.getByRole("button", { name: "Rename Mine" }));
    const input = screen.getByLabelText("New name for Mine");
    await interaction.clear(input);
    await interaction.type(input, "Renamed{Enter}");
    expect(savedProfiles()[0].name).toBe("Renamed");

    await interaction.click(screen.getByRole("button", { name: "Delete Renamed" }));
    expect(savedProfiles()).toHaveLength(0);
    // The form was on that profile: deleting it switches the picker to Auto.
    expect(onSelect).toHaveBeenCalledWith("auto");
  });

  test("a bad import file shows the parse error and adds nothing", async () => {
    renderDialog();
    const input = screen.getByLabelText("Import profile file");
    const file = new File(["{not json"], "broken.json", { type: "application/json" });
    await act(async () => {
      fireEvent.change(input, { target: { files: [file] } });
    });
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toContain("not valid JSON"),
    );
    expect(savedProfiles()).toHaveLength(0);
  });

  test("a valid profile document imports, is listed and applied", async () => {
    const { onSelect } = renderDialog();
    const doc = buildImportProfileDocument({
      id: "custom:shared",
      name: "Shared profile",
      options: { maxDepth: 8 },
      ignoreFolders: ["cache"],
      ignoreFiles: ["*.tmp"],
    });
    const input = screen.getByLabelText("Import profile file");
    const file = new File([JSON.stringify(doc)], "shared.json", { type: "application/json" });
    await act(async () => {
      fireEvent.change(input, { target: { files: [file] } });
    });
    await waitFor(() => expect(savedProfiles()).toHaveLength(1));
    expect(savedProfiles()[0].name).toBe("Shared profile");
    expect(onSelect).toHaveBeenCalledWith(savedProfiles()[0].id);
    expect(screen.getByText("Shared profile")).toBeTruthy();
  });
});
