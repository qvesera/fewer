---
title: Settings, Appearance & Notifications
description: Configure Fewer via the Settings dialog: theme, sidebar panels, minimap, card dimensions, accessibility, notifications, and the About/Help tabs.
---

The gear icon in the top navbar opens **Settings**, a dialog with tabs for **Account**, **About**, **Appearance**, **Accessibility**, **Watched indexes** (Pro only), **Cloud accounts** (signed in), **Advanced** and **Help**. Every tab is on screen at once, laid out in a grid, so nothing hides behind a sideways scroll.

Type in **Find a setting** to search across them: results name the setting and the tab it lives on, and clicking one opens that tab. The search only offers tabs your account can open, so a signed-out visitor is never pointed at a Pro tab.

## About

- App icon, version badge, and tagline
- **Privacy blurb**: all processing happens locally in your browser; no data is uploaded
- **GitHub link**: opens the repository
- **Website link**: opens the project site
- **Sponsor button**: opens GitHub Sponsors
- Tech + license footer (Next.js, React Flow, shadcn/ui · AGPLv3)

## Appearance

- **Theme mode selector**: Light / Dark / Custom (Custom is available to signed-in accounts and opens the theme editor)
- **Show Files toggle**: show or hide file-level cards on the canvas (folders only)
- **Connection Motion**: **Animate Selected Connections Only** toggle: when on, the connections along the selected cards' path to the root animate in the chosen **Selected Connection Pattern** (dashed or dotted). The sidebar's **Motion** and **Pattern** controls then apply to all _other_ (non-selected) connections. When off, sidebar controls apply globally. The all-connections motion toggle lives in the sidebar (signed-in accounts), not in this dialog. Connection motion is a signed-in feature: it's hidden for signed-out users, and non-auth graphs render with static connections.

## Accessibility

Every control here is available to every user, on every screen size and on any plan: accessibility is never gated. Full detail: [Accessibility](/docs/accessibility).

- **Interface scale**: Auto / 100% / 125% / 150%: one multiplier for text, spacing, icons and radii. **Auto** follows the window (100% under 2000px wide, 112% from 2000px, 125% from 3000px), the choice is stored with your other settings, and browser zoom still works on top.
- **Vision**: **High contrast** (your OS increased-contrast setting turns the same treatment on) and **Solid surfaces** (your OS reduced-transparency setting does the same).
- **Colour vision**: **Colour-blind-safe tag palette** and **Show tag initials**: both applied while painting, so stored tag colours never change and exports match the canvas.
- **Motion**: **Reduce motion**, forced independently of your system setting.
- **Pointer & focus**: **Larger hit targets** and a **Stronger focus ring**.
- The canvas announces the selected card through a screen-reader live region, and the skip link jumps straight to the workspace.

## Advanced

The Advanced tab is hidden on mobile for signed-out visitors; desktop and signed-in accounts always see it. Signed-in accounts also get **Custom** theme mode in Appearance, extra layout directions (Bottom→Top, Right→Left) and the card metric sliders.

Settings in Advanced:

| Setting              | Description                                    |
| -------------------- | ---------------------------------------------- |
| **Show Files**       | Show/hide file cards (also in Appearance)      |
| **Minimap**          | Toggle the minimap on/off                      |
| **Minimap Position** | Top-left, Top-right, Bottom-left, Bottom-right |
| **Minimap Size**     | Slider, 80–300px                               |
| **Width**            | Card width slider (Card Metrics), 120–400px    |
| **Height**           | Card height slider (Card Metrics), 40–300px    |
| **Size cards by disk usage** | Turn on the disk-usage overlay: folder cards grow with the bytes underneath them (area-proportional, 0.75× to 1.75× the configured size, the largest folder at the top) and their footer names the total. Folder menus show the rolled-up size either way. Needs a graph whose files carry sizes (a folder, archive or public-index import); a pasted tree or script has none, so the switch stays off |
| **Crown Shyness**    | Branch-spacing intensity, 0–3: gaps between sibling subtrees scale with their depth and size. Click the value to type a custom intensity; it applies as soon as you release the slider (or commit a typed value; changing it clears the active view's manual card positions, which were spaced for the old intensity). The slider responds on a curve: 0 is flat, 1 (the default) keeps the usual spacing, 2 is clearly looser, and 3 opens the tree right up. The top of the range is capped there, so 3 is as loose as it gets |
| **Auto-relayout**    | On (default), showing, revealing or bulk-revealing cards re-flows the tree so the new cards find their slots. Turn it off to keep the current arrangement through those actions and re-flow when you choose. Hiding a card never moved anything on its own, and **Organize** and **Sort** always re-flow, whatever this is set to |

The layout settings are also editable from the command palette (Ctrl+K): search a
setting by name (**Crown Shyness**, **Max Depth**, **Sort cards by**, **Sort
direction**, **Layout direction**) and its slider or toggle appears under the
field, editing the same active pane or workspace default the sidebar controls
edit. Keys are listed in [Shortcuts](/docs/shortcuts#command-palette).

## Help

- **Keyboard Shortcuts**: open the shortcuts dialog
- **Bug Report**: open the bug report dialog with auto-collected diagnostics
- **Export Settings**: saves a JSON snapshot of every Fewer setting on this device (theme, layout, search history, license), useful as a backup or as the file to attach when reporting a bug
- **Restart Tutorial**: replay the interactive walkthrough. Both cards drag by their grip and minimize to a pill, and they scroll instead of outgrowing a short viewport
- **GitHub Issues** link
- **Website** link

## Accounts & Saved Graphs

Fewer works fully without an account. Signing in (optional) unlocks saving and sharing your directories across devices. See [Accounts & Saved Graphs](/docs/accounts) for the full guide.

### Sign in

Click the **Sign in** button in the top navbar to open the auth dialog. You can:

- **Create an account** with email + password
- **Sign in** to an existing account
- **Reset your password** via email

### Save a graph

1. Sign in
2. Click **Save** in the **Saved Graphs** tab of the **Saved** sidebar section
3. Name the directory and click **Save**

After the first save the panel remembers that directory: **Save changes**
(Alt+S) writes back to it with no dialog, **Save as copy** (Alt+Shift+S) creates
a separate one, and opening a different row while there are unsaved changes asks
before the canvas is replaced. A shared graph opened as an Editor saves in place;
a Viewer can only save a copy.

Saved graphs capture the graph itself: cards, connections, and their positions. Your app settings (layout direction, connection style, theme, minimap, display filters) are separate account-level preferences that follow you, so restoring a saved graph never overwrites your current settings.

### Manage saved graphs

The **Saved Graphs** tab (in the sidebar's **Saved** section) lists your saved graphs. Each row lets you:

- **Load** the graph (click the name)
- **Rename** (pencil icon)
- **Share** (link icon): anyone-with-the-link or invite-only
- **Delete** (trash icon)

Saving is always user-initiated. Fewer never auto-uploads your graph.

### End-to-end encryption

The **Account** tab also carries **End-to-end encryption**: a passphrase, a
one-time recovery code, remember-on-this-device, passkey unlock, and a button to
encrypt graphs you already saved. Encrypted graphs are unreadable to the server;
see [End-to-End Encryption](/docs/encryption).

## Notifications

The bell icon in the navbar opens the **notification history** panel. Every major action posts a toast:

- Delete, copy, cut, duplicate, paste, unparent, connect, organize
- Show/hide cards, open file, refresh from disk
- Auto-hide notifications on import

A badge on the bell shows unread notifications; it clears when you open the panel. Up to 5 toasts stack at the right edge of the screen.

## Resetting

Fewer has no global reset button. Settings live in this browser and your account; to start over on this device, clear the site's storage (make a backup with **Export Settings** first if you want to keep your theme and preferences).

## Next Steps

- [Theming](/docs/theming): custom colors, presets, and the theme editor
- [Graph Features](/docs/graph-features): minimap, layout, and canvas behavior
- [Editing Cards](/docs/editing): add, rename, delete, and connect cards
