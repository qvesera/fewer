---
title: End-to-End Encryption
description: Encrypt saved graphs in your browser so only you can read them. Passphrase, recovery code and passkey unlock, what stays visible, and how shares work.
---

Fewer can encrypt a saved graph **in your browser before it is stored**. The key
never reaches the server, so nobody with database access (us included) can
read the graph contents.

This page covers what the encryption does, how to set it up, how to get back in
after a lost device or forgotten passphrase, and what it deliberately does not
hide.

## What is protected

Encrypted: cards, connections, tags, groups and the imported baseline of every
saved graph, plus the graph payload of a share link.

Still readable by the service:

- graph **names** and timestamps (the list needs them to sort)
- per-graph **card counts** and favorite flags
- **share settings** (public or invite-only, invited addresses)
- **gallery metadata** for non-encrypted graphs

Encryption is **per account and opt-in**. Turning it on does not change how
fewer looks or behaves; it changes what the server can read.

The settings panel states both halves of that trade-off the moment you turn it
on (*sealed on your device* and *no reset*) and keeps the detail behind
**What exactly stays readable?**, so the unlock field is the first thing on the
card rather than the last. The list here is the full version.

## Turn it on

1. Open **Settings → Account → End-to-end encryption**
2. Click **Turn on encryption** and choose a passphrase (12+ characters)
3. **Save the recovery code** it shows you: copy it, or use **Download**
4. Click **Encrypt existing graphs** to convert what you already saved

New saves are encrypted from that point on. Graphs saved before you turned it on
stay plaintext until step 4 runs.

## Unlock, lock, remember

Unlocking remembers the key in this browser profile as a non-extractable key,
so a **page refresh or reopening fewer stays unlocked**. **Saved Graphs**
shows one **Unlock saved graphs** button while the account is locked: it takes
your passphrase, a passkey, or the recovery code right there, without opening
Settings.

- **Lock now** ends the session. If the key is remembered here it unlocks again
  on your next visit
- **Forget this device** (or turning off **Remember on this device** in
  Settings → Account) removes the remembered copy, so the next visit asks for
  the passphrase
- A different browser or device asks for an unlock the first time

While an account is locked, **Saved Graphs** still lists graphs by name and
date, but opening, sharing or restoring a version waits for an unlock.

## Unlock without typing: passkeys

With the account unlocked, click **Add passkey** and use Touch ID, Windows
Hello, or a security key. After that, unlocking is a tap.

Passkeys need a browser with the WebAuthn PRF extension: Chrome/Edge 133+,
Firefox 139+, Safari 18+. Fewer detects this; where it is missing, the
passphrase keeps working. A lost passkey only removes that passkey, the
passphrase and recovery code are unaffected.

### Which authenticators work

Deriving a key needs the authenticator to return a **PRF** value, and not every
passkey provider does:

- **Work:** Apple Passwords (iCloud Keychain, macOS 15+/iOS 18.4+), Google
  Password Manager, Windows Hello (Windows 11 24H2/25H2, Feb-2026 update), and
  security keys with `hmac-secret` (e.g. YubiKey 5.2+).
- **Varies:** third-party password managers, and they vary *per platform*, the
  same manager can return a key in one browser and not in another. Bitwarden is
  the common example. If a passkey cannot derive a key, try the manager in a
  different browser (**Firefox** often differs) or its **desktop app** instead
  of the browser extension before concluding it cannot.

Fewer asks for user verification (Touch ID, Windows Hello, your manager's
master password) at every step, because that is when the authenticator releases
the PRF value: a passkey prompt you dismiss returns no key. Where an
authenticator supplies the key during the first prompt, setup completes with a
single gesture.

When you add a passkey **while encryption is unlocked**, it takes both jobs at
once: it signs you in *and* unlocks your graphs, because that same ceremony seals
a copy of your key. Add one while encryption is off or locked and it signs you in
only: sealing needs the key in memory, so the passkey cannot pick it up later.
Turn encryption on (or unlock it), then add a passkey again to make it
tap-to-unlock. When the authenticator cannot return a PRF value, the passkey
still signs you in and unlocking falls back to the passphrase: you are never left
without a way in.

## If you forget the passphrase

Enter the **recovery code** from when you turned encryption on, via **Use a
recovery code** on the locked panel. It is a one-time secret: store it somewhere
it cannot be lost with the device.

There is **no reset**. Fewer holds only a locked copy of your key, so a lost
passphrase and a lost recovery code mean the encrypted graphs are permanently
unreadable. That is the property you are buying.

## Sharing an encrypted graph

Share links for an encrypted account carry their own key, in the part of the URL
after `#`: `#s:<id>:<key>`. Browsers never send that fragment to a server, so
the key stays between you and whoever you send the full link to.

- Send the **whole** URL; a link without the key cannot open the graph
- Invite-only emails include the key in the link. The key passes through the
  server when the email is sent and is never stored
- Re-sharing generates a **new** key for that share; the old link stops working
- Encrypted graphs **cannot be listed in the community gallery**, a public
  listing would have to publish the key

### Sharing an encrypted graph with people (members)

An account that shares an encrypted graph with members (a **Viewer** or
**Editor**, see [Sharing Graphs](/docs/sharing)) moves that graph onto its own
**per-graph key**: the payload is sealed under a key that belongs to the graph,
not to your account, and each reader keeps a copy of that key wrapped for them.
The server stores only ciphertext and wrapped blobs.

- The first membership invite **re-seals** the graph under that key; existing
  encrypted graphs keep working unchanged until then
- Every account with encryption on publishes an **identity key** (an ECDH
  P-256 public key; its private half is stored wrapped under your account key).
  The graph key is wrapped to each member's public key, so **the invite email
  no longer carries the key**
- A member opens the graph once their account has encryption on: the owner's
  browser wraps the key to their identity key, and the member's browser opens
  it with the private half. A member with encryption off cannot open a shared
  encrypted graph until they turn it on, and the owner's People with access
  dialog wraps it for them the next time it is opened
- **Removing a member** rotates the graph key: a fresh key is wrapped for the
  owner and for every member who remains, and the graph is re-sealed under it.
  The removed member's wrapped copy is deleted with their membership and the key
  they held opens nothing that is still stored
- Version snapshots are sealed under the graph key, so the owner and members
  can read new history; versions written before the first membership invite, or
  before a later key rotation, stay with the key generation that made them

## Turn it off

**Turn off encryption** in the same panel decrypts every saved graph back to
plaintext, then drops the stored key **and every passkey blob** (each passkey is
a second way into the same key, so turning encryption off revokes them too). It
refuses if any graph fails to decrypt, so a half-converted account is not left
behind.

**Version history is decrypted in the same pass**, including snapshots of graphs
in Trash, so restoring an older version keeps working after encryption is off.
A snapshot sealed under an older per-graph key generation (before removing a
member rotated the key) can no longer be opened by anyone: it stays in the list
and the restore dialog says it cannot be opened instead of pointing at an unlock
that no longer exists.

Because it cannot be undone, the button asks twice: a confirmation dialog, then
the **passphrase** (or recovery code). The passphrase is checked by actually
unwrapping the key, so a wrong or mistyped one stops there with nothing changed
which also proves this device really holds the key before the graphs are
rewritten. Turning encryption back on afterwards starts from a new key and a new
passphrase.

## Next Steps

- [Accounts & Saved Graphs](/docs/accounts)
- [Sharing Graphs](/docs/sharing)
- [Privacy Policy](/docs/privacy)
