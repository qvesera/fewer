import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import { buildTreeFromPath } from "./localTree";
import { buildTreeFromEntry } from "./fileSystem";
import type { ImportOptions } from "./importOptions";
import { DEFAULT_IMPORT_OPTIONS } from "./importOptions";

const opts = (over: Partial<ImportOptions>): ImportOptions => ({
  ...DEFAULT_IMPORT_OPTIONS,
  ...over,
});

let vault: string;
let plain: string;

beforeAll(async () => {
  vault = await mkdtemp(path.join(tmpdir(), "fewer-vault-"));
  plain = await mkdtemp(path.join(tmpdir(), "fewer-plain-"));
  await mkdir(path.join(vault, ".obsidian"));
  await writeFile(path.join(vault, ".obsidian", "app.json"), "{}");
  await mkdir(path.join(vault, ".trash"));
  await writeFile(path.join(vault, ".trash", "deleted.md"), "gone");
  await writeFile(path.join(vault, "A.md"), "---\ntags: [alpha]\n---\nsee [[B]]\n");
  await mkdir(path.join(vault, "Notes"));
  await writeFile(path.join(vault, "Notes", "B.md"), "back to [[A]]\n");
  await mkdir(path.join(plain, ".cache"));
  await writeFile(path.join(plain, ".cache", "x.txt"), "cache");
  await writeFile(path.join(plain, "note.md"), "# plain\n[[Other]]\n");
});

afterAll(async () => {
  await rm(vault, { recursive: true, force: true });
  await rm(plain, { recursive: true, force: true });
});

describe("vault profile on the server walk (T-417)", () => {
  test("auto detects the vault and skips .obsidian and .trash", async () => {
    const tree = await buildTreeFromPath(vault, 0, opts({}));
    expect(tree.vaultDetected).toBe(true);
    const names = tree.children!.map((c) => c.name);
    expect(names).toContain("A.md");
    expect(names).toContain("Notes");
    expect(names).not.toContain(".obsidian");
    expect(names).not.toContain(".trash");
  });

  test("the skip holds even with includeHidden on", async () => {
    const tree = await buildTreeFromPath(vault, 0, opts({ includeHidden: true }));
    const names = tree.children!.map((c) => c.name);
    expect(names).not.toContain(".obsidian");
    expect(names).not.toContain(".trash");
  });

  test("generic profile leaves .obsidian to includeHidden", async () => {
    const tree = await buildTreeFromPath(vault, 0, opts({ includeHidden: true, profile: "generic" }));
    const names = tree.children!.map((c) => c.name);
    expect(names).toContain(".obsidian");
    // The flag still reports the fact; the profile is what decides.
    expect(tree.vaultDetected).toBe(true);
  });

  test("note text rides along on the note leaves only", async () => {
    const tree = await buildTreeFromPath(vault, 0, opts({}));
    const a = tree.children!.find((c) => c.name === "A.md")!;
    expect(a.noteText).toContain("tags: [alpha]");
    const app = tree.children!
      .find((c) => c.name === ".obsidian");
    expect(app).toBeUndefined();
  });

  test("a plain folder is untouched", async () => {
    const tree = await buildTreeFromPath(plain, 0, opts({}));
    expect(tree.vaultDetected).toBeUndefined();
    const note = tree.children!.find((c) => c.name === "note.md")!;
    expect(note.noteText).toBeUndefined();
  });
});

describe("vault profile on the entry walk (T-417)", () => {
  type FakeNode = { name: string; kind: "dir" | "file"; size?: number; children?: FakeNode[] };
  const toEntry = (node: FakeNode): FileSystemDirectoryEntry | FileSystemFileEntry => {
    if (node.kind === "file") {
      return {
        name: node.name,
        isFile: true,
        isDirectory: false,
        file: (cb: (f: { size: number }) => void) => cb({ size: node.size ?? 0 }),
      } as unknown as FileSystemFileEntry;
    }
    const children = (node.children ?? []).map(toEntry);
    let served = false;
    return {
      name: node.name,
      isFile: false,
      isDirectory: true,
      createReader: () => ({
        readEntries: (cb: (e: FileSystemEntry[]) => void) => {
          const batch = served ? [] : children;
          served = true;
          queueMicrotask(() => cb(batch));
        },
      }),
    } as unknown as FileSystemDirectoryEntry;
  };

  const fixture: FakeNode = {
    name: "vault",
    kind: "dir",
    children: [
      { name: ".obsidian", kind: "dir", children: [{ name: "app.json", kind: "file", size: 2 }] },
      { name: ".trash", kind: "dir", children: [{ name: "old.md", kind: "file", size: 2 }] },
      { name: "A.md", kind: "file", size: 10 },
    ],
  };

  test("auto detection skips the vault folders whatever includeHidden says", async () => {
    const tree = await buildTreeFromEntry(
      toEntry(fixture) as FileSystemDirectoryEntry,
      0,
      opts({ includeHidden: true }),
    );
    expect(tree.vaultDetected).toBe(true);
    expect(tree.children!.map((c) => c.name)).toEqual(["A.md"]);
  });

  test("generic profile keeps them hidden only when includeHidden is off", async () => {
    const tree = await buildTreeFromEntry(
      toEntry(fixture) as FileSystemDirectoryEntry,
      0,
      opts({ includeHidden: true, profile: "generic" }),
    );
    expect(tree.children!.map((c) => c.name)).toContain(".obsidian");
    const hidden = await buildTreeFromEntry(
      toEntry(fixture) as FileSystemDirectoryEntry,
      0,
      opts({ profile: "generic" }),
    );
    expect(hidden.children!.map((c) => c.name)).toEqual(["A.md"]);
  });

  test("obsidian profile can be forced on a folder without .obsidian", async () => {
    const plainFixture: FakeNode = {
      name: "notes",
      kind: "dir",
      children: [
        { name: ".trash", kind: "dir", children: [{ name: "x.md", kind: "file", size: 1 }] },
        { name: "A.md", kind: "file", size: 1 },
      ],
    };
    const tree = await buildTreeFromEntry(
      toEntry(plainFixture) as FileSystemDirectoryEntry,
      0,
      opts({ includeHidden: true, profile: "obsidian" }),
    );
    expect(tree.children!.map((c) => c.name)).toEqual(["A.md"]);
  });
});

describe("studio profiles on the server walk (T-419)", () => {
  let unity: string;
  let unreal: string;
  let custom: string;

  beforeAll(async () => {
    unity = await mkdtemp(path.join(tmpdir(), "fewer-unity-"));
    await mkdir(path.join(unity, "Assets"));
    await mkdir(path.join(unity, "ProjectSettings"));
    await mkdir(path.join(unity, "Library"));
    await mkdir(path.join(unity, "Temp"));
    await writeFile(path.join(unity, "Library", "cache.db"), "x");
    await writeFile(path.join(unity, "Temp", "log.txt"), "x");
    await writeFile(path.join(unity, "Assets", "Scene.unity"), "x");

    unreal = await mkdtemp(path.join(tmpdir(), "fewer-unreal-"));
    await writeFile(path.join(unreal, "MyGame.uproject"), "{}");
    await mkdir(path.join(unreal, "Intermediate"));
    await mkdir(path.join(unreal, "Saved"));
    await mkdir(path.join(unreal, "Content"));
    await writeFile(path.join(unreal, "Intermediate", "x.bin"), "x");
    await writeFile(path.join(unreal, "Saved", "cfg.ini"), "x");
    await writeFile(path.join(unreal, "Content", "map.umap"), "x");

    custom = await mkdtemp(path.join(tmpdir(), "fewer-custom-"));
    await mkdir(path.join(custom, "noise"));
    await mkdir(path.join(custom, "keep"));
    await mkdir(path.join(custom, "Library"));
    await writeFile(path.join(custom, "noise", "a.txt"), "x");
    await writeFile(path.join(custom, "keep", "a.txt"), "x");
    await writeFile(path.join(custom, "keep", "b.bak"), "x");
    await writeFile(path.join(custom, "keep", "c.bak"), "x");
  });

  afterAll(async () => {
    for (const dir of [unity, unreal, custom]) {
      await rm(dir, { recursive: true, force: true });
    }
  });

  const topNames = async (dir: string, over: Partial<ImportOptions> = {}) => {
    // skipEmptyFolders off: several fixture folders are markers with no files,
    // and a marker must exist even on an empty directory.
    const tree = await buildTreeFromPath(dir, 0, opts({ skipEmptyFolders: false, ...over }));
    return tree.children!.map((c) => c.name).sort();
  };

  test("auto detects a Unity project and skips Library and Temp", async () => {
    expect(await topNames(unity)).toEqual(["Assets", "ProjectSettings"]);
  });

  test("auto detects an Unreal project by its .uproject file", async () => {
    expect(await topNames(unreal)).toEqual(["Content", "MyGame.uproject"]);
  });

  test("an explicit Unity profile holds even when the markers are absent", async () => {
    // Unity ignores Library and Temp, not Unreal's Intermediate and Saved, so
    // an explicit profile on another engine's tree does not silently hide it.
    expect(await topNames(unreal, { profile: "unity" })).toEqual([
      "Content",
      "Intermediate",
      "MyGame.uproject",
      "Saved",
    ]);
  });

  test("includeVendored shows the profile's own ignored folders too", async () => {
    expect(await topNames(unity, { includeVendored: true })).toEqual([
      "Assets",
      "Library",
      "ProjectSettings",
      "Temp",
    ]);
  });

  test("the options' own ignore lists filter folders and files by name", async () => {
    const tree = await buildTreeFromPath(
      custom,
      0,
      opts({
        profile: "custom:mine",
        ignoreFolders: ["noise"],
        ignoreFiles: ["*.bak"],
        skipEmptyFolders: false,
      }),
    );
    expect(tree.children!.map((c) => c.name).sort()).toEqual(["Library", "keep"]);
    const keep = tree.children!.find((c) => c.name === "keep")!;
    expect(keep.children!.map((c) => c.name)).toEqual(["a.txt"]);
  });

  test("a folder pattern never drops a file and a file pattern never a folder", async () => {
    const byFile = await buildTreeFromPath(
      custom,
      0,
      opts({ profile: "custom:mine", ignoreFiles: ["Library", "keep"], skipEmptyFolders: false }),
    );
    expect(byFile.children!.map((c) => c.name).sort()).toEqual(["Library", "keep", "noise"]);

    const byFolder = await buildTreeFromPath(
      custom,
      0,
      opts({ profile: "custom:mine", ignoreFolders: ["*.bak"], skipEmptyFolders: false }),
    );
    const keep = byFolder.children!.find((c) => c.name === "keep")!;
    expect(keep.children!.map((c) => c.name).sort()).toEqual(["a.txt", "b.bak", "c.bak"]);
  });
});

describe("studio profile on the entry walk (T-419)", () => {
  type FakeNode = { name: string; kind: "dir" | "file"; size?: number; children?: FakeNode[] };
  const toEntry = (node: FakeNode): FileSystemDirectoryEntry | FileSystemFileEntry => {
    if (node.kind === "file") {
      return {
        name: node.name,
        isFile: true,
        isDirectory: false,
        file: (cb: (f: { size: number }) => void) => cb({ size: node.size ?? 0 }),
      } as unknown as FileSystemFileEntry;
    }
    const children = (node.children ?? []).map(toEntry);
    let served = false;
    return {
      name: node.name,
      isFile: false,
      isDirectory: true,
      createReader: () => ({
        readEntries: (cb: (e: FileSystemEntry[]) => void) => {
          const batch = served ? [] : children;
          served = true;
          queueMicrotask(() => cb(batch));
        },
      }),
    } as unknown as FileSystemDirectoryEntry;
  };

  const unityFixture: FakeNode = {
    name: "game",
    kind: "dir",
    children: [
      { name: "Assets", kind: "dir", children: [{ name: "Scene.unity", kind: "file", size: 1 }] },
      { name: "ProjectSettings", kind: "dir", children: [] },
      { name: "Library", kind: "dir", children: [{ name: "cache.db", kind: "file", size: 1 }] },
      { name: "Temp", kind: "dir", children: [{ name: "log.txt", kind: "file", size: 1 }] },
    ],
  };

  test("auto detection skips the Unity folders on a dropped folder", async () => {
    const tree = await buildTreeFromEntry(
      toEntry(unityFixture) as FileSystemDirectoryEntry,
      0,
      opts({ skipEmptyFolders: false }),
    );
    expect(tree.children!.map((c) => c.name).sort()).toEqual(["Assets", "ProjectSettings"]);
  });

  test("a custom id keeps only the ignore lists the options carry", async () => {
    const tree = await buildTreeFromEntry(
      toEntry(unityFixture) as FileSystemDirectoryEntry,
      0,
      opts({ profile: "custom:mine", ignoreFolders: ["Temp"], skipEmptyFolders: false }),
    );
    expect(tree.children!.map((c) => c.name).sort()).toEqual([
      "Assets",
      "Library",
      "ProjectSettings",
    ]);
  });
});
