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

Access via Settings → Appearance → Custom Theme (signed-in accounts), or from the command palette (Ctrl+K, then **Theme editor**). Every edit applies as soon as it is made: picking a preset or a saved theme, changing a colour, undoing or resetting the palette switches the app to the Custom theme, so an edit made while Light or Dark is active is visible straight away.

### What the dialog shows

- **Header**: the theme on screen's name (a preset, a saved theme, or "Default theme" / "Custom theme"), an amber dot while there are unsaved changes, **Undo** and **Redo** (also Ctrl+Z and Ctrl+Shift+Z while the dialog is open), **Save**, **Reset** (asks first), minimize and close. Click the name to open the themes menu: your saved themes with apply, rename, delete and gallery publish, then the built-in presets by category.
- **Live preview**: a small tree (a top-level folder, a subfolder, a file card, a child row, a connection and a selection ring) painted from the theme as it stands, so every slot shows what it colours. Hovering or selecting a slot rings the parts of the preview it paints. Depth cards in the preview use the same derived ink the canvas uses.
- **Tabs**: **Canvas** (background, hover, primary and secondary text, connection line, handle, selection ring), **Folder cards** (body, text, secondary text, icon), **File cards**, and **Depth** (card colours per hierarchy level). Tabs keep the list short instead of one long scroll.
- **Rows**: one line per colour: swatch, name, WCAG badge and a `#hex NN%` readout. Click a row to edit it.
- **Anchored editor**: the selected slot opens in a fixed panel at the bottom of the dialog, so the list never moves. It holds the picker, a hex field, an **Opacity** slider, and, for background, folder body and file body, a **Solid / Gradient** switch (gradient end colour and angle live in the same panel). A level slot also shows the text colour it will get, and **Use Folder body** / **Use File body** clears it back to the flat body.
- **Contrast audit**: when any pair is below its target, a strip under the tabs counts them; **Show** lists each with its ratio and a **Fix**, and **Fix all** repairs every slot that can reach its target.

### Per-Color Opacity

Each color has an independent opacity, set with the **Opacity** slider in the anchored editor or the alpha channel of the `HexAlphaColorPicker`. The row readout shows the current percentage.

### Contrast badges and Fix

Some slots show a WCAG ratio badge: 4.5:1 for text, 3:1 for icons, borders, handles and rings (WCAG 1.4.11). The number is measured **on the surface as painted**, never on the raw swatch: a card body is a tint (12–18% opacity) over the canvas, so "Folder Text" is judged against the folder card you actually see, and edges/handles/rings against the canvas itself. The badge's tooltip names the exact colour it measured against, so a low number always means a real on-screen problem.

**Fix** appears only while a slot is below target. It moves lightness alone (hue and saturation are preserved) in the direction the surface needs (a dark card gets lighter ink, a light one gets darker), and the change is one undo step. When no such edit inside a small budget can reach the target, Fix is hidden rather than applying a colour that would not have landed. The contrast audit's **Fix all** does the same for every slot that can be repaired.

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
every folder and one for every file. The **Depth** tab lists five levels for
folders and five for files: **Top level**, **Level 1**, **Level 2**, **Level 3**
and **Level 4 and deeper**, which paints that level and everything deeper.

**Generate depth colours** at the top of the tab does the work for you: level 0
is the flat Folder Body / File Body colour, and each level deeper turns the hue
by 24 degrees in OKLCH, at the same perceptual lightness and chroma, so the
levels march around the colour wheel instead of getting lighter or heavier
(the transform gives up saturation only where a rotated hue leaves sRGB, never
lightness). The base opacity is left exactly as it is, so card weight never
changes with depth, and each level's border takes that level's own hue at the
flat 45%. A gradient on the base is carried through: both stops turn with the
fill and the angle is kept. A near-grey body has no hue to turn, so it comes
back unchanged. The generated colours follow live when you change Folder Body or
File Body. Every built-in preset switches this on. Depth colours belong to the
Custom theme: Light and Dark keep their own built-in card palettes, so a saved
custom ramp never paints over them.

Rows show what each level paints: **Auto** for a generated colour, **Custom**
for one you pinned on top of auto (or **Gradient** when auto is off and the slot
has one), **Inherits body** when auto is off and nothing is set. Pick a row to
edit it: the first edit pins that level as an override, **Follow auto** drops it
back to the generated colour, and while auto is off **Use Folder body** /
**Use File body** clears it to inherit the flat body. The level is read from the
card's own parent chain, so a card moved under a different folder changes color
straight away. The same colors reach SVG and PNG export, and each row shows the
same contrast badge as the flat slots (measured against that level's tint as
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

Each slot that paints is exposed as `--fewer-folder-bg-l0` …
`--fewer-folder-bg-l4` and `--fewer-file-bg-l0` … `--fewer-file-bg-l4` (with auto
on, that is every level); a level colour takes a gradient too (see below) and
publishes it as `--fewer-folder-bg-l1-gradient`, the same way the flat slots do.

### Gradients

Canvas background, folder body, file body **and every depth slot** support an
optional two-stop **linear gradient**. Open the slot in the Custom Theme Editor
and choose **Gradient** beside **Solid**; an end colour is suggested from the
start colour so the control shows a gradient straight away.

In gradient mode the editor lists both stops as **From** and **To** (each with
its own swatch and hex). Click one to pick which stop the colour picker and hex
field below edit, and use the swap button to exchange the two. The preview bar
shows the gradient at the current **Angle**. **Opacity (both colours)** covers
the whole gradient: a slot has one opacity, applied to both stops. Choosing
**Solid** turns the gradient off (the endpoint is cleared, and undo brings it
back).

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
- In the app, the **Gallery** tab of the sidebar's **Saved** section (or the
  docked Saved pane) lists the same themes: **Apply** makes a gallery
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

Adjust via the Layout section (sidebar or docked pane), or cycle with layout controls.

## Connection Motion

Optional motion effects:

- **None**: static connections
- **Flow**: animated dash offset
- **Pulse**: animated stroke opacity

## Connection Pattern & Weight

The Connection Style control (in the Layout section, or in Settings → Appearance) is not the only part of connection styling:

- **Pattern**: solid, dashed, or dotted
- **Line Thickness**: 0.5px to 6px slider
- **Corner Radius**: 0-20px for angled connections

## Next Steps

- [Settings](/docs/settings): Power User mode and card dimensions
- [Graph Features](/docs/graph-features): canvas, layout, and connection behavior
