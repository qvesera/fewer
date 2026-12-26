# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Security

- Removing a member from an encrypted shared graph now rotates its key: a fresh per-graph key is wrapped for the owner and for every member who remains and the graph is re-sealed under it, so the removed member's copy opens nothing that is still stored

### Changed

- Encrypted graph membership invites no longer carry the graph key in the email link: every account with encryption on publishes an identity key (ECDH P-256, private half wrapped under the account key) and the owner's browser wraps the graph key to each member's public key, so a member opens a shared encrypted graph once their account has encryption on and People with access wraps keys for members who have none yet
- Sidebar is beginner-friendly by default: Files & Import, Layout, Saved Graphs and Gallery stay in front while Connection Style, Tags, Rules, Graph Stats and Disk Usage fold under a More panels group (remembered per device); section labels are plainer, grips and info tips appear on hover or focus, and only Files & Import starts open

### Added

- In-app gallery panel: a Gallery section in the sidebar (also dockable as a pane) lists the community graphs and themes; Open loads a gallery graph onto the canvas, and themes can be applied or saved from the same panel (signed in).
- Show all sidebar panels in Settings -> Appearance to list every section flat (or use Group panels in the sidebar), a Start here card on an empty canvas (Import a folder, Load sample, Take the tour), and a New here? Take the tour link in the sidebar footer
- Card colors by level: the Custom Theme Editor can give top-level folders, subfolders, deeper levels and files their own card body color (five depth slots each, with 4+ painting that level and everything deeper). An unset slot keeps the Folder Body or File Body color, a card moved under another folder picks up its new level's color at once, and SVG and PNG export paint the same colors

### Fixed

- Custom theme cards keep their text readable on every card body: text, secondary text, icon and border are derived per card from the body it paints (lightness only, hue kept, 4.5:1 for text and 3:1 for icons), so a dark or light level color no longer inherits the flat folder ink (the default custom theme's folder title measured 1.16:1 on its own canvas), card borders follow each level hue, and SVG and PNG export paint the same derived colors

## [0.13.0] - 2026-12-25

### Added

- Rules panel Check button: a dry run that lists what each rule would match, tag, move or why it is skipped, without changing the graph
- Rule sets and rules can be reordered in the Rules panel, since list order is the run order
- Importing a rules file can replace your rule sets instead of merging them (Replace my rule sets on import)

### Changed

- Rules editor: Type picks a category from a list, tag and folder fields suggest existing names, an add-tag action picks its tag colour with the same react-colorful picker tags and groups use (with a Default colour reset), half-built rules and refused regexes show why they will be skipped, and a footer shows set, rule and KB capacity
- Rules editor: Enter commits a field, deleting asks for confirmation first, a change made elsewhere never overwrites a value being typed (a Reload strip appears instead), and exporting reads the saved rules
- Rules editor: the condition, operator, type and action dropdowns use the app's own select and the tag/folder suggestions open in a command-palette style list, instead of the browser's native menus
- Sidebar sections can be docked on any edge of any pane: hover a pane and drop in the outer quarter of its left, right, top or bottom edge to split that pane there (with a preview band), so sections land in the open-pane order instead of only far left or far right; the new pane takes about a column's width of the pane it splits and panes keep a 200px minimum width (140px minimum height)
- Docs: the Automation Rules page now covers the rule editor (Check dry run, reordering, tag colour picker, delete confirmation, replace-on-import, capacity limits and sync conflicts), the dock docs describe docking on any pane edge and the pane minimums, and a fresh content_pages reseed (0098) brings the database copy in sync

### Fixed

- Exported rule documents carry an add-tag action's colour when the graph has no such tag
- Rules editor: a new action label starts empty so the tag and folder suggestion lists show every existing name (the field used to start with a placeholder label that filtered them all out)
- Rules editor: an add-tag action that names a tag the graph already has shows that tag's own colour; the colour picker applies only to tags the run would create
- Dock columns no longer show an 'unavailable' placeholder for a panel that is just empty: Recently Deleted, Hidden Cards, Graph Analytics and Disk Usage open in a dock and show their own empty state, and the editor-type menu disables the Pro or sign-in panels an account cannot use
- Dock pane headers truncate to their column (with a title tooltip) instead of overlapping the neighbouring pane's title, and pane content is clipped to its own column
- Dock layout always ends at the workspace edge: split children now carry their whole subtree's minimum size, and the 200px/140px pane minimums scale down proportionally when the workspace cannot fit them, so a crowded layout never pushes its last pane past the window or clips it

## [0.12.0] - 2026-12-24

### Changed

- Public site search: the /docs and /blog indexes carry a search field in their heading row (docs match title, description and page body, with a snippet of the matching text; posts match title, description, author, tags and date), and the /gallery graphs tab filters on graph name, description and category. Matching runs client-side on the rows the page already loaded, with no search API
- Docs and blog pages show their title once: the heading row is the page's only h1 instead of the same title rendering twice
- Docs: a new Automation Rules page covers if/then rule sets: the condition and action tables, how a run works (one undo step, rules stack, folders never move), and exporting, importing and sharing rule sets as one JSON file

### Added

- Organize into folders: a one-shot action groups file cards into folders by tag or by file type (Code, Images, Docs, ...), reusing a folder that already has the group's name and leaving untagged cards alone. In the canvas context menu under Organize into folders, the multi-selection menu, and the command palette; the whole run undoes in one Ctrl+Z
- Look Inside Archives: the 64 MB whole-read cap is now a setting. Archive Read Limit (8 to 512 MB, 64 MB by default) sits under the archive switch in Advanced Options, is saved with your import preferences, and lets a larger .gz, .7z, .rar, .xz, .bz2 or .zst listing expand; .zip and .tar are still never capped
- Automation rules (Pro): a Rules section in the sidebar (dockable like the other panels, also reachable from the command palette) edits account-wide if/then rule sets. Conditions cover name, path, extension, type, size, depth or tag (contains, is, matches, matches regex, over, under, has tag, lacks tag); actions add a tag, remove a tag or move the card into a folder. Run rules applies the whole set to the open graph as one undoable step, and the rules follow your account through settings sync, matching tags by name
- Rules can be shared: Export in the Rules panel writes the rule sets and the tags they mention to one JSON file (fewer-rules-<name>.json), and Import reads another person's file, merges its rule sets (importing the same file twice adds nothing) and runs them on the current graph, creating missing tags with the profile's colours

### Fixed

- Rule imports refuse a document that carries too many or too-large rule sets instead of reporting sets as imported and then dropping them
- A rule-set edit that would not fit the settings budget is refused with a message instead of silently dropping trailing rules
- Organize into folders and move-to-folder rules reuse an existing folder regardless of letter case, and two rules moving a card leave it in the last rule's folder
- Rule run toasts name the real reason nothing changed: no enabled rules, a rule that matched only folders (folders are never moved), or a run refused below Pro, and a real run adds how many folders were created and rules skipped
- The Rules section is hidden everywhere below Pro (sidebar, docked column, palette rows) through one tier check, and running rules is refused in the store too
- A saved sidebar order places the Rules section next to Tags instead of at the end, and Manage rules brings a docked Rules column into view

### Performance

- Rule runs compile each regex and glob once per run instead of once per card, so a large graph with many rules no longer stalls

### Security

- Rules refuse regular expressions that can hang the page (nested quantifiers like (a+)+, patterns over 200 characters) and skip the rule instead of running them

## [0.11.0] - 2026-12-23

### Changed

- The privacy page now says what a saved graph holds: the tree you see (names, sizes, file types, layout, tags), never the contents of your files, because the app does not upload, store, or index file bytes
- The command palette behaves like a launcher: it opens near the top showing the commands you ran last plus a short set of common ones, ranks results as you type and marks the matched letters, has no window controls over its list, and an unavailable row says why ("select cards") instead of fading out
- Docs: the Multiple Graph Views page now describes where a new card lands in each pane, and that drops, paste and duplicates land where the pointer is
- Layout section in the sidebar now carries the per-view controls (Sort key and direction, Crown Shyness, Max Depth) that used to render only in the docked Layout pane, which needs Pro, so the per-pane layout options are part of the default UI; the same body renders in both places, Organize now confirms in either, and the values still follow the focused pane (T-357)
- The card drag grip now says what it does ("Drag to move", onto a folder or onto empty canvas for the top level) instead of promising another view: both panes paint the same graph, so the drop is a move that also works inside a single pane
- Docs served from the database match the repo markdown again for per-pane layout controls, cross-pane drag and the per-pane filters, so /docs/graph-features no longer describes the pre-per-pane behaviour (migration 0085 reseeds the content_pages copy)
- One search surface: Ctrl+K (launch an action) and Ctrl+F (filter the canvas) open the same launcher, the standalone search panel is retired, and the navbar field is a trigger that arms the filter mode
- The Ctrl+F filter is non-modal, so the canvas it dims stays readable and clickable, and its row carries the Text/Glob/Regex badge, the Filter chip that hides instead of dims, and the file-type and tag chips
- Clear Canvas moved out of the sidebar File & Actions section into a clearly marked text button on the canvas toolbar (compact ghost style matching the toolbar), with the sidebar and docked pane carrying a full-width Clear Canvas text button on its own line and Delete selection as a trash-icon button beside File and Folder. Every Clear Canvas path (toolbar, sidebar, docked pane, Alt+Shift+N, right-click canvas, command palette) opens a confirmation dialog listing the card and connection count and warning it cannot be undone.
- Saved directories: Save now updates the open directory in place, with Save as copy (Alt+Shift+S), unsaved-change indicator, and a guard before opening another directory
- Clear Canvas is undoable: Ctrl+Z restores a cleared canvas in the same session, and the confirmation dialog says so instead of warning that it cannot be undone; the wipe also drops the old group frames, source label and per-view card positions

### Fixed

- Exporting or zooming to a graph that was never measured (an opened share link, a saved .fwr document, or an export straight from the store) now uses the same card sizes the canvas draws: folders 240x200 and files 220x58, one geometry contract for the layout, the minimap, the SVG/PNG export and the selection box, so a selected card no longer contributes an empty rectangle to zoom-to-selection
- Cards created in one pane no longer turn up at the primary view's coordinate in another pane: every pane that has its own card arrangement now places the new card next to its parent, the way that pane paints the parent, and a pane with its own layout (direction, hidden cards, collapsed folder) places it with that layout
- Dropping, handle-dragging or pasting a card in a docked pane now lands it on the cursor: the pointer is read in the pane that measured it instead of being treated as a main-graph coordinate
- Pasting, duplicating and expanding a folder from disk now place the new cards in every docked pane's own arrangement, instead of leaving them at the main graph's coordinate there
- In a view with its own layout, a new card that would land on a card you had dragged in that view now steps aside to the nearest clear spot instead of stacking on top of it; the card you moved never shifts
- Reveal All (Shift+H) now clears the focused pane's own category, tag or depth filter even when nothing else is hidden, which it silently skipped when a pane filter was the only thing hiding cards (T-352)
- Dragging a multi-selection onto a folder now moves every selected card, laid out as it was around the card you dragged, in one undo step; it used to move only the card whose grip you grabbed, and a selection dragged onto empty canvas only moved one card to the top level
- Launcher layout: the dialog no longer keeps 24px of desktop padding, a long card path truncates instead of pushing its row past the right edge, and the scrollbar gutter is reserved on both sides so the right inset matches the left
- The theme editor now applies every edit at once: picking a preset or a saved theme, changing a colour, undoing a section or resetting the palette switches the app to the Custom theme, so editing from the command palette while Light or Dark is active is no longer a silent no-op
- Renaming a child inside a folder card now refreshes the row name immediately: the per-card child rows cache is keyed on both nodes and edges, and Rename from a row opens the inline editor in that row.
- Folder import now uses the File System Access directory picker where the browser exposes it, so empty folders on disk are seen and the Skip Empty Folders switch takes effect (the legacy webkitdirectory fallback also keeps or drops folders emptied by the file filters, and Refresh from Disk and drag-expand follow the saved import options instead of forcing the defaults).
- People with access shows an empty list for a saved graph nobody was invited to, instead of a Not found error
- Encryption: unlocking now remembers the key on this device so a page refresh stays unlocked, and Your Directories shows a single Unlock saved graphs button to decrypt in place
- Saved directories: row name, card count and last-updated time stay visible in narrow sidebars, with row actions overlaying on hover instead of squeezing the details
- The landing page feature demo scales to fit instead of running over: the demo canvas fills the screen on a phone rather than cropping the tree behind a hidden scrollbar, on an HD window (1280x720) it scales down so the whole tree sits under the heading instead of a 1:1 canvas running past the fold, the View toggle and feature chips are 40px touch targets, the accent swatches are hidden on narrow screens, and the feature proof grows with its content instead of clipping at a fixed height

### Added

- A command palette on Ctrl+K (Cmd+K on a Mac): one search box over the app's own actions (undo and redo, export, add cards, layout directions, zoom, panels, import and save), fuzzy matched as you type, with each row showing its shortcut and rows that need a selection greyed out until there is one
- The command palette takes a value inline: zoom 150, export png and layout lr run in the same field, a bare trigger word lists the values to pick from, and an out-of-range zoom says it clamped instead of silently doing something else
- The command palette finds cards: a query that matches card names lists them above the commands, and Enter selects the card and centers it (Ctrl+F still filters the canvas, the palette takes you to one card)
- Each graph view can keep its own sibling sort order, its direction, and its Crown Shyness spacing: the docked Layout panel edits the active view (Settings stays the default), and a view that re-orders differently re-flows only itself
- Cards can be dragged from one graph view into another: grab the grip beside a card's title (or drag a row out of a folder's child list) and drop it on a folder in another pane to move it inside, or on empty canvas to move it to the top level where you dropped it
- Each graph view can now keep its own category filter, tag filter and display depth: set from a pane, the filter replaces the shared one in that pane only (so one view can look at images while another looks at code), Reveal All clears the pane's own filters, and Settings keeps the defaults
- The command palette edits layout settings in place: a query that matches Crown Shyness, Max Depth, Sort cards by, Sort direction or Layout direction shows that setting's slider or toggle under the field, the strip follows the highlighted row, Enter focuses the control, and the edit lands on the same pane the sidebar Layout controls edit
- Saved graphs: deleting a graph now moves it to Trash, restorable for 30 days before a nightly purge removes it
- Disk usage overlay: folder sizes roll up from the files underneath them and show in a rank-ordered Disk Usage pane (dockable, with Folders/Files scopes); one switch (pane or Settings -> Advanced -> Card Metrics) sizes folder cards by their subtree bytes (0.75x-1.75x, area-proportional) and prints the total in the card footer, the exported footer and the folder context menu
- Shared graphs: graphs another account invites you to now show in a Shared with you list with a role badge, owners manage members and invites from a People dialog, and an invite link signs you in and accepts in one step
- Encrypted graphs can be shared with members too: a shared encrypted graph gets its own per-graph key, wrapped separately for each reader, so members open it after unlocking and the server still holds only ciphertext
- Clear Canvas keeps a local copy: a cleared canvas lands in a new Recently Deleted sidebar section (stored on this device only, never uploaded) with Restore and Delete forever; restoring over a live canvas asks first and moves the current cards there too

## [0.10.1] - 2026-12-15

### Fixed

- Size labels scale past megabytes: 2 GB reads 2.0 GB (not 2000.0 MB), the stats panel handles TB/PB totals instead of printing garbage, and auto-index listings parse T sizes instead of reading them as bytes
- Gallery 'Open in app' links are no longer decided before the auth session resolves: a signed-in visitor is not asked to sign in again, and a link opened during the initial session load loads instead of being silently dropped
- Canvas connection dots and resize corners are grabbable: the 8px dot is unchanged, its hit area now reaches about 24px
- A sign-in or sign-up that comes back to /app with the auth code instead of /auth/callback now finishes signing in on the first try, and a failed hop says why instead of silently landing signed out
- The auth callback stays on the host it signed in on: fewer runs on both fewer.directory and app.fewer.directory, and the callback used to redirect to the primary domain, dropping the freshly set session cookies, which is why a Google sign-up looked signed out until the second attempt
- Restoring a version from history now works with end-to-end encryption on (the snapshot is sealed for the saved graph, so restore tries both surfaces instead of reporting the version as unreadable)
- The tutorial no longer blocks a small screen: the welcome card and the checklist both drag by a visible grip, minimize to a pill, and re-clamp themselves when the window shrinks
- The passkey panel no longer claims a sign-in passkey learns your encryption key later: a passkey only unlocks your graphs when it was added while encryption was unlocked, and the encryption docs now state that

### Changed

- The import flow's Upload file button wears the accent: it is the step's primary action, not a background control
- Clicking a breadcrumb segment now zooms the pane to frame that card, not just selects it
- Search understands globs: *.svg (or ?ndex.ts) matches the whole name, so filtering by extension needs no regex
- Settings → End-to-end encryption now leads with the unlock field and states the limits as two one-line facts, with the full explanation behind a disclosure; the passkey paragraph became one line
- Every em dash in the app's copy and docs is gone, replaced by a comma, a colon, parentheses or a full stop, and the lint job now fails on a new one

### Added

- Search accepts regular expressions: wrap a query in slashes (/^test_.*\.ts$/i) and the canvas dims exactly the cards the pattern matches
- A Filter toggle in the search panel hides the cards that do not match instead of only dimming them, and the panel shows whether it read the query as Text, Glob or Regex
- The encryption panel now states both limits in bold: saved graphs are sealed on this device before upload (only IDs and timestamps stay readable), and losing the passphrase with every device means the synced graphs cannot be recovered

## [0.10.0] - 2026-12-09

### Fixed

- Crawling a public index works again: the outbound guard screened the *hostname* against its private-address ranges before any DNS lookup, so every named host was refused with "resolves to a private address" while only bare IP addresses got through: the browser cannot stand in for cross-origin indexes, so the crawl was simply unusable. Names are now resolved and every address screened, and an IPv6 literal is judged on the address instead of being mistaken for a name.
- Restored the canvas breadcrumb bar: it was left unmounted by the panel-split refactor (03166bb) even though it still shipped in the bundle, so the selected card's path no longer showed anywhere.
- Breadcrumb bars are pane-aware again: with split canvases each pane now shows its own selected card's path (and a crumb click writes that pane's selection) instead of every pane mirroring whichever pane was touched last.
- The folder context menu's Info submenu opened empty for folders from repository or URL imports, the file menu had no equivalent at all, and Unparent / Select Children appeared twice in the folder menu
- Minimap: restored the dim sheet outside the viewport and drew chips as flat fills instead of 2px outlines: the map no longer reads as a wireframe, selected cards use the selection accent instead of the folder orange, and the viewport outline disappears at fit-zoom instead of outlining the whole panel
- Minimap surface follows every theme: the canvas keyed darkness off themeMode === dark, which reads a custom theme as light, so a dark custom theme got a white dim sheet (and a near-invisible panel border) over its map: it now asks useDarkBackground for polarity and dims with the theme's own background token
- Minimap background follows the theme: React Flow's own stylesheet paints .react-flow__minimap with --xy-minimap-background-color-default (#fff), and that white sheet covered the themed panel, so the map looked like a white card in dark and custom themes while its chips and dim sheet were already correct; the svg now paints no background and the panel's theme-derived surface shows through
- Custom-theme contrast is now measured on the surface as painted: a card body is a 12-18% tint over the canvas, so judging text against the opaque accent reported ~1.2:1 for text that was ~11:1 on screen and Fix darkened it into invisibility: slotContrast composites body and ink at their real opacities (gradients averaged), Fix moves only lightness in the direction the surface needs with hue preserved, and it hides itself when nothing inside the budget can land; the badge tooltip names the colour it measured
- OAuth cloud callbacks (?cloud=connected|error) now land on /app where FewerApp consumes them, instead of the marketing homepage at /: the success toast and connection refresh used to be lost on every link
- Export Changes now explains itself instead of coming out empty: a script whose only edits were inside an archive says so in a Notes block at the top and when it runs ("the changes you made are inside an archive: open the archive itself and export the changes from there"), the export panel says the same instead of reporting zero changes, and the folder check no longer samples paths inside an archive (which never exist on disk and made the check fail on a correct folder).
- Export Changes now edits the archives inside the folder: a zip that was expanded during the import is a real file, so the renames, moves and deletions you made inside it are applied to that zip with 7-Zip (or the Python fallback), in place. Moving an entry in or out of an archive is the one thing a script still cannot do, and it says so instead of silently skipping it.
- Export Changes asks about deletions inside an archive: they are counted with the folder's deletions, so the script asks before removing them and 'Include deletions' covers them. Before, they were planned but never counted, so the script silently skipped them.
- The export panel's Download button and the active format chip no longer put white text on a light background in dark mode: the brand colour is a light pink there, so the text colour follows the background (new --fewer-file-icon-fg token).
- Archive deletes now target the entry's post-rename path: renaming a folder inside a zip and deleting one of its children deletes the child at its new location instead of missing silently.
- Dry-run inside an archive no longer renames or deletes entries: the embedded archive engine ignored the dry-run flag entirely.
- Export Changes: moves between two archives are replayed, compresses run after folder renames, and archive edits are applied in two passes (edits/exports, then imports)
- E2EE: version history dedupes encrypted snapshots by content hash instead of ciphertext (no more a new version on every save), keeps real card counts, and the saved-graphs list marks encrypted rows as locked instead of failing to load
- Turning off end-to-end encryption now also revokes every passkey blob, so a re-enabled account never offers a passkey that can only fail
- Passkey setup now requires user verification (the step password managers need before they will compute a key) and completes in one prompt where the authenticator supplies it at creation
- Passkey sign-in works: the passkey API lives under the auth client's passkey namespace, so the previous call silently failed with no request sent
- Signing out now hides the end-to-end encryption settings instead of leaving a stale locked account from the previous session
- The locked encryption panel now explains when a passkey can sign you in but cannot unlock, instead of hiding the passkey option without a word
- Confirming a new account now signs you in: the confirmation link returns through the auth callback instead of the site root
- E2EE lock semantics: Lock now ends the session only and a new Forget this device removes the remembered copy (the old lock claimed the device had forgotten it, so a refresh silently re-unlocked); key state is re-read on sign-in and sign-out, so locks and unlocks take effect without a page refresh
- **Voucher and referral receipts now send immediately.** The email was written to the outbox but only sent by a webhook or cron job, and a project without that setup (every self-hosted install, and our own dev project) received nothing. The redemption request now sends its own receipt; the outbox sweep stays as the retry path. Also pinned: one account can redeem each voucher exactly once, even when several attempts arrive at the same moment.

### Changed

- Context menus open with a header naming what you right-clicked (card name + path, selection count and breakdown, Connection with both ends, Canvas with its card count) and every menu item now shows its shortcut
- Details replaces the Info submenu on folders and files alike: type, path, size or contents, source, tags and symlink target first, then Open in provider / Download, Open File, Copy Name, Open in File Explorer, Refresh from Disk and the symlink actions
- The edge menu gains Go to Parent and Go to Child, and the edge and canvas menus use the same Radix surface as the card menus (keyboard navigation included) instead of hand-rolled divs
- Context menus show the keyboard shortcut of every item that has one (Unparent Alt+Shift+P, Add Child Card Alt+N, Select All Ctrl+A, Organize Alt+R, Clear Canvas Alt+Shift+N, Open in File Explorer Alt+O, Open File Enter, Hide H, Show All Shift+H) plus the same hints in the batch sections; hints are read from MENU_SHORTCUT_HINTS, which a test fires through the key dispatcher, and the connection menu stays keyless because Delete only acts on a selected connection
- The multi-selection menu is reorganized into the same clusters as the single-card menu (Edit (Rename…, Copy, Cut, Duplicate), Structure (Move to Folder…, Unparent, Group N Items, promoted out of the old More Actions drawer), a Visibility submenu (Hide/Show/Collapse/Expand, no longer split apart), then Tags and Select, with Delete last) identical in the card batch section and the canvas selection menu
- Cloud panel: OneDrive linking is offered again; Google Drive stays hidden until revenue justifies Google's annual CASA assessment (decision recorded in .repowise/decisions.yaml. Drive adapter and server-side token storage remain in place)
- Exports keep the fewer watermark on the free plan (a linked logo on SVG and PNG, a credit line elsewhere); only Pro removes it
- Watch digests are a Pro feature: a nightly crawl per watched index. Watches already on a free account stay saved and start again if the account becomes Pro
- The export panel's "Shell Script" format is now "Export Folders", next to the new "Export Changes".
- Free accounts can save up to 3 custom themes (updating an existing theme is never blocked); Pro is unlimited.
- The Settings "Watched" tab is now Pro-only, and the Account card meters saved themes alongside saved graphs.
- E2EE design ruling: threat model and passphrase-wrapped key envelope for saved graphs, versions and shares (no rollout yet)
- E2EE passkey unlock design and spike: WebAuthn PRF secret expanded with HKDF to wrap the account key, per-credential e2ee_passkey_keys table
- End-to-end encryption docs: a dedicated /docs/encryption page, pointers from accounts/sharing/settings/privacy, a README feature summary, and a downloadable recovery-code file
- Passkey enrollment diagnostics: a manager that cannot derive a key is named as such (with the authenticators that work), a dismissed prompt is no longer reported as a failure, and the unusable credential is signalled to the password manager
- Passkey setup now says whether an authenticator refused to derive a key, claimed support and returned nothing, or simply had its prompt dismissed
- Turn off encryption is now a red destructive button instead of a link-style text, matching the Delete account action

### Added

- Zoom below 0.3 collapses every folder card to its one-line pill (level of detail): child rows drop away with the zoom and return when you cross the seam again, connectors re-anchor to the pill, and the pill's chevron zooms you in past the seam instead of writing collapse state: your own collapse choices and exports are untouched
- Landing page FAQ section: the questions and answers live in the database (faq_items) and can be edited without a deploy
- Blog listing gained the same left-hand index the docs page has, so a post can be picked instead of scrolled to
- Pricing page: Free, Pro and Enterprise, with the Pro price in USD, GBP, EUR and INR, an introductory price and a yearly plan at ten months for the price of twelve
- Contact form on the pricing page: enquiries go to the inbox with the sender in reply-to, so no address is published
- Export Changes: a script that replays the edits you made in the graph (renames, moves, new folders and files, duplicates) onto the folder you imported. It checks the folder first, stages the moves so swaps and cycles work, and asks before it deletes.
- Export Changes now replays edits inside an archive: import a zip, rearrange it in the graph, and the script applies the changes to the zip itself with 7-Zip (renames, moves, new entries, deletions). Archives that 7-Zip cannot rewrite (RAR, multi-volume, self-extracting) are left untouched, and a zip expanded inside a folder import is skipped with a note.
- The archive replay script no longer needs 7-Zip: when 7-Zip is missing it offers to install it (showing the exact command, and printing it again if the install fails so it can be run by hand), and otherwise falls back to a Python 3 program that travels inside the script and rebuilds the archive atomically with the standard library. The folder replay needs neither: it never looks for an archive engine.
- Compress a folder card into a .zip and extract an archive back into a folder from the context menu; Export Changes replays both directions and moves entries across the archive boundary
- Referral program: every account can create a code in Settings → Account and share it; a new account that signs up with the code gets a month of Pro, and the code's owner earns a month for each referral. The grant expires on its own (profiles.pro_until), so no cleanup is needed.
- End-to-end encryption for saved graphs: passphrase setup with one-time recovery code, remember-on-device, passkey unlock (WebAuthn PRF), bulk encrypt/disable, and Settings -> Account panel
- E2EE share links: per-share key in the URL fragment (#s:<id>:<key>), encrypted invite emails, client-side path stripping and card metadata, and a gallery listing block for encrypted graphs
- Passkey sign-in: one passkey now both signs you in and unlocks your encrypted graphs, and it is the primary button on the sign-in form
- Passkeys are now added from Settings -> Account, without turning encryption on; they sign in first and only seal the account key when encryption is unlocked
- New accounts are offered a passkey as part of signup, so first sign-in can be a tap instead of a password
- **Voucher codes**: a code from a promotion, a sale or an event now adds Pro time in **Settings → Account → Redeem a voucher**: one redemption per account per code, months that stack on existing Pro, and an operator-side ledger of who redeemed what.
- **Voucher receipts**: redeeming a voucher now emails the code, the months added and the date Pro now runs until. A voucher that only extends an existing Pro account (or lands on a Team account, where nothing is added) is no longer silent, and one redemption sends exactly one email instead of a generic plan-change note.
- **Referral receipts**: a successful referral now emails both sides (the person who used the code gets "ABCD2345 applied) 1 month of Pro added", and the code owner gets "Someone joined with ABCD2345: 1 month of Pro added" (never naming who joined). Both name the new end date, so a referral that only extends an existing Pro account is no longer silent.

### Performance

- Zooming across the LOD seam stays smooth on large graphs: the pill flip is deferred until the zoom animation settles and runs in a transition, pill-size dimension reports are dropped instead of written back (that store → render → re-measure loop was the multi-second stall), only painted folders re-measure once the DOM settles, the dimension merge looks changes up in a Map instead of scanning nodes × changes, and collapsed pills skip the child-row sort they throw away

### Security

- The crawl guard now recognises IPv4-mapped IPv6 addresses in the form the URL parser actually produces (`[::ffff:169.254.169.254]` arrives as `[::ffff:a9fe:a9fe]`; the old check only knew the dotted form), and refuses 6to4 and Teredo, which tunnel an arbitrary IPv4 address through a relay. Without it, a localhost or cloud-metadata address wrapped that way passed as public.
- Turning off encryption and deleting your account now both ask twice: a confirmation dialog plus your passphrase (or recovery code) and your account email respectively, so neither can happen from a stray click

## [0.9.0] - 2026-11-08

### Security

- Dependency security sweep: bun audit 98 → 0: next 16.4.3, react/react-dom 19.3.1, uuid 11.1.1, happy-dom 21.0.4 upgraded; 14 transitive advisories cleared via package.json overrides (ajv, nanoid, postcss, browserslist, js-yaml, @babel/core, zod, minimatch, brace-expansion, picomatch, flatted, defu, effect, deepmerge-ts, source-map-js, @humanfs/node, baseline-browser-mapping).
- Crawl endpoint hardening: POST /api/crawl now rejects private, loopback, link-local and metadata addresses (root URL, redirect hops and discovered links) and rate-limits requests per client, closing the SSRF gap in the server-side crawler.
- Local path APIs (/api/open-file, /api/open-folder, /api/list-directory, /api/resolve-path) are disabled in production builds with a 403; opt back in for local standalone use with ENABLE_LOCAL_PATH_API=true.
- API 500 responses return a generic "Internal server error" in production and log the detail server-side instead of echoing database/provider error text; non-production keeps the detail for debugging.
- Baseline security headers on every route: X-Frame-Options: SAMEORIGIN, X-Content-Type-Options: nosniff, Referrer-Policy: strict-origin-when-cross-origin.
- Share links no longer publish local filesystem paths: the stored local root and any absolute node/symlink paths are stripped from share payloads (hash and DB shares, plus existing rows on read), and share IDs are lengthened from 8 to 16 URL-safe characters (~96 bits).

### Changed

- Dependency wave C: within-range refresh of 49 packages (radix suite, supabase-js/ssr, @xyflow/react, react-day-picker, zustand, eslint chain, ...): 58 → 9 outdated, the 9 being major-only holds (prisma 7, stripe 23, lucide 1, eslint 10, ...). The refreshed react-hooks rules surfaced render-phase ref access: GraphGallerySection now keeps its fetch results in state (dropping the x/y dep hack), GraphCanvas' #285 stamp cache and TutorialDialog's run-once guard carry scoped, justified disables.
- Text is legible everywhere: the 236 hardcoded 8-11px sizes across 44 files became a rem-based 11px floor (new `text-2xs` token driven by a `--ui-scale` root font-size), uppercase headings below 12px dropped to sentence case, two micro-labels gained weight, the Settings dialog is 600px so all five tabs fit on one row without scrolling, and SVG/PNG export text matches the canvas sizes again
- The header wordmark is plain theme text again (white in dark, near-black in light) instead of the orange gradient it had picked up; the now-unused .text-gradient-fewer rule is gone
- PNG's export control tells the truth: the 'Quality' percentage was always the raster's pixel scale (1x-2x), so it is now labelled Resolution with an explicit 1.6x-style readout, and the slider no longer offers the dead positions below 1x that could not change the output. One shared mapping drives the panel and the exporter.
- The app renders in the Geist it already imported and preloaded: next/font's variable sat on <body> while Tailwind's preflight only ever reads --default-font-family on <html>, so every page silently fell back to the system stack (the woff2 files were fetched and never drawn). The Settings dialog grows 44rem to 47rem to keep its six tabs on one non-wrapping row in the real face.
- Added AI-generated code disclaimer to README.md, SECURITY.md, and privacy policy. Updated privacy policy with security hardening section.
- Plan-change, invite and digest emails now send from fewer <updates@fewer.directory> instead of the unverified contact.fewer.directory subdomain, which Resend was rejecting (the root domain fewer.directory is the verified one); .env.example and the deployment doc record the sender and how to push it (env-sync)

### Added

- Interface scale in Settings → Appearance: Auto / 100% / 125% / 150%, one multiplier for text, spacing, icons and corner radii that persists with your other settings; Auto follows the window (100% under 2000px, 112% from 2000px, 125% from 3000px) so a large screen is readable without anyone hunting for a setting, and an inline --ui-scale on <html> applies it before first paint
- New Settings → Accessibility tab (available on every plan, every screen): interface scale Auto/100/125/150%, high contrast (also honoured from the OS increased-contrast setting), solid surfaces (also from reduced transparency), colour-blind-safe tag palette + tag initials that repaint canvas and exports without touching stored colours, reduce motion on top of the OS setting, larger hit targets and a heavier focus ring, a skip link that lands on the workspace, and an sr-only live region that announces the card under arrow-key navigation; the Custom Theme Editor now shows a live WCAG ratio per colour slot with a one-click Fix
- Plan-change emails: the account owner is emailed whenever their plan changes (free/pro/team), whether the change comes from Stripe checkout or an operator updating profiles.plan in the database: a DB trigger records the change, an instant Supabase webhook and a 15-minute cron sweep both run the shared Resend job, and docs/plans + docs/accounts describe it

### Fixed

- PNG/SVG image export no longer silently fails: the exported scene declared the "xlink" namespace it uses (it was copied from public/logo.svg without it), so rasterizing works again for anyone whose export carries the watermark: signed-out users included, where branding is forced on. A raster that still cannot be decoded now raises an error toast instead of a success toast with no file.
- PNG export no longer vanishes on very large graphs: the raster now retries at a canvas size the browser actually accepts instead of handing back nothing, and when it has to step down below the requested Quality the export note says so.
- PNG export text is set in the app's font again: an SVG rendered inside an <img> cannot fetch webfonts, so exported cards quietly fell back to a system sans while the canvas showed Geist. The export now embeds the matching @font-face as a data URI (same-origin fetch, fails soft when unavailable), which also makes the downloaded .svg carry its typeface and open correctly offline.
- Clicking a search result now reveals it (and its hidden ancestors) even when it is hidden by the active view's Hide Files layer or another per-view hide layer, so the canvas zooms to it instead of nothing: search selection outranks every hide mechanism, and the result's hidden badge now reflects the view's effective hidden set.
- Clear Canvas confirmation button label is readable again: the destructive button carried both text-white and a trailing text-muted-foreground, and cn()/tailwind-merge keeps the last colour class, so the label rendered muted grey on red (~2:1) instead of white (~5:1)
- Plan-change email cron actually runs now: scripts/plan-change-notify.ts was never committed because scripts/* is gitignored (all three scheduled runs failed with 'Module not found'), so production rows only ever delivered via the webhook; the script is tracked with a .gitignore exception
- Settings dialog no longer clips its tab strip at any tier: the dialog now matches the Import dialog's width (sm:max-w-xl, 36rem), so its strip (up to eight tabs ≈820px) is wider than the dialog by design and is reached by scrolling it horizontally (vertical wheel over the strip scrolls it sideways, gliding smoothly, with the scrollbar hidden); the e2e proves every far tab stays reachable for both the six-tab guest and eight-tab Pro sets

### Performance

- Hidden Cards panel now renders at most 300 rows on large graphs, with a 'Showing X of Y rows' footer so the rest stays reachable via search (was one row per hidden root: ~190k DOM nodes at 25k cards)
- Large graphs open far faster: the canvas no longer force-mounts every card on first paint (React Flow now culls to the viewport using seeded first-paint geometry), and the minimap is painted as three paths instead of one DOM node per card
- Cards re-render only when their own children change: per-child rows/counts are derived with referentially-stable selectors, per-card height lookups no longer scan the whole node list (O(1) instead of O(N) per store write), and the canvas scope carries a content-stable hidden set instead of a rebuilt-per-write visible set
- Perf harness lands with CI regression gates: deterministic fixtures (perfFixtures.ts), a perf:bench script, and perfBudgets.test.ts guarding the open path, child-row derivation (slot map), indexed height lookups, the path-painted minimap, and the hidden-cards row cap
- Context menu content now mounts only while the menu is open, so an unrelated store write no longer re-renders every card's menu or eagerly recomputes parent/child checks and descendant walks (the last T-240 ceiling)

## [0.8.0] - 2026-10-28

### Changed

- The Plans docs page is hidden while self-serve billing remains untested (BILLING_ENABLED stays off); in-app plan-limit messages no longer link to it (migration 0028)
- Docs now state that OS integration is off in the web build (Open in File Explorer, Open File, OS drag-and-drop import, File System Access picker), and the deployment guide documents the LOCAL_FS_FEATURES build flags
- Deployment guide documents the Stripe billing variables (off by default), NEXT_PUBLIC_HOME_URL and NEXT_PUBLIC_WEB3FORMS_ACCESS_KEY, and the Advanced Crown Shyness setting is documented
- UI copy now says cards instead of nodes everywhere user-facing: hidden-cards chip and toasts (N cards hidden/restored/removed), Show All reveal toast, Children hidden toast, export toast and blocked-image hint, H/Shift+H hide toasts, Alt+P unparent/parent toasts, URL import loaded toast, shortcuts dialog (Rename selected card, Open add card dialog), Add-node duplicate-name warning, bug report Node Resizing category, and the theme editor Selection Ring description.
- Tag filter now hides folders too: a folder disappears when neither it nor any file inside it carries a selected tag, while folders that contain a match stay visible as structural anchors
- Primary (graph) area is locked to Graph View: the editor-type header dropdown is removed from it, `setAreaEditor` refuses to change it, and saved layouts with a non-graph primary are normalized back to graph on load
- Corner-drag split grips now appear on all four corners of every panel area: drag from any corner toward the interior to pull off a new leaf in that corner's direction (left from left-hand corners, right from right-hand, top from the top corners, bottom from the bottom), and drag outward to merge
- The relayout action is renamed Rearrange -> Organize everywhere (sidebar, Layout panel, Alt+R label and toast), and Organize is added to the canvas context menu (Select All -> Organize) so the tree can be re-flowed from a right-click on empty canvas
- Each panel view keeps its own 50-step undo/redo history; undo acts on the view you last interacted with
- Crown Shyness is a much stronger effect across its range: sibling-subtree gaps scale harder with depth and size, so 0 to 3 is roughly +28% spread top-to-bottom and +71% left-to-right against about +10% before: the ends of the slider are visibly different now. The top of the range is capped: 3 lands where 2 used to, because full strength spread a wide graph further apart than is useful to read
- The Crown Shyness slider responds on a curve instead of linearly: 1 (the default) keeps the spacing a default canvas has always had, while 2 is clearly looser and 3 opens the tree right up: as far as the range goes, since 3 is the cap. A linear response gave the same top end but inflated every default layout, and the initial fit clamps its zoom, so the far side of the tree was pushed outside the viewport (where React Flow culls it): the canvas looked like it had lost cards
- Alt+Shift+P (unparent) now detaches only the top-most selected cards and records a single undo step, matching the batch Unparent menu action
- Auth and Settings dialogs now share one validation module (src/lib/fewer/authValidation.ts): the auth form rules (email vs username, password policy, confirm) are pure and unit-tested, and the dialog submit path is split per mode (magic link, reset, sign up, sign in) behind one shared loading/error handler
- Delete and move now collect descendants through the shared getDescendants helper instead of three hand-rolled breadth-first copies (store slice and its test), and the singular showSubtree path gains real store-level test coverage
- Crawl and OS path resolution split into small documented helpers: crawlTree is a flat orchestrator (fetchBatch / attachEntries) and resolveLocalPath delegates to a fast root match plus a budgeted BFS; tree ordering is now a single shared helper (src/lib/fewer/treeSort.ts) instead of seven hand-rolled folder-first comparators: behavior unchanged, with new crawl budget and tree-order tests
- Two module import cycles are broken: Tag now lives in types.ts (re-exported from tags.ts), and the panel-area primitives (AreaEditor, PanelArea, createArea, generateAreaId and their width defaults) moved into panelTree.ts with panelLayout.ts re-exporting them: so types.ts no longer imports tags.ts and panelTree no longer imports panelLayout, while every existing import site keeps working unchanged. The server-side GitHub tree assembly is now a documented buildTreeEntries helper, the legacy localStorage-to-sessionStorage graph lift is a named liftLegacyGraphIntoSessionStorage, and view-settings sanitising shares one stringIds plus sanitizeSubtrees helper instead of five inline filters. Behavior unchanged.
- Three more duplicated blocks are now named single-purpose helpers: the exported SVG edge markup plus its ancestor-path highlight is renderEdgesHtml in graphRenderer.ts, the save dialog reset/refresh/confirm path is finishSave sharing a closeSaveDialog with the no-changes branch in SavedGraphsPanel, and the share success path is applyShareResult in ShareGraphDialog. The saved-graphs API records its history snapshot through one snapshotHistory helper for both the update and the insert branch instead of repeating the retention-window guard. Behavior unchanged.
- Every per-view Hide Layers object is now built by the exported emptyHideLayers constructor instead of seven hand-written literals: the two v1-to-v2 migration branches in collectViewSettings, the v2-to-v3 upgrade in mergeViewSettings, and folderSlice's seed-on-write, Hide Children, Hide Files and Reveal All paths. An unused VALID_KEYS set was dropped, and two tests now pin the legacy-field precedence those migrations depend on. Behavior unchanged.
- The tag-ring outline geometry is now one ringGeometry helper in tags.ts instead of being inlined inside buildTagRingGradient. The gradient string it produces is byte-for-byte identical (all eight gradient output tests pin it unchanged). Behavior unchanged.
- The canvas tag ring and the exported tag ring now paint from one shared contract in tags.ts: TAG_RING_WIDTH drives both the canvas band width (applied inline, no longer hardcoded in globals.css) and the exported ring stroke, and tagRingColors decides which tags are painted and in what order for both renderers, so the two can no longer disagree. A node whose tag registry is empty no longer paints a fallback-grey ring, matching the exporter, which already painted nothing.
- Color luminance and hex parsing are now one shared contract in themeColors.ts: the exported luma / lumaHex / isLightRgb replace six copies of the BT.601 formula (two in themeColors, three in themeSlice, one in use-dark-background) and nine hand-rolled hex-to-rgb parses, and parseLegacyColor no longer re-runs the hex regex before calling hexToRgb. The new form is exact at integer greys, where the old 0.299 form drifted one ULP (#808080 read as 127.99999999999999), so the 128 surface midpoint and the 140 primary-foreground cutoff resolve identically for every color. computePrimaryFgFinal drops its dead foreground-contrast scaffolding (a four-branch ternary that always returned white) plus the fg and isLight arguments only that dead code read. Behavior unchanged.
- The custom-theme to shadcn/ui variable map is now a pure function in themeColors.ts: deriveShadcnVars, computePrimaryFgFinal and the PRIMARY_FG_LUMA_THRESHOLD constant moved out of themeSlice.ts, which now holds only the DOM writes, and the map is covered by tests pinning the dark/light card and muted offsets, the border tints, the accent opacity passthrough and the 140 primary-foreground cutoff. Behavior unchanged: the pre-move and post-move implementations were diffed over every integer grey, invalid inputs, opacity extremes and 5,000 random themes with no differing variable.
- Both show-subtree actions now share one reveal walk (walkSubtreeReveal in graphSlice.ts): showSubtree's hand-rolled breadth-first copy of collectShowSubtrees is gone, and the single difference between them -- the singular action always seeds the card the user clicked, so an already-visible folder still reveals hidden children beneath it -- is now an explicit seeding rule at the call site instead of a second traversal of the same edges. Behavior unchanged: both paths were compared against the removed implementations over 500 random graphs each (orphan nodes, hidden roots, overlapping hidden/independently-hidden sets) with no differing reveal set, and the singular path gains coverage for the visible-root and visible-descendant walk cases.
- Every parent-id index is now built by one helper: parentMapOf(edges) in src/lib/fewer/validation.ts, the inverse of the existing childrenMapOf. Seven copies of the same two-line child-id-to-parent-id loop are gone (two in hiddenGroups, one in the reveal helpers, four in the graph slice), and the last-edge-wins tie-break for an imported fan-in is now documented and pinned by tests. Behavior unchanged.
- The Settings dialog's decisions moved into one tested module (src/lib/fewer/settingsModel.ts): profile responses are normalised defensively (unknown JSON cannot corrupt the account tab), the unsaved-changes check and save body share one normalisation rule, the saved-graphs/watched-indexes meters share one meter calculation instead of two hand-rolled copies, the tab strip is derived from a visibleTabs() rule (documenting why the Advanced tab is desktop-only unless advanced mode is on), and the edge-stroke/theme option lists and minimap bounds follow. Behavior unchanged; the dialog renders the same tabs and meters in the same order.
- Pure display helpers (handle positions, file icons, size formatting, provider labels, rename selection, folder child counts) moved out of CustomNode into a tested nodeDisplay module
- Graph import/merge plumbing (edge sort, deselect-and-merge) extracted from graphSlice into importMerge with regression tests
- Legacy view-settings migration logic extracted into migrateLegacyHideLayers; viewState precedence now regression-pinned
- Added a DOM-based component test suite (SettingsDialog interactions) running on happy-dom via bun --preload
- Connection-path rewriting is now one tested module (pathRewrite.ts::rewriteConnectionPaths) that owns both the path rewrite and its undo/redo payload, so the graph slice only validates, creates the edge and updates the store; the rewrite rules and raw-import edge cases have their own bun test. Behavior unchanged.
- Large-folder auto-hide, display-depth and category hide sets now come from pure helpers in importMerge (computeImportedHideSets, computeLargeFolderHiddenIds, computeDisplayDepthHiddenIds) instead of being inlined in setGraph, with unit coverage over the layering rules. Behavior unchanged.
- The step-3 import dispatch is one tested runImport helper in importAction.ts instead of a switch inside the dialog: it picks the origin's action, wires the URL context (watch only when requested, truncation read from the hook snapshot) and prefers the fetch hook's own error over the runner's generic one. 12 bun tests cover the contract.
- The origin-to-card icon map is shared between the step-1 grid and the step-3 summary header instead of being written out twice, so the two steps cannot drift apart. Behavior unchanged.
- View-settings sanitising now reads its recognised fields from one type table instead of eleven typeof branches, and a test pins each row in both directions, so a new per-view option is one table row rather than another branch. Behavior unchanged: the pre-change and post-change implementations were diffed over ~3,400 generated inputs with no divergent result.
- Split graphSlice.ts monolith into src/store/slices/graph/ sub-slices (core, nodes, structure, hideShow) with graphSlice.ts as thin wrapper; no behavior change
- Settings → Account profile save now re-checks the live profile just before writing, skips the request when the server already matches the edit, and re-syncs its baseline after a failed save so retries start from server truth
- UI copy now says connections instead of edges everywhere user-facing (section title, export summary, share dialog, right-click menu, toasts, Power User canvas settings); internals, saved-graph format and CSS/theme keys keep edge names
- Account dropdown now shows avatar with initials, display name, and actionable menu items (Account settings, Your saved graphs, Upgrade to Pro / Manage subscription when billing is enabled, Sign out) instead of a non-interactive name and Sign out only
- Docs clarify how the account avatar is chosen: the Google/GitHub profile photo, otherwise initials: there is no avatar upload by design
- Tier model (tiers.ts): client-side guest/free/pro vocabulary with a declarative feature→min-tier table, replacing scattered boolean gates
- Dockable workspace (panel splits, corner grips, section drag-to-dock) and all interactive tag UI (tag panel, tag menus, tag filter) are now Pro-tier features; guests and free accounts get the default single-canvas layout
- Phase 2 tier migration: settingsModel.visibleTabs, SettingsDialog, ExportPanel, ShortcutsDialog, ShareDialog, WatchedIndexesPanel, ThemeEditorDialog, use-settings now use tier from the store instead of scattered auth reads
- Phase 2 continued: SavedGraphsPanel (14 user reads), KeyboardShortcuts (ctx.user removed, tier via getState), ThemeGallerySection (galleryPublish gate), use-watch now use tier
- Toolbar undo/redo block now uses can(historyTools, tier) instead of advancedModeEnabled
- Phase 2 advancedModeEnabled sweep: GraphCanvas, graph/core.ts, use-canvas-dash-clock, SettingsDialog (AppearanceTab + AdvancedTab), Sidebar, CanvasContextMenu now use can(feature, tier) from tiers.ts. Added graphAnalytics to Feature union.
- Phase 2 complete: remaining advancedModeEnabled sites migrated: CanvasToolbar, CustomNode, ImportOriginStep, ImportOptionsPanel, ImportFlowDialog, DockAreaContent, ExportPanel cleanup, sectionRegistry simplified. Only intentional vestiges remain: LayoutPicker prop interface, FewerApp derivation, userSettings persisted field, sidebarModel (test-only).
- Sidebar section reorder now animates with a smooth ease-out curve (180ms, matches section expand/collapse motion)
- Unified email shell for all outbound emails (auth, digest, invite): shared dark design, fewer.directory wordmark, orange CTA, table-based Outlook-compatible layout. Supabase auth templates generated from the same source to prevent drift. New emailTemplate.ts + gen-email-templates.ts + tests.
- Gallery publishing no longer requires a profile name/username to toggle on: entries without a profile show as Anonymous with a non-blocking hint in the share dialog
- Docs, blog, 404 and password-reset pages now share the site header and footer from the main page (Features / Gallery / Privacy / Docs / Blog + Launch the app): DocsLayout dropped its own minimal navbar so every non-app page has the same navigation; the app at /app keeps its own GlobalNavbar
- PRs now reference their task's GitHub issue automatically: `pr-metadata` writes a bare `Fixes #<issue>` line for every task row (a closing keyword sharing a line with prose is only a mention), and the new required `Link issue + metadata` check fails a PR that does not: so a PR cannot merge with its task's issue unreferenced. GitHub only turns the keyword into a real Development-sidebar link on PRs targeting the default branch, so on `dev` the last step stays a one-click manual link and the check reports it instead of blocking.
- README refreshed against shipped behavior: the privacy note now lists the opt-in network calls (GitHub/URL/Internet Archive imports, linked cloud accounts, optional account, watch digests, on-demand archive engine) instead of claiming a single GitHub call, user-facing copy says cards and connections rather than nodes and edges, the docs/blog seeding step is described via scripts/gen-seed-content.py reseed migrations rather than 0021 alone, and import progress feedback is documented, the canvas context menu lists Organize, and ROADMAP marks symlink handling as shipped
- Docs no longer name controls that do not exist in the app: 'Add Child Node' -> 'Add Child Card', the canvas menu's 'Show All Cards' -> 'Show All', 'Set as Parent' -> the Alt+P 'Parent selected cards' action, and the Appearance toggle 'Animate Selected Edges Only' -> 'Animate Selected Connections Only' (migration 0050 reseeds the content_pages copy)
- Docs sweep: every content/docs page now says cards and connections where the app does (editing, graph-features, shortcuts, settings, sharing, theming, import-export, cloud, accounts, deployment, getting-started). Headings follow - 'Node Types' is 'Card Types', 'Node Resizing' is 'Card Resizing', 'Adding Nodes' is 'Adding Cards' - and the Settings table quotes the real 'Width'/'Height' labels under Card Metrics instead of invented 'Node Width'/'Node Height' names. Node.js, the Chrome/Edge browser names, geometric panel edges and the --fewer-edge CSS variable keep their own words (migration 0051 reseeds the content_pages copy)
- Archive is no longer its own import origin: the File origin's picker now accepts archives too, and picking one switches the panel to archive mode (the chosen file and its size replace the format tiles and paste box). Step 1 has four origin cards instead of five; the archive reader itself is unchanged, and the folder-import Look Inside Archives option is unaffected
- The File origin's format is now detected from the content instead of chosen. One paste box (and the upload path, which previously sniffed only the extension) auto-detects JSON, ASCII tree, shell script, CSV and DOT, and a chip reports the mode and what was found (Auto: CSV). If detection gets it wrong, Change reveals the format tiles, plus Auto, which returns to detection and stays highlighted while auto is in force, and your override is kept for that file even as you keep editing it. This fixes a real mismatch: pasting JSON while the ASCII-Tree tile was active parsed it as a tree. The format tiles are gone, so the panel is no longer gated on advancedFormats
- Standalone app boots straight into the graph canvas (no marketing landing), has **no sign-in UI**, and turns every server-dependent surface off (cloud saved graphs, share links, galleries, cloud/URL import, watch, version history, billing): gated by one `cloudFeature()` map. The saved-graphs panel is always local in the desktop app: pick a library folder to save projects there.
- Standalone tier model: the desktop app derives its tier from the **license only** (never the guest/account path), so power-user UI (advanced mode, custom themes, tags, metrics, batch actions) is available without a license, while **saved projects, preview, docking, and unbranded exports stay license-gated**. App settings are localStorage-only in the standalone: no settings sync calls.
- Desktop standalone (T-101): local-first stores: graphs save as .fwr documents (legacy .json libraries still readable; dropped-in files are scanned in), named themes as .fwtheme files in <library>/themes, ~/Documents/fewer created automatically on first run, Export gains a 'Fewer graph (.fwr)' format, and Import accepts .fwr files.
- Desktop standalone (T-102): URL and GitHub import now work without the Fewer server: a GET-only host_fetch bridge in the main process (no CORS, 10s timeout, 10MB cap) drives the same client-side crawl/tree builders the server routes used; the shell's import dialog shows the URL origin (cloud connectors stay off).
- Desktop packaging (T-103): macOS dmg + zip and Windows nsis + portable join the Linux builds: all unsigned by design (mac: identity null, no notarization; Windows SmartScreen flags the download). CI's package job is now a 3-OS matrix running the Electron smoke on each runner before packaging; icons derive from public/logo-512.png.
- Standalone docs (T-104): the desktop app's in-app docs are now a shell variant: web-only pages (accounts, cloud, pricing, legal, PWA, deployment) are excluded, a new app-only 'Fewer Desktop App' page documents the local library, .fwr saves, themes and licensing, marketing chrome is stripped from docs pages, the Settings → Documentation link opens in-app, and blogs are removed from the standalone entirely.
- Canvas context menu: the per-leaf view toggles (Show/Hide Files, Show/Hide Minimap) now sit below the action cluster instead of directly under the View heading, with Show/Hide Files listed first
- Group frames now follow what each canvas actually draws: the box hugs the visible members (with a **3 of 5 cards** count when some are hidden), a collapsed group keeps its pill, and a group whose members are all hidden draws nothing: recover them with Show All.
- A collapsed group pill now looks like a collapsed folder card: a card-sized rounded shell with backdrop blur, an icon tile, the group title and a plain card count (it no longer reads '0 of 2 cards' or sits on a near-black strip), all driven by new group theme tokens. Selection rings on group frames use the shared card ring.
- Group membership is legible at a glance: hovering or selecting a group frame rings each of its member cards (so the box no longer needs to enclose them to show ownership), counts read members rather than cards, and the group menu offers Include N cards inside when a re-flow parked non-member cards fully inside the box: one click, one undo step.
- FWR export is now a full Fewer graph document: cards with their positions, the graph's tags and its canvas groups, so re-importing it restores the graph exactly as saved
- Import reads a Fewer graph document (.fwr) as a snapshot: ids, positions, tags and groups are restored, and the import filters do not apply to it; older reduced .fwr payloads and legacy .json library files are no longer read, so export the graph again as .fwr to bring it back
- The desktop app ships with Pro completely absent, not locked: one build switch (NEXT_PUBLIC_LICENSING_ENABLED, off by default) pins the shell tier to free so a licence file and ?tier=pro both do nothing, drops the License tab from Settings, and removes every upgrade path or "activate a licence" copy, and the local graph library (saving projects to your own folder) is now part of the free app
- Home page refresh: the export count is 8 formats (the .fwr document counts), the copy says cards instead of nodes and GitHub instead of a generic "Git repo", the feature grid leads with canvas groups and covers the real import story (archives read in place, Internet Archive, CSV/DOT) plus the community gallery, a fresh hero screenshot replaces the two-month-old one (regenerate any time with bun scripts/marketing-shot.ts), /welcome redirects to the canonical home instead of duplicating it in the sitemap, and the nav Features link stays on the page
- No more em dashes in user-facing text: every string the product shows (toasts, dialogs, panel copy, tooltips) and every page the site serves (home, docs, README) reads in plain sentences, with the wording reworked rather than mechanically swapped wherever a straight substitution read badly
- Marketing home page rebuilt: an interactive mini-canvas hero on the app's own dot grid, a tree-vs-graph comparison of the same folder, a collapsible group demo, a three-step how-it-works, and a dot-grid backdrop with a feathered pointer highlight
- Home page preview cards are now the real canvas cards at their true size (same dimensions, header with path, inline children, item counts, category icons and formatted sizes), with animated dashed edges and a preview that scales to fit its container the way the canvas zooms
- Home page polish: preview graph scrollbar hidden, dot-grid backdrop at a uniform 60% opacity across every section (per-section background veils removed), and section separator lines dropped.
- Marketing home polish: the four capability cards are all the same height with centered 150px visual bands (chips centered, learn-more row left-aligned, bullets switch to two columns with the cards), the group demo toggles from its own frame header instead of a loose button, section veils and rules are gone so the dot grid runs unbroken at 60% opacity, and the hero preview hides its scrollbar
- The marketing home shows the sample graph exactly once: the hero is now a text-only headline over the dot grid, and the accent-swatch demo moved into the tree-vs-graph comparison header; the capability section's four short items sit in one compact strip under the cards instead of a second 2x2 grid
- The home page's canvas is now the hero: full-bleed on the dot grid with the headline and CTAs in a compact bar, the tree/fewer toggle and accent swatches moved into a floating View panel, and one feature at a time explained in an inspector panel with the app's own title-bar chrome. Twelve features are demonstrated on the graph itself (plan-first shell export, canvas groups, batch actions, wildcard rename, keyboard-first, organize, import, 8 export formats, watch, themes, share, tags) and grouped in a two-tier rail under Arrange & edit / Watch & connect / Look & share. Nothing auto-advances, so there is no pause control.
- The home page's feature card no longer closes with an X or sends you to a docs page when you press Try it: it carries a play/pause for the feature tour (which walks all twelve features every 5 seconds, parks itself under reduced motion, in the tree pane and when the tab is hidden), arrows to step through them by hand, and a Crown Shyness dial that is now the app's own slider - dragging it re-flows the demo tree on the canvas behind the card
- On the home page the canvas controls moved out of a panel floating at the right edge of the window into a View toolbar above the canvas, in the same column as the headline and the feature card; the tree view is now a captioned block sitting exactly where the canvas does instead of stray text at the left edge of the page, and the feature card's contents are padded and capped so long proof rows wrap instead of running under the border
- The home page's demo canvas IS the feature index: a folder card for each of the three rail groups and a file card for each of the twelve features, with the card's id as the feature's id - so hovering a card tells exactly that feature, because they are the same thing, not because an anchor map claims `package.json` "demonstrates" exporting. The twelve pinging sparkle pins and the single feature tag that replaced them are both gone; the one marker left is the app's own active outline on the current feature's card, and once the reader engages, everything else dims. The `tree` pane shows the same catalogue as text
- The home page's tree view centres its caption and tree text in the pane instead of hugging the left of the centred column - the block now reads as one centred column on the same axis as the canvas, with the tree's own columns still aligned
- Home demo canvas: feature cards are single-line (no redundant folder sub-line), and the root plus the active card's parent folder stay fully saturated while the rest dims, so the folder structure is always readable
- Home privacy and open source sections: 'Your data stays yours' with heading, intro and the Read the Privacy Policy action in a left column, vertically centred against a bento right column - the local-first claim as a full-width hero card beside its shield, the authentication claim in a display word paired with the cloud claim, the tracker and digest statements paired, the hosting-log line as a full-width footnote, and the three mono stat badges (0 trackers, local, AGPLv3) closing it as a band; every card lands on one of two edges and the section stacks below xl. The closing 'Open source' band carries View on GitHub and Launch the app.
- The interactive hero canvas now sits inside a frosted window chassis whose title bar holds the View controls, with an ambient accent glow behind the active card, a halo on the graph's root folder, port pings on the active card, and deeper dimming of the cards you're not reading.
- The home page's feature inspector reads as one card instead of a panel with a chip rail floating under it: the three feature groups are now the card's footer band, on the body's own inset, so the group headings line up with the headline instead of hanging on the card's border - and the empty band under the card is gone. The body itself is 187px instead of 241px tall - the proof band is the measured height of the tallest proof (112px, with the group demo tightened to fit) rather than a round 150px - with less padding, a mono group kicker above the headline, and the proof in its own framed column.
- The home page opens on a full-screen hero carrying five rotating messages (see a folder, find a file, understand it, fix a mess, watch a folder for changes) that start on load, park under prefers-reduced-motion, hover and focus, and can be stepped or paused with real buttons; the demo canvas is the screen below, and scrolling back up re-centers the promise
- The home page feature rail is rewritten in plain language for a first-time reader and trimmed from twelve features to ten, grouped as See your files, Shape it and Keep & share: Search everything (including files still inside a zip) and Save & share (sign in to reopen graphs on another device) are new, Batch actions and Wildcard rename merge into Batch edit, and export and tags move off the rail so the 8-format and Pro-tag claims now live in the README and the page metadata
- Home page title and meta description are rewritten for a newcomer: the promise is what the folder does for you, and the phrase "interactive graph" stays in the description, the demo section's lead-in and the docs rather than in the hero
- The home page scrolls with Lenis (smooth wheel and trackpad easing on the marketing pages only, native for touch and under prefers-reduced-motion), the hero carousel starts its clock on load instead of waiting for a scroll, and the first scroll takes the reader straight to the feature playground, and its controls gained prev/next arrows plus a timer bar inside the active dot that fills over the same 15 seconds the message holds and freezes with the clock
- Group collapse is now per-view state, mirroring folded folders: collapsing hides the cards only in that view (other panel views keep the frame), Ctrl+Z no longer reverses a collapse (the other group actions still are undoable), and saved .fwr documents no longer carry the collapse flag: a document saved before this loads with every group expanded. A collapsed child group also survives its parent expanding
- The home page privacy bento withholds its claim for one hover: each card (Zero, cloud connections, trackers, watch digests, server logs) shows its title centred and a size up at rest, then the title slides to the top and steps down while the claim fades in underneath - one 400ms ease-in-out for the whole reveal, and the card never changes size doing it (touch screens show everything at rest); the bento itself is scaled up - more inset, 16px claims, h-8 chips, a bigger display word and stat band
- Sidebar sections and settings rows now explain themselves on hover: every sidebar section and every wordy settings row carries an info icon - the affordance the export formats already had - whose tooltip holds the sentence that used to sit under the control, so the panels read as controls instead of prose. The sentences leave the panel but not the DOM: they stay as screen-reader text wired to their control with aria-describedby, and the section tips sit outside the section header so hovering one never opens it
- The marketing demo now opens on the tree view, with a hand-drawn squiggle annotation that draws itself and points at the View toggle ("see the difference!") teaching the tree vs. graph comparison; it retires once the reader has compared, and the feature tour cycles the inspector on both panes
- Shared links now unfurl with a branded Open Graph card (public/og.png, regenerated by scripts/og-card.ts): link previews show the mark, name and headline instead of bare text, and the export badge and emails link to fewer.directory (the previous default was the stale fewer.direct); the logo copies embedded in exported SVGs and emails are pinned to their source assets by a drift test
- Auto-hide Limit now caps each folder instead of emptying it: a folder shows its first N children (N = the limit, default 10) in the canvas sort order and hides the rest, cascading through every visible folder: including folders revealed by hand, which come up with their first N children and leave the rest for one-by-one reveal. Manual reveals stay on top of the cap, changing the Sort re-picks the visible N, and reveal toasts/reporting count only what actually stayed hidden
- Tagging unified: selecting cards and right-clicking now opens the same **Tags** submenu a single card uses (checked/indeterminate per tag, + New tag with color swatches) instead of a separate batch dialog: one UI, one undo step, Pro-gated on both paths
- Standalone desktop app (Electron/Tauri shell, local library, packaging, desktop build and its docs) removed: it now lives in the private fewer-desktop repository
- Store slice creators (folderSlice, panelUiSlice, hideShow, core) are flat dispatch tables: action bodies moved to named module-level functions, one per action. Behavior unchanged, all 2050 tests pass. Per-file health: folderSlice 3.91→4.56, panelUiSlice 2.88→4.09, hideShow 3.96→4.46, core 2.26→3.26; every brain_method/large_method finding on them is gone, and the graph-slice composer ADR was re-synced to the current layout (stale_governance findings repo-wide: cleared).
- Coverage follow-up on the two files the lcov ingest exposed: fileSystem.ts 10%→77.33% line coverage (score 1.0→3.31, untested_hotspot gone) and versions.ts 21.7%→70.27% (4.99→7.41) via 22 new tests covering the picker paths, on-disk directory creation and the recordVersion/prune dedup logic. health:coverage now merges lcov from BOTH test processes (src + happy-dom components), tripling ingested files from 168 to 424.
- Flatten the two deepest remaining methods: parsers.ts dotTokens (max nesting 6→3, CCN 39→27, file score 2.5→4.03) with extracted quoted-string/negative-number/identifier scanners, and CustomNode's NodeIcon folder-glyph chain (ternary ladder → precedence ifs, nesting 4→2). Behavior unchanged; DOT parser suites green (22 tests) and the full suite passes.
- Flatten the remaining nested-complexity trio (all findings gone, max_nesting 4→3 each): ThemeEditorDialog.handleSaveTheme (merged the duplicated local/account save skeletons into one, preserving exact toast/close/load ordering and per-destination catch defaults), the GroupFrames keyboard useEffect (Escape-restore, Delete-ungroup and editable-target checks extracted to named helpers, also clearing the complex_conditional), and groups.ts groupFrameRects (collapsed/expanded branch bodies extracted behind a context bag). Behavior unchanged; groups suite 57/57 and the full suite green.
- selectionSlice (the repo's worst file (2.4)) now 5.63: 18 new characterization tests (86.9% coverage, untested_hotspot gone) and createSelectionSlice flattened to a dispatch table with module-level action functions (max_ccn 23→8; brain_method/complex_method/function_hotspot gone). Remaining deductions are history-only (co-change, prior defect, churn). Behavior unchanged, full suite 1832+258 green.
- GroupFrames pointer handlers flattened: onFramePointerMove (CCN 16) and onFramePointerEnd extracted to module-level functions behind a FramePointerCtx (viewport routing stays in the component, gesture math moves to module scope). File score 4.3→5.83, max_ccn 16→7, and every complexity/conditional finding on the file is gone; only history findings remain.
- historySlice.applyViewState flattened: the 11-field if-chain is now table-driven over COPIED_VIEW_KEYS/PRO_VIEW_KEYS constants (Pro-gating and groups semantics untouched). CCN 15→~5, the repo's highest-impact complex_method finding is gone.
- graph/core.ts characterization tests: 13 tests covering setGraph (bulk-import history, hidden seeding, preservePositions, animated-edge tier gate, bookkeeping reset), applyFolderRefresh (subtree swap + refresh-subtree undo, no-op guard, showFiles-off hiding), relayoutIfAuto gate, organize/organizeAll per-view position clearing + reflow bumps, applySearch.
- graph/core.ts flattened: setGraph decomposes into styleImportNodes/styleImportEdges/placeImportedNodes and applyFolderRefresh into rebuildFolderSubtree/refreshHideSets (both were CCN ~10). Dispatchers keep identical snapshots and ordering; no behavior change: the 99%-coverage characterization suite is the net.
- folderSlice flattened: revealInView split into planRevealGesture/releasedLeafLayers/revealViewSettings and showSubtreeForLeaf into releasedSubtreeLayers/showSubtreeLeaf/globalHiddenDescendants (both were CCN 14). Same store calls, same write ordering; the hide/reveal suites are the net.
- revealContract suite extended with the two sameHideLayers paths folderSlice never exercised: a release that changes no layer (leaf object untouched, zero persists, undo sidecar still recorded) and a bulk-layer release that writes the exemption in the same gesture. folderSlice line coverage 97.8% → 100%.
- importDetect flattened: detectImportFormat's ordered scanner splits into looksLikeJson/Dot/Script/TreeGlyphs/Csv with a flat 6-branch dispatch: order and every tie-break unchanged (repowise's #1 refactoring directive, recovers 1.45). Characterization gaps closed first: nested graph.data.nodes shape, strict digraph, JSON-array fallthrough.
- Import module cycle broken: the shared vocabulary (ImportOrigin, FileImportFormat, FILE_IMPORT_FORMATS) moved to a neutral importTypes.ts, closing both loops that ran through importFlow's type edges (importDetect → importFlow, importOptions → importFlow): the 7-file cycle from repowise's break_cycle plan. importFlow re-exports the symbols, so no importer changed.
- Brand refresh: public/logo.svg is now the single source of record: navbar (Logo), marketing header/footer, favicon metadata and the OG card all show it; logo.png/192/512 regenerate from it via the new bun scripts/logo-assets.ts; the export badge and email templates carry the new mark (brandAssets guard flipped to the new source, logo_flat.* retired).
- Marketing playground: tree-pane caption renamed to "The folder, as ASCII Tree" (e2e selector updated to match).

### Fixed

- Docs served from the database were stale: content_pages is re-seeded from content/docs/ so the live pages match the repo markdown (cards/batch/gallery/version-history copy was missing from the served rows)
- README stops claiming Prisma/SQLite (Supabase only), stops listing OS-integration features as available per browser, gains Alt+S in the shortcut reference, and states that Enter opens a file only where the OS flags are on
- Hidden Cards sidebar badge no longer double-counts hidden files: resolved.hiddenIds already includes file ids from the bulk hide layer, but the badge added fileCount on top, showing 60 when 30 files were hidden. Badge now reads resolved.hiddenIds.length only.
- Choosing a color when creating a tag from the node context menu no longer silently falls back to the default palette color
- Show Children on a folder now reveals its files even when Hide Files is on (or files were hidden globally)
- Settings → Account save no longer fails with "permission denied for table profiles" (PostgREST upsert needs UPDATE on conflict-target column user_id)
- Corner split/merge grips render inside the canvas area only (no longer overlap the area title bar), and the primary area title: Graph View: is vertically centered in the header
- Tag ring colors now match assignment order left-to-right: the first-assigned tag's color sits on the LEFT side of the card ring (matching the TagDots row), so green-then-pink reads green left, pink right instead of the reversed split
- Tag rings with an odd number of tags now split by equal outline length instead of equal angle, so every color's band is the same size on rectangular cards (collapsed folders, file cards) regardless of aspect ratio; the ring also uses the node's measured dimensions
- Tag rings always read in tag order clockwise from the left: the seam sits at the bottom-left corner, so odd tag counts (3, 5) no longer look anti-clockwise: the top edge shows the first-assigned tag on the left with later tags progressing rightward (green, pink, blue read green → pink → blue)
- Dragging a node in a panel view is now undoable: moves were only recorded for the shared canvas, so Ctrl+Z did nothing
- Tutorial dialog stays clickable (pointer-events) even when another modal dialog is open: its surfaces now re-enable pointer events so visual z-priority and click priority never diverge, fixing a soft lock on the intro screen.
- Migration history is recordable again: two files claimed version 0022, and because schema_migrations has a primary key on version, 0022_profiles_username_normalization.sql could never be marked applied, so every supabase db push refused it and --include-all failed on a duplicate key. The file is now 0033_profiles_username_normalization.sql, byte-identical, with its effects verified present in dev and production
- Crown Shyness intensity and sibling sort order are applied again on per-view canvases: a leaf that re-derives its own layout (view-specific hiding, collapsed folders, or a direction override) no longer falls back to the engine's built-in 1x spacing, so the Settings sliders are honoured everywhere
- Organize actually re-flows the tree again: any per-view settings entry made it clear that view's card positions and stop without re-running the layout, and because clearing positions leaves the key behind every session accumulates one: so clicking Organize (sidebar, Layout panel, canvas context menu, Alt+R) looked like a no-op and a new Crown Shyness intensity rendered identically at 0 and 3. Organize now always hands the view to the layout engine (shared layout when no view is active), and the canvas and Organize share one derivation predicate so a view that derives its own layout (view-specific hiding, collapsed folders, direction override) re-derives instead of being half-organised
- Crown Shyness now takes effect the moment you release the slider: setShynessScale routes through Organize, so the canvas re-flows immediately instead of waiting for an unrelated action (a card click or a direction change) to re-render the tree
- Organize wakes the canvas even when the view had nothing to clear: a view that derives its own layout (direction override, view-specific hiding, collapsed folders) bumped no state at all, so the button was a true no-op
- Clearing a view's manual card positions now persists: it left an empty positions key behind in the stored layout and skipped the localStorage write, so dragged positions came back after a reload
- SVG and PNG exports mirror the active graph view instead of the raw graph state: cards hidden by that view stay out (hidden children still list as faded folder rows), per-view card positions and the view's own derived layout are honoured, collapsed folders export as their one-line pill, tag rings and dots use the canvas colors, and the view's edge style, pattern and width win over the global ones
- Image exports no longer anchor edges to the last shared layout: edge geometry follows the active view's layout direction (like the canvas handles do), so a view that only overrides the direction no longer draws lines out of the wrong sides of correctly placed cards
- Image exports include the current selection again alongside the active view: each selected card draws the themed selection ring outside its border and every edge on a selected card's ancestor path is highlighted in the same folder/file colors and 3px width the canvas uses, so a selected subtree no longer exports as an unmarked graph
- Keep folder collapse per-view: collapsing a folder in one split view no longer squishes the expanded card in the other views
- Batch "Unparent" no longer reports success when it detached nothing (a selection of a card plus its own descendants): the toast is now driven by the detached count, and Alt+Shift+P shares the same top-most-only rule with one undo step
- Adding a parent card is no longer rejected when you name it after the card it wraps (self-nesting docs/docs): only names already taken by other cards in that scope are blocked
- Renaming a card no longer corrupts undo/redo: React Flow re-measures a card whenever the label wraps onto another line, and that measurement was recorded as a phantom resize whose redo replayed height 0 - the card stayed in the graph but painted nothing on the canvas. Resize history is now recorded only during a real folder resize-handle drag
- Undo/redo of a card drag no longer teleports that card in other split views: the op now remembers which view recorded the drag, so undo rewrites only that view's position map instead of the shared layout positions every other view renders from.
- Tag filter no longer drops a node's manual hide (Hidden panel) when the active tag filter changes
- Category filter no longer drops a node's manual hide (Hidden panel) when the selected categories change
- Undoing a tag-filter change now takes the filter itself back too - the tag chips used to stay lit while the nodes they hid came back
- Tag actions are undoable: assigning/unassigning a tag (single or batch) records one history step, and deleting a tag records one composite step that also restores its assignments and active filter; deleting a tag that was filtering now releases the cards it was hiding
- Exported tag rings now start from the same point on the outline as the canvas. The SVG/PNG seam sat at the END of the bottom-left corner fillet instead of its midpoint, so every band was rotated off the canvas by a quarter of that corner (about 10px of arc), and the export only lined up with the canvas when a single tag made the seam invisible.
- The "Hide Children" context-menu toast no longer over-counts on graphs where a descendant is reachable by more than one path: getDescendants listed such a node once per path, so the toast reported more cards than were actually hidden (the hide itself was always de-duplicated via a Set). getDescendants now guarantees one entry per node, matching its sibling countDescendants.
- Fixed the graph freezing while renaming a folder in a graph whose cycle does not pass back through that folder (reachable from a raw import: setGraph stores edges verbatim, and validateConnection is the only cycle guard). renameNode re-queued any node reachable by more than one path; the walk now uses the shared cycle-safe, duplicate-free getDescendants helper, as do the hide, hide-selected, copy, unparent, connect, clipboard and parent-picker walks.
- Fixed the app freezing on graphs whose cycle sits above the node you act on (reachable from a raw import: setGraph stores edges verbatim, and validateConnection only guards the connect UI). Unparent, Move to folder, Show ancestors, the display-depth limit and the Hidden panel all followed parent links with no visited set, so the walk re-entered the cycle forever: Hide/reactivate on an imported cyclic graph could hang the UI with no way back. All of them now go through one cycle-safe ancestorChainOf helper (src/lib/fewer/validation.ts), which emits each id at most once.
- Fixed a RangeError crash when laying out an imported graph containing a cycle: calculateDepths, computeSubtreeSize, layoutSubtree and assignPositions in layout.ts all recursed into children without a repeat guard, so any relayout overflowed the stack. Each now cuts a back-edge into the chain it is walking, which cannot fire on an acyclic graph (a node is never its own ancestor), so positions for normal trees are untouched.
- The import dialog no longer reuses advanced import options saved by a previous session or synced from the cloud when advanced mode is off: opening it in basic mode clamps include-hidden, vendored folders, empty folders, files, extensions and case-sensitive extensions back to their defaults
- Undo now drops selection that the restored graph no longer contains, so undoing a paste no longer leaves cards selected that are not on the canvas.
- The bug report dialog copy button now shows a destructive error toast when the clipboard write fails, instead of silently doing nothing
- JSON exports and bug reports now stamp the real app version (injected from package.json at build time via NEXT_PUBLIC_APP_VERSION) instead of a hardcoded 1.0.0: the version shown in Settings, written into exported "fewer" JSON meta, and put on GitHub issue bodies can no longer disagree
- Docked section panels scroll again: a non-graph leaf clipped anything taller than the area (Layout, Tags, Graph Analytics, Your Directories), so long panels are now reachable by scrolling the leaf itself
- Docked "Your Directories" column always showed "unavailable": sectionRegistry read a store key (user) that never existed; now reads tier
- Tier gate tests: accessibleLayout, keepStoredTree, store panel mutation no-ops, \_persistLayout no-clobber, dropTagFilter no-pushOp, applyViewState undo guard for tag filters
- Account menu → Your saved graphs now reveals and expands the Your Directories section in the sidebar instead of no-oping when the sidebar is already open
- Panel docking: sidebar sections now drag-and-drop instead of requiring a second click; drop target preview matches where the column lands
- Baseline drift gate no longer flags pending-above-head migrations as drift: fixes permanent blockage after a failed db push
- Fix reserved keyword collision in migration 0038: quote 'full' alias so db push and Supabase API can parse the function body
- Gallery 'Open in app' links no longer strip the URL fragment: links use real anchors instead of next/link soft navigation, so the hash survives into the app for both graphs and themes
- Shared/template graphs no longer load with all cards hidden: the loaded graph calls showAll on mount to clear auto-hide so the deep-linked graph is immediately visible
- Deep-link hash handling is now robust: handles hashchange events for same-document navigation, supports multiple sequential deep links in one session, and reports 'Unsupported link' for unknown hash prefixes instead of the misleading 'Could not decode the graph'
- Gallery 'Open in app' links are held until sign-in succeeds: the app opens the sign-in dialog without applying the theme or loading the graph; the link is stored (sessionStorage, so it survives GitHub/Google sign-in) and replayed only after login, instead of applying the gallery theme to a signed-out visitor
- Cards picked with a Shift+drag box select can be deselected again with Ctrl+click: React Flow's group-selection rectangle stays painted over the selected cards after the gesture and intercepted every click before it reached a card, so nothing inside the box could be deselected (or clicked at all) until you clicked empty canvas first. The rectangle is now click-through; dragging any selected card still moves the whole group.
- Cards created after a view was first dragged now land in that view's own layout slot instead of at their shared store coordinate: a per-view position map only holds the cards the user dragged, so a card missing from it falls through to the global layout while its siblings were placed by the view's contour layout
- Organize (button, Alt+R, canvas context menu) now re-flows every view that holds manual card positions, not only the active one, so a card moved or created in one pane no longer sits stale in the others
- Sort by Name/Size/Type now re-flows a per-view canvas that holds manual card positions (sort re-derives the view's own layout, with dragged cards still winning)
- Shift+H (show all) no longer throws "Cannot read properties of undefined" once a card is selected. The shortcut reads the raw graph store, where the per-view settings live under viewSettings, but it was reading a leftover showFilesByLeaf name that only the test-only toStoreReader adapter defined, so the rule crashed on every press once a view was active (selecting a card activates one). The reader field is renamed to viewSettings and typed with the real ViewSettings, and the Shift+H count now excludes files that were eye-revealed while Hide Files was on (it was reporting them as restored)
- Shift+H (show all) no longer over-claims what it revealed. The count was taken before the press finished: it ends with Show Files, which re-applies the large-folder auto-hide and the display-depth limit, so those cards went straight back into hiding while the toast said they were restored. The count is now what the press actually achieves: the hidden set as a union of the global and per-view sets (a card hidden by both counted once, not twice), minus the cards the filters put back, and the toast names the remainder ("1 card restored · 12 cards kept hidden by the auto-hide filter", or "Nothing to unhide" when a filter hides everything)
- Import dialog is wider (sm:max-w-xl), so the Symlinks option (Skip / Show as links / Follow) fits on one row instead of being cut off.
- Dismissing the folder picker during an import no longer wedges the app: the picker fallback now settles on the picker's cancel event (it used to hang forever, leaving the import dialog unable to close), and closing the import dialog mid-import is allowed again: the orphaned run can no longer toast or close a freshly reopened dialog.
- The import progress bar no longer looks stuck at roughly 30% when the total is unknown: the indeterminate state is a full-track animated hatch instead of a fixed-width segment, so it reads as "unknown" even with animations disabled (reduced motion) or a stylesheet served without the keyframe.
- tasks.py track no longer crashes with AttributeError when it auto-starts a newly created row
- Revealing from the sidebar no longer overrides what you revealed on the canvas. A canvas double-click reveal recorded no auto-hide exemption while a sidebar reveal recorded one and then re-ran the auto-hide pass, which re-hid every non-exempt child of a large folder: so the sidebar showed only its own reveal history. Every reveal path (canvas double-click, sidebar eye, Show Children, search jump, batch show) now records the same exemption, and a card you re-hide gives it back
- Revealing a folder shows its whole subtree again: the auto-hide pass that ran right after the reveal re-collapsed the children the "Subtree shown" toast had just promised
- Importing a graph no longer leaves the previous one hidden: the Hidden Cards badge, the panel and the canvas chip kept counting the old graph's hidden cards (a view that hid cards had the whole list copied into its per-view layer) while the panel itself showed no rows, because every import mints fresh card ids. Importing now prunes every per-view hidden id, collapsed folder and card position the new graph does not contain, along with the independently-hidden and revealed-from-hidden lists: preferences like direction, edge style and Hide Files still survive, and reloading the same graph keeps its view state
- The canvas no longer rewrites the graph and re-pushes React Flow for changes that change nothing, the round trip behind 'Maximum update depth exceeded' when clicking around a split view. React Flow re-reports a card's size on every re-measure (always for a collapsed folder, whose shared card keeps its expanded height), and the canvas used to hand the whole store a brand-new node array for each of those no-op reports: every mounted view then rebuilt its node lens and pushed a new array back into React Flow, which can chain into React's 50-nested-update limit. Card sizes are now folded in one place that skips the write when nothing moved, a view re-reporting the selection it already shows no longer bumps the selection version (so no view rebuilds its edges for it), and the canvas no longer re-renders the minimap sliders on every ResizeObserver tick
- Page metadata no longer advertises 'Dagre auto-layout': both description strings and a keywords entry in src/app/layout.tsx and src/app/app/page.tsx still named a library that was dropped in v0.3.1 in favour of the custom tree layout. They now describe the layout the app actually ships, and the keyword reads Reingold-Tilford
- scripts/migrations.py baseline no longer gives dangerous advice when a project's history contains a legacy timestamp version with no local file. It used to let that orphan row be the remote head, which made genuinely-pending numbered migrations look like out-of-order drift and told the operator to record them as applied - skipping their DDL permanently. It now identifies the orphan row and prescribes the history-only revert, and keeps the record-as-applied path for real drift with an explicit verify-the-DDL-first warning. (Re-delivery of #270, lost when it merged into a deleted stacked branch.)
- scripts/tasks.py: reconcile no longer treats a merged PR that merely cross-references an issue as a fix - it used to mark the task done whenever any merged PR mentioned the number in its body, which silently completed open tasks. A merged PR now only closes a task when its body carries a closing keyword for that issue alone on a line, per the repo's own linking rule. TASKS.yaml is also written atomically and a stale-read guard refuses to save over a concurrent write, so two verbs running at once can no longer silently revert each other's edits.
- The three release posts that lived only in the database (v0.3.1 performance, v0.4.0 accounts, v0.5.0 remote sources) are back in content/blog/ with their original titles, dates, tags and copy, so scripts/gen-seed-content.py now covers every row in content_pages instead of only the five that had a markdown file. Migration 0052 reseeds all 8 posts and 16 docs. (Re-delivery of #266, which merged into a stacked feature branch that was then deleted, so its content never reached dev.)
- The project board stops being rewritten for no reason. `sync-details` re-wrote every item's Status/Size/Estimate on every run (189 field writes for 0 changes, each moving the item's updated timestamp), `pr-metadata` created a second board item per PR with its own Status that CI restamped on every push and nothing ever closed, and `triage --area x` on a row in review silently dropped it back to triaged. The board is now a one-way projection of the ledger with one writer per surface: `sync-details` writes only fields that differ and scopes to a PR with `--pr`, `pr-metadata` delegates its board step to it instead of adding a PR item, `triage` refuses to regress a review row, a nightly `board-reconcile` workflow heals labels and the board from the ledger, and `doctor --board` reports any row/item disagreement
- A task-ledger back-fill recorded twice can be corrected: `record-session --replace` drops the closed sessions the new window overlaps. Two overlapping sessions are a hard `validate` failure and the verb only ever appended, so the ledger had no way back that did not mean hand-editing `TASKS.yaml`; it is a semantic error a concurrency guard cannot catch, because the write is legitimate and the value is wrong
- reconcile --apply can no longer leave the ledger in a state its own gate rejects: a row moved to `done` needs proof (a commit/PR ref, or a row whose time was never measured), and the plan now refuses to emit a `done` a row cannot prove: it prints a NOTE with the `record-session` line that makes it appliable. The rule itself lived in two places that had already drifted, so `has_proof` is now the single definition shared by the verb, `validate` and the plan
- Ledger row ids no longer collide across branches: allocation takes the next free id above the local max AND the base branch's, `validate-merge` reports what a merge would do that `validate` cannot see (two different rows on one id fails; a row this branch has less history for, or that it dropped, warns), and `renumber` is the sanctioned repair: it rewrites the `parent`/`blocked_by` references instead of leaving a hand-edit of the ledger as the only way out. CI runs `validate-merge` on every PR
- Dragging a card no longer crashes the canvas with React's 'Maximum update depth exceeded'. Starting a drag as your first interaction left the store with no selection for that view, so the canvas painted the dragged card unselected, React Flow re-reported the empty selection, and store → canvas → React Flow → store repeated until React tore the canvas down: clicking the card first avoided it, which is why it looked intermittent. A drag now claims the view's selection before it moves and keeps it for the gesture, a position report that does not move anything no longer rewrites the store, and the node lens is copy-on-write so a drag no longer hands React Flow a new object for every card
- Splitting a workspace into two views no longer breaks hydration: the interactive shell at /app is now client-only, so the server never sends Radix's useId values (the navbar's file-type filter trigger) that the client's first render could not match: React reported `A tree hydrated but some attributes of the server rendered HTML didn't match` and re-rendered the navbar instead of patching it (#283).
- Splitting a canvas into a new view while a card is selected no longer crashes with React's 'Maximum update depth exceeded'. A brand-new leaf had no selection of its own, so it painted the active view's shared selection and reported it back, and React Flow's selection subscription re-emits its bookkeeping with a one-frame lag: the two sides drove each other until React tore the tree down. A leaf now starts with an explicit empty selection (and a joined leaf's entry is dropped), React Flow's report is advisory and only a pointer gesture changes what the store selects, and a card click writes the selection itself so a click in a background canvas still selects.
- JSON, CSV and DOT round-trips keep file extensions: the exporters strip the extension from the display label, and the importers now rebuild the name from the path basename instead of dropping it
- In the File import panel, clicking Auto highlighted the DETECTED format's tile and the chip read Detected, so the UI looked like it had defaulted to ASCII selection. Auto now stays on Auto: the chip names the mode first (Auto vs Format), and the Auto tile is the one highlighted while auto is in force: only a manual pick highlights a format. The component tests now assert which tile is highlighted in each state, not just which text is present
- File imports are no longer silently rewritten by folder-scan settings: the saved max scan depth truncated any tree nested deeper than 6 levels, the hidden-files filter dropped .github folders, and a stale extension filter stripped files: all from options the user never applied to the file. A preference set for one import origin can no longer leak into another.
- Desktop shell rendering now matches the web app: cards read solid instead of see-through (WebKitGTK never blurs the backdrop behind canvas cards, so the shell floors the card tint and drops the dead blur), and floating panels/minimap/tutorial glow keep their backgrounds on WebKit builds that lack color-mix(). Web rendering is unchanged.
- Shell docs no longer leak web-only pages: dead cross-links (Accounts/Sharing/Deployment) render as plain text, sign-in sections are replaced by a desktop-app section via new shell:off/shell:on content markers in the markdown (web keeps the original content), and the web seed strips the markers the same way.
- Shell docs header no longer flips to the marketing header after hydration: the layout gates on runtime host detection in addition to the build-time export flag (DocsLayout is a client component, so the browser re-runs it where the build env is absent). Regression-covered by a new Electron smoke that opens the docs in the real shell.
- Task ledger engine: the bare sync-details verb no longer crashes with TypeError after the first project item-add (the item-add path shadowed the item_id() helper)
- Desktop app: Refresh from Disk now re-scans folders: the re-scan routes through the shell list_dir RPC instead of the web-only File System Access handle and /api/list-directory channels, both of which are unavailable offline
- Desktop app: Open File resolves the card path against the graph absolute root before handing it to the OS, so files open instead of failing on a relative path
- Canvas groups: frames now measure the cards real rendered size and reserve the title bar above them, so tall folder cards no longer spill out of the gray box
- Canvas selection: clicking the empty canvas now genuinely clears the selection: the highlight ring vanished but the cards stayed selected, so the next Ctrl+click brought the whole box selection back. Ctrl/Cmd+click also toggles both ways now (an unselected card joins the selection instead of being ignored)
- Group interactions work in the real canvas again: the header's buttons (collapse, note, ungroup) respond to clicks: the drag was capturing the pointer on press and stealing them: the resize handles grab the pointer immediately so scaling works even zoomed far out, and move/resize now follow each canvas's own card positions, so a group no longer detaches from its cards on a canvas with per-view positions (dragged cards or a loaded layout).
- Group frames are measured against exactly what their canvas paints (derived layouts, per-view positions, collapsed-pill geometry), so a frame no longer drifts from its cards after Organize, a direction change, or on split canvases: the last of the sizing bugs.
- Organize no longer re-flows cards on top of a collapsed group: a collapsed group's members now stay in the layout as a block, so the pill reserves its own space instead of drawing over cards that flowed into its old footprint. Ordinary hidden cards keep their frozen positions.
- Collapsed group pill now sizes to its content: a long group name widens the pill instead of being cut off by the old static 240px width (now just the minimum floor), and renaming a selected group no longer draws a second ring on top of the frame selection outline.
- Zoom to selection (Alt+F and the crosshair button) now works for groups: with a group selected it centers the group frame, or the pill box when the group is collapsed: instead of silently fitting the whole graph. Cards and groups selected together fit their combined bounds, and per-view card positions are honored.
- Canvas groups now survive a tab reload: the per-tab sessionStorage graph cache writes and restores groups (and re-caches when only groups change), matching how they already persisted to saved graphs.
- The home page's demo graph no longer clips the bottom card or stacks cards on top of each other: its positions come from one sibling gap, one level gap and a clearance around the box, instead of hand-placed numbers that had drifted - the three docs cards used to sit flush while src's had a gap, and the last card's outline was cut off at the canvas edge
- On the home page, re-flowing the demo canvas or scrolling it no longer switches the feature card to whatever chip or card slid underneath the pointer: a hover only counts as the reader's choice when the pointer actually moved
- Home demo canvas: a hover that lands on a folder card no longer leaves the hover authorisation armed, so a layout shift under the parked pointer cannot activate an unrelated feature; the feature-card e2e approaches the folder from off the cards (a swept pointer activates what it crosses)
- Home demo canvas: only the connections on the active card's own path (root -> its group -> the ringed card) stay lit once the reader engages, instead of every connection a kept folder owns - the group folder no longer fans out all six of its edges at once
- Show Children on a folder now restores file cards you hid individually (previously the toast reported them restored but they stayed hidden, because individually-hidden cards live in the per-leaf individual hide layer that Show Children never cleared).
- Collapsed group pill follows the layout direction: it anchors at the flow-start corner of the cluster (below the cluster for bottom-to-top, past its right edge for right-to-left) instead of always top-left, on the canvas and in zoom-to-selection
- Revealing cards that a collapsed group was hiding now expands the group instead of leaving the pill over live cards, or silently doing nothing. Every reveal path opens the groups whose subtrees it touches: Reveal All and Shift+H, the Hidden Cards panel eye and per-row reveals, Show Children, single-card reveals and search reveals. A single-card reveal is scoped: only the card you asked for comes back and the group's other members stay hidden in the Hidden Cards panel until you press the group's chevron, which is the one gesture that reveals the whole cluster
- Context menus: Copy Path is a top-level item again on folder and file cards, **desktop app only**: the web app builds graphs from remote sources, so it has no local path to copy (the item had been folded into the Info submenu, and file cards only offered Copy Name); batch Copy Paths is gated the same way
- Collapsed groups now take a real slot in the layout: the pill is placed by the layout engine in the view's own coordinates (it no longer jumps to a stray spot when the direction is LR/BT/RL), its block is pill-sized instead of the group's whole expanded footprint (no more empty space in top-down), and horizontal layouts space siblings wide enough that a group's title strip is never overlapped by the card above it
- Zoom to selection (the crosshair button and Alt+F) centers a collapsed group's pill as the canvas paints it, and the pill's fallback corner follows the active view's layout direction instead of the global one
- Collapsing a group that holds folder cards no longer re-flows the tree: the group keeps its members' slots as invisible geometry (the pill lands on the group's own block in every layout), and the pill's inherited connections are now **ordinary canvas edges bound to the pill** (they render exactly like any folder→file edge in your connection style (curved / angled / straight shape, solid / dashed / dotted, width, selection highlight), tinted with the group's colour when it has one, instead of a separately drawn layer. **Dragging a collapsed pill moves the group**) one gesture, one undo, per-view, and image exports show the collapsed pill with those wires
- App header: the fewer mark and its home link are back: they were removed by accident in the desktop split-out (#448), which deleted the whole inShell ternary including the web branch; an e2e guard now pins the brand link.

### Added

- Blog post for v0.6.0: community gallery, version history, unified 3-step import, and the accounts upgrade (content/blog/v060-release.md, seeded to content_pages)
- Select by Tag in the context menus: right-click a folder, file, or a batch selection and pick a tag to select every card carrying it (folder menus show a standalone 'Select by Tag' submenu; file and batch menus add 'By Tag' inside their existing Select submenu)
- Generate XML sitemaps (fewer.directory/sitemap.xml + app.fewer.directory/app/sitemap.xml) so search engines can index the site; robots.txt now points at both.
- Theme sharing in the community gallery: publish a saved theme from the Theme editor (or on save), browse the gallery's new Themes section with author attribution and search across theme names, titles and authors, apply any theme instantly to the page itself, and open its deep link (#t:<id>) in the app, which sets it as your last-used theme.
- The active graph view is marked in split layouts: an accent inset border plus a header dot on the pane that owns clicks, keys and selection, shown only when more than one graph view is open
- Signing up with GitHub or Google now fills your profile's first and last name from the provider's display name (editable in Settings → Account)
- Sidebar sections can be reordered by dragging the section grip; Alt+ArrowUp/Down moves the focused section
- 8 curated gallery starter themes (Terminal Amber, Blueprint, Ink & Clay, Neon Grid, Mono Print, Canopy, Aurora Depth, Slate Highlighter) added to the built-in preset dropdown
- 8 curated starter graph templates seeded into the community gallery via the new gallery:seed script
- Gallery graph cards now show category chips (derived from file types), a monospace preview block (root + first children), and author attribution (name and username)
- Gallery graph tab has category filter chips (All, Code, Config, Docs, Data, Media, Images) that filter the listing server-side
- Advanced settings gain an Auto-relayout switch (Settings, Advanced, Layout Policy). Off, showing, revealing or bulk-revealing cards no longer re-flows the tree, so a long editing session keeps the arrangement you set; Organize and Sort still re-flow, and hiding a card never moved anything on its own. The setting is persisted and synced with the rest of your preferences.
- Symlink support (phase 1: capture): the local-path directory walk now detects symbolic links instead of silently dropping them. New import option Symlinks (Skip / Show as links / Follow, default Show as links): links import as nodes carrying target, resolved-path, inside-tree and broken-target metadata, with a cycle guard so self-referencing link loops terminate. Browser folder picks still cannot detect links (platform limitation; the option applies to local-path imports).
- Symlink display: link cards swap to a link icon (folder/file variant), show a target badge (↷ v012, external links flagged, broken links warn in amber with a card warning ring), and the edge into a link contrasts the global edge style (solid ↔ dashed; never matches) with a target-end arrowhead. SVG/PNG exports draw the same signals; collapsed pills, child rows, search (matches targets) and the Stats panel (symlink count) all carry it.
- Symlink interaction and round-trip: right-click a link → Info for Copy Target Path, Go to Target (jumps to the target node, revealing it when hidden) and Open Target in File Explorer. ASCII tree import/export understands shell-style 'name -> target' lines; JSON export/import round-trips symlink metadata; CSV gains a symlink_target column; DOT marks link nodes/edges; saved graphs and share links keep link metadata.
- Archive import: visualize the folder tree inside a .zip, .tar, or .tar.gz/.tgz (and a lone .gz) straight from the import dialog, as a fifth origin alongside Folder, File, URL, and Cloud. Only the archive's listing is read - the central directory for zip, 512-byte headers for tar, and the browser's native gzip support for .tar.gz - so nothing is unpacked on disk, no file contents are loaded, and no new dependency ships. Real per-file sizes come from the archive metadata, the shared import options (depth, hidden, vendored, extension filter) apply as usual, and archives above 20,000 entries import the first 20,000 with a truncation notice. 7z, RAR, xz, bzip2, and Zstandard are recognized and rejected with a named reason, since browsers ship no decompressor for them.
- Archive import now also reads 7z, RAR, xz, bzip2, and Zstandard (and their .tar.* forms), on top of the zip/tar/tar.gz formats that already worked. These use a WebAssembly build of libarchive that is fetched on demand - the first time you open one of them - so a zip or tar import still ships and downloads nothing extra. The engine reads the archive's listing without unpacking it; for these formats the whole archive is loaded into the engine's memory, so a very large 7z/RAR costs more RAM than a zip of the same tree. The entry cap of 20,000 applies to every format.
- Look Inside Archives (advanced import option, off by default): a folder import can now also show what is inside the archives it finds, so a release.zip sitting next to your sources expands into its own tree instead of staying a single file card. Works with every format the Archive origin reads (zip, tar, tar.gz, and the 7z/RAR/xz/bzip2/Zstandard family) and never extracts anything - the archive's listing is read in place, exactly as the Archive origin does. Expanded archives are marked on the canvas and correctly have no Open in File Explorer / Refresh from Disk, since they are not folders on disk. One level deep (an archive inside an archive stays a file), the Max Scan Depth slider also bounds how far inside an archive the graph goes, and per-import ceilings (200 archives, 20,000 entries each) plus a 64 MB limit on formats that must be read end-to-end keep a folder of archives from swamping the canvas; anything skipped is reported with its reason in a single toast.
- The import dialog now shows a progress bar while an import runs: a real percentage where the total is known (reading a picked folder, building the graph) and an animated bar plus a phase label ("Fetching URL", "Listing files", "Reading archive") for network-bound steps.
- Dev-only `?tier=pro|free|guest` query parameter forces the client tier so the Pro surface (split views, docking, tags) is reachable without a Pro account. Development builds only; the server still enforces the real plan.
- Changing the layout direction or running Organize now re-fits the view to the whole graph: the canvas waits for the re-flow to settle and frames the full graph, so working close to a card no longer leaves the new layout offscreen. A per-view direction change re-fits only that view; the global direction change and Organize re-fit every canvas.
- CSV and Graphviz DOT import from the File origin: Fewer's own exports round-trip with no setup, and any other CSV gets a column-mapping panel (Name/Path/Type/Extension/Symlink target/Parent) with a live preview before you import
- Import options are now scoped to the import's origin: a pasted or uploaded file shows only Show Files on Canvas, Include dependency & build folders and Max Display Depth, and the folder-only controls (Symlinks, Look Inside Archives) no longer appear where they could do nothing.
- Tauri v2 desktop thin-shell POC (`src-tauri/`): windowed `list_dir` RPC on the `TreeEntry` contract, native libarchive listing bench (measured 660x lower peak RSS than the wasm engine on a real 717MB archive, and the only engine that survives a 2.48GB one), OS opener wired behind the desktop-only `LOCAL_FS_FEATURES` opener flags, and the spike-decision numbers (IPC JSON vs raw bytes, listing throughput) measured in a real WebKitGTK webview. Dev-only scaffold: not shipped to web users.
- Desktop builds can now keep graphs in a local Fewer Library folder: pick a folder once, save/load/rename/delete graphs as plain JSON files on disk (same format as graph export, re-importable anywhere), no account or server involved. Share and version-history actions are hidden in the library view; the web app keeps its cloud saved graphs unchanged.
- Desktop Pro licensing: activate an offline Fewer license file (Ed25519-signed, verified in the shell: works with no network) in Settings → License to unlock Pro features on the desktop build: local graph library saving, native directory browsing, and file preview. License kinds pro/enterprise/network and expiry are supported in the format; enterprise feature masks are parsed and ready. Includes the signing tool (private key stays outside the repo).
- Desktop file UX: import a local folder through the shell (native folder picker + windowed reads: works in every desktop build, no license needed; absolute paths preserved so Open-in-Explorer and saved graphs resolve without searching the disk, symlink options honored), and, with a Fewer Pro license: double-click a file card to preview images, PDFs, and text inside the app. Unsupported or oversized preview files fall back to opening in your system app.
- **Desktop shell build target**: `bun run build:desktop` produces a self-contained static export (`out/`) for the offline desktop app: no server, no Node runtime. Docs and blog render from the in-repo markdown so the export also builds offline (CI, air-gapped). New `build-desktop` CI job gates it on every PR.
- **Electron desktop shell**: \`bun run electron:start\` runs Fewer in Electron: the main process serves the static export over a custom \`app://\` protocol, the preload exposes the \`__FEWER_NATIVE__\` host bridge the seam routes to, and pure-Node handlers implement the full native command surface (windowed list_dir with honest symlink kinds, scoped fs with size caps, native pickers, offline Ed25519 license verification via node:crypto, open-in-OS). 9 handler tests, including the license fixture shared with the Rust verifier.
- **Desktop packages**: \`bun run electron:dist\` now produces installable Linux builds: \`release/Fewer-<version>.AppImage\` and \`.deb\`, with the app icon and version synced from package.json. Fully offline desktop app (own static build + docs in the package); README documents install, the libfuse2 caveat (Fedora 39+: \`--appimage-extract-and-run\`), and the dev loop.
- Standalone desktop app files bug reports as pre-filled GitHub issues: Settings → Help → Report a Issue opens the issue page in your default browser (the Web3Forms email fallback is web-only now), and a failed browser hand-off can no longer take the shell down
- Settings → Help → Export Settings downloads a JSON snapshot of every Fewer setting on the device (theme, layout, search history, license): a backup, or the file to attach to a bug report
- Desktop app: drag a folder from the file manager onto the canvas to open it as the graph (asks before replacing the current one), or drop a file to open it in the system default app
- Desktop app: double-click a .fwr to open it in Fewer (OS file association on Linux/macOS/Windows), an Open Recent list in the sidebar, and dropping a .fwr onto a running window opens it there instead of launching a second instance
- Canvas groups: select two or more cards and right-click → More Actions → Group N Items to draw a gray frame around them (the same action appears in the card context menus' batch list, identically in the web app and the desktop app), with an editable title, a note (hover the title to read it), a collapse toggle that hides the cards and shrinks the frame to a pill, and Ungroup. Every group action: including collapse and ungroup: is a single undo step
- Canvas groups: right-click a group title bar for its own menu: Rename, Edit Note, Color… (a color picker: drag it or type a hex value, with Reset to slate: it tints the frame border, fill and header, and one drag is a single undo step), Collapse/Expand, Select Members, Ungroup, and group colors save with the graph
- Groups are selectable and movable: click a group's title bar to select it (Shift+click adds another), drag it to move every member card as one undo step, and press Delete to ungroup. Escape clears the selection or cancels a move in progress.
- Selected group frames can be resized: drag a corner or edge handle to scale the whole arrangement: the cards keep their size while their spacing scales (hold Shift for proportions). One undo step, nothing extra persisted.
- Canvas groups can now nest: a group can live inside another (Move into group / Move out of group in the frame menu). A parent frame grows to contain its children, moving/resizing a parent carries its whole subtree, collapsing a parent hides every card beneath it (children's frames disappear with it), and ungrouping a parent re-homes its children instead of deleting them.
- The home page's Themes feature now links straight to the community gallery's themes tab (/gallery?tab=themes), where Apply tries a theme on the whole page; the gallery's Graphs/Themes toggle is reflected in the URL, so either view is linkable and shareable
- test:coverage and health:coverage scripts: bun lcov output is ingested into repowise so code-health findings are measured, not inferred (untested_hotspot count fell from hundreds to 5 once real data landed)

### Performance

- Connecting two cards no longer rescans the whole edge list at every node it walks: isAncestor re-filtered all edges per visited node (O(nodes x edges) per connect attempt) and now indexes the parents once. It also still considers every parent of a node, so the cycle check stays as strict as before on an imported multi-parent graph.
- Crawling a public file index no longer stalls behind its slowest page: the crawler fetched listings in fixed batches of four and waited for the whole batch before claiming the next, so one slow index page (up to the 8s timeout) idled the other three slots every round. The crawler is now a rolling pool: a worker takes the next queued page the moment it finishes its current one: keeping four requests in flight continuously. Same page budget, depth cap and result; speeds up /api/crawl and the nightly watch-digest crawl alike.
- Hiding a folder's children no longer slows the canvas down as the hidden set grows: subtree walks (getDescendants, the reveal walk) and the per-card child lists now read an identity-cached parent→children index instead of re-scanning the whole edge list per node. Hiding a large folder dropped from ~1.7s to ~8ms on an 18k-edge graph, and revealing a wide hidden subtree from ~65ms to under 1ms
- A view's effective hidden-card list now keeps its identity while its contents are unchanged, so dragging a card in a view with hidden children no longer re-filters the whole graph, rebuilds every edge highlight and re-runs every visible card's child list on each frame (measured ~50ms per frame for 30 cards on a 30k-node graph)
- Hovering a Hidden Cards group now rings the context folder, its ancestors and the group's hidden direct children instead of every id in the hidden subtrees: deeper hidden cards can only be painted as rows inside a VISIBLE parent folder's card, and a deeper hidden descendant's parent is itself hidden, so that descent coloured nothing while pushing thousands of ids through the store on each hover (5,002 ids for one Hide Children subtree). Canvas cards and child rows now test the ring through a Set from the view scope rather than scanning that array
- The Hidden Cards panel now builds its list in one pass over the hidden cards and materialises only the rows it shows: each hidden card is attributed to the visible folder above it and counted there, and a row loads its own children when expanded (over the same identity-cached tree index the canvas uses, instead of a private 30k-entry map plus a full nested tree that was re-walked to count). The full tree is still built while the panel's search box has text, because a deep match has to keep its ancestor path. The panel also skips the work entirely while its sidebar section is folded, which used to rebuild the whole list on every graph edit with the list invisible
- Dragging a card in a view that derives its own layout (hidden cards, a collapsed folder, or a per-pane direction) no longer re-runs the whole layout engine on every frame. The derived layout and the per-view card positions are now memoised separately, and the layout memo keys on the view settings' own fields rather than on the settings object a drag rewrites each frame: a drag frame went from ~138ms to ~2.4ms on a 30k-node graph
- Selecting or deselecting a card no longer rebuilds the whole edge list. The unhighlighted edges are now built once per graph and styling (memoised) and a selection change only restyles the ancestor-path edges by identity, so React Flow skips the untouched ones; the tree lookups the highlight walk needs are memoised on the graph too, and the highlighted edges are moved to the end with a linear partition instead of a comparison sort. On a 30k-edge graph a selection change went from ~14ms to ~1.6ms, and deselecting to zero
- Selection no longer scales with the size of the previous selection: merging React Flow's selection snapshot used to test membership with prevIds.includes, once per reported card, so after Select All (or a wide box selection) every further selection event: including each frame of a box-select drag: was quadratic
- Selecting or deselecting cards is no longer treated as a graph edit. A selection used to write per-card selected flags back into the canvas node array (replacing every node object) and to bump the graph version, which made the canvas rebuild its whole node and edge arrays: invalidating the cached tree index, every card's child list and the Hidden panel build, on every click and every frame of a box-select drag. The selection is now a list of ids the canvas stamps onto its own node array, copy-on-write so only the cards that actually toggle are new objects, and it bumps its own version instead of the graph's. On a 30k-node graph a click went from ~32ms to ~5.7ms and a deselect to ~1ms
- A reveal from the sidebar is one store write again: it used to chain four actions and fire four version bumps, four full layout passes, up to three undo steps and a whole-layout localStorage write per click: the same rebuild churn that made selecting cards lag. The auto-hide pass also stopped rebuilding a Set of the hidden ids once per node, which was quadratic on a 30k-card graph and ran on every reveal
- Layout persistence is debounced (flushed on pagehide) instead of serialising the panel tree and every view's settings and positions to localStorage on each of a gesture's store writes
- Stale per-view hide layers and collapsed folders no longer survive an import: they also forced every open view to run its own layout pass (needsLayoutDerivation) for a graph that never asked for one, and dead card positions no longer pile up in localStorage across imports
- localTree directory walk: the queue-time fs.stat per directory entry now fans out with Promise.all instead of awaiting serially inside the dirent loop (top-ranked serial_await_in_loop opportunity; the follow/leaf decision still sees all inode marks before it runs).

## [0.7.1] - 2026-09-12

### Security

- Restored column-level privileges on profiles: the table-level INSERT/UPDATE granted during v0.7.0 let a signed-in user set their own plan over the REST API (migration 0026)

### Fixed

- Docs pages are re-seeded so the Nodes to Cards copy rename reaches environments where the seed had already been applied (migration 0027)

## [0.7.0] - 2026-09-12

### Fixed

- **Profiles row now created at signup**: new users automatically get a `profiles` row with the free plan: previously the row only existed after saving Settings → Account, causing plan-dependent features to fail. All existing users backfilled (migration 0025).
- **`app.fewer.directory` now lands on the app**: the app origin's root redirects to `/app` in `middleware.ts` (302) instead of relying on Netlify `Host`-conditioned redirect rules, which were not honored for these custom domains in production (the root served the marketing homepage). The `www.fewer.directory` → apex redirect already ran in middleware, confirming middleware executes, so the routing move uses that same reliable path.
- **Google Drive OAuth scope reduced to minimum**: the Drive cloud adapter now requests `https://www.googleapis.com/auth/drive.metadata.readonly` instead of `drive.readonly`. The app only reads file/folder metadata (names, types, sizes, web links) to build the graph and never touches file contents, so the narrower readonly-metadata scope satisfies the Google OAuth "minimum scopes" verification requirement. Deployment docs updated accordingly.

- **Fix crash on New File button**: right-clicking a folder/file with no data source loaded (`dataSource` is `null`) still crashed with `Cannot read properties of null (reading 'startsWith')`. The earlier empty-graph fix only guarded `providerLabelFromSource`; the crawled-file check in `FileEntryContextMenu` now null-guards too.
- ASCII tree imports are now header- and footer-aware: the "Directory Tree Structure" title, the "Created with fewer" credit line, and trailing "N directories, M files" style summaries are stripped instead of being imported as phantom nodes.
- Selecting a node now highlights only its ancestor-path edges (from the node up to the root parent) instead of every incident edge: child edges are no longer colored when a folder is selected.
- Highlighted ancestor-path edges now render on top of crossing default edges again: the sort comparator was inverted, so highlighted edges were ordered at the front of the array and painted underneath grey edges at intersection points. The highlight sort is corrected and the tree sort (relayout/connect/import) now keeps raised edges last.
- PNG/SVG exports now match the live canvas: theme colors (light/dark/custom), full node cards (folder header + child rows + footer, file icon + extension/size), per-style edge geometry (curved/angled/straight) with width/dash pattern and correct anchors for TB/LR/RL/BT layouts, and the selected-folder glow ring. Hidden nodes are no longer emitted into image exports.
- Fixed a crash when deleting a parent node that had hidden children: the deleted subtree stayed in the hidden-nodes list, and building the Hidden panel read an undefined node and threw TypeError on hiddenTreeSort. Deleting a parent now also purges its children from the hidden/auto-hide/reveal view-state (they're removed, as expected), and the hidden-tree builder ignores stale ids defensively.
- Client-side input validation: every user-text field saved to the database (account profile, saved-graph names, gallery title/description, custom-theme names) now rejects non-string / broken-interpolated values like "null", "undefined" and "[object Object]", trims surrounding whitespace, and enforces length caps before submitting.
- Prevent '@' in usernames: a username containing '@' collided with the login flow's email-vs-username detection (which keys off '@') and could never be used to sign in. Usernames are now rejected on save (client and server) if they contain '@'.
- Signing in with a username now logs the user in immediately: /api/login returns the signed-in session, and the login dialog pushes it into the browser auth client via setSession (firing onAuthStateChange) so the app reflects the signed-in state without a page refresh. The session is only returned after a successful password check, so it doesn't introduce account enumeration.
- Empty-state no longer shows Import / Load sample when a graph exists but every node is hidden. When 'Show Files' is off on a graph that is made only of file nodes (or all nodes are otherwise hidden), the canvas now shows an 'Everything is hidden' panel with a 'Show Files' button instead of the misleading 'No directory loaded' import/sample actions. Applies to the React Flow empty-canvas panel.
- SVG and PNG exports are now blocked when every exportable node is hidden. Image exports mirror the live canvas and filter out hidden nodes, so exporting with all non-hidden count at zero produced a blank file. The Export panel now disables Download for SVG/PNG in that case (including when 'Export Selected' leaves nothing visible) and shows a hint pointing to the Hidden panel → Reveal All.
- env-sync GitHub push no longer hangs: empty .env values are skipped with a warning instead of making gh prompt for a body interactively, and Netlify-only GITHUB\_\*-prefixed OAuth vars are skipped because GitHub Actions reserves that name prefix (they previously failed with HTTP 422 on every sync).
- Plans links in Settings and the History dialog open /docs/plans in a new tab, and the plans page now exists: the docs index and /docs/plans render the tier table from content_pages (seeded via scripts/gen-seed-plans.py).
- Sign-up with an already-registered email no longer pretends to succeed: Supabase returns user:null (anti-enumeration) for duplicate emails and the dialog silently showed 'Check your email': the dialog now detects it, tells the user the email is taken, and switches to the sign-in form with the email prefilled.
- Password reset flow actually completes now: the reset email link previously landed the user back in the app signed-in without ever setting a new password. A new /auth/reset-password page (reached via the callback's next param) lets the user set and confirm the new password with the live requirements checklist.
- Editing a gradient slot's base color no longer resets its gradient endpoint and angle
- Tags: right-click menus on tagged cards no longer break (the tag ring wrapper intercepted the context-menu trigger: the ring is now an absolutely-positioned masked overlay inside the card), the ring no longer bleeds through translucent card bodies so only the thin border band is colored, and the Tags submenu is available on file cards without Power User mode.
- Tags: tag filter now works (applyTagFilter was missing from the store type definition); shift+drag multi-select no longer triggers an infinite render loop (onSelectionChange was writing store edges which re-triggered the edge-highlight effect in a cycle: the effect now reads edges via getState() and the handler no longer writes them).
- Tags: restore the original search-only applySearchInternal (3-arg) in graphSlice and historySlice, removing tag-filter dimming from the search path: tag filtering is now handled entirely by the hide mechanism in the tagsSlice, matching the category-filter pattern.
- Ctrl/⌘+scroll now pans the canvas in Scroll to Zoom mode instead of continuing to zoom; trackpad pinch-zoom is unaffected
- H / Shift+H now route through the active view's hide layers in split-view layouts: hiding selection writes to the active leaf's individual layer, and Shift+H clears both the leaf's layers and the global hidden list (previously Shift+H could not reveal nodes hidden in the active view, and its restored-count toast showed the selection size instead of the number of nodes restored)
- Hiding a folder (H key) now hides its descendants too in split views: the per-view hide layer expands the subtree like the global hide always did. Hidden nodes now appear under Hidden Cards again (the panel reads the active view's resolved hide layers instead of a removed store field), and edges to leaf-hidden nodes no longer resurrect after graph updates.
- Fix e2e context menu tests to wait for menu animation before clicking
- Restore SearchPanel mount accidentally dropped in panel tree refactor
- Rename input now selects only the label part of the filename (e.g. "package" in "package.json") and keeps that selection stable while the context menu closes
- Multi-tab graph clobbering: working graph now lives in sessionStorage so each browser tab keeps its own independent canvas, eliminating silent last-write-wins data loss
- Prune transient React Flow fields (selected, dragging, measured, highlighted, dimmed) from nodes before cloud save and session cache: smaller payloads, no false version diffs
- Nodes created via handle drag now appear at the cursor drop position instead of a hardcoded offset
- Newly created nodes never overlap existing nodes: collision resolution runs on every creation path (child, parent, standalone, drop)
- Node creation drop position now uses direction-aware collision resolution: nudges away from collided card instead of grid-shifting right, with small 12px padding
- Touch: handle-drag node creation now uses changedTouches for touchend events
- Collision resolution during node creation skips hidden nodes: drops no longer displaced by invisible file cards
- Collision resolution during node creation skips hidden nodes: drops no longer displaced by invisible file cards
- Batch selection context menu now opens at cursor position instead of top-left corner of screen
- Persist undo/redo history across page reload via sessionStorage
- Split fileOps.ts into testable filePaths.ts + fileRender.ts; flatten nested moveFile/entryExists; add characterization tests

### Added

- Exports now carry a "Created with fewer: <url>" credit by default: a clickable watermark in corner of SVG/PNG, a comment line in CSV/DOT/sh/bat, a footer line in the ASCII directory tree, and a meta.generatedBy field in JSON. A toggle in the Export panel turns it off.
- Version history for saved graphs: each save keeps an automatic snapshot of the graph (deduped + capped at 50 per graph), restored or deleted from a new History button on each saved graph. Restore loads the version as unsaved changes - hit Save to keep it. New graph_versions table (migration 0017) + /api/graphs/[id]/versions routes.
- Public community gallery: signed-in owners can opt a public share into the gallery (toggle + title/description in the Share dialog). Browsed logged-out at /gallery (new /api/gallery listing with pagination); clicking a card opens the graph in the app. Unshare instantly delists. Migration 0018_gallery.sql adds in_gallery/gallery_title/gallery_description/node_count to shared_graphs.
- Save dialog now has a Destination picker: create a new saved graph, or update an existing one by selecting it - updating keeps the graph's share link and records a fresh version history snapshot instead of always making a new graph.
- Settings gains a dedicated Account tab (separate from About): signed-in users can save a first name, last name, and username: stored per account in the new owner-only `profiles` DB table (migration `0019_profiles.sql`, `/api/profile`) (and it keeps the Sign out and Delete account actions in the same tab. Usernames are unique (case-insensitive)) enforced by a partial unique index (migration `0020`) and a friendly "already taken" error in `/api/profile`.
- Login now accepts a username OR email: the sign-in dialog has an Email/Username picker, and username credentials are resolved to the account email server-side in a new POST /api/login (service role, profiles table) before Supabase's normal email/password auth. Failed attempts return a single generic message so the endpoint can't be used to enumerate accounts.
- Publishing a graph to the public gallery now requires the user to have set their first name and username: if either is missing, the share dialog blocks the publish (gallery toggle and Publish button) and redirects the user to Settings → Account to fill them in.
- Blog and docs are now headless: posts/pages live in a Supabase content_pages table (migration 0021) and are read at request time with a 60s revalidate, so publishing a new blog post or fixing a doc typo no longer needs a deploy. Read via supabase from /blog, /blog/[slug], /docs and /docs/[slug]; the markdown in content/blog/ and content/docs/ stays in-repo as a source-of-record backup. Writes are done via Supabase Studio (service role), gated by a public-read-only RLS policy.
- Internet Archive import: paste any archive.org item URL (details, download, or metadata link) into Import from URL and fewer builds the full file tree from the archive.org metadata API: a single request, so items import without the crawl page/depth limits, with real file sizes and per-file archive.org links (right-click Download / Open at source work as with other URL imports). Auto-generated thumbnails, item tiles, and \_meta.xml files are filtered out; results are cached 24h like other URL imports.
- Account plans (free/pro) with server-side limits: new profiles.plan column (migration 0022, column-level revokes so only the service role can change a plan). Free accounts get 5 saved graphs and 3 watched indexes; cloud connectors (private GitHub/Drive/OneDrive/SharePoint/Azure) and invite-only sharing become Pro features: enforced in /api/graphs, /api/watch, /api/cloud/connect, and /api/share with clear 403 plan_limit errors (public links, updates to existing graphs, and re-watching existing indexes are never blocked). New /docs/plans page documents the tiers
- Stripe billing: self-serve Pro checkout ($7/mo) from the History dialog's upgrade prompt, Stripe-hosted billing portal for payment method/invoices/cancellation, and a signature-verified /api/billing/webhook as the sole writer of profiles.plan (subscription status → pro/free). Billing routes are env-guarded (503 until STRIPE_SECRET_KEY/STRIPE_WEBHOOK_SECRET/STRIPE_PRO_PRICE_ID are set) and profiles.stripe_customer_id is service-role-only (migration 0024). /docs/plans updated with the checkout flow.
- Settings → Account gains a Plan & billing card: shows your current plan (Free/Pro) with an Upgrade to Pro button on free accounts, and a Manage subscription button on Pro that opens the Stripe billing portal (update card, invoices, cancel). /api/profile now returns the account plan; plans.md updated to point at the new card.
- Account tiers split out into the four-tier table (Guest / Free / Pro / Team) with prices on /docs/plans; Guest is the signed-out tier (local import, watermarked exports, hash sharing < 2,000 chars), Free drops to ~3 saved graphs + 30-day version history, Pro gains 1-yr history, saved themes, 5-10 watched indexes, crawl quota, watermark removal and large-payload short links, and Team lists org workspaces / private gallery / shared theme libraries / admin controls as the next rollout.
- Sign in with Google or GitHub: one-tap OAuth buttons on the sign-in and sign-up screens (Supabase OIDC providers, PKCE flow through the existing /auth/callback route). Provider credentials must be enabled in the Supabase dashboard first, see /docs/accounts.
- Passwordless sign-in link: 'Sign in with a link' on the sign-in screen emails a one-tap sign-in link (expires in an hour); first use creates the account, so it doubles as passwordless sign-up.
- Change email: signed-in users can update their account email from Settings → Account; a confirmation link is sent to the new address and the change only applies after it's confirmed.
- Sibling sort controls: folders' children can now be ordered by Name, Size, or Type (ascending/descending) via Settings → Appearance → Sibling Sort, applying recursively and relayout immediately; the choice persists with your other preferences.
- Drag from any node's input handle to create a parent folder for that node (always a folder, inserted between the node and its existing parent when it has one).
- Custom theme gradients: canvas background, folder body, and file body slots can now render a two-stop linear gradient (endpoint color + angle) via the Custom Theme Editor; exposed as -gradient CSS variables
- Per-section undo buttons (Canvas & Text, Folders, Files) in the Custom Theme Editor that revert a section's slots, with drag-coalesced steps
- Tags: assign named, colored tags to folders and files. Each tagged card shows a permanent highlight ring with its tags colors split evenly around the border (stepped, up to 5 colors); the ring yields to the selection ring while the card is selected. Assign via right-click > Tags on any card, manage the palette in the sidebar Tags panel, filter the canvas with tag chips in search (non-matching cards dim), and sort siblings by tag via Settings > Appearance > Sibling Sort > Tag. Tags travel with saved and shared graphs.
- Blender-style dockable panel areas: drag sidebar sections into separate columns, switch between Graph View and section editors per column, dock areas to left or right side. Sidebar can be relocated to left or right edge of screen. Column widths are resizable.
- Blender-style corner-drag split and join for panel areas: split any area by dragging from its corner, merge areas back together by dragging toward a neighbor. Divider drag between areas adjusts ratio. Full binary split tree layout model (v2) with v1 migration.
- Batch actions for multi-selection: Hide, Show, Collapse Folders, Expand Folders, Copy Paths
- Canvas selection menu: Select Descendants, Select Same Extension, Select Same Category
- Batch Tags… action: assign/remove tags across a multi-selection via a shared tag picker
- Collapse/expand folder cards: compact file-size pill for collapsed folders with chevron toggle in the header, per-leaf view state, leaf-aware batch actions, and context menu items
- Select by Type and Select by Category options in file context menu to quickly select all files sharing the same extension or category
- Add Parent Card option in file and folder context menus
- Cross-tab preference sync: theme and app settings now update live in other open tabs via storage events, so all tabs stay in sync without a manual reload
- Snapshot dataVersion field + normalizeSnapshot on load: validates tag registry, drops dangling tag refs, coerces invalid tag colors to fallback
- Per-view settings (hide layers, collapse, minimap, edge style) now persist to localStorage and survive reload
- Server-side 500k char size guard on saved graph API to prevent oversized payloads from tags/node growth

### Changed

- Share dialog: when 'List in the public gallery' is on, the action becomes 'Publish to gallery' and the manual copy-link field hides (the graph is live at /gallery instead); publishing shows a confirmation toast.
- Share dialog: 'Anyone with the link' is now a switch you can toggle off, and sharing defaults to off - so the default state is private (no sharing) without a separate 'Private' option. Both 'Anyone with the link' and 'Invite only' switches are mutually exclusive toggles; turning both off makes the graph private.
- Share dialog: the access toggles now switch off when clicked (clicking the row no longer overrides the toggle, so you can turn a toggle back off), and the redundant footer Close button is removed - the dialog still closes via the corner X or clicking outside.
- Updating a saved graph with no actual changes is now detected (order-independent deep compare of the snapshot vs the saved data): you're told 'no changes - no new version added' and nothing is written, instead of silently bumping the timestamp. Version-history dedupe now uses the same canonical comparison, so identical snapshots can't spawn duplicate versions.
- Sign-in field now auto-detects email vs username: the Email/Username split is gone: one 'Email or username' field. Input containing '@' is an email, otherwise a username, matching /api/login's existing logic (usernames can't contain '@').
- The account dropdown in the top-right corner now shows the user's display name instead of always the email: first name (plus last name when set), falling back to the username, then the email address as a last resort.
- Watch-digest nightly job moved from Netlify scheduled functions to a GitHub Actions cron workflow (.github/workflows/watch-digest.yml, 23:59 UTC + manual dispatch): Netlify's free-tier 10s function timeout couldn't fit a multi-index crawl. Job logic extracted to src/lib/fewer/watchDigest.ts, run by scripts/watch-digest.ts; /api/watch/run stays as a cron-secret-protected manual trigger. Removed netlify/functions and the @netlify/functions dependency.
- Plan metering: version history (automatic save snapshots, restore, delete) is now a Pro feature - free accounts save and update graphs as before but no longer record snapshots, and the History dialog shows a Pro upgrade note instead. Pro watched indexes are now capped at 10 (was unlimited; free stays 3) to match crawl/digest costs - the /docs/plans page reflects both.
- Pro subscription now billed in EUR (€7/mo); currency switch is a single env var (STRIPE_PRO_PRICE_ID) per deployment
- Payment gateway (Stripe) is now behind a BILLING_ENABLED / NEXT_PUBLIC_BILLING_ENABLED feature flag that is OFF by default: /api/billing/\* return 503 and the app hides all upgrade/checkout UI, showing 'managed by the administrator' instead. Account plans are assigned directly in the database (profiles.plan) with operator SQL documented on /docs/plans.
- Plan metering rebalanced to the new tiers: free accounts get 3 saved graphs and an automatic 30-day version history (previously 5 saved graphs, no history), Pro keeps 1 year of history and 10 watched indexes, cloud-saved custom themes are now Pro-only, guests always export with the fewer watermark (branding toggle is signed-in only), and DB short links for large share payloads are Pro-only.
- Settings → Account now shows the account status: a colored Free/Pro/Team plan badge, live usage meters (saved graphs and watched indexes against the plan's limits, red fill when over cap), the version-history retention window, email verification state, and member-since date. /api/profile now also returns current saved-graph and watched-index counts.
- Plan-granted copy fixes: when billing is disabled the Account card now says 'Upgrades are granted by your administrator' on Free, 'Pro was granted by your administrator' on Pro, and 'Team is managed by your organization administrator' on Team: instead of the confusing blanket 'Plans are managed by the administrator'.
- Removed the fictional admin from plan copy: Free now reads 'Self-serve upgrades are currently off', Pro reads 'Pro is enabled for this account', and the History dialog no longer blames an administrator for missing history.
- Plan-copy lines in Settings and the History dialog now link to /docs/plans and drop the em-dash.
- Sign-up now asks for the password twice: a confirm-password field with live mismatch feedback prevents typos, alongside the existing requirements checklist.
- Account deletion now uses a 7-day grace window instead of immediate removal: 'Delete account' schedules the deletion (the account looks gone right away), the nightly purge job permanently removes data when the window lapses, and signing in again before then cancels the deletion: a free recovery path against accidental or takeover-driven deletion. Job runs via GitHub Actions cron (purge-deleted-accounts.yml), same pattern as the watch digest. Privacy policy and /docs/accounts updated to disclose the window.
- Changing the layout direction or the Crown Shyness intensity no longer auto-relayouts the graph: nodes keep their positions and re-layout runs only via the Rearrange button or Alt+R
- Crown Shyness multiplier can now be typed in as a custom value: click the value next to the slider in Settings → Advanced (store clamps to 0–3×)
- Tags: color editing now uses the same react-colorful picker as the Custom Theme Editor (click a tag swatch in the sidebar Tags panel to expand it), and new tags pick a color from a palette swatch row at creation in both the context menu and the sidebar; fixed the assigned-tag checkmark overlapping the color dot in the Tags submenu.
- Tag filter now hides non-matching nodes from the canvas (same mechanism as the category filter in Graph Analytics) instead of dimming them. Toggle a tag chip in the search panel to show only cards carrying that tag; matching cards stay on canvas, non-matching ones are hidden and appear in the Hidden panel. Clear with the X button or uncheck the tag.
- Sidebar Tags section now has a "By tag" filter list (matching the Graph Analytics "By category" pattern) with tag counts and colored progress bars: click a tag to show only cards carrying it, click again to clear.
- Reorganized context menus into grouped sections with submenus: folder menus use Arrange/Visibility/Info submenus in advanced mode, batch menus show Copy/Cut/Duplicate/Hide top-level with More Actions and Select submenus, canvas edge right-click shows minimal Delete Edge menu, pane menu groups View controls separately from actions, Delete always last and red across all menus
- Canvas batch selection menu now uses Radix submenus matching node context menu behavior
- Remove icon from Tags context menu item for consistent text-only menu styling
- Multi-select category filter: users can now select multiple file-type filters simultaneously (OR semantics), matching the existing tag filter pattern
- Cloud-synced panel layout: Blender-style docked area tree (splits, leaf editors, per-view settings) is now included in user_settings and synced across devices alongside theme/appearance/display preferences; invalid trees from cloud are gracefully skipped.
- Cloud-synced panel layout: Blender-style docked area tree (splits, leaf editors, per-view settings) is now included in user_settings and synced across devices alongside theme/appearance/display preferences; invalid trees from cloud are gracefully skipped.
- Split uiSlice into focused sub-slices (search/selection/visibility/folder/collapse/panel/dialogs) exposing the same store API
- Extract shared fullName node-name helper (graphSlice + BatchRenameDialog) and reuse getDescendants for hide expansion
- GraphCanvas: extract renderCanvasContextMenu as a pure sibling function, reducing CanvasInner by ~90 lines and its cyclomatic complexity
- Refactored history.ts from two CCN-24 switch statements to a dispatch-table pattern with flat per-op handlers and shared helpers (repath/relocate/mergeNew/excludeIds)
- Split monolithic fileOps.ts into fsPrimitives + folderSync + facade to break shotgun-surgery co-change pattern (25 partners → isolated modules). Flattened moveFile/entryExists nested complexity. Added 11 tests for entryExists, getUniqueName, refreshViaPathWalk.
- Layout direction switches now regenerate edge ids with a deterministic counter instead of a timestamp+random suffix (visible in exported JSON/CSV edge ids)

### Security

- Server-side input validation: the /api/profile, /api/graphs, /api/themes and /api/share routes now re-validate every user-text field with the same shared validator the client uses, rejecting non-string / broken-interpolated values ("null", "[object Object]", control characters) with a 400 before anything is written to the database.

### Performance

- Split fileSystem.ts into focused modules (fsHandleWalk, fsEntryWalk, fsInputFallback, fsFilters) to reduce nesting 5→3 and CCN 18→4-11 per function
- Layout settings (edge style, animation, stroke, width, corner radius, node size) apply in a single store write instead of two, halving subscriber notifications

## [0.6.1] - September 3, 2026

### Changed

- Extract bug-report GitHub issue builder into testable src/lib/fewer/bugReport module (reduces cyclomatic complexity, adds unit tests)
- Reduce cyclomatic complexity of SVG export folder-card renderer by extracting child-row, metric, icon, and stroke helpers
- Remove dead CustomThemeEditor component (superseded by ThemeEditorDialog)
- Extract theme editor positioning/color logic into testable module with paired tests
- Help tab links (Blog, Documentation) open in a new tab instead of navigating away
- Unhiding a node from the Hidden nodes panel now auto-selects the revealed node on the canvas
- Username uniqueness is now enforced exactly at the database level: stored usernames must be trimmed and lowercase (new CHECK constraints), so handles can never collide via spelling variants like "foo" vs "Foo" vs " foo " even when written outside the API.
- Refactor KeyboardShortcuts into a command-table architecture with pure testable rules in keyboardShortcuts.ts; extract openFolderInExplorer to fileOps.ts; consolidate event-name constants across 5 files; add 32 keyboard-shortcut tests
- Re-layout no longer runs automatically after actions (add node, collapse/expand, hide, direction/shyness/size changes, drag-merge, initial load): it now runs only via the Rearrange Graph button or its keyboard shortcut
- Hide the Export Selected option for non-image exports when only a single file node is selected (PNG/SVG image exports of a single file still keep the option)
- Exported images no longer include the selection ring around selected nodes: selection is a canvas-only affordance
- PNG and SVG exports now carry a fewer logo watermark badge (inline vector mark + wordmark, linked to the homepage) instead of the plain text credit line
- Refresh from Disk now actually re-scans the folder (was a no-op stub); shows added/removed counts. Falls back to a local-path re-walk via the dev server when no File System Access handle exists (drag-imports delivered as a path, Flatpak/Snap portalized drops, subfolders)
- Invert toast and minimized dock pill colors against page background, matching the tutorial dialog.

### Fixed

- Consolidated minimized dialog pill icon color: icons now inherit the pill's inverted text color (`text-current/60`) instead of hard-coded `text-muted-foreground`/`text-primary`, so they stay legible on both light and dark surfaces.
- Sidebar hover ring on hidden-node rows now clears after unhiding a folder (was lingering on the revealed nodes)
- Saving your first/last name and username in Settings -> Account no longer fails with 'permission denied for table profiles': the profiles table was missing the required INSERT/UPDATE grants for authenticated users (RLS was already gating owner-only access).
- Clicking a hidden search result now also reveals all of its parent folders up to the root, so the match is never left under a still-hidden ancestor
- Fix infinite re-render cascade: Radix TooltipProvider context (moved to page-level), useToast [state] dep (→[]), Button forwardRef
- Replace Button inside TooltipTrigger asChild with native <button> + buttonVariants() to break Slot+forwardRef infinite re-render loop in Sidebar
- Remove Radix Tooltip from Sidebar trash button. Slot createRef loop causes infinite re-render on mount
- Upgrade all @radix-ui packages to latest (React 19 ref-composition fix from radix-ui#3963): restores styled Tooltip in Sidebar
- Shift+drag box selection no longer makes hidden nodes reappear on the canvas (selection re-assert now maps only visible canvas nodes)
- Selecting an edge and pressing Delete (or Backspace) now unparents the child node instead of doing nothing (React Flow's internal `selected` flag on edges was being wiped on every selection change by `setRfEdges`)
- Loading a saved or shared graph no longer overwrites your app settings (layout direction, edge style, theme, node dimensions, minimap, display filters): settings follow your account, not the graph. Saved-graph payloads are now graph-only; layout direction was removed from them.
- Keyboard shortcut toasts (Deleted, Pasted, Duplicated, Graph relayouted, Cards parented) no longer fire when the shortcut performs no action: they only fire when the underlying store action actually mutates the graph
- Clicking a dialog's open button while it is minimized now restores (maximizes) it instead of doing nothing.
- Clicking a dialog's open button while it is minimized now restores (maximizes) it instead of doing nothing.

### Added

- Search terms are now remembered per browser session and shown as recent searches in the search panel (stored in sessionStorage, with clear option)
- Batch rename: `*` wildcard in Find matches anything; `*` in Replace keeps the matched part, so you can rename without retyping names (e.g. Find `*` → Replace `Photo *`)
- Dialogs (settings, import, save/share graph, tutorial, shortcuts, auth, and others) are now draggable via a grip handle in the title area; dialog stays clamped to the viewport
- Any dialog can be minimized to a dock pill (drag to snap to screen edges, click to restore); added minimize button next to close in every dialog and the theme editor
- Search bar for docs page to filter documentation by title and description
- The graph on your canvas now survives a page reload: nodes, edges, and positions are cached in localStorage and restored on your next visit, no account needed.

## [0.6.0] - 23rd August 2026

### Added

- Hidden children in a folder card child list now render desaturated (reduced saturation and opacity) with a tooltip, so hidden entries are distinguishable at a glance.
- **Crown Shyness slider**: adjustable branch-spacing intensity (0–3×) in Settings → Advanced (Power User mode); relayout applies instantly on release
- Selection Ring color control: the outline around the selected node is now a themeable --fewer-select-ring variable with a picker in the Custom Theme Editor (Canvas & Text section). SVG/PNG exports follow it, and all built-in presets ship a matching ring accent.
- Hovering a row in the Hidden nodes panel highlights the corresponding folder(s) on the canvas, like global search highlighting.
- Hidden nodes panel now groups hidden files under their visible folder (with hidden count) instead of one flat list, so you can always tell which folder they belong to.
- Hovering a folder header in the Hidden nodes panel now also highlights the hidden child rows inside that folder card on the canvas.
- Hovering a folder in the Hidden nodes panel now also highlights the ancestor-path edges (root→folder) on the canvas, mirroring selection edge highlighting.
- Batch actions in the node context menu: with multiple nodes selected, right-clicking any selected node now shows a Batch actions section. Rename… (find/replace + prefix/suffix + numbering dialog with live preview), Copy, Cut, Duplicate, Move to Folder… (folder-picker reparent), Unparent, and Delete N Items. Each batch action is a single undoable history entry.
- Drag-a-directory-to-import: dropping a folder onto the empty canvas imports it directly with your saved import settings. Channels the drop through File System Access handles, legacy file-entry fallback, and (for portalized Chromium (Flatpak/Snap, e.g. Vivaldi) where the drop only arrives as a local path) a new `/api/list-directory` local-server walk; where none exist you get a hint to use the Import dialog.
- Canvas context menu now shows a 'Batch actions' section whenever multiple nodes are selected (including Shift+drag box select): Rename…, Copy, Cut, Duplicate, Set as Parent (when the last-selected node is a folder) and Delete N Items: mirroring the multi-select submenu on node cards.

### Fixed

- **`app.fewer.directory` now lands on the app**: the app origin's root redirects to `/app` in `middleware.ts` (302) instead of relying on Netlify `Host`-conditioned redirect rules, which were not honored for these custom domains in production (the root served the marketing homepage). The `www.fewer.directory` → apex redirect already ran in middleware, confirming middleware executes, so the routing move uses that same reliable path.
- **Google Drive OAuth scope reduced to minimum**: the Drive cloud adapter now requests `https://www.googleapis.com/auth/drive.metadata.readonly` instead of `drive.readonly`. The app only reads file/folder metadata (names, types, sizes, web links) to build the graph and never touches file contents, so the narrower readonly-metadata scope satisfies the Google OAuth "minimum scopes" verification requirement. Deployment docs updated accordingly.

- **Fix crash on New File button**: right-clicking a folder/file with no data source loaded (`dataSource` is `null`) still crashed with `Cannot read properties of null (reading 'startsWith')`. The earlier empty-graph fix only guarded `providerLabelFromSource`; the crawled-file check in `FileEntryContextMenu` now null-guards too.
- ASCII tree imports are now header- and footer-aware: the "Directory Tree Structure" title, the "Created with fewer" credit line, and trailing "N directories, M files" style summaries are stripped instead of being imported as phantom nodes.
- Selecting a node now highlights only its ancestor-path edges (from the node up to the root parent) instead of every incident edge: child edges are no longer colored when a folder is selected.
- Highlighted ancestor-path edges now render on top of crossing default edges again: the sort comparator was inverted, so highlighted edges were ordered at the front of the array and painted underneath grey edges at intersection points. The highlight sort is corrected and the tree sort (relayout/connect/import) now keeps raised edges last.
- PNG/SVG exports now match the live canvas: theme colors (light/dark/custom), full node cards (folder header + child rows + footer, file icon + extension/size), per-style edge geometry (curved/angled/straight) with width/dash pattern and correct anchors for TB/LR/RL/BT layouts, and the selected-folder glow ring. Hidden nodes are no longer emitted into image exports.
- Fixed a crash when deleting a parent node that had hidden children: the deleted subtree stayed in the hidden-nodes list, and building the Hidden panel read an undefined node and threw TypeError on hiddenTreeSort. Deleting a parent now also purges its children from the hidden/auto-hide/reveal view-state (they're removed, as expected), and the hidden-tree builder ignores stale ids defensively.
- Client-side input validation: every user-text field saved to the database (account profile, saved-graph names, gallery title/description, custom-theme names) now rejects non-string / broken-interpolated values like "null", "undefined" and "[object Object]", trims surrounding whitespace, and enforces length caps before submitting.
- Prevent '@' in usernames: a username containing '@' collided with the login flow's email-vs-username detection (which keys off '@') and could never be used to sign in. Usernames are now rejected on save (client and server) if they contain '@'.
- Signing in with a username now logs the user in immediately: /api/login returns the signed-in session, and the login dialog pushes it into the browser auth client via setSession (firing onAuthStateChange) so the app reflects the signed-in state without a page refresh. The session is only returned after a successful password check, so it doesn't introduce account enumeration.
- Empty-state no longer shows Import / Load sample when a graph exists but every node is hidden. When 'Show Files' is off on a graph that is made only of file nodes (or all nodes are otherwise hidden), the canvas now shows an 'Everything is hidden' panel with a 'Show Files' button instead of the misleading 'No directory loaded' import/sample actions. Applies to the React Flow empty-canvas panel.
- SVG and PNG exports are now blocked when every exportable node is hidden. Image exports mirror the live canvas and filter out hidden nodes, so exporting with all non-hidden count at zero produced a blank file. The Export panel now disables Download for SVG/PNG in that case (including when 'Export Selected' leaves nothing visible) and shows a hint pointing to the Hidden panel → Reveal All.
- **Edge delete could re-select a previously-selected node** (e.g. "A copy"): React Flow-driven selection changes never sync back to the store's per-node `selected` flags, so a stale flag resurrected the selection whenever the canvas rebuilt nodes on a graph edit: deleting an edge, cut/copy/paste, hide, and similar. Selection flags are now mirrored from the canonical `selectedNodeIds` (both when selection changes and when nodes are rebuilt for React Flow), so the store stays self-consistent on every path.
- Unparenting could leave a stale highlighted edge: the ancestor-path highlight (designed so the selected node's path glows) was only recomputed on selection/theme changes, so editing the graph (unparent/delete/cut/paste) kept a leftover highlight on edges that used to be on the selected node's path: e.g. unparenting 'utils' in fewer → src → utils left the fewer → src edge glowing. The highlight is now recomputed on every graph change, so it always reflects the live structure.
- Right-clicking an edge opened the context menu at the center of the canvas instead of at the mouse pointer (edge menu used the container's center point; the pane menu already used the cursor). The edge context menu now opens at the mouse position.
- Delete Edge no longer appears in the canvas context menu when no edge is the target: opening the pane context menu (or any context menu not on an edge) now clears the remembered edge, and the item is hidden if the previously remembered edge no longer exists.
- Explicit node zIndex:1000 + edge zIndex:0 defaults guarantee nodes always render above edges; added elevateNodesOnSelect prop
- Hide/show nodes no longer triggers graph relayout, visibility changes only
- File and folder siblings with different full names (e.g. 'foo' folder + 'foo.txt' file) no longer falsely conflict during add/connect/rename
- The Include File Cards toggle no longer bypasses the auto-hide limit: re-enabling file nodes re-applies the large-folder auto-hide threshold (and the max display depth limit), so files under over-threshold folders or beyond the depth limit stay hidden instead of all flooding onto the canvas.
- The auto-hide limit slider no longer reveals file nodes when Include File Cards is off: decreasing the threshold now correctly keeps file-hidden nodes hidden regardless of auto-hide reconciliation.
- Revealing a hidden folder (Show Subtree) no longer reveals subtree entries the user had independently hidden before the folder was hidden: independently hidden nodes and their descendants are now preserved across parent hide/reveal cycles.
- env-sync GitHub push no longer hangs: empty .env values are skipped with a warning instead of making gh prompt for a body interactively, and Netlify-only GITHUB\_\*-prefixed OAuth vars are skipped because GitHub Actions reserves that name prefix (they previously failed with HTTP 422 on every sync).
- Shift-click multi-select no longer triggers unwanted native text selection across the canvas.
- Toast notifications no longer block the minimap: the toast viewport is now click-through (pointer-events off) while individual toasts stay interactive.
- The minimap no longer stops panning after the layout direction changes or saved settings load: the canvas previously force-remounted the ReactFlow tree on every post-mount direction change (the responsive LR default on screens under 2560×1440, the sidebar/Ctrl+L toggle, or cloud/local settings sync), which recreated the minimap's pan/zoom instance that @xyflow/react 12.11.2 never re-binds: leaving minimap drag/wheel dead. Direction changes now re-lay the graph in place without a remount.
- Minimap no longer lets canvas nodes bleed through it: the panel now uses the app's frosted-glass treatment (80% background + 24px blur) instead of a flat 60%-transparent fill
- **Canvas fits the whole graph after an import again**: the initial fit silently no-oped on any graph taller than the viewport. With viewport culling (`onlyRenderVisibleElements`), nodes outside the canvas are never mounted and never measured, and React Flow's `fitView()` computes bounds from measured nodes only, so a fresh load (viewport at identity) fit to a handful of visible nodes, left the zoom stuck at 1x, and culled the rest of the graph offscreen (the sample tree showed 9 of 28 nodes). The initial fit now computes bounds from every laid-out node in the store (positions + type-aware sizes) and sets the viewport directly, with the same 0.2 padding and zoom clamp as before; the one-shot timer also survives the measure→relayout render churn right after a load instead of being cancelled by effect cleanup.
- Edges now snap to the correct sides immediately when switching layout direction (vertical ↔ horizontal): React Flow only re-measures handle positions on node mount/resize, so nodes that stayed visible kept stale bounds and their edges anchored to the old top/bottom handles until the node was scrolled off-screen and remounted. A direction change now force-refreshes handle bounds without remounting the canvas (the minimap pan/zoom fix stays intact).
- Hide/Show Children from the folder context menu no longer triggers a full graph relayout: both actions now go through the store's visibility-only hide/reveal paths, so nodes stay put and the viewport doesn't jump when zoomed in. Hide Children also hides each child's full subtree (matching the H shortcut, no more orphaned grandchildren on the canvas) and both actions are now undoable.
- Selected folder cards no longer draw overlapping rings: the NodeResizer guide line is hidden and its corner handles now follow the themed Selection Ring color
- Tutorial outline buttons (Back, Docs) no longer render invisible hover text on the inverted card: the shared outline variant's hover colors are overridden so the label keeps the card's text color with a subtle current-color hover fill in both themes.
- Tutorial overlay inverts correctly under custom themes: custom themes carry no Tailwind dark class on <html>, so the inverted card matched the page background and vanished; the card now derives light/dark polarity from themeMode plus the custom background's luminance instead of the dark variant.
- Tutorial no longer shows touch wording ("Tap", "Long-press") on desktops: device touch detection used maxTouchPoints/ontouchstart, which hybrid touch-screen laptops satisfy; it now checks the pointer:coarse media query so only touch-primary devices get touch instructions.
- Tutorial hides the 'View keyboard shortcuts' step on touch-primary devices that have no physical keyboard
- Folder output-edge anchors no longer drift from the handle dot after a layout-direction change: the handle hover micro-interaction transitioned the position-class `transform` (translate), so on direction switches the dot animated while React Flow's rAF-delayed re-measure read mid-flight bounds and parked the edge a few px off the settled handle. The hover spring now uses the independent `scale` property, leaving the `transform`-based position swap instant.
- Search/hover highlight rings were invisible on folder/file cards because the custom node shadow (shadow-node-folder / shadow-node-file) overrode Tailwind's box-shadow ring; they now use an outline-based ring like the selection ring.
- Reveal All Cards (and Shift+H) no longer immediately re-hides a folder's children: the handler ran showAll() before setShowFiles(true), and setShowFiles(true) re-runs the large-folder auto-hide filter against the just-revealed state, so a folder with more children than the auto-hide threshold got its children hidden again in the same click. The order is now reversed so the reveal is the last write and sticks.
- Select Children in the folder context menu no longer undoes itself: the menu's post-activation click event bubbled through the React tree into React Flow's node handler, re-selecting the right-clicked folder after the children had been selected. Menu click/keyboard events are now contained inside the context menu (also fixes right-click → Escape selecting the node).
- Batch Move to Folder now allows moving items up into ancestor folders (parent/grandparent) instead of failing with \"No eligible items\"
- Open in File Explorer now works cross-platform: path resolution uses case-insensitive matching, BFS fallback across common user dirs (~/Downloads, ~/Desktop, ~/Documents), Windows backslash normalization, and ~-expansion instead of Linux-only dirname(cwd) guessing
- Local-filesystem API routes (/api/open-folder, /api/open-file, /api/list-directory, /api/resolve-path) are now gated to localhost requests: remote clients (e.g. accessing via LAN IP from a MacBook) get a 403 instead of silently opening/listing paths on the server machine. Context-menu 'Open in File Explorer' is visually disabled with an explanatory toast when accessed remotely. 'Open File' skips the server-side OS opener and falls back to browser preview for renderable types.
- Right-clicking after a Shift+drag box selection did nothing: React Flow renders a pointer-events rect over the selection, so the pane context-menu handler's container guard rejected the event and no menu opened. The canvas now handles React Flow's selection context menu, opening the same menu at the cursor.
- Right-clicking a selected node with multiple nodes selected (shift-drag, Select Children, …) now shows ONLY batch actions: the folder/file actions are hidden. Single-node right-clicks and empty-canvas/edge right-clicks keep their own menus.
- Batch actions differed between selection methods: the Shift+drag box-select right-click menu was missing Move to Folder… and Unparent, while Select Children's node-menu batch section lacked Set as Parent. Both menus (and any future multi-select surface) now build from one shared action list in src/lib/fewer/batchActions.ts, so every multi-selection shows the same options: Rename…, Copy, Cut, Duplicate, Set as Parent (when last-selected is a folder), Move to Folder…, Unparent, Delete N Items.
- Batch rename now applies find/replace to file extensions (e.g. .tsx → .jsx) instead of stripping them

### Added

- Exports now carry a "Created with fewer: <url>" credit by default: a clickable watermark in corner of SVG/PNG, a comment line in CSV/DOT/sh/bat, a footer line in the ASCII directory tree, and a meta.generatedBy field in JSON. A toggle in the Export panel turns it off.
- Version history for saved graphs: each save keeps an automatic snapshot of the graph (deduped + capped at 50 per graph), restored or deleted from a new History button on each saved graph. Restore loads the version as unsaved changes - hit Save to keep it. New graph_versions table (migration 0017) + /api/graphs/[id]/versions routes.
- Public community gallery: signed-in owners can opt a public share into the gallery (toggle + title/description in the Share dialog). Browsed logged-out at /gallery (new /api/gallery listing with pagination); clicking a card opens the graph in the app. Unshare instantly delists. Migration 0018_gallery.sql adds in_gallery/gallery_title/gallery_description/node_count to shared_graphs.
- Save dialog now has a Destination picker: create a new saved graph, or update an existing one by selecting it - updating keeps the graph's share link and records a fresh version history snapshot instead of always making a new graph.
- Settings gains a dedicated Account tab (separate from About): signed-in users can save a first name, last name, and username: stored per account in the new owner-only `profiles` DB table (migration `0019_profiles.sql`, `/api/profile`) (and it keeps the Sign out and Delete account actions in the same tab. Usernames are unique (case-insensitive)) enforced by a partial unique index (migration `0020`) and a friendly "already taken" error in `/api/profile`.
- Login now accepts a username OR email: the sign-in dialog has an Email/Username picker, and username credentials are resolved to the account email server-side in a new POST /api/login (service role, profiles table) before Supabase's normal email/password auth. Failed attempts return a single generic message so the endpoint can't be used to enumerate accounts.
- Publishing a graph to the public gallery now requires the user to have set their first name and username: if either is missing, the share dialog blocks the publish (gallery toggle and Publish button) and redirects the user to Settings → Account to fill them in.
- Blog and docs are now headless: posts/pages live in a Supabase content_pages table (migration 0021) and are read at request time with a 60s revalidate, so publishing a new blog post or fixing a doc typo no longer needs a deploy. Read via supabase from /blog, /blog/[slug], /docs and /docs/[slug]; the markdown in content/blog/ and content/docs/ stays in-repo as a source-of-record backup. Writes are done via Supabase Studio (service role), gated by a public-read-only RLS policy.
- Scroll action setting: the mouse wheel now pans the canvas vertically by default (Ctrl/⌘+scroll zooms), and a new Settings → Advanced toggle switches plain scrolling to zoom. Preference persists in synced/local user settings and saved-graph snapshots.
- Animate Selected Edges Only: a Settings → Appearance toggle that limits edge-motion animation to the edges along the selected nodes' ancestor path (the selection-highlighted edges) instead of every edge. Persists with user settings and saved graphs.
- Drag edge to empty canvas opens Add Node dialog (same as Alt+N) for the source folder
- Internet Archive import: paste any archive.org item URL (details, download, or metadata link) into Import from URL and fewer builds the full file tree from the archive.org metadata API: a single request, so items import without the crawl page/depth limits, with real file sizes and per-file archive.org links (right-click Download / Open at source work as with other URL imports). Auto-generated thumbnails, item tiles, and \_meta.xml files are filtered out; results are cached 24h like other URL imports.
- Select Children in folder context menu: select all child nodes of a folder with one click

### Changed

- Share dialog: when 'List in the public gallery' is on, the action becomes 'Publish to gallery' and the manual copy-link field hides (the graph is live at /gallery instead); publishing shows a confirmation toast.
- Share dialog: 'Anyone with the link' is now a switch you can toggle off, and sharing defaults to off - so the default state is private (no sharing) without a separate 'Private' option. Both 'Anyone with the link' and 'Invite only' switches are mutually exclusive toggles; turning both off makes the graph private.
- Share dialog: the access toggles now switch off when clicked (clicking the row no longer overrides the toggle, so you can turn a toggle back off), and the redundant footer Close button is removed - the dialog still closes via the corner X or clicking outside.
- Updating a saved graph with no actual changes is now detected (order-independent deep compare of the snapshot vs the saved data): you're told 'no changes - no new version added' and nothing is written, instead of silently bumping the timestamp. Version-history dedupe now uses the same canonical comparison, so identical snapshots can't spawn duplicate versions.
- Sign-in field now auto-detects email vs username: the Email/Username split is gone: one 'Email or username' field. Input containing '@' is an email, otherwise a username, matching /api/login's existing logic (usernames can't contain '@').
- The account dropdown in the top-right corner now shows the user's display name instead of always the email: first name (plus last name when set), falling back to the username, then the email address as a last resort.
- Relayout no longer triggers an auto-fit zoom: the automatic fit (React Flow mount-time `fitView` prop) is now a guarded one-shot that fires once when a graph first appears and resets only when the canvas empties, so relayout (parent/unparent, cut/paste, edge-style, beautify) never jumps the viewport. Manual Fit View / Zoom-to-selection are unchanged.
- Edge motion controls are now independent: 'Animate Selected Edges Only' works standalone (no need to switch on 'Animated Edges' first) and only the selection-path edges animate. Animated edges get their own 'Animated Edge Pattern' (dashed or dotted) separate from the base pattern, so unselected/solid edges stay solid when motion is on instead of the whole edge set being forced dashed. Persists with user settings and saved graphs.
- Edge motion controls separated: 'Animate Selected Edges Only' + its pattern live in Settings only; sidebar Motion/Pattern now control non-selected edges when that toggle is on, globally otherwise. Removed 'Animated Edges' toggle from Settings and 'Animated Pattern' from sidebar.
- Hidden children inside a folder's child list now render desaturated (reduced saturation + opacity) with a tooltip, so you can tell at a glance which entries are hidden from the canvas.
- Watch-digest nightly job moved from Netlify scheduled functions to a GitHub Actions cron workflow (.github/workflows/watch-digest.yml, 23:59 UTC + manual dispatch): Netlify's free-tier 10s function timeout couldn't fit a multi-index crawl. Job logic extracted to src/lib/fewer/watchDigest.ts, run by scripts/watch-digest.ts; /api/watch/run stays as a cron-secret-protected manual trigger. Removed netlify/functions and the @netlify/functions dependency.
- Selected nodes now highlight with a static accent ring plus a slight saturation/brightness boost instead of the pulsing glow: selection stays visible in light theme and with reduced motion.
- **Crown shyness layout spacing**: sibling subtree gaps now scale with subtree depth and size (like real tree canopies that never touch), giving large branch clusters natural breathing room instead of uniform packing
- Sidebar decluttered: layout-policy sliders (Max Depth, Auto-hide Limit, Crown Shyness) moved to Settings → Advanced, and edge fine-tuning (Corner Radius, Motion, Pattern, Line Thickness) moved to Settings → Appearance → Edge Styling; the sidebar keeps the quick edge Style picker
- Shift+drag box selection now adds to the existing selection instead of replacing it
- File nodes no longer show resize handles when selected: the cyan transform controls are gone, only the highlight ring remains; folder resizing is unchanged
- Tutorial is now far more visible: the checklist card moved from the minimap-crowded bottom-right corner to bottom-center with an inverted high-contrast surface (dark card in light theme, light card in dark theme), an accent-colored border/glow, and a brief attention pulse; the welcome modal gets an accent border + glow and fixed body text (invalid class made it unstyled).
- The minimap now defaults to OFF on mobile (screens under the mobile breakpoint); the setting is still available in Settings, and a saved/cloud preference is respected so a deliberate toggle is never overwritten.
- Edge motion is now a signed-in (Power User) feature: the 'Animate Selected Edges Only' control is hidden for signed-out users, and non-auth graphs always render with static edges (including loaded/shared graphs and image exports).
- Scroll to Zoom setting is hidden on mobile (no scroll wheel on touch devices); desktop keeps the wheel pan/zoom toggle in Settings → Advanced.
- The Settings → Advanced tab is hidden entirely for signed-out mobile users when it would be empty (layout policy + node metrics are sign-in gated, and Scroll to Zoom is desktop-only).
- Local-filesystem features (Open in File Explorer, Open File, drag-drop import, expand from disk, FSA directory picker) switched off via LOCAL_FS_FEATURES feature flag; folder import still works through legacy <input webkitdirectory> fallback. Flags live in src/lib/fewer/features.ts -- flip to true when Tauri native commands replace the browser-only paths.
- Removed 'Set as Parent' from the batch actions menu; multi-node reparenting stays available via 'Move to Folder…'.

### Security

- Server-side input validation: the /api/profile, /api/graphs, /api/themes and /api/share routes now re-validate every user-text field with the same shared validator the client uses, rejecting non-string / broken-interpolated values ("null", "[object Object]", control characters) with a 400 before anything is written to the database.

### Performance

- Large-graph performance: past 300 nodes the canvas drops per-card backdrop blur and the node entrance blur animation; the per-node aurora-haze layers (which painted nothing) were removed, so big graphs render smoother. The brand aurora stays on the root node only.

## [0.5.0] - 18th August 2026

### Added

- **Open URL/GitHub files & folders at their source**: files/folders imported from a GitHub repo or a public file index now carry a source `webUrl`, so the right-click menu's **"Open in GitHub"** (or **"Open in `<host>`"** for a public index) opens the real location in a new tab: the file-explorer analog for remote sources. Folders open GitHub's tree view, files the blob view; public-index entries point at their listing or direct item URL. `treeToGraph` already copied `webUrl` through, but the two importers (`/api/github-tree`, `crawl`) never populated it and the provider label fell back to "Provider"; both are fixed.
- **Download crawled files instead of opening them**: for files imported from a public file index (via URL → crawl), the right-click menu now offers **Download** (saves the raw file) in place of "Open in <site>", which just navigated to the raw URL and downloaded it anyway. Folders from an index and everything from a GitHub repo keep **Open in GitHub / Open in <site>**. Downloading fetches cross-origin where CORS allows (so the saved name is controlled); otherwise it falls back to the browser's native link behavior.
- **Hide paid-certification cloud providers in the UI**: the Cloud panel's link options are now limited to **GitHub**; the providers that require paid OAuth app certification (**OneDrive**, **Google Drive**, **SharePoint**, **Azure DevOps**, and **Azure Blob**) are no longer offered for linking, because we aren't funding that certification right now. The adapters stay intact (any already-linked accounts continue to work and can still be unlinked, and remain browseable/importable); re-enable by dropping them from the `HIDDEN_PROVIDERS` filter in `CloudPanel.tsx`.
- **Custom minimap position**: the minimap's Position picker in Settings → Appearance now includes a **Custom** option alongside the four corners. Selecting it reveals **X** and **Y** sliders (each also clickable to type a precise pixel value) that pin the minimap to an exact spot on the canvas: the chosen coordinates are locked in place until you adjust them. The slider bounds track the live canvas size (max = canvas size minus the minimap, so it stays fully on-canvas) rather than a hardcoded pixel cap; the typed number input can always go beyond them. The custom offset is persisted alongside the existing minimap size/position, both in the synced account/machine settings (`user_settings` + localStorage) and in saved-graph snapshots.
- **Filter by file type (extension category)**: the Graph Analytics sidebar's "By category" bars are now clickable to filter the canvas: clicking a category (e.g. Text) hides every file of another type through the existing hide-node mechanism (adding them to `hiddenIds`, so they show up in the Hidden panel and respond to Reveal All / undo), while keeping the folder tree. Empty folders in the tree stay visible. Clicking the category again or "Clear filter" restores the full view, and Reveal All also clears the filter. The active filter also applies to search (results are narrowed to the chosen type, with an in-panel filter chip to clear it). Filtering is driven by the existing extension→category mapping and composes with the search highlight/dim behavior.
- **Filter menu in the search bar**: the navbar search input now has a filter icon (top-right) that opens a dropdown listing every file-type category with live counts: pick one to filter the graph + search to that type, pick it again or "Clear filter" to reset. The active filter also highlights the search icon in the primary color. Category metadata (labels/icons/colors) was extracted to a shared module reused by the Graph Analytics panel.
- **Rename commits on focus-out**: clicking away from the in-canvas/sidebar rename field now commits the typed name immediately instead of waiting for Enter, so your last typed name isn't lost when you click elsewhere. Existing validations still apply (empty names are rejected, duplicate sibling names are blocked). Leaving the field without editing anything just closes it.
- **Cloud-synced user settings**: app-level preferences (theme (mode + custom theme), layout/appearance (direction, edge style/width, corner radius, node size), display (minimap, show-files, display depth, auto-hide threshold, file nodes), import options, export settings, and sidebar state) are now persisted per account (`user_settings` row, RLS owner-only) and auto-synced to the cloud for signed-in users; they're also kept in localStorage so guests and offline sessions still retain them. New `/api/settings` (GET/POST) and migration `0015_user_settings.sql`.
- **Save & reuse custom themes in the cloud**: signed-in users can now save the current custom theme under a name to their Supabase account (new `saved_themes` table + `/api/themes` CRUD, owner-only via RLS). The theme editor's preset dropdown gains a new **Custom** heading listing the user's saved themes: click one to instantly apply it, or delete it. The editor's Export/Import buttons were replaced with a single **Save** action (name prompt).
- **Import options are now remembered**: the import-flow options were lifted out of dialog-local state into the store, so your last-used import preferences persist and sync across sessions/devices.
- **Default theme follows the device**: on first load (no saved preference) the app uses the device's light/dark scheme (`prefers-color-scheme`), and the Settings → Appearance Light/Dark selection reflects the theme actually applied.
- **Env sync tool (`scripts/env-sync.ts`)**: a zero-dependency dev script that treats `.env` (production) and `.env.local` (non-production) as the single source of truth for all 19 code-referenced environment variables. `bun run env:check` validates every variable against a registry (source file, secret/public, Netlify scope, GitHub target) and flags missing or placeholder values; `bun run env:sync` pushes to Netlify (`netlify env:set` per deploy context + scope, `--secret` for secrets) and GitHub (`gh secret set` / `gh variable set`). Added `env` and `env:check` npm scripts. Documents `NEXT_PUBLIC_HOME_URL` in `.env.example`.
- **Further privacy & terms transparency**: named **Web3Forms** (bug-report delivery) in the privacy policy's data-sharing table, provider-links list, and "Data You Provide" section, and in the Terms §8 third-party list: closing the one real transparency gap (bug reports send user report text + browser/graph diagnostics to a processor that wasn't disclosed). Added a "Transparency about environments" note disclosing that dev/preview/stage builds run on a separate non-production database. Bumped the "Last updated" date on both policies to August 15, 2026.
- **Separate non-production Supabase database**: dev/preview/local builds now use a dedicated `fewer-dev` Supabase project (`aorhvfihnjhpxgjiacfg`, ap-south-1) instead of sharing the production `fewer` project (`rzzbhboedvezamqjjuoe`). All 14 migrations run on both. `.env.local` (local dev) and Netlify **deploy previews + branch deploys** point at `fewer-dev`; production stays on `fewer`. Added `[context.deployment-preview]` and `[context.branch-deploy]` environment overrides to `netlify.toml`, plus an env table and guidance in `/docs/deployment`. This makes it impossible for a PR/preview to read or write real user data.
- **Delete account option**: signed-in users can now permanently delete their account and all related data from the Settings → About panel (a danger-zone card with a destructive confirmation dialog, shown only when signed in). A new server-only `DELETE /api/account` route authenticates the user from their session cookie, deletes their owned shared graphs (via the service-role client, cascading to share invites), then deletes the auth user via the Supabase admin API, `saved_graphs`, `watched_indexes`, and `cloud_connections` are removed automatically by their `ON DELETE CASCADE` foreign keys. Services without `SUPABASE_SERVICE_ROLE_KEY` configured return a clear error rather than silently failing. This makes the Privacy Policy's "delete your account" promise real, and the policy's listed retention/rights text now reflects an in-app self-serve path.
- **Public marketing homepage at `fewer.directory`**: new static homepage (`src/app/welcome`, with content in `src/components/marketing/`) introducing the brand, describing the app's functionality (visualize, explore, edit, export, share, cloud import, watch digests, themes), and a "Your data stays yours" transparency section explaining exactly what data fewer requests and why (runs locally; optional sign-in for saved graphs/sharing; scoped OAuth cloud connections; opt-in watch URLs; no selling/trackers/telemetry). Served at the apex domain without requiring login.
- **Dedicated privacy policy page at `/privacy`**: renders the existing `content/docs/privacy.md` in the new marketing layout, giving a clean, crawlable URL for verification/consent screens (`https://fewer.directory/privacy`).
- **App moved to `/app`**: the root route `/` now always serves the public marketing homepage (see `src/app/page.tsx`), and the interactive app lives at `/app` (see `src/app/app/page.tsx`). `app.fewer.directory`/`fewer-directory.netlify.app` redirect their root to `/app` (Netlify redirect rules with a `Host` header condition), so the app domain still lands on the app. `www.fewer.directory` redirects to `fewer.directory`. This path-based split is robust (it does not depend on middleware running for prerendered pages).
- **`www.fewer.directory` → `fewer.directory` redirect**: handled in middleware (308) and via a Netlify redirect rule with a `Host` header condition.
- **GitHub Actions CI**: added `.github/workflows/ci.yml` running lint, typecheck, tests, and build on every PR to `main`/`dev`. Uses `bun` (`oven-sh/setup-bun`, `bun install --frozen-lockfile`) to match the project's bun-based scripts and lockfile.
- **Index change digests**: signed-in users can watch a public file index and get one consolidated daily email (23:59 UTC) listing everything added/removed across their watched indexes. New "Watch for changes" toggle in the Import URL dialog, a "Watched" tab in Settings, /api/watch (GET/POST/DELETE) CRUD, and /api/watch/run cron job (service-role + x-cron-secret protected) that crawls, diffs against the stored baseline, and emails via Resend - skipping days with no changes. Netlify scheduled function netlify/functions/watch-digest.ts (59 23 \* \* \*). Migration 0010_watch_indexes.sql; crawl engine extracted to src/lib/fewer/crawl.ts; new src/lib/fewer/treeDiff.ts. Env: SUPABASE_SERVICE_ROLE_KEY, CRON_SECRET.
- **Cloud connections (OAuth account linking)**: signed-in users can link cloud accounts (GitHub, Google Drive, OneDrive, SharePoint, Azure DevOps, Azure Blob) and browse/import their folders into the graph. All six provider adapters implemented (`src/lib/fewer/cloud/providers/`: github, google, microsoft [OneDrive/SharePoint/DevOps/Blob]). Cloud management lives in Settings → Cloud tab; Cloud Browser dialog offers lazy folder navigation (repos/drives/sites/orgs/containers as roots) + depth-limited import; "Open in provider" context-menu action on imported nodes opens the folder/file in its provider in a new tab. Server-side OAuth: `/api/cloud/connect` (redirect to provider consent), `/api/cloud/callback` (exchange code, encrypt+store tokens), `/api/cloud/connections` (list/unlink), `/api/cloud/list` (lazy folder listing), `/api/cloud/tree` (build subtree). Tokens encrypted (AES-256-GCM) via `CONNECTIONS_ENCRYPTION_KEY`, owner-only RLS, auto-refresh on expiry. Migration `0011_cloud_connections.sql`. Env: CONNECTIONS_ENCRYPTION_KEY, GITHUB_CLIENT_ID/SECRET, GOOGLE_CLIENT_ID/SECRET, MICROSOFT_CLIENT_ID/SECRET/TENANT, AZURE_BLOB_STORAGE_ACCOUNT. Docs: `/docs/cloud` + OAuth setup (incl. Entra tenant-type + admin-consent troubleshooting) in `/docs/deployment`.
- **Microsoft app verification**: added `public/.well-known/microsoft-identity-association.json` so the listed Azure AD app (`MICROSOFT_CLIENT_ID`) can be verified by Microsoft Publisher Domain verification.
- **Persistent share links**: a logged-in owner's share link no longer expires (previously it got the same 30-day TTL as anonymous shares). Anonymous shares keep the TTL; a NULL `expires_at` means never. Migration `0013_persistent_shares.sql`.
- **Pin saved graphs**: star a saved graph to float it to the top of "Your Directories". Optimistic toggle via new `PATCH /api/graphs/[id]`; the list sorts favorites first. Migration `0014_saved_graphs_favorite.sql`.
- **Shared badge in the saved list**: each saved graph shows a globe (anyone with link) or mail (invite-only) badge when it has an active share, so share status is visible without opening the dialog. `GET /api/graphs` now returns per-graph share info.
- **Privacy Policy & Terms of Use**: new legal pages at `/docs/privacy` and `/docs/terms` (rendered from `content/docs/privacy.md` and `content/docs/terms.md`), a "Legal" section in the docs sidebar, and a site footer with Privacy/Terms links added to `DocsLayout`. The `MarkdownRenderer` now supports blockquote rendering and skips HTML comments (used for operator-only "get legal review" notes that stay out of the user-facing page).
- **Empty-canvas quick actions**: the "No directory loaded" state now offers **Import** and **Load sample** buttons, so a first-time visitor can get started from the canvas itself instead of finding the sidebar. Added `onOpenImport`/`onLoadSample` props to `GraphCanvas` (wired from `FewerApp`).
- **Alt+S to save the current graph**: pressing **Alt+S** saves the graph: it opens the same save dialog as the (now "Save Graph") sidebar button when signed in, and prompts sign-in when signed out. `KeyboardShortcuts` dispatches a `fewer-save-graph` window event that `SavedGraphsPanel` listens for.
- **Clear canvas from the canvas context menu**: right-clicking empty space now offers **Clear Canvas** to wipe all nodes/edges at once (mirrors the existing "Clear canvas" shortcut).
- **Platform-aware shortcut labels**: the navbar search hint and the shortcuts dialog now show Mac-native modifiers (**⌘ / ⌥**) on Mac/iOS and **Ctrl/Alt** elsewhere, and the four navigation arrows render as consistent lucide icons instead of raw mono glyphs. New `src/lib/fewer/platform.ts` (`isMac()`).

### Changed

- **Open local files in their OS default app**: a file of any type now opens in the OS app assigned to its type (via `open`/`start`/`xdg-open`) instead of downloading in the browser; the browser object-URL fallback is used only for types the browser can render inline. Previously unresolvable imported paths (saved/cloud graphs) now work because the root's absolute path is resolved once (searching sibling-of-app, app root, or home) and stored with the graph as `localRootPath` for direct reopening.
- **Node positions are retained when loading**: loading a saved graph from the cloud or opening a shared link preserves the saved node positions. Graph/settings loads no longer re-run the tree layout, the settings-sync apply no longer re-lays out a loaded graph, and GraphCanvas' initial auto-relayout is skipped for position-preserved loads.
- **Loading a saved/shared graph no longer overrides your theme**: theme is an account-level preference; custom-theme colors are only injected in Custom mode (fixes the dark-vs-custom orange/accent mismatch).
- **Sidebar share icon**: the saved-graph Share action in "Your Directories" now uses the share icon instead of a link icon.
- `NEXT_PUBLIC_APP_URL` now points at `https://app.fewer.directory` (used by OAuth callbacks at `/api/cloud/callback`, share links, and the scheduled watch-digest function). Local `.env.local` stays `http://localhost:3000`.
- `netlify/functions/watch-digest.ts` fallback app URL updated to `https://app.fewer.directory`.
- Removed the `/* → /index.html` catch-all redirect from `netlify.toml` (the root page is now dynamic; the Next.js plugin handles routing/404s).
- Docs, blog posts, README, and legal pages updated to reference `app.fewer.directory` as the app while keeping `fewer.directory` as the homepage. `content/docs/deployment.md` documents the homepage-vs-app domain split.
- **Unified import shortcut + keyboard-friendly dialog**: importing now uses a single **Alt+I** shortcut that opens the unified import flow (folder / file / URL / cloud are all picked inside it). The old `Alt+U` and `Alt+L` shortcuts (which dispatched events with no listener after the flow rewrite) and their docs/dialog entries were removed. The import dialog is now keyboard-driven throughout: step 1's origin picker is a roving-tabindex `radiogroup` with **arrow-key** navigation (auto-focuses on open); pressing **Enter** advances: on step 1 **folder** jumps to step 2 while **file**/**URL**/**cloud** focus the format tiles / address field / linked-account list, on step 2 it moves to the summary, and on step 3 it starts the import (buttons/inputs keep their own Enter). The file format tiles and cloud account list support arrow-key navigation, and steps 2–3 show a small "Press Enter" hint.
- **Responsive default layout direction**: on screens smaller than 1.5k (2560×1440) the initial layout direction is now LR (wide layout fits better on smaller/portrait displays); on 1.5k and larger it stays TB. SSR/headless still defaults to TB, saved graphs and the sidebar control can override.
- **Default edge style is now Angled**: new graphs render with `smoothstep` (angled) edges on page load instead of curved. The default `edgeStyle` in the store changed from `curved` to `angled`; existing edges are still re-derived from the selected style, and the sidebar control is unchanged.
- **Open local files in their default app**: "Open File" (file context menu + Enter shortcut) for a directory import now opens the file in the OS app assigned to its file type instead of in the browser. It POSTs the node's `data.path` to the new `/api/open-file` route, which resolves it to a real path on the dev machine and hands it to `open` / `start` / `xdg-open` (shared helper `src/lib/fewer/openInOs.ts`, also used by `/api/open-folder`). Falls back to opening in the browser (object URL) when the path can't be resolved on the server or no live file handle is available. Also fixes the Enter shortcut, which previously read a removed `node.data.fsHandle`.
- **Import options wording**: the advanced "Include node_modules" option is relabeled **"Include dependency & build folders"**: it controls all generated/vendored dirs (`node_modules`, `dist`, `build`, `.git`, …), not just `node_modules`. Docs corrected so the hidden-files and vendored options are described accurately.
- **Cloud import auto-selects the viewed folder**: the folder you're currently viewing (breadcrumb position) is selected for import automatically: the "Select the folder you're viewing" button is removed. Selecting a specific subfolder without opening it still works via that row's Select action.
- **Settings tabs**: horizontally scrollable tab bar with icons (scrollbar hidden); selecting a tab auto-scrolls it into view. **Watched** and **Cloud** tabs only render for signed-in users.
- **Cloud entry point moved**: account connections live in Settings → Cloud; the cloud **import** browser is a sidebar option (File & Actions → Cloud, next to File/URL).
- **Cloud import UX**: the cloud browser now uses the shared import options panel (max depth, hidden files, vendored dirs, empty folders, extensions, file nodes, display depth) instead of a single depth field; empty states guide signed-out users to sign in and unlinked users to Settings → Cloud.
- **Unified 3-step import flow**: every import (folder, file, URL, cloud) now follows exactly three steps: select origin → configure options → import. One `ImportFlowDialog` replaces the four separate dialogs; step 1 picks the origin and its source (device folder, ASCII-tree/JSON/script payload, URL + watch toggle, or cloud account + folder browser), step 2 is the single shared `ImportOptionsPanel` for all origins, step 3 confirms and runs the per-origin action. File imports now actually honor the import options (filtering, file nodes, display depth), cloud imports honor the scan-depth option, and all sidebar/shortcut entry points preselect their origin in the same flow. Sign-in and Settings detours stack on top without destroying flow progress; closing is blocked while an import is in flight. Also fixes the options panel's extension filter input (commas no longer eaten while typing) and dedupes URL-import error/truncation reporting via a synchronous hook snapshot.
- **URL and Cloud import origins are sign-in gated**: the unified import flow's origin picker shows Folder and File to signed-out users; URL and Cloud origins appear only for signed-in users (they depend on a linked/authenticated account).
- **Removed the options summary from the import flow's step 2**: the shared options panel no longer includes the collapsible "Summary" block: the step-3 confirmation screen already shows the chosen options compactly.
- **Power user options are now sign-in gated**: advanced features (advanced import options, extra export formats, advanced layouts, node/edge tools, analytics) are available only to signed-in users. The "Power User Mode" toggle is removed: the flag now tracks auth state, so it's on for signed-in users and off for everyone else. `advancedModeEnabled` is no longer persisted in saved-graph snapshots.
- **SSR-safe default layout direction**: the store now initializes layout direction to the isomorphic **TB** (no `window` read during render, matching the SSR/headless default), and the Sidebar applies the responsive **LR** default once on the client for screens smaller than 1.5k: skipping when a graph is already loaded (e.g. a shared URL) so a load's own saved direction is never clobbered. Fixes a potential SSR/client hydration mismatch in the previous `defaultDirection()`-during-store-creation approach; `defaultDirection` is now exported from `layoutSlice`.
- **Tutorial dialog unified**: the separate desktop flat-checklist layout is removed; the tutorial is now the same **step-through wizard** on all screen sizes with a consistent live progress count.
- **Drop duplicate legal page H1s**: removed the `# Privacy Policy` / `# Terms of Use` headings inside `content/docs/privacy.md` / `terms.md` (the docs layout already titles each page, so they appeared twice). Getting-started now notes that the context menu also opens via **long-press** on touch.

### Removed

- `ImportDialog`, `ImportFromFileDialog`, `ImportUrlDialog`, `CloudBrowserDialog` and orphaned `ImportProgress`: replaced by the unified `ImportFlowDialog` (see Changed → Unified 3-step import flow).

### Fixed

- **Fixed `package.json` invalid JSON**: the `env`/`env:check` script additions left a trailing comma after the last script entry, which broke `bun next build` (`Expected double-quoted property name`). Removed the trailing comma; build passes again.
- **Import dialog buttons use the theme**: the Import flow's Continue/Import buttons no longer hardcode the orange→amber gradient banner; they now use the app's standard primary button styling (`bg-primary`) so they follow the active theme like every other primary control.
- **Scroll wheel now pans the canvas (Ctrl+scroll zooms)**: a plain mouse-wheel/trackpad scroll moves the graph vertically on the Y axis, and holding **Ctrl** while scrolling zooms in/out. This replaces the previous default where scrolling zoomed directly.
- **Restarting the tutorial now truly resets progress**: restarting the interactive tutorial from Settings also resets the wizard's current step back to the beginning (and replays the animated node demo). Previously it cleared the completed-steps checklist and dismissal flag but kept the local step position, so the tutorial resumed from wherever you left off instead of starting over.
- **Error toast text is always white**: destructive (error) toast notifications now render their title and description in pure white regardless of the active theme: the destructive variant no longer depends on the theme's `--destructive-foreground` token, and the description's opacity is lifted to 100% for that variant.
- **Show/hide password toggle**: the auth dialog's password field now has a small eye icon to reveal or mask the password while typing.
- **Typing continues in search after clicking the panel**: clicking the empty "Start typing to search files & directory structures..." area (or any non-interactive part) of the Ctrl+F search dropdown now refocuses the search input instead of dropping focus, so you can keep typing straight into the box (navbar input on desktop, in-panel input on mobile). Interactive elements like the clear button and result rows still work normally.
- **Opening an unsupported file type no longer downloads it**: it now opens in the OS default application, or fails cleanly with a toast when no local path is available.
- **Custom-theme colors no longer leak into Light/Dark mode**: previously applying saved/graph settings injected custom CSS variables (e.g. a different folder-orange accent) on top of the built-in palettes.
- **`app.fewer.directory` now lands on the app**: the app origin's root redirects to `/app` in `middleware.ts` (302) instead of relying on Netlify `Host`-conditioned redirect rules, which were not honored for these custom domains in production (the root served the marketing homepage). The `www.fewer.directory` → apex redirect already ran in middleware, confirming middleware executes, so the routing move uses that same reliable path.
- **Google Drive OAuth scope reduced to minimum**: the Drive cloud adapter now requests `https://www.googleapis.com/auth/drive.metadata.readonly` instead of `drive.readonly`. The app only reads file/folder metadata (names, types, sizes, web links) to build the graph and never touches file contents, so the narrower readonly-metadata scope satisfies the Google OAuth "minimum scopes" verification requirement. Deployment docs updated accordingly.
- **App no longer crash-loops when Supabase isn't configured**: `useAuth` called `getBrowserSupabase()`, which throws when `NEXT_PUBLIC_SUPABASE_URL`/`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` are missing. On a build without those env vars (e.g. CI), the throw during mount cascaded so the UI kept remounting (`element was detached from the DOM`) and nothing was interactive. `useAuth` now catches missing-env and stays signed out, so the graph visualizer loads normally and cloud features just report unavailable.
- **Hidden Nodes panel ordering**: the sidebar Hidden Nodes list showed items in reverse alphabetical order (it inherited the store's edge array order). Roots and children are now sorted with the app-wide convention (folders first, then labels A→Z) matching folder cards, imports, and layout.
- **Open in File Explorer on Windows**: the "Open in File Explorer" action failed on Windows. The server route ran `explorer "C:\path"` through `exec`, but `explorer.exe` doesn't strip quotes from its own argument, so paths with spaces (or the surrounding quotes) failed to open. The route now uses `spawn` with a `cmd /c start "" "<path>"` argument array (no shell quoting mangling), which reliably opens the folder; macOS/Linux paths are unchanged.
- **Animated edge dashes no longer reset/jerk**: the animated dashes ran a per-edge CSS animation that restarted from zero every time an edge (re)mounted, with `onlyRenderVisibleElements` on large graphs, edges crossing the viewport boundary remount constantly, so the dashes kept snapping back. The fixed keyframe cycle also visibly jumped every loop whenever the dash pattern period didn't divide it, notably for `@xyflow/react`'s fallback `stroke-dasharray: 5` (period 10), which edges get when they carry no inline dasharray (e.g. toggling animation on from solid stroke). Edges are now driven by one shared rAF clock (`src/lib/fewer/dashClock.ts`) writing `--gm-dash-offset` on `<html>`: remounted edges inherit the current phase, the offset wraps only at a common multiple of every dash period (12,000px ≈ every 10 minutes, invisible), and React Flow's own `dashdraw` animation is suppressed. `setEdgeAnimated` now writes an explicit dash pattern onto the edges so nothing falls back to the library's 5-5 dashes. The clock runs only while animation is enabled and respects `prefers-reduced-motion`.
- **Undo/redo overhaul**: undo/redo now works correctly across every graph-mutating action. Previously node-drag undo deleted the whole graph, and delete/cut/connect/edge-delete undo were no-ops or worse (connect undo removed the child node). Each action now uses a dedicated history op: `remove-subtree` (delete/cut restores the subtree on undo), `connect` (removes the edge and restores paths without deleting the child), `remove-edges` (restores deleted edges), `move-positions` (restores dragged positions), `resize` (restores dimensions), `collapse-batch` (collapse/expand-all restores each folder's prior collapsed state), and `view-state` (hide/show, show-files, max-display-depth, auto-hide-threshold). Undo/redo also restores `hiddenIds`/`showFiles`/`maxDisplayDepth`/`autoHideThreshold` alongside nodes/edges. New `src/lib/fewer/history.test.ts` covers round-trips for all op types. Undo/redo no longer re-runs the graph layout, so restored nodes keep their exact positions and parent relationships.
- **Fix crash on empty graph**: right-clicking a folder/file with no data source loaded (`dataSource` is `null`) crashed with `Cannot read properties of null (reading 'startsWith')`. `providerLabelFromSource` now accepts `null` and falls back to a generic "Provider" label.
- **Fix delete→undo dropping surviving edges**: undoing a node delete restored the deleted subtree but replaced the whole edge list with only the restored edges, dropping every edge that belonged to nodes that were _not_ deleted (so sibling folders/files lost their connections). `remove-subtree` undo now merges the restored edges back into the existing edge set. New `src/lib/fewer/deleteUndo.test.ts` covers a 3-level delete→undo round-trip plus delete→redo→undo.
- **Fix undo not re-rendering the canvas**: undo/redo restored nodes/edges in the store but did not bump `graphVersion`, and the React Flow canvas only re-syncs from the store when `graphVersion` changes, so a restored node was in the store but invisible on the canvas. Undo/redo now increment `graphVersion`, forcing the canvas to refresh.
- **No automatic fit-zoom**: the canvas no longer auto-fits the view when the graph changes (parent/unparent, undo/redo, add/delete, or any layout/edge-style change). Previously a `graphVersion` change triggered a `fitView`, which was disruptive when parenting/unparenting nodes. Fit is now only applied on initial load and via explicit user actions (Fit View button/shortcut, zoom-to-selection). Removed the now-dead `_skipNextFitView`/`skipNextFitView` mechanism that existed only to suppress that auto-fit.
- **Unparenting updates node paths**: removing a parent→child edge now rewrites the child's path (breadcrumb) back to a root-level path instead of leaving the stale `parent/child` breadcrumb behind. Descendants under the unparented node are rewritten too. Undo restores the original paths. `remove-edges` history ops now carry the path changes so redo/undo round-trip correctly.
- **Max display depth 0 = unlimited**: the display-depth slider now allows 0, which shows the full tree with no depth-based hiding (matching the existing "Unlimited" label and the `0 = unlimited` convention used elsewhere, e.g. file system/import scan depth). Previously 0 was not reachable and any value below the current depth hid everything deeper than it.
- **Auto-hide is now a live filter both ways**: increasing the auto-hide limit now reveals previously auto-hidden children that fall under the new limit (previously they stayed hidden forever: only newly-exceeding folders got hidden). Auto-hidden ids are tracked separately from manual/depth/file hides so raising the limit never reveals a node the user hid manually. Covered by `reconcileAutoHide` and new tests.
- **Click-to-type slider values**: every slider's numeric value (display depth, auto-hide limit, corner radius, edge width, node width/height, minimap size, export quality, scan/display depth) now becomes a manual number input when you click it. Type a value and press Enter/blur to commit (it bypasses the slider's min/max) or press Escape to cancel. The normal display returns after committing.
- **Right-click "Add Child Node" opens the Add Node dialog**: the folder context menu's "Add Child Node" no longer adds a "New Folder" node immediately. It now selects the folder and opens the same Add Node dialog that Alt+N opens (in child mode), so you can name the node and pick folder/file before it's created.
- **`shared_graphs` RLS hardening (security)**: the UPDATE and DELETE policies were `using (true)` for every role, and the publishable (anon) key ships in the browser bundle, so anyone could overwrite or delete any share row directly via Supabase REST. Policies now restrict UPDATE/DELETE to the row owner (`auth.uid()`) or anonymous rows. Migration `0012_harden_share_rls.sql`.
- **Email confirmation required on sign-up**: `enable_confirmations = true` in `supabase/config.toml`: new accounts must verify their email before signing in (matches the sign-up dialog prompt). Documented as a recommended hosted-project setting in `/docs/deployment`.
- Fix crash on New File button: right-clicking a folder/file with no data source loaded (dataSource is null) still called startsWith on null. The earlier empty-graph fix only guarded providerLabelFromSource; FileEntryContextMenu's crawled-file check now null-guards too.

### Docs

- **Watch File Indexes page**: new `/docs/watch` covers watching public file indexes, the 23:59 daily digest, and managing watched indexes in Settings
- **Deployment**: documented Resend + scheduled-digest env vars (RESEND_API_KEY, RESEND_FROM_EMAIL, SUPABASE_SERVICE_ROLE_KEY, CRON_SECRET)
- **Docs nav**: registered `watch` and `cloud` pages in the Features section

## [0.4.0]

### Added

- **Accounts & authentication**: optional email/password sign-in via Supabase Auth. The app works fully logged-out; login unlocks save/load/share. Sign in button + account dropdown in the navbar, auth dialog with sign up / sign in / password reset, `/auth/callback` route, session-refresh middleware. `@supabase/ssr` added; `[auth]` enabled in `supabase/config.toml`.
- **Saved graphs**: logged-in users can save the current graph (nodes, edges, layout, theme, settings) to their account, list them in a new "Your Directories" sidebar section, load, rename, and delete. Never auto-uploads: saving is always user-initiated. New `/api/graphs` (GET/POST) + `/api/graphs/[id]` (DELETE) routes; migration `0003_auth_saved_graphs.sql`.
- **Selective sharing**: saved graphs can be shared as "anyone with the link" (public) or "invite only" (only specified emails). Invite-only links require a signed-in user whose email is invited. Share dialog with public/invite toggle + email list; `/api/share` extended with `owner_id`, `access`, `invited_emails`, `saved_graph_id`; `/api/share/[id]` enforces invite access (403 + sign-in prompt).
- **Theme & settings sync**: saved graphs capture the full app state including theme mode, custom theme, layout, minimap, and advanced settings: restoring a saved graph restores everything.
- **Accounts docs page**: new `/docs/accounts` covers sign in, save/load/rename/delete saved graphs, theme/settings sync; sign-in mentioned in getting-started + settings docs

## [0.3.2]

### Added

- **Docs site**: new `/docs` and `/blog` routes with markdown-based content system in `content/`
- **Docs pages**: Getting Started, Graph Features, Import & Export, Keyboard Shortcuts, Theming
- **Blog posts**: launch announcement, Aurora Haze design system deep-dive, ELK layout engine release notes
- **Global navbar navigation**: Docs and Blog links in top-right corner
- **MDX support**: Next.js configured with `@next/mdx` for future component embedding in docs
- **404 page**: theme-aware not-found page with aurora background, primary accent, and links back to home/docs.
- **Settings & Power User docs page**: Settings dialog tabs, power user mode, minimap config, node dimensions, notifications
- **Node Editing docs page**: add, rename, copy/cut/paste, duplicate, delete, unparent, connect, hide/show children, context menus
- **PWA install docs page**: install-as-app guide for desktop, Android, and iOS
- **v0.3.0 release blog post**: theme engine, 18 presets, bundle-size cuts, and PWA fixes
- **Sharing docs page**: share link generation, URL hash encoding, opening shared graphs, limitations
- **Deployment docs page**: Docker, Netlify, Caddy reverse proxy, standalone build, environment variables
- **Documentation gap fixes**: advanced import options, missing keyboard shortcuts, theme presets/editor details, edge customization, canvas context menu, multi-select, drag & drop, node resizing, handle shortcuts, sidebar resize, max display depth
- **Shortcuts dialog sync**: added missing `Ctrl+D` (duplicate) and `Ctrl+Y` (redo alternate) entries
- **Public file index import**: Import from URL now crawls Apache/nginx auto-index pages (e.g. `https://www.sidc.be/EUI/data/`) server-side via new `/api/crawl` route, with depth/page caps and partial-tree truncation notice. GitHub URLs still use the existing `/api/github-tree` path.
- **Crawl cache (Supabase)**: crawled file index trees cached in a `crawl_cache` table (JSONB tree + TTL, 24h). Repeat imports of the same URL return instantly from cache. Cache is best-effort: on any Supabase failure the route falls back to a fresh crawl. Migration in `supabase/migrations/0001_crawl_cache.sql`; Supabase CLI linked.
- **DB-backed share links**: large graphs (encoded hash > 2000 chars) are stored in a `shared_graphs` table and shared via a short `#s:<id>` link instead of a long URL hash. Small graphs still embed the compressed hash. 30-day TTL with lazy expiry on read. New `/api/share` (POST) + `/api/share/[id]` (GET) routes; migration `0002_shared_graphs.sql`.
- **Hidden nodes search**: search bar in the Hidden Nodes sidebar section filters hidden nodes by name, keeping parent/child hierarchy context

### Changed

- **Toast feedback for silent actions**: added toast notifications for previously silent destructive/confirm actions: delete selected (toolbar, canvas toolbar, Delete/Backspace key), clear canvas (sidebar confirm), reveal all nodes (sidebar), add file/folder (sidebar quick-add + Add Node dialog), export download, open file via Enter key, and hide/show children (folder context menu).
- **Theme-responsive blog & docs**: docs pages use primary (`--fewer-folder-icon`) accents; blog uses secondary (`--fewer-file-icon`) accents. Both follow the active custom theme instead of static brand colors.
- **Design system tokens**: added spacing (`--space-*`) and shadow depth (`--shadow-*`) tokens plus `--font-heading` / `--font-body` stacks to `globals.css` per `design-system/fewer/MASTER.md`.
- **Theme-aligned gradients**: `text-gradient-fewer` now derives its leading stop from `--color-primary` instead of hard-coded orange.

### Docs

- **Docs audit**: audited all 23 doc files against current source; fixed 12 stale/broken files
- **`theming.md`**: corrected CSS variable table to actual `--fewer-*` names (16 vars), removed stale version reference
- **`SECURITY.md`**: replaced "no backend" claim with accurate minimal-backend description (API routes + Prisma/SQLite)
- **`getting-started.md`**: `npm` → `bun`, "advanced user setting" → "Power User mode"
- **`first-release.md` / `v030-release.md`**: `npm` → `bun`; Dagre → custom Reingold-Tilford layout
- **`elk-layout-engine.md`**: rewritten: describes custom Reingold-Tilford layout instead of removed ELK engine
- **`MASTER.md`**: design tokens aligned with Aurora Haze + Open Color + actual CSS variables
- **`CODE_OF_CONDUCT.md`**: filled `[INSERT CONTACT METHOD]` placeholder with GitHub issue + security advisory links
- **`ROADMAP.md`**: checked off completed items (theme editor, theme saving)
- **`editing.md`**: added "Copy Name" file action, corrected "Open File" gating
- **`pwa-install.md` / `CONTRIBUTING.md`**: typo + test phrasing fixes

### Fixed

- **Multi-select edge highlighting**: ancestor-path edges now highlight for EVERY selected node (not just the last-picked one). Each path edge is colored by its target node type (folder vs file).
- **Duplicate rename guard**: renaming a node to a name already used by a sibling in the same folder is now blocked with a toast (`"X" already exists in this folder.`). Previously duplicate names were allowed.
- **Custom theme editor mobile support**: dialog width clamps to viewport (`min(360px, 100vw - 16px)`), drag/dock now use pointer events (works with touch), and `touch-action: none` prevents scroll interference while dragging.
- **Preset dropdown width**: the preset theme dropdown now matches the trigger input width instead of a fixed 280px.
- **Tutorial restart z-order**: restarting the tutorial from Settings now closes the Settings dialog first (and waits for its exit animation), so the tutorial's options are clickable instead of being blocked behind it.
- **Tutorial button contrast**: primary tutorial buttons now use `text-primary-foreground` (matching the export button) instead of hard-coded white, so the label stays visible on the primary background.
- **Tutorial docs redirect**: the tutorial now offers an optional "Docs →" button at the end (mobile final step and desktop "All done!" state) that navigates to `/docs`.

## [0.3.1]

### Performance

- **Removed dead `elkjs` import**: `layout.ts` imported `ELK` but never used it. Dropped ~300KB from bundle.
- **Removed dead dependencies**: `@dagrejs/dagre`, `recharts`, `react-color`, `web-worker` were in `package.json` but never imported.
- **Deleted unused shadcn components**: `chart`, `calendar`, `command`, `carousel`, `drawer`, `form`, `input-otp`, `resizable` were never imported by app code.
- **Lazy-loaded all dialogs**: ExportPanel, ImportDialog, ImportFromFileDialog, BugReportDialog, TutorialDialog, ShortcutsDialog, SettingsDialog, ShareDialog, ThemeEditorDialog, AddNodeDialog, ImportUrlDialog, NotificationPanel now load via `next/dynamic` only when opened. `react-colorful` and dialog code out of startup bundle → fewer long tasks, lower TBT/TTI.
- **Removed ReactFlow `onInit` console.log**: debug noise gone.

### PWA

- **512x512 icon**: generated `logo-512.png` from `logo.svg` (square-padded, no letterboxing). Manifest now lists 192 + 512 icons → fixes Lighthouse `splash-screen` audit.
- **Manifest icon sizes corrected**: previously claimed 192x192 but pointed at a 494x445 PNG. Now points to real 192x192 `logo-192.png`.

## [0.3.0]

### Added

- **Theme presets**: 18 popular open source theme presets (Catppuccin, Nord, Dracula, Gruvbox, Tokyo Night, Rose Pine, Solarized, One Dark/Light, GitHub, Material)
- **Draggable theme editor**: Opens as a movable panel when selecting Custom theme, locked within browser window bounds
- **Minimize theme editor**: Click the minimize (−) button to collapse the Custom Theme dialog into a small draggable dock pill that snaps to any position along the canvas edges (top/bottom/left/right); pill renders vertically on side edges. Click pill to restore.
- **Theme-aware UI**: All buttons, sliders, switches, and icons follow the active theme's primary/secondary colors
- **Export panel secondary colors**: Export panel uses file icon color scheme for sliders, switches, and format selection
- **Close theme editor on light/dark switch**: Custom theme dialog automatically closes when switching to light or dark mode
- **Reset settings on power user toggle off**: All settings reset to defaults including theme when disabling power user mode

- **Structured custom theme colors**: each theme color now has independent `{ color, opacity }` fields instead of plain CSS strings. Per-color opacity slider in the Custom Theme Editor with live preview swatch.
- **Open Color palette**: dark mode defaults migrated to Open Color (gray/orange/grape families) for consistent, accessible color values.
- **`themeColors.ts` module**: `hexToRgb`, `clampOpacity`, `toCssColor`, `migrateCustomTheme`, `resolveCss` utilities. Handles legacy plain-string theme migration to structured format.
- **Theme color tests**: 8 tests covering `hexToRgb`, `toCssColor`, `clampOpacity`, and `migrateCustomTheme` (legacy + structured + empty input).
- **Sectioned Custom Theme Editor**: colors grouped into "Canvas & Text", "Folders", "Files" sections with descriptions and opacity sliders.
- **`react-colorful` color picker**: `HexAlphaColorPicker` with gradient panel, hue strip, and alpha channel built into each theme color popover.
- **Per-type secondary text**: `folderSubtleText` and `fileSubtleText` controls for folder paths/footers and file extensions/sizes.

### Changed

- **Bun as default package manager**: `bun install`, `bun run dev/build/lint/test`. Removed `package-lock.json` in favor of `bun.lock`. Installed Bun 1.3.14. Docs updated (README, AGENTS.md, CONTRIBUTING, netlify.toml, PR template).
- **`ThemeColorMeta` expanded**: now includes `description`, `defaultColor`, `defaultOpacity`, and `openColor` fields for richer editor metadata.
- **`ThemeProvider`**: uses `migrateCustomTheme` for safe legacy theme loading + `applyCustomThemeToDOM` for structured color application.
- **Dark mode CSS variables**: `globals.css` updated with Open Color-based values for text, edges, handles, folder/file colors.
- **Simplified folder/file theme controls**: 5 controls each (body, text, secondary text, border, icon). Removed separate `folderHeaderBg`/`folderHeaderText`; folder text controls title, secondary text controls path/footers. Added `fileText` and `fileSubtleText` controls.

### Fixed

- **Custom theme canvas background**: canvas now reads `--fewer-background` via inline style, so custom background color actually applies.
- **Theme mode class cleanup**: switching to custom mode now removes `light`/`dark` classes from `<html>`, preventing CSS variable conflicts and unwanted aurora overlays.
- **Connection handle colors**: handles now use `--fewer-handle` CSS variable instead of hardcoded `slate-700`, following the active theme.
- **Hidden nodes chip**: uses theme-aware `--fewer-folder-icon` color instead of hardcoded amber, visible in all theme modes.
- **Hidden panel dots**: folder/file indicator dots in the sidebar Hidden Nodes section now use theme-aware `--fewer-folder-icon` / `--fewer-file-icon` colors.

## [0.2.5]

### Added

- **Sponsor / Ko-fi button** in Settings → About tab linking to GitHub Sponsors.
- **GitHub Sponsors funding entry** added to `package.json` so GitHub shows a sponsor button on the repo.
- **Sidebar Aurora Haze integration**: sidebar container now uses `gm-aurora gm-aurora-warm` for subtle warm atmospheric tint. Section cards refined: subtler borders (`border-border/20`), lighter backgrounds (`bg-card/5`), cleaner hover states. Footer redesigned from text blob to structured shortcut-hint grid with `<kbd>` chips. Icon sizes standardized to `h-3.5 w-3.5` for all secondary actions.
- **Reusable SlidingToggle component**: extracted from Edge Motion into generic multi-option toggle with sliding indicator + glow animation. Now used for Edge Style, Edge Motion, and Stroke Pattern.
- **Sidebar layout cleanup**: split dense "Layout & Edges" section into focused "Layout" (direction, depth, auto-hide, beautify) and "Edges" (style, motion, stroke, weight) sections. "Edges" collapsed by default to reduce initial clutter. Max Display Depth and Auto-hide threshold sliders now only visible in advanced mode.
- **Motion tokens**: `--ease-aurora: cubic-bezier(0.4, 0, 0.2, 1)` and `--dur-aurora: 200ms` for consistent Aurora Haze transitions.
- **Settings Dialog**: unified tabbed settings dialog (About, Appearance, Advanced, Help) opened via gear icon in the top navbar (right of notifications). Consolidates previously scattered utility controls.
- **About tab**: app version, description, GitHub/website links, credits.
- **Appearance tab**: theme mode selector (light/dark/custom), custom theme editor, and Show files toggle moved from the sidebar.
- **Advanced tab**: Power User toggle, minimap controls (visibility/position/size), and node dimension sliders moved from the sidebar.
- **Help tab**: buttons to open the Keyboard Shortcuts dialog, Bug Report dialog, restart the tutorial, and links to GitHub issues/website.

### Changed

- Sidebar decluttered: removed Configuration, Minimap, and Node Metrics sections; theme mode buttons moved out of Appearance section (Show files toggle stays).

### Fixed

- **Include File Nodes toggle preserves ancestor-aware visibility**: re-enabling "Include File Nodes" no longer reveals files whose parent folder is hidden, preventing orphan file nodes from appearing as root-level items on the canvas.
- **GlobalNavbar simplified**: removed Keyboard/Bug/GitHub/Globe buttons; now Logo + Search + Notifications + Settings gear.
- **Minimap controls** and **node dimension sliders** moved from sidebar to Settings → Advanced tab.
- **Power User toggle** moved from sidebar Configuration section to Settings → Advanced tab.
- **Tutorial restart** now accessible via Settings → Help tab (uses `fewer-restart-tutorial` window event).

## [0.2.4] - 2026-08

### Added

- **Auto-hide large folder children**: folders with >10 children hide their children on import (threshold adjustable in sidebar, 2-100). Hidden children appear in the sidebar Hidden Nodes section grouped by folder.
- **Recursive Hidden Nodes tree**: hidden nodes shown as nested expandable tree, any depth. Eye button on a folder reveals its subtree; large grandchildren stay hidden via re-applied auto-hide.
- **Max Display Depth**: configurable display depth (default 6 levels) for both import-time and post-import. Deeper nodes go to Hidden Nodes.
- **Sidebar drag-resize**: drag the right edge of the sidebar to resize it (200-560px).
- **File nodes hide output handle**: files can't have children, so their source handle is hidden.

### Changed

- **Memory leak fixes:** `fsHandleStore` now cleared on `reset()`: handles no longer accumulate across imports
- **Memory leak fixes:** `fsHandle` removed from `expandFolderNode` node data: uses `fsHandleStore` instead of storing live `FileSystemDirectoryHandle` on every node
- **Memory optimization:** Virtualized child list in folder cards: only renders visible children (+5 overscan) instead of all children as DOM nodes
- **`FileEntryContextMenu` "Open File"** now reads from `fsHandleStore` instead of `node.data.fsHandle`
- **Auto-hide toast on import**: shows how many items were auto-hidden (folders with >10 children), directory, URL, and library imports.
- **Revealed roots protected from re-hiding**: explicitly shown folders stay visible even when their parent still has >10 children.
- **Toast notifications for all major actions**: delete, copy, cut, duplicate, paste, unparent, connect, relayout, show/hide nodes, open file, refresh from disk, and more.
- **Toast stacking**: up to 5 simultaneous toasts with right-side viewport and proper spacing (`gap-2`, `items-end`).
- **Notification history panel**: click the bell icon in the navbar to view past notifications; badge shows unread count and clears on open.
- **Auto-hide threshold slider**: adjustable threshold (2-100) in the sidebar Layout section controls when folder children get auto-hidden.

## [0.2.3] - 2026-07

### Added

- **Ancestor path highlighting**: selecting a node highlights all edges from that node up to the root parent with the accent color (amber/orange `#fb923c` in light mode, purple `#a855f7` in dark mode)
- **Theme-aware edge colors**: edge highlight colors update immediately when switching between light/dark/custom themes
- **ELK (elkjs) layout engine**: replaces dagre with ELK's layered algorithm for more compact, balanced tree layouts. Async layout for initial import, sync fallback for relayout
- `parentId` and `collapsed` fields on `FewerNodeData` for tree navigation
- `fsHandleStore`: separate `Map<string, FileSystemHandle>` to keep live browser API objects out of serialized node data

### Changed

- **Split monolithic 1018-line `graphStore` into 6 focused Zustand slices**: graph, history, ui, layout, theme
- **Operation-based undo/redo**: stores diffs instead of full snapshots (critical for 10K+ node graphs)
- **`graphVersion` sync**: every mutation that changes `nodes`, `edges`, or `hiddenIds` now increments `graphVersion`, ensuring the React Flow canvas syncs immediately
- **Memory optimization:** BulkImportOp now stores only the removed/added subtree instead of the full arrays: cuts history memory from O(50×n) to O(50×k)
- **Memory optimization:** `FileSystemHandle` objects moved out of `FewerNodeData` into `fsHandleStore`
- **Memory optimization:** React Flow viewport culling via `onlyRenderVisibleElements=true` (minimap uses custom component independent of viewport)
- **Highlighted edges render on top**: sorted to end of array so they're never covered by grey edges
- **Show All button** now also calls `setShowFiles(true)` to restore file visibility
- Dagre layout parameters adjusted for tighter spacing (network-simplex ranker, reduced ranksep)

### Fixed

- Pre-existing `const` assertion errors in `fileOps.ts` and `graphSlice.ts`
- `Set<unknown>` type errors in `KeyboardShortcuts.tsx` and `graphSlice.ts`
- Infinite re-render loop in GraphCanvas (unconditional `useEffect` syncs)
- `descendantIds` scope bug in `connectNodes` (variable shadowed inside if-block)
- Duplicate `removeEdgesFromHandle` and `deleteEdges` function definitions
- URL import not rendering until "Beautify Layout" clicked (async `setGraph` → sync `layoutGraphSync`)
- Edge styles not updating when switching themes (added `useEffect` watching `themeMode`)

## [0.2.2] - 2026-07

### Added

- Operation-based undo/redo history (stores diffs instead of full snapshots, critical for 10K+ node graphs)
- Chunked tree-to-graph import with progress callback (`chunkTreeToGraph`)
- Async layout support via `requestIdleCallback` (`runLayoutAsync`)
- `ImportProgress` component for large directory imports
- Typed store hooks with shallow comparison selectors (`useGraphData`, `useLayoutConfig`, `useUiState`)
- History operation types (`HistoryOp`) and `applyOp`/`undoOp` functions
- `fsHandleStore`: separate `Map<string, FileSystemHandle>` to keep live browser API objects out of serialized node data
- `parentId` and `collapsed` fields on `FewerNodeData` for tree navigation

### Changed

- Split monolithic 1018-line `graphStore` into 6 focused Zustand slices: graph, history, ui, layout, theme
- Rewrote `graphStore.ts` as a thin re-export wrapper for backward compatibility
- `applySearch` now only recomputes when `searchQuery` changes, not on every mutation
- GraphCanvas now uses `as OnNodesChange` cast for React Flow v12 compatibility
- **Memory optimization:** BulkImportOp now stores only the removed/added subtree instead of the full `nodes`/`edges` arrays: cuts history memory from O(50×n) to O(50×k) where k << n
- **Memory optimization:** `FileSystemHandle` objects moved out of `FewerNodeData` into `fsHandleStore`: reduces per-node memory by removing heavy browser API objects from serialized data
- **Memory optimization:** React Flow viewport culling enabled (`onlyRenderVisibleElements=true`): previously all nodes were rendered regardless of viewport

### Fixed

- Pre-existing `const` assertion errors in `fileOps.ts` and `graphSlice.ts`
- `Set<unknown>` type errors in `KeyboardShortcuts.tsx` and `graphSlice.ts`
- `descendantIds` scope bug in `connectNodes` (variable was shadowed inside if-block)
- Duplicate `removeEdgesFromHandle` and `deleteEdges` function definitions in graphSlice

## [0.2.1] - 2026-07

### Added

- GitHub repository import via URL (new API route `/api/github-tree`, `useGitHubImport` hook)
- Import URL dialog for fetching public GitHub repo trees
- SVG logo component with gradient styling (replaces inline icons)
- Flat logo variant (`logo_flat.svg`, `logo_flat.png`)
- `ROADMAP.md` with categorized short/medium/long-term plans
- Demo screenshot (`public/demo.png`) for README
- Tutorial checklist items can now be toggled on/off
- Tutorial text adapted for touch-only devices

### Changed

- Rewrote README with gold-standard patterns: problem-first lead, trust block near install, show-don't-tell demo, collapsed depth for features/architecture
- Replaced inline icons in `GlobalNavbar` with `Logo` component
- Updated logo assets (new coordinates in `logo.svg`, updated `logo.png`)
- Extracted Roadmap section from README into standalone `ROADMAP.md`
- Replaced ASCII tree in README with live demo screenshot

### Fixed

- License badge and section: MIT → AGPLv3 (matches LICENSE)
- Pre-existing lint error: ref mutation during render in `GraphCanvas.tsx` (moved to `useEffect`)
- Duplicate rename commit on folder rename; descendant paths now update correctly on rename

## [0.2.0] - 2025

### Added

- Breadcrumb navigation bar showing selected node's full path
- Custom theme editor with 16 CSS color variables and live color pickers
- Import from File dialog (JSON, ASCII tree, shell/batch scripts)
- Search panel with fuzzy matching and click-to-zoom
- Stats panel with file/folder counts, size, by-category breakdown
- Bug report dialog with auto-collected diagnostics
- Shortcuts dialog (Ctrl+I) with categorized keyboard reference
- Interactive tutorial with spotlight walkthrough
- Error boundary with retry/reload UI
- Device detection (mobile/tablet/desktop) with responsive sidebar
- Support for 4 layout directions and 3 edge styles
- 7 export formats: SVG, PNG, JSON, CSV, DOT, directory scripts, ASCII tree
- Undo/redo history (50 steps) with drag-aware commit
- Drag-connect nodes with cycle/parenting validation
- Copy/cut/paste (duplicate) with "copy" naming convention
- Hide/show nodes with cascading shortcut support
- Node resize (folders multi-direction, files horizontal)
- Filename extension and category auto-update on rename
- Brave browser detection with workaround instructions
- Fallback webkitdirectory support for Firefox/Safari
- Export selected subtree only toggle

### Changed

- Upgraded to Next.js 16 with Turbopack
- Upgraded to React 19
- Upgraded to Tailwind CSS 4
- Upgraded to shadcn/ui New York style
- Upgraded to React Flow v12 (@xyflow/react)
- Migrated from Prisma to SQLite for database layer
- Enhanced Dagre layout with type-aware node dimensions

### Fixed

- Various edge cases in connection validation
- Drag undo committing per-frame (now one undo step per drag)

## [0.1.0] - 2025

### Added

- Initial release
- Interactive node-based graph canvas with React Flow
- Folder and file card components with scrollable children
- Directory import via File System Access API
- Create, rename, delete, duplicate nodes
- Arrow key tree navigation
- Keyboard shortcuts for all major operations
- Light/dark theme support
- Dagre auto-layout
- Minimap and zoom controls
- Context menus for folders, files, and canvas
