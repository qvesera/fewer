---
title: Sharing Graphs
description: Generate shareable links for your graph. Small graphs embed in the URL; large graphs use a short server-backed link. Saved graphs can be shared publicly or invite-only.
---

Fewer lets you share graphs with anyone via a link, or with another account
directly (membership). Three ways to share:

1. **Share the current canvas** from the export toolbar (works without an account)
2. **Share a saved graph as a link** from the "Saved Graphs" tab of the Saved sidebar section (requires an account)
3. **Share a saved graph with people** as members from the same tab (Pro, requires an account)

## Share the Current Graph

1. Click **Export** in the toolbar
2. Click **Generate Share Link**
3. Click **Copy** to copy the link to your clipboard

The link contains all cards and connections with their positions. Your own app settings (layout direction, connection style, theme, corner radius, card dimensions) are never taken from the graph: the graph always renders with the settings of whoever opens the link.

### How it works

- **Small graphs** are compressed into the URL hash using LZ-string (e.g. `https://app.fewer.directory/#N4IgDgTgpghgLmAXGB...`). Nothing is uploaded; the link is self-contained.
- **Large graphs** (encoded hash over ~2000 characters, roughly a few hundred cards) are stored on the server and shared via a short link like `https://app.fewer.directory/#s:abc123`. This keeps URLs shareable where long links get truncated. If the server store is unavailable, Fewer falls back to the long hash URL.

## Open a Shared Graph

Anyone with the link can open it in their browser:

1. Paste the link into the address bar
2. The graph loads automatically from the URL hash
3. A toast confirms how many cards were loaded

## Share a Saved Graph

If you've signed in and saved a graph (see [Settings](/docs/settings)), you can share it with more control:

1. Open the **Saved Graphs** tab in the sidebar's **Saved** section
2. Click the **share** icon on a saved graph
3. Choose access:
   - **Anyone with the link**: anyone can open the graph
   - **Invite only**: only the email addresses you list can open it
4. Click **Generate link** and copy the URL

Invite-only links require the recipient to sign in with an invited email address.

## Share a Saved Graph with People

Instead of a link, you can add another account to a saved graph:

1. Open **Saved Graphs** and click the **people** icon on a saved graph
2. Enter an email address and pick a role: **Viewer** (read) or **Editor** (can save)
3. Click **Invite**; the recipient gets an email whose link signs them in and adds the graph to their **Shared with you** list

People with access shows every member with their role, plus pending invites you
can revoke. Change a role or remove a member from the same dialog; a member can
leave from their own list. Membership invites need a Pro plan, the same gate as
invite-only links.

Only the owner can share a graph or invite people: a graph shared with you
appears under **Shared with you** and offers **Load** and **Leave**, whatever
your role (an editor's Save writes back to the graph, nothing else changes).

If your account has [end-to-end encryption](/docs/encryption) on, the invite
email carries no key: the graph key is wrapped to the member's identity key
instead, so the recipient needs encryption on to open it, and removing a member
rotates that key for everyone who remains.

## Encrypted Shares

If end-to-end encryption is on for your account (Settings → Account), share
links are encrypted too: see [End-to-End Encryption](/docs/encryption) for the
setup and recovery rules:

- The link carries a **per-share key in the fragment**, `#s:<id>:<key>`. The
  fragment is never sent to a server, so the key stays between you and whoever
  you send the link to. Unsharing never touches your account key.
- **Share the whole URL.** A link with the key cut off cannot open the graph.
- **Invite-only** emails include the key in the link. The server passes it
  through when sending the email and does not store it.
- **The community gallery can't list an encrypted graph**: a public listing
  would have to publish the key. Untick the gallery box or turn encryption off
  for that graph.

## Publish to the Community Gallery

A **public** share can also be listed in Fewer's community gallery at
[`/gallery`](https://fewer.directory/gallery): a browsable, logged-out index of
graphs other people have published.

1. Open the **share** dialog for a saved graph and choose **Anyone with the link**
2. Tick **List in the community gallery**
3. Add a **title** (max 200 characters) and an optional **description** (max 1000)
4. Click **Generate link**: the toast confirms it is live

Publishing to the gallery is open to all signed-in users. If your profile is
missing a **first name** or **username**, your gallery entry shows as
"Anonymous"; add them in Settings → Account to show proper attribution.
The gallery lists **metadata only** (title, description, card count, date,
category, and author name), never the graph payload, which is only fetched
when someone opens the share link. Each card also shows a monospace preview
of the graph's root directory and its category tag. **Open in app** asks you
to sign in first: signed-out visitors get the sign-in dialog, and the graph
loads once sign-in succeeds. Untick the box and
generate the link again to unlist it.

## Browse the Gallery in the App

The same public listings are available inside the app: open the **Gallery**
section in the sidebar, or dock it as its own pane from the editor-type menu.
The **Graphs** tab filters by name, description and category, and **Open** loads
a gallery graph onto the canvas in place of the current one (your saved graphs
are untouched). Browsing and opening work signed out; the **Themes** tab's
**Apply** and **Save** ask you to sign in first.

## Limitations

- **File handles**: disk file handles are not encoded. Shared graphs are read-only snapshots; "Open File" and "Refresh from Disk" actions are unavailable.
- **Hidden cards**: hidden card state is not preserved in the share link.
- **Server-backed links expire**: large-graph and saved-graph share links are stored with a 30-day expiry and are cleaned up when read.

## Next Steps

- [Import & Export](/docs/import-export): other ways to save and load graphs
- [Settings](/docs/settings): accounts and saved graphs
- [Graph Features](/docs/graph-features): what's included in a shared graph