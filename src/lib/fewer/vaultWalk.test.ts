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
