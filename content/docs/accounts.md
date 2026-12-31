---
title: Accounts & Saved Graphs
description: Sign in to save your directories, access them across devices, and share them. Covers sign in, save, load, rename, delete, trash and restore, and theme/settings sync.
---

Fewer works fully without an account. Signing in is optional and unlocks saving your directories to your account, accessing them from any device, and sharing them with more control.

## Sign In

Click the **Sign in** button in the top navbar to open the auth dialog. You can:

- **Sign in with a passkey**: one tap signs you in, and unlocks your encrypted graphs too when the authenticator supports it. New accounts are offered one right after signing up; you can also add or remove them anytime under **Settings → Account → Passkeys** (no encryption needed)
- **Create an account** with an email and password (typed twice to confirm)
- **Sign in** to an existing account with your email or username and password
- **Sign in with Google or GitHub** using one tap
- **Sign in with a link**: enter your email and we send a one-tap sign-in link, no password needed
- **Reset your password** via email: the link opens a page where you set a new password

If you try to sign up with an email that already has an account, you're told and pointed to the sign-in form.

Signing up with Google or GitHub fills your profile's first and last name from the provider's display name. You can change them anytime in **Settings → Account**.

After signing in, the navbar shows your avatar and name. Click to open the account menu with **Account settings** (opens the Profile card), **Your saved graphs** (reveals and expands the **Saved Graphs** section in the sidebar), and **Sign out**.

Your avatar is the profile picture from Google or GitHub when you signed up with one; accounts created with an email address show your initials instead. Fewer doesn't host user images, so there's no avatar upload; the name fields in **Settings → Account** are the parts of your profile you can edit here.

## Change Your Email

In **Settings → Account**, use the **Email** card to enter a new address and click **Change**. A confirmation link is emailed to the new address; your email (and login) only changes after you confirm it. The old address keeps working until then.

## Your Plan and Renewal Date

**Settings → Account** shows your current plan and, when it has an end date, when Pro runs out. A referral grant reads **“Pro ends 30 Dec 2026”**; once it lapses the same line reads **“Pro ended 30 Dec 2026”** and the plan badge is Free again. A plan with no end date (a subscription, or one granted by the operator) shows **“No expiry: nothing to renew”**, so a missing date always means "this does not expire", never "unknown". Team accounts show no renewal line: your organization manages the plan.

## Referral Codes

**Settings → Account → Invite friends** creates your code (one per account) and a shareable link. A friend who signs up with it gets a month of Pro, and so do you for each one who joins. A code can be pasted on the signup form, or an invite link fills it in for you; the upgrade lands as soon as the account exists, including after an email confirmation. See [Plans](/docs/plans#referrals) for the exact rules.

## Redeem a Voucher

**Settings → Account → Redeem a voucher** takes a code fewer gave you (a launch offer, a conference, a sale) and adds Pro time to your account straight away. One account can redeem each voucher once, and different vouchers stack on top of each other. The plan row above the card shows the new end date, and a receipt email names the code, the months added and the date Pro now runs until. See [Plans](/docs/plans#vouchers) for the rules.

## Plan Change Emails

Whenever your account's plan changes (an upgrade, a downgrade, or a change made by an operator) fewer emails your account address with what changed from and to, and a reminder that plan limits apply immediately. Review your current tier and its usage anytime in **Settings → Account**.

## Delete Your Account

In **Settings → Account**, the **Delete account** action schedules your account for permanent deletion in 7 days. It asks twice: a confirmation dialog, then you type your account email, so a stray click cannot remove an account. Your saved graphs, watch lists, cloud connections, and any shared graphs you own are removed when the window lapses. **Signing in again before then cancels the deletion**: no separate restore step needed.

## Save a Graph

1. Sign in
2. Click **Save** in the **Saved Graphs** tab of the **Saved** sidebar section
3. Name the directory and click **Save**

The first save asks for a name and remembers that directory: from then on
**Save changes** writes back to it in place, with no dialog and no duplicate.
The panel names the open directory under the button, shows a dot while the
canvas has unsaved changes, and marks its row **current** in the list.

- **Alt+S** saves: it updates the open directory, or asks for a name on the
  first save.
- **Save as copy** (the copy button next to Save, or **Alt+Shift+S**) saves the
  canvas as a new directory and leaves the original unchanged. The copy becomes
  the open directory. Rename a directory with the pencil icon in the list.
- A directory shared with you as an **Editor** saves in place; a **Viewer** can
  only **Save a copy**.
- Opening another directory while the canvas has unsaved changes asks first:
  **Save and open**, **Discard and open**, or **Cancel**.
- If your account uses end-to-end encryption and is locked, Save is disabled
  until you unlock it in **Settings → Account**.

Saving is always user-initiated. Fewer never auto-uploads your graph.

## What Gets Saved

A saved graph captures the graph itself:

- Cards, connections, and their positions

Your app settings (layout direction, connection style, theme, card dimensions, minimap, display filters) are not part of the graph: they follow **you** as account settings, so loading a graph never overwrites your current settings.

## Load, Rename, Delete

The **Saved Graphs** tab (in the sidebar's **Saved** section) lists your saved graphs. Each row lets you:

- **Load** the graph: click the graph name
- **Rename**: click the pencil icon, type a new name, press Enter
- **Share**: click the link icon (see [Sharing](/docs/sharing))
- **Delete**: click the trash icon; the graph moves to **Trash** and can be restored for 30 days

When end-to-end encryption is on and the account is locked, one **Unlock saved
graphs** button appears in **Saved Graphs**: enter the passphrase (or use a
passkey or recovery code) to decrypt the list in place. Unlocking also remembers
the key on this device, so a page refresh stays unlocked.

## Trash

Deleting a saved graph does not remove it straight away. The row moves to
**Trash**, the collapsed list under **Saved Graphs**, and stays there for 30
days.

- Click the **Trash (n)** toggle to see what you deleted; each row shows its name and when it was deleted.
- Click the restore icon on a row to bring the graph back into **Saved Graphs** unchanged, with its version history intact.
- Trashed graphs do not count toward your saved graph limit, so deleting one frees the slot right away.
- A trashed graph cannot be loaded, renamed, shared or updated until it is restored; saving to a trashed graph's id is refused.
- After 30 days a trashed graph is permanently removed, together with its version history.

## Version History

Every saved graph keeps automatic snapshots: save it again and the previous
state is retained, so a bad edit never means losing the good version.

- Click the **clock icon** on a row in **Saved Graphs** to open **Version
  history**. Each entry shows when it was taken and how many cards it held.
- **Restore** loads that snapshot back into the canvas (and saves it as the
  latest state); **Delete** removes a single snapshot.
- Saving without changing anything records nothing: identical snapshots are
  skipped, so history stays meaningful.
- The window depends on your plan: **30 days** on Free, **365 days** on Pro, and
  at most **50 snapshots per graph** are kept (older ones are pruned).

## Sharing Saved Graphs

Saved graphs can be shared as:

- **Anyone with the link**: anyone can open the graph
- **Invite only**: only the email addresses you list can open it (recipients must sign in with an invited email)
- **With people (members)**: add another account as a **Viewer** or an **Editor** and the graph shows up in their own **Shared with you** list (Pro)

See [Sharing Graphs](/docs/sharing) for details.

## Share with People

Membership keeps the graph live instead of sending a snapshot: the row stays
yours, and the people you add open the same graph from their sidebar.

- Click the **people** icon on a saved graph to open **People with access**
- **Invite by email** with a role: a **Viewer** can open and read the graph, an
  **Editor** can save changes back to it
- Pending invites are listed until they are accepted; you can revoke one, change
  a member's role, or remove a member at any time
- The invite link signs the recipient in first if needed, then adds the graph to
  their **Shared with you** list
- A member can **leave** a shared graph from their own **Shared with you** list
- Sharing, inviting people, pinning, renaming and trashing stay owner-only: a
  member sees the graph under **Shared with you** and nowhere else
- Trashing a graph hides it from members too; restoring it brings it back
- Shared graphs never count toward the member's own saved graph limit, and the
  owner's pin, trash and restore stay owner-only
- Sharing with people needs a Pro plan (the same gate as invite-only links);
  removing a member drops their access for future saves. What they already
  opened stays on their device

## End-to-End Encryption

Saved graphs can be encrypted in your browser before they are stored, so the
graph contents are unreadable to everyone but you, including this server and
its database administrators.

Settings → Account → **End-to-end encryption** gives you:

- a passphrase (12+ characters) plus a **one-time recovery code**, there is no
  reset, so store the code somewhere safe
- **Remember on this device** so you are not asked again; **Lock now** ends the
  session and **Forget this device** removes the remembered copy
- **Add passkey** to sign in and unlock with Touch ID, Windows Hello or a
  security key instead of the passphrase, one credential does both
- **Encrypt existing graphs** to convert what you already saved

Graph **names**, timestamps and card counts stay readable by the service; only
the graph contents are sealed. While an account is locked, **Saved Graphs**
still lists graphs by name and date, but opening, sharing or restoring a version
waits for an unlock. Sharing encrypted graphs uses a per-link key, and encrypted
graphs cannot be listed in the community gallery.

Full details: [End-to-End Encryption](/docs/encryption).

## Next Steps

- [Sharing Graphs](/docs/sharing): share the current canvas or a saved graph
- [Settings](/docs/settings): Power User mode and other preferences
- [Import & Export](/docs/import-export): bring in directories and export graphs
