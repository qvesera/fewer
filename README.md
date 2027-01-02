# fewer

### Open a folder and see everything inside it, all at once.

[![Website Status](https://api.netlify.com/api/v1/badges/c64e4649-a3d3-4eb4-a02a-f712a785ab70/deploy-status)](https://app.netlify.com/projects/fewer-directory/deploys)
![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=next.js)
![React](https://img.shields.io/badge/React-19-blue?logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-5-blue?logo=typescript)
![React Flow](https://img.shields.io/badge/React_Flow-12-blueviolet)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-38bdf8?logo=tailwindcss)
![License](https://img.shields.io/badge/License-AGPLv3-blue)

[Features](#features) • [Install](#install) • [Quick Start](#quick-start) • [How It Works](#how-it-works) • [Docs](/docs) • [Blog](/blog) • [FAQ](#faq)

> [!IMPORTANT]
> **Privacy & Trust**: fewer runs entirely in your browser. No telemetry, no data exfiltration, no config files modified outside the project, and your directory is never uploaded. Network calls happen only for features you opt into: a GitHub/URL/Internet Archive import, a linked cloud account, an optional account (saved graphs, share links, gallery), watch digests, or the on-demand archive engine for `.7z`/`.rar`/`.xz`/`.bz2`/`.zst`. Everything else stays local. To disable instantly: close the tab. To uninstall: delete the repo.

*Generated with the assistance of AI coding tools. Some code, particularly auto-generated boilerplate, configuration, and test scaffolding, may have been produced with the help of artificial intelligence. All code has been reviewed, tested, and verified to function correctly, but users should exercise typical open-source caution.*

## The Problem

You need to understand a directory structure: a new codebase, a project to document, a mess to reorganize. Standard tools don't help: `tree` is static, file managers show one folder at a time, `ls -R` is a wall of text. You scroll, search, switch contexts, and still miss the shape of it.

If you've used a file tree in VS Code or `tree` in the terminal, you know the fix. What's new is turning that tree into an interactive graph: drag, search, edit, rename, group, export in 8 formats, all in the browser, with nothing to install beyond a dev server.

## See It Work

```bash
git clone https://github.com/qvesera/fewer.git
cd fewer
bun install
bun run dev
```

Open `http://localhost:3000`, click **Load sample project**, and explore the graph:

![fewer demo](public/demo.png)

Use arrow keys to navigate the tree. Right-click any card for actions. Press **Ctrl+I** for all shortcuts.

The public home page at [fewer.directory](https://fewer.directory) opens on the promise and nothing else: a full-screen hero carrying five rotating ways of saying what the product does (see a folder, find a file, understand it, fix a mess, watch a folder for changes), whose 15-second clock starts as soon as the page does, with a bar inside the active dot that fills over those same 15 seconds and pauses with the clock, arrows to step, dots to jump and a button to park it all, plus a Lenis-eased scroll underneath (native scroll for touch and for anyone asking for reduced motion), and the first scroll is the page's opening move: it takes you all the way to the demo instead of nudging a few lines. The demo is the screen below, and the demo graph is the feature index itself - a folder card for each of the three rail groups (See your files, Shape it, Keep & share) and a file card for each of the ten features, so hovering a card tells exactly that feature (the card's id IS the feature's id). Open a folder, an archive, a URL or a repo, search by name even inside a zip, plan a structure and export it as a shell script, group cards and give them a note, batch-rename them, watch a public index, theme and share it. Hover a card or use the feature rail to see each one, step through all ten with the arrows in the feature card, or let the feature tour walk them for you (it parks itself under reduced motion, and the card's pause button is real); whichever feature is on screen is the card with the app's own active outline around it, with an ambient glow behind it, while everything else dims while you read. The Themes proof links on to the [community gallery's themes tab](https://fewer.directory/gallery?tab=themes), where Apply tries a theme on the whole page. The `tree` vs `fewer` toggle and the accent swatches live in the chassis's title bar, and the Crown Shyness dial in the Organize card is the app's own slider: dragging it re-flows the demo tree on the canvas behind it.

**Testing Pro features locally (dev builds only):** append `?tier=pro` to the URL to unlock
the Pro surface (split views, docking, tags) without a Pro account. `?tier=free` and
`?tier=guest` work too. This is a UI-only override; the server still enforces the real plan,
and production builds ignore the parameter.

## Install

```bash
git clone https://github.com/qvesera/fewer.git
cd fewer
bun install
bun run dev
```

### Prerequisites

- Bun 1.3+ (or Node.js 18+)
- Any modern browser: folder import uses the File System Access directory picker on Chromium (it can see empty folders) and the `webkitdirectory` fallback elsewhere. The other local filesystem features (writing back to disk, OS openers) are switched off in the web build, see [Browser Support](#browser-support)

### Alternative installs

<details>
<summary><b>Desktop app</b></summary>

The standalone desktop build is distributed separately: its source lives in a
private repository (`qvesera/fewer-desktop`) and is no longer built from this
repo. This repo is the web app: `bun run build` produces the Next.js standalone
server.

</details>

<details>
<summary><b>Docker</b></summary>

```bash
docker build -t fewer .
docker run -p 3000:3000 fewer
```

</details>

## Quick Start

| Step  | Action                                                                      |
| ----- | --------------------------------------------------------------------------- |
| **1** | Click **Load sample** on the empty canvas                               |
| **2** | Use **arrow keys** (↑↓←→) to navigate the tree                              |
| **3** | **Right-click** any card for context menu                                   |
| **4** | Press **Ctrl+I** to see all keyboard shortcuts                              |
| **5** | Click **Export** to save the graph (SVG, PNG, JSON, FWR, CSV, DOT, script, tree) |

### Import a real directory

1. Click **Import from disk** (or **Alt+I**)
2. Select a folder: configurable depth, hidden files, extension filters
3. The graph builds instantly with auto-layout

Importing an **Obsidian vault**? Pick the folder as usual: the Import Profile
option (Auto by default) recognises the `.obsidian` directory, skips `.obsidian`
and `.trash`, turns frontmatter `tags:` into Fewer tags and draws the
`[[wikilinks]]` between notes as dashed links. The same option carries profiles
for other applications (Unity, Unreal Engine, Godot, Blender, Maya, Houdini,
Nuke), each skipping the folders and backup files that application regenerates,
and Auto recognises them from their project markers at the folder root
(`Assets` + `ProjectSettings`, `*.uproject`, `project.godot`, `*.blend`,
`workspace.mel`, `*.hip`, `*.nk`). You can also save the import form as your
own profile and export or import it as a JSON file (**Manage** next to the
picker). See
[docs/import-export](content/docs/import-export.md).

> **Note:** In the **web build**, drag-and-drop import from your OS, "Open in
> File Explorer", and "Open File" are switched off (build-time
> `LOCAL_FS_FEATURES` flags in `src/lib/fewer/features.ts`): use
> **Import → From disk** instead. The **desktop app** has them all: drag a
> folder onto the canvas to open it as the graph (it asks before replacing the
> current one), or drop a file to open it in its default app.

### Edit the graph

- **Rename** a card: **F2** or right-click
- **Add** a card: **Alt+N**
- **Add a child** by dragging from a folder's output handle, **add a parent folder** by dragging from any card's input handle (both open a dialog on release; a new parent may share the name of the card it wraps)
- **Delete**: **Delete** key (cascading children)
- **Copy/Paste**: **Ctrl+C / Ctrl+V** (duplicates with "copy" suffix)
- **Undo/Redo**: **Ctrl+Z / Ctrl+Shift+Z** (50-step history per panel view; card moves and tag assignments/deletes included)
- **Card menus**: every card menu opens with a header naming what you right-clicked (name + path, or the selection's count and breakdown), and one **Details** submenu (identical on folders and files) shows the card's type, path, size or contents, source, tags and link target before the actions that reach it (Open in provider, File Explorer, Refresh from Disk, symlink jumps). Right-click a connection for **Go to Parent**, **Go to Child** and **Delete Connection**
- **Group** cards: select two or more, right-click → **Group N Items** (Structure cluster), and a gray frame appears with a title, a note (hover the title to read it) and a collapse toggle, on the web and in the desktop app alike. Collapsing shrinks the frame to a pill whose connections stay ordinary canvas edges (your connection style, dash and width apply, and the group's colour tints them), and you can drag the pill to move the collapsed group

## Features

<details>
<summary><b>Graph Visualization</b></summary>

- **React Flow v12** canvas with minimap + controls
- **Folder cards** (orange): children inline, scrollable, item counts, sizes: zoom below 0.3 and they collapse to one-line pills (level of detail), with the rows coming back when you zoom past the seam
- **File cards** (purple): filename, extension, category icon, size
- **4 layout directions**: Top→Bottom, Left→Right, Bottom→Top, Right→Left, and the view re-fits to the whole graph when you switch, or after Organize
- **3 connection styles**: Curved, Angled (adjustable radius), Straight
- **Custom Reingold-Tilford layout** with type-aware dimensions and crown-shyness spacing (subtree gaps scale with depth + size)
- **Disk usage**: folder sizes roll up from the files under them, ranked in the Graph Stats pane; one switch turns on the overlay that sizes folder cards by their bytes and labels their total
- **Sibling sort**: order children by Name, Size, Type, or Tag (asc/desc); applies recursively
- **Tags** *(Pro)*: assign named, colored tags to folders and files. Tagged cards show a permanent highlight ring with each tag's color split evenly around the border; filter the canvas by tag from the Ctrl+F filter row, manage tags in the sidebar, and assign via right-click → Tags
- **Auto-organize into folders**: one action groups the selected file cards (or every card when nothing is selected) into folders by tag or by file category, reusing a folder that already has that name; the whole run is one undo step. In the canvas context menu under **Organize into folders** and in the command palette
- **Automation rules** *(Pro)*: a Rules section in the sidebar (dockable, and in the command palette) holds account-wide if/then rule sets: cards matching the conditions (name, path, extension, type, size, depth, tag) get a tag added or removed, or move into a folder when you run the rules. Check previews exactly what a run would tag and move without changing the graph, rules and sets can be reordered (list order is run order), a run is one undo step, rules follow your account through settings sync, and a rule set exports to and imports from one JSON file (with a replace-on-import option). See [Automation Rules](/docs/rules)
- **Panel workspace** *(Pro)*: multi-view dock with split views and corner grips for side-by-side comparisons
- **Breadcrumb bar**: selected card's full path: one bar per pane, each following its own pane's selection

</details>

<details>
<summary><b>Keyboard Navigation</b></summary>

| Key                       | Action                                 |
| ------------------------- | -------------------------------------- |
| **↑↓←→**                  | Tree navigation (parent/child/sibling) |
| **Alt+N**                 | New card                               |
| **Ctrl+K**                | Command palette (search actions, edit settings) |
| **Ctrl+F**                | Filter the canvas (same field as Ctrl+K) |
| **Ctrl+E**                | Export panel                           |
| **Ctrl+Z / Ctrl+Shift+Z** | Undo / Redo                            |
| **Ctrl+A**                | Select all                             |
| **Ctrl+L**                | Cycle layout direction                 |
| **Ctrl+I**                | Shortcuts reference                    |
| **F2**                    | Rename                                 |
| **Delete/Backspace**      | Remove (cascading)                     |
| **Space**                 | Fit view                               |
| **+ / - / 0**             | Zoom in/out/reset                      |

</details>

<details>
<summary><b>Search</b></summary>

- **Fuzzy search** across filenames, paths, extensions
- **Glob and regex search**: `*.svg` or `/^test_.*\.ts$/i`: the panel says which reading it used (Text / Glob / Regex)
- **Filter toggle** hides the cards that do not match instead of only dimming them
- **Click result** → zoom to card
- **Hidden cards** appear with badge: clicking shows the card **and its whole hidden ancestor chain** up to root, then zooms
- **Highlight/dim** matched/unmatched cards
- **Recent searches** - committed terms persist for the browser session and appear when reopening search (clear from the panel)

</details>

<details>
<summary><b>Context Menus</b></summary>

| Target     | Actions                                                          |
| ---------- | ---------------------------------------------------------------- |
| **Folder** | Rename, Add Child, Copy Path, Refresh from Disk, Copy, Cut, Hide |
| **File**   | Rename, Copy Name, Copy, Cut, Delete                             |
| **Canvas** | Fit View, Select All, Organize, Zoom In/Out, Show All                      |
| **Multi-select** | Batch actions grouped like the card menu: Edit (Rename…, Copy, Cut, Duplicate, Copy Paths) · Structure (Move to Folder…, Organize into folders by tag / by type, Unparent, Group) · Visibility ▸ · Tags ▸ · Select ▸ · Delete N Items |

</details>

<details>
<summary><b>Import</b></summary>

- **Import from disk**: directory read with depth, hidden-file, and extension filters (File System Access API when the browser exposes it, `webkitdirectory` fallback elsewhere)
- **Symlink support**: on local-path imports, symbolic links import as link cards (link icon, `↷ target` badge, contrast connection with arrowhead) instead of vanishing: show-as-links by default, follow external targets, or skip; right-click → Details for Copy Target Path / Go to Target / Open Target in File Explorer; broken links stay visible with a warning
- **Import from File**: Fewer graph documents (`.fwr`: restored whole, with positions, tags and groups), JSON export (structural: the graph is rebuilt, and it carries no tags or groups), ASCII tree text (understands `name -> target` symlink lines), shell/batch `mkdir` scripts, CSV (Fewer export or your own spreadsheet: non-export CSVs get a column-mapping panel), Graphviz DOT (Fewer export or third-party), and archives: **the format is detected from the content**, not chosen: a chip reports the mode and what was found (`Auto: CSV`), and **Change** reveals the tiles to override it (Auto returns to detection, and stays highlighted while auto is in force: never the detected format's). Your override is kept for that file even as you keep editing it. Uploads are detected the same way, so a `.txt` full of JSON imports as JSON. For archives: `.zip`, `.tar`, `.tar.gz`/`.tgz`, `.gz`, and, via an on-demand WebAssembly libarchive, `.7z`, `.rar` (v4/v5), `.xz`, `.bz2`, `.zst`. Reads the archive's file listing and draws it, without unpacking anything to disk. The archive never leaves your browser. zip/tar ship with no decompressor at all (the listing lives uncompressed inside them, and `.tar.gz` uses the browser's own gzip); the 7z/RAR/xz/bz2/zstd engine is fetched the first time you open one of those, and reads the whole archive into memory. Archives with more than 20,000 entries are truncated with a notice. There is no separate "Archive" origin: picking an archive switches the File panel to archive mode. The folder-import **Look Inside Archives** option is unchanged, and its **Archive Read Limit** sets how large an archive that has to be read whole (gzip, 7z, RAR, xz, bz2, zstd) may be for it to be expanded: 64 MB by default, adjustable from 8 to 512 MB, saved with your import preferences.
- **Look Inside Archives** (advanced): folder imports can also expand the archives they find, showing each archive's contents as part of the tree: nothing is extracted, the listing is read in place. Off by default; one level deep; depth limits and per-import ceilings apply.
- **Import from URL**: GitHub repo tree (public repos), any public Apache/nginx file index, or Internet Archive item (`archive.org/details/<id>`)
- **webkitdirectory** fallback (Firefox/Safari): reports files only, so empty folders on disk cannot be imported there
- **Progress feedback**: a long folder or archive import reports its current phase and a percentage on a progress bar, with a **Cancel** button while it runs
- **Brave browser** detection with flag workaround instructions

</details>

<details>
<summary><b>Accounts & End-to-End Encryption</b></summary>

- **Accounts (optional)**: saved graphs, version history, share links and synced settings follow you across devices
- **End-to-end encryption (opt-in)**: saved graphs are encrypted in the browser (PBKDF2-SHA256 600k → AES-256-GCM) before they are stored; the key never reaches the server, so a database dump or operator read cannot decrypt a graph
- **Unlock your way**: passphrase, one-time recovery code (downloadable), or a passkey via the WebAuthn PRF extension (Chrome/Edge 133+, Firefox 139+, Safari 18+); **remember on this device** keeps a non-extractable key in this browser profile
- **Encrypted shares**: a share link carries its own per-link key in the URL fragment (`#s:<id>:<key>`), which browsers never send to a server; invite emails include it, and encrypted graphs cannot be listed in the community gallery
- **Honest limits**: graph names, timestamps and card counts stay readable by the service; losing both the passphrase and the recovery code means the encrypted graphs are unrecoverable: the encryption panel states both as one-line facts, with the full explanation one click away

</details>

<details>
<summary><b>Theming</b></summary>

- **Light / Dark / Custom** modes
- **16 CSS color variables**: separate folder and file colors
- **Live custom theme editor** with hex input, per-color opacity, undo and redo, and a preview of a mini tree that highlights what each colour slot paints
- **Community theme gallery**: publish your saved themes (attributed to your profile), search themes and authors, apply any theme instantly on the gallery page, and open `#t:` links that set it as your last-used theme
- **In-app gallery panel**: the **Gallery** tab in the sidebar's **Saved** section (dockable as a pane) lists community graphs and themes; open a graph onto the canvas, or apply and save a theme (signed in)
- **Gradient support** for canvas background, folder body, and file body (two-stop linear gradient with angle control)
- **Card colors by level**: give top-level folders, subfolders, deeper levels and files their own card body color (five depth slots each, 4+ covers everything deeper); unset slots keep the Folder Body or File Body color, the colors follow a card when it moves, and text, icons and border adjust to each card body so it stays readable
- Changes apply instantly to all cards

</details>

<details>
<summary><b>File System Integration</b></summary>

- **File operations**: copy, move, delete, create, rename, open files on disk
- **FileSystemHandle** stored on each node for disk-level ops
- **Import settings**: options are scoped to where the import comes from: folder and listing imports offer scan depth, hidden files, vendored dirs, extension filter, symlink handling and archive expansion, while a pasted or uploaded file imports exactly as given (only the dependency-folder filter and the display settings apply to it)

</details>

<details>
<summary><b>Accounts & Saved Graphs</b></summary>

- **Optional accounts**: email/password sign-in, Google/GitHub sign-in, or passwordless email links (magic link) via Supabase Auth. Account deletion runs with a 7-day grace window (sign in again to cancel). The app works fully logged-out
- **Save graphs**: save the current graph (cards, layout, theme, settings) to your account, then keep saving changes in place or save a copy
- **Saved Graphs**: load, rename, share, delete, and restore saved graphs from the sidebar (deletes land in Trash for 30 days)
- **Shared graphs (Pro)**: invite another account to a saved graph as Viewers or Editors, and graphs shared with you appear in your own sidebar under "Shared with you"
- **Selective sharing**: share saved graphs as "anyone with the link" or invite-only
- **Short share links**: large graphs use a short server-backed `#s:<id>` link instead of a long URL hash

</details>

<details>
<summary><b>Cloud Storage</b></summary>

- **Link cloud accounts**: connect GitHub, Google Drive, OneDrive, SharePoint, Azure DevOps, and Azure Blob via OAuth
- **Browse & import**: lazily browse a linked account's folders and import one into the graph
- **Open in provider**: open any imported card in its provider's web UI

</details>

<details>
<summary><b>Watch File Indexes</b></summary>

- **Watch indexes** *(Pro)*: watch a public file index and get a daily email digest when it changes
- **Consolidated digest**: one email at 23:59 listing everything added/removed across your watched indexes
- **No changes, no email**: digests are only sent on days something changed

</details>

<details>
<summary><b>Additional</b></summary>

- **Interactive tutorial**: spotlight walkthrough with user interaction: drag it by the grip or minimize it to a pill, so it never blocks a small screen
- **Bug report dialog**: structured form with auto-collected diagnostics
- **Error boundary**: crash recovery with retry/reload UI
- **Device detection**: mobile/tablet/desktop with responsive sidebar overlay
- **Flat sidebar**: Files & Import, Saved (Saved Graphs, Gallery and Recently Deleted tabs), Layout, Tags, Rules and Graph Stats sit in one list of collapsible, reorderable sections; an empty canvas shows the first-run card (Import a folder, Load sample, Take the tour) and the sidebar footer replays the tour
- **Stats panel**: file/folder counts, total size, by-category breakdown

</details>

## Export

| Format     | Description                                | Use Case                      |
| ---------- | ------------------------------------------ | ----------------------------- |
| **SVG**    | Vector with theme background               | Documentation, presentations  |
| **PNG**    | Raster, adjustable quality, transparent bg | Slides, social media          |
| **JSON**   | Structural graph data                      | Re-import, programmatic use   |
| **FWR**    | Fewer graph document: cards, positions, tags, groups | Re-import restores the whole graph |
| **CSV**    | Tabular cards + connections                      | Spreadsheets, data analysis   |
| **DOT**    | Graphviz format                            | `dot` rendering pipeline      |
| **Script** | `mkdir -p` shell/batch script              | Reproduce directory structure |
| **Changes** | A script that replays your edits on disk  | Apply your graph to your machine |
| **Tree**   | Unicode ASCII tree (├── └── │)             | Code comments, READMEs        |

Toggle **Export Selected** to export only the selected subtree.

**Export Changes** is the one export that writes to your machine: it replays
the renames, moves, new folders and files you made in the graph onto the
folder you imported, as a script you run yourself. It checks the folder
before it touches anything and asks before it deletes, see
[Import & Export](/docs/import-export#export-changes-replay-your-edits-on-disk).

Exports carry a small fewer credit below the Pro plan: a linked logo on **SVG** and **PNG**, a credit line on the other formats. Pro removes it, and the toggle in the export panel turns it off.

Image exports (**SVG**, **PNG**) mirror the active graph view: its hidden cards, card positions, derived layout, collapsed folders, collapsed groups (pill and their wires), tag rings, and connection style all travel into the image. Everything else is unaffected by view settings. The active-view marker used in a split layout is never drawn into an export.

## Docs & Blog

- [Docs](/docs): feature guides, tutorials, and technical references
- [Blog](/blog): release notes, feature deep-dives, and behind-the-scenes stories

Both indexes carry a search field in their heading row. `/docs` matches a doc's title, description and page body (a body hit shows the matching snippet); `/blog` matches title, description, author, tags and date. The gallery's graphs tab filters on the same kind of field, over graph name, description and category. All of it runs client-side on the rows the page already loaded, so there is no search API and no request per keystroke.

**Docs & Blog are headless.** Blog posts and doc pages live in a Supabase `content_pages` table and are rendered at request time with a 60-second revalidate, so publishing a post or fixing a doc typo goes live in under a minute: no code release needed.

To publish or edit:

1. Open Supabase Studio → **Table Editor** → `content_pages`
2. Insert a new row (or edit an existing one): `type` = `blog` or `docs`, `slug`, `title`, `description`, `content` (markdown body), plus `author`/`date`/`tags` for blog rows
3. Set `published = true` → live within ~60 seconds

Writes go through the service role (RLS is public-read-only for published rows). The markdown in `content/blog/` and `content/docs/` is the source of record, but it is **not** what readers see: the app renders `content_pages` only. The repo copy is seeded into the table by `scripts/gen-seed-content.py`, which emits an idempotent `NNNN_content_pages_reseed.sql` migration that upserts every row (latest: `0049_content_pages_reseed.sql`). A markdown-only edit therefore reaches users after that migration is applied; editing the row in Studio goes live in ~60 seconds without one.

## How It Works

```
User action → KeyboardShortcuts / ContextMenu → graphStore (Zustand) → React Flow re-render
```

The **Zustand store** is the single source of truth. React Flow nodes/connections are derived from store state. **Undo/redo** wraps store actions with a 50-step history buffer: one buffer per panel view.

<details>
<summary><b>Architecture</b></summary>

```
src/
├── app/                      # Next.js App Router
│   ├── layout.tsx            # Root layout + ThemeProvider
│   ├── page.tsx              # Renders <FewerApp />
│   └── api/                  # API routes (GitHub tree, open folder)
├── components/fewer/
│   ├── FewerApp.tsx          # Main shell, orchestrates all dialogs
│   ├── GraphCanvas.tsx       # React Flow canvas + minimap + controls
│   ├── CustomNode.tsx        # Folder/file cards + context menus
│   ├── Sidebar.tsx           # Collapsible sections (File, Layout, Appearance, Stats)
│   ├── Toolbar.tsx           # Top bar with primary actions
│   ├── CommandPalette.tsx    # Ctrl+K launcher, Ctrl+F canvas filter
│   ├── ExportPanel.tsx       # 7-format export with "selected only" toggle
│   ├── ImportDialog.tsx      # Directory import settings
│   ├── ImportFromFileDialog.tsx  # JSON/ASCII tree/script import
│   ├── ImportUrlDialog.tsx   # GitHub repo import
│   ├── AddNodeDialog.tsx     # New node dialog
│   ├── ShareDialog.tsx       # Share graph as URL
│   ├── BugReportDialog.tsx   # Structured bug report with diagnostics
│   ├── ShortcutsDialog.tsx   # All keyboard shortcuts
│   ├── TutorialDialog.tsx    # Interactive spotlight walkthrough
│   ├── BreadcrumbBar.tsx     # Path breadcrumb navigation
│   ├── ThemeEditorDialog.tsx  # Draggable custom theme editor + presets
│   ├── ErrorBoundary.tsx     # Crash recovery
│   └── KeyboardShortcuts.tsx # Global hotkey handler
├── lib/fewer/
│   ├── types.ts              # TypeScript types + theme metadata
│   ├── layout.ts             # Custom tree layout with type-aware dimensions
│   ├── treeToGraph.ts        # Tree → flat nodes/connections
│   ├── fileSystem.ts         # File System Access API
│   ├── fileOps.ts            # Copy/move/delete/create/open on disk
│   ├── importOptions.ts      # Import configuration
│   ├── parsers.ts            # JSON/ASCII tree/script parsers
│   ├── exportUtils.ts        # SVG/PNG/JSON/CSV/DOT exporters
│   ├── scriptExport.ts       # Shell/batch + ASCII tree generators
│   ├── validation.ts         # Connection validation + ancestor/descendant utils
│   ├── navigation.ts         # Arrow key tree navigation
│   ├── categorize.ts         # Extension → category mapping
│   ├── share.ts              # URL sharing
│   ├── errors.ts             # Type-safe error system
│   └── stats.ts              # Stats computation + fuzzy match
├── store/graphStore.ts       # Zustand store (nodes, connections, history, theme, clipboard)
└── hooks/
    ├── use-device.ts         # Mobile/tablet/touch/reduced-motion detection
    ├── use-mobile.ts         # Mobile breakpoint hook
    ├── use-github-import.ts  # GitHub import hook
    └── use-toast.ts          # Toast notifications
```

</details>

## Tech Stack

| Layer     | Technology                                                      |
| --------- | --------------------------------------------------------------- |
| Framework | Next.js 16 (App Router, Turbopack)                              |
| UI        | React 19, Tailwind CSS 4, shadcn/ui (New York)                  |
| Graph     | React Flow v12 (@xyflow/react)                                  |
| State     | Zustand                                                         |
| Language  | TypeScript 5 (strict)                                           |
| Database  | Supabase (Postgres): auth, saved graphs, version history, share links, gallery, content pages. No local database; the app works offline for local-only use |
| Icons     | Lucide React                                                    |
| Fonts     | Geist Sans / Geist Mono                                         |

## Browser Support

| Feature                            | Chrome/Edge | Firefox | Safari |
| ---------------------------------- | :---------: | :-----: | :----: |
| Graph visualization                |     ✅      |   ✅    |   ✅   |
| Import directory (File System Access picker) |     ✅      |   n/a   |   n/a   |
| Import directory (webkitdirectory fallback)  |     ✅      |   ✅    |   ✅   |
| Export (all formats)               |     ✅      |   ✅    |   ✅   |
| Keyboard shortcuts                 |     ✅      |   ✅    |   ✅   |
| Custom theme                       |     ✅      |   ✅    |   ✅   |

> **OS openers are switched off in the web build.** "Open File" and "Open in
> File Explorer" are gated behind `LOCAL_FS_FEATURES` in
> `src/lib/fewer/features.ts` (those flags `false`), so they are unavailable
> until a native build flips them: see
> [Deployment → Local Filesystem Features](https://fewer.directory/docs/deployment).
> The File System Access directory picker is on: folder import uses it where the
> browser exposes `showDirectoryPicker` (so empty folders are seen and Skip Empty
> Folders works) and falls back to `webkitdirectory` elsewhere.

## FAQ

**Q: Is fewer free?**

A: The core is free and needs no account: open a folder, an archive, a link or a repo, search it, arrange it and export it. A free account adds saved graphs, up to 3 saved themes, version history and share links. A few power features are Pro: the panel workspace, tags, unlimited saved themes and graphs, exports without the fewer credit and watch digests. There is no checkout yet, so Pro is set up by hand, or earned: every account can invite friends from **Settings → Account**, which gives both sides a month of Pro ([how it works](/docs/plans#referrals)), and a voucher code from a promotion can be redeemed in the same tab ([vouchers](/docs/plans#vouchers)). The [pricing page](/pricing) has the numbers.

**Q: Why does my export carry a fewer watermark?**

A: Below the Pro plan every export carries a small fewer credit: a linked logo on PNG and SVG, a credit line on the other formats. Pro removes it, and the toggle in the export panel turns it off.

**Q: How is this different from my file manager?**

A: A file manager opens one folder at a time and shows you a list. Fewer puts the whole tree on one canvas: search everything inside it, even files still zipped up, group and rename in bulk, re-lay it out, and export the result.

**Q: Can fewer make changes to my directory?**

A: Not directly. Fewer does not write to the folders on your system: it reads a directory, lets you organise it on the canvas and export the result, and every change stays inside the graph until you export. Writing back to the real directory is not available in the browser build. The desktop version, which is work in progress, is where that will live.

**Q: How big a folder can it handle?**

A: fewer handles folders in the thousands, and it has been tested with 5,000 of them on one canvas. We have run it up to 25,000 files, and it stays smooth: the canvas keeps up while you zoom, search and rearrange.

**Q: Does it search inside my files?**

A: It searches names and paths, including files inside zip, tar and other archives that were never unpacked. It does not read the text inside your files: nothing is uploaded and nothing is indexed on our side.

**Q: Do I have to import my folder again?**

A: Yes, unless you save it. The canvas lives in the tab, so closing it loses the view. Save the graph to a free account to reopen it anywhere, or export it as JSON and import it back.

## Roadmap

See [ROADMAP.md](ROADMAP.md) for the full roadmap, covering short-term, medium-term, and long-term plans.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines. By participating, you agree to abide by the [Code of Conduct](CODE_OF_CONDUCT.md).

Brand assets: `public/logo.svg` is the source of record. The raster copies (`logo.png`, `logo-192.png`, `logo-512.png`) are regenerated from it with `bun scripts/logo-assets.ts`, and the share-card image (`public/og.png`, 1200×630) with `bun scripts/og-card.ts`; the copies frozen into exported SVGs and emails are pinned to their assets by `src/lib/fewer/brandAssets.test.ts`, so `bun run test` fails if the drawing changes without re-copying.

## License

AGPLv3. See [LICENSE](LICENSE) for details.

## Acknowledgments

- [React Flow](https://reactflow.dev/): graph visualization library
- [Reingold-Tilford](https://en.wikipedia.org/wiki/Tree_traversal): tree layout algorithm
- [shadcn/ui](https://ui.shadcn.com/): accessible component library
- [Tailwind CSS](https://tailwindcss.com/): utility-first CSS framework
- [Lucide](https://lucide.dev/): icon set

**This project stands with Palestine 🇵🇸**
