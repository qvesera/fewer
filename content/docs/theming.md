---
title: Theming
description: Customize Fewer's appearance with built-in light/dark modes, 18 theme presets, and a custom color editor with per-color opacity.
---

Fewer has been designed with a dual color theme in mind. It comes with a light and dark theme, both of which are customizable, plus 18 hand-tuned presets and a full custom theme editor.

## Theme Modes

Fewer supports three theme modes:

- **Light**: default light interface
- **Dark**: dark interface
- **Custom**: user-defined color palette

Switch themes via Settings → Appearance tab or use the theme toggle in the sidebar.

## Built-in Themes

### Light

- Background: `#ffffff`
- Foreground: `#0a0a0b`
- Folder cards: orange palette
- File cards: purple palette

### Dark

- Background: `#0a0a0b`
- Foreground: `#f4f4f5`
- Folder cards: orange palette
- File cards: purple palette

## Theme Presets

18 popular open source theme presets are built in:

Catppuccin, Nord, Dracula, Gruvbox, Tokyo Night, Rose Pine, Solarized, One Dark, One Light, GitHub Light, GitHub Dark, Material, and more.

Each preset is hand-tuned with Open Color values for consistent, accessible contrast. Select a preset from the dropdown in the Custom Theme Editor. Eight additional "Gallery" presets (Terminal Amber, Blueprint, Ink & Clay, Neon Grid, Mono Print, Canopy, Aurora Depth, Slate Highlighter) are curated starter themes that also appear in the community gallery.

## Custom Theme Editor

Access via Settings → Appearance → Custom Theme (signed-in accounts), or from the command palette (Ctrl+K, then **Theme editor**). Every edit applies as soon as it is made: picking a preset or a saved theme, changing a colour, undoing a section or resetting the palette switches the app to the Custom theme, so an edit made while Light or Dark is active is visible straight away.

### Sections

Colors are grouped into three sections:

- **Canvas & Text**: background, primary/secondary text, hover, handles, connections
- **Folders**: body, text, secondary text, border, icon
- **Files**: body, text, secondary text, border, icon

### Per-Color Opacity

Each color has an independent opacity slider with live preview swatch. The editor uses a full `HexAlphaColorPicker` with gradient panel, hue strip, and alpha channel.

### Contrast badges and Fix

Some slots show a WCAG ratio badge: 4.5:1 for text, 3:1 for icons, borders, handles and rings (WCAG 1.4.11). The number is measured **on the surface as painted**, never on the raw swatch: a card body is a tint (12–18% opacity) over the canvas, so "Folder Text" is judged against the folder card you actually see, and edges/handles/rings against the canvas itself. The badge's tooltip names the exact colour it measured against, so a low number always means a real on-screen problem.

**Fix** appears only while a slot is below target. It moves lightness alone (hue and saturation are preserved) in the direction the surface needs (a dark card gets lighter ink, a light one gets darker), and the edit lands in the per-section undo stack. When no such edit inside a small budget can reach the target, Fix is hidden rather than applying a colour that would not have landed.

### Draggable & Minimizable

The editor is a movable panel locked within the browser window. Click the minimize (−) button to collapse it into a small draggable dock pill that snaps to any canvas edge (top/bottom/left/right). The pill renders vertically on side edges. Click the pill to restore.

### 17 CSS Color Variables

All theme colors are exposed as `--fewer-*` CSS variables:

| Variable                     | Purpose                    |
| ---------------------------- | -------------------------- |
| `--fewer-background`         | Canvas background          |
| `--fewer-text`               | Main text color            |
| `--fewer-text-subtle`        | Secondary/subtle text      |
| `--fewer-item-hover`         | Hover state background     |
| `--fewer-handle`             | Connection handle color    |
| `--fewer-edge`               | Graph connection color           |
| `--fewer-select-ring`        | Selected card outline      |
| `--fewer-folder-bg`          | Folder card background     |
| `--fewer-folder-border`      | Folder card border         |
| `--fewer-folder-text`        | Folder title color         |
| `--fewer-folder-subtle-text` | Folder path/footer color   |
| `--fewer-folder-icon`        | Folder icon/accent color   |
| `--fewer-file-bg`            | File card background       |
| `--fewer-file-text`          | File name color            |
| `--fewer-file-subtle-text`   | File extension/size color  |
| `--fewer-file-border`        | File card border           |
| `--fewer-file-icon`          | File icon/accent color     |
| `--fewer-background-gradient` | Canvas background gradient (only when enabled, else unset) |
| `--fewer-folder-bg-gradient`  | Folder card background gradient (only when enabled, else unset) |
| `--fewer-file-bg-gradient`    | File card background gradient (only when enabled, else unset) |

### Card colors by level

A card's body can follow its depth in the tree instead of using one color for
every folder and one for every file. Under **Card Colors by Level** the editor
shows five slots for folders and five for files: **Top** (level 0), **1**, **2**,
**3**, and **4+**, which paints that level and everything deeper. Pick a slot to
open its picker, or **Use Folder Body** / **Use File Body** to clear it again.

An unset slot inherits the flat Folder Body or File Body color, so a theme that
never opens this section paints exactly as before. The level is read from the
card's own parent chain, so a card moved under a different folder changes color
straight away. The same colors reach SVG and PNG export, and each set slot shows
the same contrast badge as the flat slots (measured against that level's tint as
painted).

**Text, icons and border follow the card body automatically.** A level color
changes what the card is painted with, so its ink is derived per card from the
theme's own tokens: text and secondary text are lifted to at least 4.5:1 and
icons and borders to at least 3:1 against that card body as painted (lightness
only, hue kept), and an ink that already passes is left exactly as it was. The
border takes the card body's own hue instead of the flat folder color. Folder
text, icon and border slots stay the base ink the derivation starts from, so
their values in the editor are what every card uses when it reads well on that
body.

Each set slot is exposed as `--fewer-folder-bg-l0` … `--fewer-folder-bg-l4` and
`--fewer-file-bg-l0` … `--fewer-file-bg-l4`; the variable is only set while that
level has a color of its own.

### Gradients

Canvas background, folder body, and file body slots support an optional
two-stop **linear gradient**. Expand the slot in the Custom Theme Editor and
click **Add** under *Gradient* to enable it, and a second color picker lets you
choose the endpoint while the slider sets the angle. Click **On** again to
remove it.

Gradient-capable slots expose a `-gradient` companion CSS variable alongside
the solid `--fewer-*` variable. UI surfaces opt in explicitly:

```css
/* e.g. the canvas: falls back to the solid color when no gradient set */
background: var(--fewer-background-gradient, var(--fewer-background));
```

**Note:** the main `--fewer-*` variable always stays a solid color, so features
that take a single color: the minimap, SVG/PNG export, saved-theme preview
dots: render the solid start color even when a gradient is configured. Only
the in-app canvas and card backgrounds render gradients.

Editing a slot's base color (via the main picker or hex input) preserves its
gradient: the gradient endpoint and angle are kept.

### Per-Section Undo

Each section header (**Canvas & Text**, **Folders**, **Files**) has an undo
button that reverts that section's slots to their state before the last burst
of edits. A picker drag coalesces into a single undo step. Applying a preset,
loading a saved theme, or resetting are all undoable per-section. History is
session-scoped (it survives opening/closing the editor, but not a page reload).

Folder and file cards each have separate text controls:

- **Folder text**: title color
- **Folder secondary text**: path and footer color
- **File text**: filename color
- **File secondary text**: extension and size color

## Community Theme Gallery

Custom themes saved to your account can be published to the community gallery at
[`/gallery`](https://fewer.directory/gallery): a browsable, logged-out index with
theme and author search, built next to the graph gallery. The themes tab is
directly linkable at [`/gallery?tab=themes`](https://fewer.directory/gallery?tab=themes)
(the home page's Themes feature points there), and its Apply button tries a
theme on the whole gallery page: the fastest way to see a theme before saving it.

**Publishing** (must be signed in; a free account saves up to 3 themes, Pro is
unlimited):

1. Open the **Custom Theme** editor and click **Save**
2. Tick **Share to the community gallery** and optionally add a gallery title
   and short description, then **Save & publish**

Already-saved themes get a globe button in the **Custom** preset list: click it
to publish or unpublish at any time. Publishing requires your profile to have a
**first name and a username** (how gallery entries are attributed: Fewer sends
you to Settings → Account if either is missing). Deleting a saved theme also
removes its gallery listing.

**Browsing and applying:**

- The gallery's **Themes** tab shows each theme's name, colors, author and date,
  plus a search box that matches theme names, titles, descriptions, and authors.
- **Apply** restyles the page you're on immediately: the gallery is themed
  with the same CSS variables and shadcn tokens the app uses, so you try the
  theme on a real page before leaving.
- **Open in app** loads `#t:<id>` in the app. If you're signed out, the app
  opens the **sign-in dialog first** and holds the link: the theme is applied
  only after sign-in succeeds, at which point it becomes your last-used theme
  (persisted through the normal settings sync). Signed-in viewers get the theme
  applied immediately.
- Signed-in viewers can **Save** a gallery theme straight to their own account.
- In the app, the sidebar's **Gallery** section (or a **Gallery** pane docked
  from the editor-type menu) lists the same themes: **Apply** makes a gallery
  theme your current custom theme, and **Save** adds it to your saved themes.
  Both need a signed-in account.

## Aurora Haze Tokens

Motion tokens for consistent transitions:

```css
--ease-aurora: cubic-bezier(0.4, 0, 0.2, 1);
--dur-aurora: 200ms;
```

These power sidebar hover states, expand animations, and UI transitions.

## Connection Styles

Three connection styles available:

1. **Curved**: smooth bezier curves
2. **Angled**: sharp corners with configurable radius
3. **Straight**: direct lines

Adjust via sidebar Connections section or cycle with layout controls.

## Connection Motion

Optional motion effects:

- **None**: static connections
- **Flow**: animated dash offset
- **Pulse**: animated stroke opacity

## Connection Pattern & Weight

The Connection Style section (sidebar or Settings → Appearance) also controls:

- **Pattern**: solid, dashed, or dotted
- **Line Thickness**: 0.5px to 6px slider
- **Corner Radius**: 0-20px for angled connections

## Next Steps

- [Settings](/docs/settings): Power User mode and card dimensions
- [Graph Features](/docs/graph-features): canvas, layout, and connection behavior
