---
title: Keyboard Shortcuts
description: Complete reference for all keyboard shortcuts in Fewer. Navigation, editing, search, export, and view controls.
---

Fewer is primarily a keyboard driven application. Most of the common operations can be triggered using keyboard shortcuts. Here is a comprehensive list of all available shortcuts:

> **The context menus show these keys inline.** Any menu item with a binding
> carries it on the right. Unparent → **Alt+Shift+P**, Add Child Card → **Alt+N**,
> Select All → **Ctrl+A**, Organize → **Alt+R**, Clear Canvas → **Alt+Shift+N**,
> Open in File Explorer → **Alt+O**, Open File → **Enter**, Hide → **H**, Show All
> → **Shift+H**. Items with no binding (Tags, Collapse Folder, Select Children,
> Move to Folder…) show none, and the connection menu shows no key because
> Delete only acts on a *selected* connection while a right-click does not select
> one.

## Navigation

| Key       | Action                                       |
| --------- | -------------------------------------------- |
| **↑ / ↓** | Move to parent/child card                    |
| **←**     | Collapse current folder or move to parent    |
| **→**     | Expand current folder or move to first child |
| **Shift+↑↓←→** | Add card to selection (multi-select)    |

## Editing

| Key                    | Action                           |
| ---------------------- | -------------------------------- |
| **F2**                 | Rename selected card             |
| **Delete / Backspace** | Delete selected card (cascading) |
| **Alt+N**              | Add new card (file or folder)    |
| **Alt+Shift+N**        | Clear canvas                     |
| **Ctrl+C**             | Copy selected card               |
| **Ctrl+X**             | Cut selected card                |
| **Ctrl+V**             | Paste copied/cut card            |
| **Ctrl+D**             | Duplicate selected card(s)       |
| **Ctrl+Z**             | Undo last action                 |
| **Ctrl+Shift+Z / Ctrl+Y** | Redo last action              |
| **H**                  | Hide selected cards              |
| **Shift+H**            | Show all cards (also expands collapsed groups)  |
| **Alt+S**              | Save (updates the open directory; asks for a name on the first save) |
| **Alt+Shift+S**        | Save a copy of the canvas        |
| **Enter**              | Focus the folder's first child; opens the selected file when OS integration is enabled |

## Parent / Unparent

| Key             | Action                              |
| --------------- | ----------------------------------- |
| **Alt+P**       | Parent selected cards (last selected = parent) |
| **Alt+Shift+P** | Unparent all selected cards         |

## Command palette

| Key        | Action                                                                |
| ---------- | --------------------------------------------------------------------- |
| **Ctrl+K** | Open the command palette: fuzzy search over every action in the app   |
| **↑ / ↓**  | Move through the matching commands                                    |
| **Enter**  | Run the highlighted command                                           |
| **Escape** | Close the palette (or press Ctrl+K again)                              |

The palette lists what the app can already do (undo, export, add cards, layout
directions, zoom, panels, import and save), so nothing is reachable only from a
menu. On opening it shows the commands you ran last, then a short set of the
common ones, and typing searches the rest with the matched letters marked. Each
row shows its keyboard shortcut; a row that needs cards selected stays
unavailable and says why ("select cards") instead of failing silently.

A few commands take the value inline, in the same field:

| Type              | What happens                                     |
| ----------------- | ------------------------------------------------ |
| **zoom 150**      | Zoom to 150% (25 to 400, values clamp)           |
| **export png**    | Open the export panel with PNG preselected       |
| **layout lr**     | Set left-to-right (TB, LR, BT, RL)               |

Typing the trigger word on its own (`export `) shows the values to pick from,
so the grammar is discoverable without memorising it.

Settings matched by name show a control right under the field: **Crown Shyness**
and **Max Depth** as sliders, **Sort cards by**, **Sort direction** and **Layout
direction** as toggles. The strip follows the highlighted row, so the arrow keys
move it between matches, and Enter hands focus to the control (Tab reaches it
too): left and right arrows step a slider, buttons toggle a value, and the edit
lands on the same pane the sidebar Layout controls edit. The palette stays open
while you adjust.

It also finds cards. A query that matches card names lists them above the
commands, and Enter selects the card and centers it. Ctrl+F opens the same
surface with the card filter pre-armed: there a card query dims the canvas, the
Filter chip hides what does not match instead of dimming it, and the chips under
the field filter by file type and tag. A query that matches a command never
touches the canvas, so launching cannot churn the graph. `*.glob`, `/regex/` and
the `filter:` prefix go straight to card mode.

## Filter the canvas

| Key        | Action                                 |
| ---------- | -------------------------------------- |
| **Ctrl+F** | Open the launcher in card filter mode  |
| **Escape** | Close it, and release the query        |

## View

| Key        | Action                                                                  |
| ---------- | ----------------------------------------------------------------------- |
| **Space**  | Fit view to show all cards                                              |
| **+ / =**  | Zoom in                                                                 |
| **-**      | Zoom out                                                                |
| **0**      | Reset zoom to 100%                                                      |
| **Ctrl+L** | Cycle layout direction (Top→Bottom, Left→Right, Bottom→Top, Right→Left) |
| **Alt+F**  | Zoom to selection (cards or groups: frame or pill)                      |
| **Alt+R**  | Organize graph                                                           |
| **Alt+↑**  | Move focused sidebar section up (drag grip or Alt+↑/↓)                   |
| **Alt+↓**  | Move focused sidebar section down (drag grip or Alt+↑/↓)                 |

## Export

| Key        | Action            |
| ---------- | ----------------- |
| **Ctrl+E** | Open export panel |

## Import

| Key       | Action             |
| --------- | ------------------ |
| **Alt+I** | Open import dialog (choose folder / file / URL / cloud source) |
| **Alt+O** | Open selected folder in file explorer (disabled in the web build) |

> **Alt+O is disabled in the shipped web build**: it needs the server-side OS
> opener gated by `LOCAL_FS_FEATURES.openInOs` (`src/lib/fewer/features.ts`).

## Reference

| Key        | Action                            |
| ---------- | --------------------------------- |
| **Ctrl+I** | Open keyboard shortcuts reference |

## Mouse & Gestures

| Gesture            | Action                                             |
| ------------------ | -------------------------------------------------- |
| **Drag (canvas)**  | Pan the canvas                                     |
| **Shift+drag**     | Box-select cards: adds to the existing selection  |

## Tips

- Shortcuts work when the canvas is focused
- Use **Tab** to move focus between panels if needed
- **Ctrl+A** selects all visible cards
- **Ctrl+click** a card handle removes its connected connections