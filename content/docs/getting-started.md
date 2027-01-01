---
title: Getting Started with Fewer
description: Install, import your first directory, and navigate the graph. Everything you need to start exploring directory structures visually.
---

There is a web version available at [https://app.fewer.directory/app](https://app.fewer.directory/app).

But if you want to run this locally, follow this quickstart guide.

## Installation

```bash
git clone https://github.com/qvesera/fewer.git
cd fewer
bun install
bun run dev
```

Open `http://localhost:3000`.

## Quick Start

1. Click **Load sample** on the empty canvas
2. Use **arrow keys** (↑↓←→) to navigate the tree
3. **Right-click** (or **long-press** on touch) any card for context menu
4. Press **Ctrl+I** to see all keyboard shortcuts
5. Click **Export** to save the graph

## Guided tour

There is no blocking welcome screen. An empty canvas shows one card with **Import
a folder**, **Load sample** and **Take the tour**, and the tour starts from there.

The tutorial card walks six core steps and ticks each one off as you do it:

1. **Load a sample project**
2. **Select a card** to see how folders show their children
3. **Right-click** (or long-press) for the card, folder and canvas actions
4. **Search** with Ctrl+F. Plain text, a glob like `*.svg`, or a `/regex/` all work
5. **Keyboard shortcuts** with Ctrl+I
6. **Export** with Ctrl+E

The card spots the control you need with a ring around it. When the control is
off screen (a closed sidebar, a phone), a **Show me** button opens the right
panel instead. Finishing a step moves you on, and the card remembers where you
stopped, so a reload resumes rather than restarting.

Once the six core steps are done, the card shows **Try next** with one goal at a
time (press **Another** to cycle) and a **What else I can do?** link that opens
the goal browser. The browser has one row per group:

- **Shape it**: open your own data (folder, file, URL, repo or ZIP), edit a card (F2, Alt+N, Delete, Ctrl+Z), open the command palette (Ctrl+K), change the layout (Ctrl+L, Alt+R, Space), hide and reveal cards (H, Shift+H), group cards, export a script (Script or Changes)
- **Keep & share**: save to your account (Alt+S), share a link, change the theme

A row with a **Show me** action opens the right panel. Rows that the app can
detect show a check once you have done them: go through the app, not a
checkbox, and nothing to tick by hand. Pro goals (tags, rules, watch, split
panes) are hidden on the free tier; Pro users see them in the same groups.

When a dialog, the search palette, or the mobile sidebar drawer is open, the
tutorial card steps aside so the panel is unobstructed; it comes back on the
same view when the panel closes. Goal lists are capped in height and scroll
inside the card.

Goal ticks and core progress are stored separately, so **Restart Interactive
Tutorial** replays the six core steps without clearing goals you already
completed.

Open the goal browser any time without replaying the tour: **What else I can
do** sits in the sidebar footer, in **Settings → Learn**, and in the command
palette.

Restart the tour any time from **Settings → Learn**, the sidebar **Take the tour**
link, or the command palette row **Replay the tutorial**.

## Contextual tips

After you dismiss the tour, one-time tips appear as you reach a feature for the
first time, for example selecting two or more cards (batch actions), opening
Export (the script formats), or hiding a card (nothing is deleted). Each tip
shows once, then stays out of the way. Restarting the tour resets them too.

## Import a Real Directory

1. Click **Import from disk** (or **Alt+I**)
2. Select a folder and the depth level
3. The graph builds instantly

## Advanced Import Options

If **Power User mode** is enabled in Settings, you will see the below options in the import dialog.

| Option                  | Default | Description                                   |
| ----------------------- | ------- | --------------------------------------------- |
| Max Depth               | 6       | How many folder levels to import              |
| Include Hidden Files    | Off     | Include dotfiles (`.gitignore`, `.env`, etc.) |
| Include File Cards      | On      | Show files or folders only                    |
| Extension Filter        | None    | Comma-separated whitelist                     |
| Auto-hide Large Folders | On      | Each folder shows its first 10 items; the rest are hidden |

## First Graph

After import, you'll see:

- **Orange cards** for folders (children inline, scrollable)
- **Purple cards** for files (name, extension, size)
- **Connections** connecting parent → child with 3 style options
- **Minimap** in bottom-right for navigation
- **Breadcrumb bar** showing selected card's full path

## Reload Persistence

The graph on your canvas is cached locally, so refreshing or reopening the app brings back the last graph, including card positions and edits, without re-importing. No account needed. Clearing the canvas removes the cache.

## Keyboard Navigation

| Key                       | Action                                 |
| ------------------------- | -------------------------------------- |
| **↑↓←→**                  | Tree navigation (parent/child/sibling) |
| **Alt+N**                 | New card                               |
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

## Sign In (Optional)

Fewer works fully without an account. If you'd like to save your directories to your account, access them across devices, and share them, click **Sign in** in the top navbar. See [Accounts & Saved Graphs](/docs/accounts) for details.

## What's Next

- [Graph Features](/docs/graph-features)
- [Import & Export](/docs/import-export)
- [Sharing Graphs](/docs/sharing)
- [Accounts & Saved Graphs](/docs/accounts)
- [Keyboard Shortcuts](/docs/shortcuts)
- [Theming](/docs/theming)
- [Deployment & Self-Hosting](/docs/deployment)
