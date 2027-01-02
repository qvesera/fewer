---
title: Import & Export
description: Import directories from disk, GitHub, or files (Fewer graph documents, JSON, ASCII tree, CSV, DOT, shell script). Export your graph as SVG, PNG, Fewer graph (.fwr), JSON, CSV, DOT, shell scripts, or ASCII trees, or export the edits you made as a script that replays them on your disk.
---

Fewer lets you import file trees in multiple formats, whether it is directly from your disk, a github url, or from a previously exported file.

Every source goes through one **import dialog**, two screens by default:

1. **Origin**: pick where the tree comes from: folder, file, archive, URL, or a linked cloud account. Start with a folder on this device; the other sources are for a tree that comes from somewhere else.
2. **Import**: a summary of what will be imported, then **Import** (labelled
   **Choose folder** for folders, because pressing it opens your device's folder picker). **Options** opens the settings (depth, hidden files, filters, import profile) whenever you want them, and **Back** returns to the origin.

The settings screen uses one **Depth** card for two different questions: **Scan
depth** is how many folder levels are read from disk (folders only), and **Show
depth** is how many levels are drawn on the canvas, with the rest going to Hidden
Cards.

Press **Enter** to move through the steps. The same dialog is reachable from
**Import from disk**, **Import from file**, **Import from URL**, and the cloud
sources in the sidebar.

While an import runs, the confirm screen shows a **progress bar** and the current
phase: a real percentage where the total is known (reading the picked folder,
building the graph) and an animated bar for network-bound steps (fetching a URL,
listing a cloud folder, reading an archive). You can close the dialog while an
import is running, the run stops reporting back, so it will not pop a toast or
close a dialog you reopened in the meantime.

An import **replaces the graph**, so it also replaces everything that described
the old one: hidden cards, collapsed folders and dragged card positions are
dropped (a new import mints fresh cards, so the old references were meaningless),
and the Hidden Cards badge starts counting the new graph. View *preferences* (direction, connection style, theme, minimap, Hide Files) are kept, and reloading the
same graph from the session cache restores its view state untouched.

## Import from Disk

1. Click **Import from disk** (or press **Alt+I**)
2. Select a folder in the file picker
3. Configure options:
   - Max scan depth
   - Max display depth
   - Include hidden files
   - Include file cards
   - Extension filter
4. Click **Import**

The graph builds instantly with auto-layout. Large imports show a progress bar
with the current phase and, once the file count is known, a percentage.
Dismissing the folder picker simply cancels the import and returns you to the
summary. Nothing is loaded.

### Drag & Drop (empty canvas)

**Disabled in the web build.** Dropping a folder from your OS onto the canvas to
import it directly (and dropping onto a populated canvas to expand it from disk)
uses File System Access handles and OS drop events, which are switched off by the
`LOCAL_FS_FEATURES` flags in `src/lib/fewer/features.ts`. Use **Import from
disk** instead, and the options are identical.

### Browser Support

- **Chrome/Edge:** File System Access directory picker (used when the browser
  exposes `showDirectoryPicker`). It lists directories, so empty folders are
  seen and the Skip Empty Folders option works.
- **Firefox/Safari:** `webkitdirectory` fallback: read-only import. That picker
  only reports files, so empty folders on disk cannot be imported (folders are
  still kept or pruned by Skip Empty Folders according to the files inside).
- **Brave:** May require flag `brave://flags/#enable-experimental-web-platform-features`

## Import Options

**Explicit content is not scanned: a pasted file imports exactly as given.** The options act at three layers (what Fewer looks at during a scan, how the tree is then filtered, and what the canvas shows afterwards), and the panel lists only the options that can act on the import you're making, so what you see is what applies.

### What applies to what

| Option | Applies to | Default | Description |
| --- | --- | --- | --- |
| Max Scan Depth | folder, archive, URL, cloud | 6 | How deep to scan the listing (see below) |
| Max Display Depth | all | 6 | How deep to display after import. Deeper cards go to the Hidden Cards panel |
| Include Hidden Files | folder, archive, URL, cloud | Off | Include dotfiles (`.gitignore`, `.env`, etc.) |
| Include dependency &amp; build folders | all | Off | Scan `node_modules`, `dist`, `build`, `.git`, etc. |
| Skip Empty Folders | folder, archive, URL, cloud | On | Hide folders with no files inside. Empty folders on disk need a picker that lists directories (Chrome/Edge); the legacy fallback keeps or drops folders emptied by the file filters |
| Show Files on Canvas | all | On | Show file cards. Off = directories only |
| Look Inside Archives | folder only | Off | Show what's inside archives found in the folder |
| Archive Read Limit | folder only | 64 MB | How large an archive that must be read whole may be for Look Inside Archives to expand it (8 to 512 MB); `.zip` and `.tar` are never capped |
| File Extensions | folder, archive, URL, cloud | None | Comma-separated whitelist (e.g. `ts, tsx, js`) |
| Case-Sensitive Match | folder, archive, URL, cloud | Off | Match extensions case-sensitively |
| Symlinks | folder only | Show as links | How the walk treats symbolic links (see below) |
| Import Profile | folder only | Auto | Application presets that skip that tool's noise folders and files (Obsidian, Unity, Unreal Engine, Godot, Blender, Maya, Houdini, Nuke; see below) |
| Ignore Folders | folder only | None | Extra folder names to skip (comma-separated, `*` and `?` wildcards). Skipped unless Include dependency &amp; build folders is on |
| Ignore Files | folder only | None | Extra file names to skip, same wildcards and the same rule |

### Max Scan Depth

How deep to scan the directory tree. `0` = no limit.

### Max Display Depth

How deep to display after import. Deeper cards go to the Hidden Cards panel.

### What "applies to" means

- **A pasted file (or a re-imported graph export) is not scanned.** Depth, hidden-file, extension, and empty-folder settings cannot act on a file: there is no scan step, so a `.github/` folder in an export is kept, and a tree nested ten levels deep arrives in full. The only options that touch a pasted file are the dependency-folder filter and the two display settings.
- **An uploaded archive is a real filesystem listing**, so it does keep the scan filters: a `.zip` genuinely contains `node_modules` and dotfiles. Only the walk-only switches (Symlinks, Look Inside Archives and its Archive Read Limit) are dropped for it, since nothing in the archive reader consults them.
- **Symlinks and Look Inside Archives follow the disk walk**, so they (and the Archive Read Limit that bounds the expansion) appear for folder imports only. The archive, URL, and cloud readers are listings, not walks.

### Symlinks

Symbolic links are detected on **local-path imports** (when the dropped folder
reaches the dev server as a disk path). Three modes:

- **Show as links** (default): each link imports as a card carrying its target
  (`latest ↷ v012`), with a link icon, a target badge on the card, a dashed
  connection and an arrowhead pointing at it. Links are never dropped as "empty
  folders"; broken links (missing target) stay visible with a warning ring.
- **Follow**: additionally imports the *content* of links whose target lies
  **outside** the imported root (e.g. a link to `/mnt/raid/...`). Internal
  links always render as links: their content already lives at its real
  location in the graph, and cycles (self-referencing link loops) terminate
  safely.
- **Skip**: drops links entirely (the pre-v0.8 behavior).

On the canvas, right-click a link card → **Info** for **Copy Target Path**,
**Go to Target** (jumps to the target card when it's inside the graph) and
**Open Target in File Explorer**. Search matches link targets too, and the
Stats panel counts symlinks.

Exports carry the link signal: SVG/PNG draw the icon, badge, contrast connection and
arrowhead; JSON round-trips the metadata; the tree export writes shell-style
`name -> target` lines (and the ASCII tree parser understands them back);
CSV gains a `symlink_target` column and DOT marks link cards and connections.

> **Browser limitation:** the File System Access picker (Chrome/Edge directory
> picks and drag-and-drop inside the browser) cannot see symlinks: the API
> resolves them transparently, so linked folders are walked like normal
> folders there. The option applies to local-path imports.

### Import profiles

An import profile says which application owns a folder: it presets a few base
settings and lists the folder and file names that the application regenerates,
so they are skipped. Profiles are named after the **software**, never after an
industry or a job: generic build and dependency caches (`node_modules`, `dist`,
`.next`, `.nuxt`, `.venv`, `__pycache__`, ...) are skipped for every folder
instead. Profiles apply to **folder imports only** (no other origin has a folder
walk to recognise an application in), and the panel lists only what can act on
the import you are making.

- **Auto** (default) reads the folder root and picks a profile from the file or
  folder that identifies it: an `.obsidian` directory is **Obsidian**,
  `Assets` plus `ProjectSettings` is **Unity**, a `*.uproject` file is
  **Unreal Engine**, `project.godot` is **Godot**, a `*.blend` file is
  **Blender**, `workspace.mel` or a `*.ma` / `*.mb` scene is **Maya**, a
  `*.hip` / `*.hiplc` / `*.hipnc` file is **Houdini**, and a `*.nk` script is
  **Nuke**. When nothing matches, the folder imports as a plain folder.
- **A built-in profile** forces its skips on a folder Auto did not recognise.
  The profile's own base settings (Unreal Engine scans to depth 8) are written
  into the options panel, so you can see and change them before importing.

| Profile | Skips (on top of the shared dependency and build folders) |
| --- | --- |
| Plain folder | nothing |
| Obsidian vault | `.obsidian`, `.trash` (never imported, whatever Include Hidden Files says) |
| Unity | `Library`, `Temp`, `Obj`, `Logs`, `UserSettings`, `MemoryCaptures`, `Recordings`, `Build`, `Builds`, `.vs`, `.idea` |
| Unreal Engine | `Binaries`, `Intermediate`, `Saved`, `DerivedDataCache`, `.vs`, `.idea` |
| Godot | `.godot`, `.import`, `.mono` |
| Blender | `blendcache_*` folders; `*.blend1`, `*.blend2` save backups |
| Maya | `swatches`, `.mayaSwatches`, `autosave`, `ipimages`; `mayaRenderLog.txt` |
| Houdini | `backup` |
| Nuke | `.autosave`, `autosave`; `*.autosave` files |

Profile skips behave like the shared dependency folders: turn on **Include
dependency & build folders** and they are scanned too (the Obsidian vault's
`.obsidian` and `.trash` are the one exception: never imported). Delete the
folder yourself and nothing gets skipped.

**Ignore Folders** and **Ignore Files** (Advanced Options) add your own patterns
on top of the profile's list. Patterns are names, not paths: `Library`, `*.bak`,
`v*_WIP`. `*` matches any run of characters and `?` one character, both matched
case-insensitively, and everything else is literal. A folder pattern never drops
a file and a file pattern never drops a folder. Up to 100 patterns of 120
characters each; the same rule applies: they are honoured unless Include
dependency & build folders is on.

### Custom profiles

Beyond the built-in presets you can save the import form as your own profile.
The **Manage** button next to the profile picker opens the profile manager:

- **Save** captures the base settings plus the ignore lists in effect: the
  active built-in profile's own ignores (for example Unity's `Library`,
  `Temp`, ...) and the extra **Ignore Folders** / **Ignore Files** patterns, so
  the profile is self-contained and behaves the same when shared.
- Saved profiles appear under **Your profiles** in the picker. Picking one
  writes its settings and ignore lists into the form and marks the import with
  `custom:<id>`, which the walkers resolve to no built-in extras.
- **Update** re-snapshots a saved profile from the form, **Rename** changes its
  name, and **Delete** removes it. Deleting the profile the form is on switches
  the picker to Auto and keeps the form's current ignore lists.
- **Export** downloads one profile as `fewer-import-profile-<name>.json`:

```json
{
  "kind": "fewer-import-profile",
  "version": 1,
  "name": "My pipeline",
  "options": { "maxDepth": 8, "symlinks": "leaf" },
  "ignoreFolders": ["cache", "Library"],
  "ignoreFiles": ["*.bak"]
}
```

- **Import file** reads such a document back. An identical profile is skipped,
  so importing the same file twice is a no-op; a damaged or foreign file is
  refused with a reason and nothing is applied.

Caps: 20 saved profiles, 100 patterns of 120 characters per ignore list, and a
32 KB budget across all saved profiles (the same settings sync limit the rest
of the account uses). Profiles are account-scoped, so they follow you across
devices.

### Frame sequences

A render or cache folder holds hundreds of files that are the same picture at
different frame numbers. On import, sibling files that form a sequence collapse
into one **sequence card** instead of one card per frame:

- `shot.0001.exr` ... `shot.0048.exr` becomes `shot.0001-0048` (`.exr`, `48 frames`);
  UDIM tiles (`tex.1001.exr` ... `tex.1006.exr`) collapse the same way and read
  `6 tiles`.
- A trailing number after a `.`, `_` or `-` separator is the frame token, and a
  stem that is only digits (`0001.exr`) counts too. A `v001` token is a version,
  not a frame; `S01E01` and `image2` are not frame tokens; `mark-512.png` next to
  `mark-1024.png` stays two cards. A run must be dense and share one digit width
  (an unpadded `1`..`12` run collapses once it is long enough and contiguous).
- The card carries the summed size and a frame badge; hover it for the range. A
  sequence with holes keeps its card and says how many frames are missing
  (`48 frames, 2 missing`). The same badge is drawn in SVG/PNG export and on
  folder child rows.
- Version gaps are flagged too: files sharing a name that differ only in `v###`
  (v001 next to v003, no v002) are counted after the import.
- The import summary reports what collapsed, for example `Frame sequences
  collapsed: 480 files shown as 3 sequence cards, 1 with gaps (shot.0001-0160, ...)`.
- Symlinks and expanded archives are never collapsed, and a sequence card is a
  summary card: its path is the range name, not one real file on disk.

### Obsidian vaults

An Obsidian vault is a plain folder of Markdown notes whose root holds an
`.obsidian` directory, so it imports through **Import from disk** like any other
folder. The **Import Profile** option picks it in **Auto** when the walk finds an
`.obsidian` directory at the root, and the **Obsidian vault** profile forces it
on for a folder the walk did not recognise. A plain folder imports as a plain
folder.

What the vault profile adds on top of the import:

- **`.obsidian/` and `.trash/` are never imported**, whatever Include Hidden
  Files says.
- **Frontmatter `tags:` become Fewer tags** on the note's card. Colours come
  from the tag palette, and a label that already exists is reused whatever its
  case. Both the list form (`tags: [a, b]`, or a block list) and a scalar
  (`tags: a, b`) are read, and a leading `#` is dropped.
- **Wikilinks become links**: `[[Note]]`, `[[Note|alias]]` and
  `[[Note#heading]]` draw a dashed connection from the linking note to the
  linked one. Targets match by path, file name or frontmatter `aliases:` (case
  insensitive). A target that matches nothing, or matches more than one note, is
  ignored, and repeated links between two notes draw one connection.
- **Embeds stay cards**: `![[file]]` is not a link.
- Wikilinks inside code blocks or inline code are not read.

Link connections are drawn at the canvas only: they are not tree edges, so
layout, hiding, reparenting and Export Changes ignore them, and they are not
written to saved graphs or to the SVG/PNG/JSON exports.

Notes are read within a cap (1 MB per note, 2000 notes, 16 MB in total).
Anything past a cap still imports as a plain card, and the import summary says
how many were skipped. `.canvas` files import as ordinary file cards.

### Look Inside Archives

Turn on **Advanced Options → Look Inside Archives** and a folder import also
expands the archives it finds, so `imports/` shows what's inside a
`release.zip` instead of a single file card.

- **Off by default**, because it multiplies card count. The setting is
  remembered with your other import preferences, and is clamped off whenever
  advanced options are hidden.
- **All the same formats** as the Archive origin: `.zip`, `.tar`, `.tar.gz`,
  and the 7z/RAR/xz/bzip2/Zstandard family.
- **Nothing is extracted**: the archive's listing is read in place, exactly
  like the Archive origin, and the archive card is marked so it is not mistaken
  for a real folder. Disk actions (Open in File Explorer, Refresh from Disk)
  are correctly unavailable on it.
- **One level deep.** An archive found *inside* an archive stays a file card.
- **Depth limits still apply**, so the Max Scan Depth slider governs how far
  inside an archive the graph goes.
- **Ceilings**, so a folder of archives cannot swamp the canvas: at most 200
  archives per import, and 20,000 entries inside any one of them. Formats that
  must be read end-to-end rather than seeked (gzip, and the wasm-engine
  formats) are skipped above the **Archive Read Limit**: 64 MB by default,
  adjustable from 8 to 512 MB under the archive switch in Advanced Options, and
  saved with your other import preferences. `.zip` and `.tar` seek, so the limit
  never applies to them. A skipped archive stays one file card, and the reason
  is reported in a single toast.

## Import from URL

Import a directory from a URL. Fewer supports two kinds of URLs:

### GitHub repositories

1. Click the GitHub icon or use Import dialog
2. Paste a repo URL (e.g., `https://github.com/owner/repo`)
3. Click **Import**

Supports branch and subdirectory URLs:

- `https://github.com/owner/repo`
- `https://github.com/owner/repo/tree/branch/path`

Fetches the repo tree via the `/api/github-tree` route.

### Public file index URLs

Fewer can also visualize any public directory listing that uses Apache or nginx auto-index format (the kind you see when a web server exposes a folder without an index page). Paste the URL and click **Import**:

- `https://example.com/data/`
- `https://www.sidc.be/EUI/data/`

The server crawls the index (breadth-first, up to 200 pages and 6 levels deep), parses folder/file entries and sizes (K, M, G, T and P suffixes, as Apache publishes them), and builds the graph. Large listings are truncated with a notice. Results are cached for 24 hours, so repeat imports of the same URL load instantly.

### Internet Archive URLs

[Internet Archive](https://archive.org) items are imported via the archive.org metadata API: a single request returns the item's complete file tree, so there is no page/depth limit and no truncation:

- `https://archive.org/details/msdos_Prince_of_Persia_1990`
- `https://archive.org/download/<identifier>/...`

Auto-generated files (thumbnails, item tiles, `_meta.xml`) are filtered out. Every file and folder carries its archive.org URL, so the right-click **Download** / **Open in archive.org** actions work as usual. Results are cached for 24 hours like other URL imports.

## Import from File

Supported formats:

- **Fewer graph document** (`.fwr`): a saved or exported project, restored whole with its card ids, positions, tags and groups
- **JSON**: a Fewer JSON export (structural: the graph is rebuilt from it)
- **ASCII tree**: `tree` command output
- **Shell/batch script**: `mkdir -p` output
- **CSV**: previous Fewer export, or your own spreadsheet
- **DOT**: Graphviz output (Fewer's export, or any other tool's)
- **Archive**: `.zip`, `.tar`, `.tar.gz`/`.tgz`, `.gz`, plus `.7z`, `.rar`, `.xz`, `.bz2`, `.zst` via a lazily-loaded engine

Click **Import from File** and select your file. You can also paste content directly into the dialog: **the format is detected from what you give it**, not chosen. A Fewer export, a `tree` output, a `mkdir` script, a CSV table, or a Graphviz DOT graph are each recognised, and the panel reports what it found (`Auto: JSON`, `Auto: CSV`, …). The chip names the **mode** first, so Auto stays Auto until you pick a format yourself. Uploads are detected by content too, so a `.txt` full of JSON imports as JSON.

If detection gets it wrong, press **Change** to reveal the format tiles. **Auto** hands control back to detection and stays highlighted while auto is in force (never the detected format's); pick the parser yourself and that choice is kept for the file, even as you keep editing it.

**Archives are just a file here**: there is no separate "Archive" origin. Pick an archive and the panel switches to archive mode: the chosen file and its size replace the detection chip and the paste box, and step 3 reads the archive's listing. Everything else (options, depth limits, stats) is identical to every other origin.

### CSV column mapping

Fewer's own CSV export imports with no extra steps: its header says which column is which. Any other CSV opens a **Columns** panel: the header names are matched automatically (Name, Path, Type, Extension, Symlink target, Parent), and every mapping can be re-pointed before you import. A preview shows the first rows as they will be read.

- Hierarchy comes from the **Parent** column when present, otherwise from the **Path** column; each folder prefix on the way becomes a card. A single column of slash-separated paths imports the same way.
- The **Name** column is required; the rest are optional refinements.

### DOT notes

- A node is a folder when other nodes point at it, a file otherwise: DOT has no folder concept of its own.
- Fewer's own DOT export round-trips fully: file extensions, and symlink targets (marked with a dashed connection).

### Archives

Visualize a compressed folder without extracting it. Pick an archive in the File picker and the panel switches to archive mode: the same options panel and graph builder as every other origin apply.

| Format                | How it is read                                              |
| --------------------- | ----------------------------------------------------------- |
| `.zip`                | The central directory, which stores the full listing uncompressed: the archive body is never read |
| `.tar`                | 512-byte headers, skipping each entry's payload by its declared size |
| `.tar.gz` / `.tgz`    | The same tar walk, inflated with the browser's native gzip support |
| `.gz` (single file)   | One member, named after the file minus `.gz`                 |

Notes:

- **Nothing is unpacked.** The listing is read in place and the graph is built from it, so a multi-gigabyte archive costs only the size of its directory table. Your files never leave the browser.
- **Sizes are real**, read from the archive metadata, and feed the same sorting and stats panels as a disk import.
- **Import options apply as usual**: depth limits, hidden files, dependency/build folders, and the extension filter all work on the archive's contents.
- **The entry cap is 20,000.** Larger archives import their first 20,000 entries and show a truncation notice.
- **7z, RAR, xz, bzip2, and Zstandard** are read through a lazily-fetched WebAssembly engine, since browsers ship no native decompressor for them: the engine is downloaded the first time you open one of those, and reads the whole archive into memory.

## Export Formats

| Format         | Extension  | Use Case                                        |
| -------------- | ---------- | ----------------------------------------------- |
| SVG            | `.svg`     | Vector, documentation, presentations            |
| PNG            | `.png`     | Raster, slides, social media                    |
| Fewer graph    | `.fwr`     | Save/share a project (restores the whole graph) |
| JSON           | `.json`    | Structural data, re-import, other tools         |
| CSV            | `.csv`     | Tabular, spreadsheets, re-import                |
| DOT            | `.dot`     | Graphviz rendering, re-import                   |
| Export Folders | `.sh` / `.bat` | Reproduce directory structure              |
| Export Changes | `.sh` / `.bat` | Replay your edits onto the imported folder      |
| Tree           | `.txt`     | ASCII tree for docs/README                      |

### Export Changes: replay your edits on disk

**Export Folders** writes the *shape* of your graph as `mkdir` commands.
**Export Changes** writes the *edits* you made: the folders and files you
renamed, moved, re-parented and duplicated, plus the ones you added, as a
script that applies them to the folder you imported.

It answers the question the browser cannot: "I arranged these files in the
graph: now make my machine look like that." You run the script; your device
does the work; nothing is written from the browser.

**How it works.** Fewer remembers the tree exactly as it was imported, and
diffs it against your graph when you export. The result is the *net* change:
an edit you undid produces nothing, and a folder you renamed carries its
children with it. The script:

1. **Refuses the wrong folder.** It checks that the folder it runs in is the
   one that was imported, and that the files it moves are really there. If
   either fails, it stops before touching anything (`--force` overrides).
2. **Asks what to do.** Run it in a terminal and it offers
   `[y]es / [d]ry-run / [n]o`, and (when the script contains deletions) a
   second question, because deletions cannot be undone. Without a terminal
   (a scheduled run, a pipe) it applies the safe changes and skips the
   deletions.
3. **Moves everything aside first.** Each renamed or moved entry is staged in
   a temporary folder inside the tree and then placed in its new home. That is
   why swapping two folders, or moving a folder into another one, works
   without a special case.
4. **Cleans up after itself.** The staging folder is removed when the script
   finishes; if it fails halfway, it tells you where the moved files are.

```bash
# run it in the folder you imported
bash fewer-changes-20261113-1015.sh
# or from anywhere, pointing at the folder
bash ~/Downloads/fewer-changes-20261113-1015.sh ~/work/my-project
```

Flags for scripted use: `--dry-run` (print the commands, change nothing),
`--yes` (don't ask), `--allow-delete` (permit the deletions), `--force` (skip
the checks).

**What it can and cannot do.** It replays *names and places*: folders created,
files renamed, entries moved and re-parented, duplicates copied from their
original. It does not invent file **contents**: a file you created in the
graph is created empty, and a file you edited outside the app is left alone.
Entries the import never saw (excluded by the import options) are not touched.

**Deletions are off by default.** Turn **Include deletions** on in the export
panel to list them in the script; the script still asks before removing
anything.

**Archives.** When the graph *is* an archive (you imported `backup.zip`), the
script replays your edits **inside** that archive instead of onto a folder, 
renames, moves, new entries and deletions all land in the zip.

It needs an **archive engine**, and it finds one:

- **7-Zip**, when it is installed (`apt install p7zip-full`, `brew install
  p7zip`). If it is missing, the script **offers to install it**: it shows the
  exact command, asks first, and prints the command again if the install does
  not work, so you can install it yourself and run the script again.
- **Python 3**, when 7-Zip is not there. The script carries a small Python
  program with it and rebuilds the archive with the standard library. The
  rebuild is atomic (the new archive is moved into place only when it is
  complete) and every entry it does not touch keeps its original compression
  and timestamps.

If neither is available, the script says so and leaves the archive alone.

RAR archives, multi-volume archives and self-extracting archives are left
untouched: 7-Zip can read them but not rewrite them.

A zip that was *expanded inside* a folder import is a different thing, and it
works: the zip is a **real file** in that folder, so the edits you made inside
it are applied to the zip itself, with 7-Zip (or Python), in place:

```
· editing Logos.zip
· inside Logos.zip: rename Logos/Logo.eps
```

The script needs an archive engine for that, and finds one:

- **7-Zip**, when it is installed (`apt install p7zip-full`, `brew install
  p7zip`). If it is missing, the script **offers to install it**: it shows the
  exact command, asks first, and prints the command again if the install does
  not work, so you can install it yourself and run the script again.
- **Python 3**, when 7-Zip is not there. A small Python program travels
  *inside* the script and rebuilds the archive with the standard library. The
  rebuild is atomic (the new archive is moved into place only when it is
  complete) and every entry it does not touch keeps its original compression
  and timestamps.

If neither is available, the script says so and leaves the archive alone.

**Moving entries across the boundary.** A folder compressed in the graph
(`Compress to .zip`) and an archive extracted back into a folder
(`Extract Archive`) are replayed as one operation: the script packs the
folder's contents into the archive, or unpacks the archive into the folder,
and removes the side that is gone. Entries you drag **into** an archive are
copied in, then removed from disk; entries dragged **out** are written to
disk, then removed from the archive. Extracting keeps the archive unless you
pass `--keep-archive`. A `.tar.gz`/`.tar.xz` is unpacked in two passes.

A move **between two archives** works too: the entry is written to a temporary
file, added to the destination archive, and removed from the source. Every
archive's edits and exports run first, then all imports, so swapping entries
between two archives in one run is safe.

The `.bat` version is a plain cmd script: double-click it in File Explorer (it pauses at the end so the result stays visible) or run it from a terminal the same way.

**Windows** runs the `.sh` script through WSL or Git Bash, the script is bash.

### FWR: the document, JSON: the structure

The two formats carry different promises:

- **FWR (`.fwr`)** is a *graph document*: the same snapshot Fewer's own save
  writes, holding every card with its id and position plus the graph's **tags**
  and **canvas groups**. Importing one restores the graph exactly as it was,
  and because a document lands whole, the import options (depth, filters,
  extensions) do not apply to it; the import dialog says so instead of offering
  them.
- **JSON (`.json`)** is the *reduced structural export*: cards, connections and
  positions, nothing that maps by card id. Re-importing it rebuilds the graph
  from its structure, so **tags and groups are not in it**. Use FWR when you
  want the graph back and JSON when you want the data.

Fewer graph documents written before this format carried tags and groups (a
reduced payload inside the same envelope) are **no longer read**: importing one
fails with a clear error rather than loading blank cards. Export the graph again
as `.fwr` to get the current format. A library folder of old `.json` copies is
likewise not scanned: the desktop library reads `.fwr` files only.

### Export Selected

Toggle **Export Selected** to export only the selected subtree. **Export
Changes** is the exception: it always replays the whole graph, because the
changes are measured against the folder as it was imported.

### Image Exports Mirror the Active View

SVG and PNG render exactly what the active graph view shows, not the raw graph state:

- cards the view hides stay out of the image (hidden children still appear as faded rows inside their folder card)
- per-view card positions and the view's own derived layout (Layout Direction override, Crown Shyness intensity, sibling sort) are used as-is
- collapsed folders export as their one-line pill
- tag rings and tag dots use the same colors as the canvas
- the current selection carries over: each selected card gets the themed selection ring outside its border, and every connection on a selected card's ancestor path is highlighted in the same folder/file colors and 3px width the canvas uses
- the view's connection style, stroke pattern, and connection width win over the global ones, and connections anchor to the view's layout direction exactly as the canvas handles do
- the app's typeface travels with the file: the export embeds the matching `@font-face` (as a data URI, so it works offline), which means the PNG is set in the same font you see on the canvas rather than a system fallback, and the downloaded `.svg` opens with it anywhere. The embedding fails soft: with no font to be found the export still happens, in a fallback face.

Click the graph view you want before exporting. Data formats (JSON, CSV, DOT, script, tree) always export the full graph and ignore view settings. The active-view marker shown in a split layout is a UI affordance and is never drawn into an export.

### PNG Options

- **Resolution**: canvas pixels per output pixel, 1×–2× (type an exact value or drag the slider). Exports that would not fit this browser's canvas limit are downscaled and the export note says so
- Transparent background toggle
- Theme-aware background color

## Keyboard Shortcuts

| Key        | Action             |
| ---------- | ------------------ |
| **Alt+I**  | Open import dialog |
| **Ctrl+E** | Open export panel  |
