/**
 * Regression coverage for the `<input webkitdirectory>` fallback:
 *
 *  - dismissing the OS picker must SETTLE the promise. It used to hang forever,
 *    which left the import dialog in its "importing" state forever, and the
 *    dialog refused to close mid-import, so the whole app was wedged.
 *  - a successful pick must report determinate progress up to the total.
 */
import { describe, expect, test } from "bun:test";
import type { ImportProgress } from "@/lib/fewer/importFlow";
import { DEFAULT_IMPORT_OPTIONS } from "@/lib/fewer/importOptions";

const { pickDirectoryViaInput } = await import("@/lib/fewer/fsInputFallback");

/** Build a File that looks like one the directory picker handed over. */
function pickedFile(path: string): File {
  const file = new File([new Uint8Array([1, 2, 3])], path.split("/").pop()!);
  Object.defineProperty(file, "webkitRelativePath", { value: path });
  return file;
}

describe("pickDirectoryViaInput", () => {
  test("dismissing the picker settles as cancelled and removes the input", async () => {
    const promise = pickDirectoryViaInput(DEFAULT_IMPORT_OPTIONS);
    await Promise.resolve();

    const input = document.querySelector<HTMLInputElement>("input[webkitdirectory]");
    expect(input).toBeTruthy();
    input!.dispatchEvent(new Event("cancel"));

    // null === "user dismissed it", which runFolderImport maps to
    // { ok: false, cancelled: true } so the dialog stops its spinner.
    expect(await promise).toBeNull();
    expect(document.querySelector("input[webkitdirectory]")).toBeNull();
  });

  test("a picked folder reports determinate progress up to the total", async () => {
    const seen: ImportProgress[] = [];
    const files = [
      pickedFile("root/a.txt"),
      pickedFile("root/nested/b.txt"),
      pickedFile("root/nested/deeper/c.txt"),
    ];

    const promise = pickDirectoryViaInput(DEFAULT_IMPORT_OPTIONS, (p) =>
      seen.push(p),
    );
    await Promise.resolve();

    // A plain array stands in for the FileList: pickDirectoryViaInput only ever
    // does Array.from(files).
    const created = document.querySelector<HTMLInputElement>(
      "input[webkitdirectory]",
    )!;
    Object.defineProperty(created, "files", { value: files, configurable: true });
    created.dispatchEvent(new Event("change"));

    const tree = await promise;
    expect(tree?.name).toBe("root");
    expect(tree?.children?.length).toBeGreaterThan(0);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen[seen.length - 1]).toMatchObject({
      phase: "Reading folder",
      processed: files.length,
      total: files.length,
    });
    // Monotonic: a bar must never run backwards.
    const processed = seen.map((p) => p.processed ?? 0);
    expect([...processed].sort((a, b) => a - b)).toEqual(processed);
  });

  /** Pick a folder through the legacy input and return the built tree. */
  async function pickTree(
    files: File[],
    options: Partial<typeof DEFAULT_IMPORT_OPTIONS>,
  ) {
    const promise = pickDirectoryViaInput({ ...DEFAULT_IMPORT_OPTIONS, ...options });
    await Promise.resolve();
    const input = document.querySelector<HTMLInputElement>("input[webkitdirectory]")!;
    Object.defineProperty(input, "files", { value: files, configurable: true });
    input.dispatchEvent(new Event("change"));
    return promise;
  }

  test("skipEmptyFolders off keeps folders emptied by the extension filter", async () => {
    const files = [
      pickedFile("root/only-js/b.js"),
      pickedFile("root/src/a.ts"),
    ];
    const kept = await pickTree(files, {
      extensions: ["ts"],
      skipEmptyFolders: false,
    });
    const names = kept?.children?.map((c) => c.name) ?? [];
    expect(names).toContain("only-js");
    expect(names).toContain("src");
    const onlyJs = kept?.children?.find((c) => c.name === "only-js");
    expect(onlyJs?.children ?? []).toEqual([]);

    const pruned = await pickTree(files, {
      extensions: ["ts"],
      skipEmptyFolders: true,
    });
    expect(pruned?.children?.map((c) => c.name)).toEqual(["src"]);
  });

  test("folder skeleton still honors hidden, vendored and depth", async () => {
    const files = [
      pickedFile("root/.hidden/x.txt"),
      pickedFile("root/node_modules/y.txt"),
      pickedFile("root/visible/z.txt"),
    ];
    const tree = await pickTree(files, { skipEmptyFolders: false });
    expect(tree?.children?.map((c) => c.name)).toEqual(["visible"]);
  });

  test("the options' ignore lists drop matching folders and files by name", async () => {
    const files = [
      pickedFile("root/Library/cache.db"),
      pickedFile("root/Assets/Scene.unity"),
      pickedFile("root/Assets/Scene.bak"),
    ];
    const tree = await pickTree(files, {
      profile: "custom:mine",
      ignoreFolders: ["Library"],
      ignoreFiles: ["*.bak"],
    });
    expect(tree?.children?.map((c) => c.name).sort()).toEqual(["Assets"]);
    const assets = tree?.children?.find((c) => c.name === "Assets");
    expect(assets?.children?.map((c) => c.name)).toEqual(["Scene.unity"]);
  });

  test("auto detection resolves the Unity profile from the picked paths (T-419)", async () => {
    const files = [
      pickedFile("root/Assets/Scene.unity"),
      pickedFile("root/ProjectSettings/ProjectVersion.txt"),
      pickedFile("root/Library/cache.db"),
    ];
    const tree = await pickTree(files, {});
    expect(tree?.children?.map((c) => c.name).sort()).toEqual(["Assets", "ProjectSettings"]);
  });
});
