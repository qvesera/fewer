/**
 * Feature switches for local-filesystem capabilities that rely on
 * browser-only machinery:
 *
 *  - the File System Access API (`showDirectoryPicker`, directory handles)
 *  - server-side OS openers (`/api/open-folder`, `/api/open-file`, they spawn
 *    explorer/open/xdg-open on the machine running the dev server)
 *  - OS drag-and-drop of folders onto the canvas
 *
 * The web build enables the File System Access directory picker when the
 * browser has `showDirectoryPicker` (Chromium) and falls back to
 * `<input webkitdirectory>` elsewhere. The opener routes are dev-only and
 * reading `DataTransfer.files` outside our own packaged Chromium is what the
 * portalised-Chromium crash hazard warns about (dropImport.ts). Flags stay so
 * the web can flip them without touching call sites.
 *
 * What intentionally still works: folder import via the legacy
 * `<input webkitdirectory>` picker (browsers without FSA), file / URL / cloud
 * imports, and in-app node drag & drop (custom DataTransfer payload, no item
 * access).
 */

export const LOCAL_FS_FEATURES = {
  /** "Open in File Explorer" (folder context menu + Alt+O). */
  openInOs: false,
  /** "Open File" (file context menu + Enter). */
  openFileInOs: false,
  /** External OS folder drop on the canvas → import. */
  dragDropImport: false,
  /** Drop a disk-backed folder child onto the canvas to expand it from disk. */
  dropToExpand: false,
  /** File System Access API directory picker (showDirectoryPicker). On when the
   *  browser exposes it: the picker lists directories, so options that need the
   *  directory structure (Skip Empty Folders) work; browsers without it fall
   *  back to `<input webkitdirectory>` (see pickDirectoryTree). */
  fsaDirectoryPicker: true,
} as const;

// ── Server-dependent features ───────────────────────────────────────────────
// The web app is the host with the server; every surface below ships there.
// The map stays so call sites read as "server feature" rather than hardcoding
// true in a dozen components.
export type CloudFeature =
  | "accounts"        // sign-in, profile edits, account deletion
  | "cloudSave"       // /api/graphs cloud-saved projects
  | "share"           // share dialogs, short links, invite tokens
  | "gallery"         // community galleries + theme gallery publish
  | "cloudImport"     // OneDrive/GDrive connectors + server-backed URL import
  | "watch"           // watched indexes + nightly email digests
  | "versionHistory"  // /api/graphs/[id]/versions snapshots
  | "billing"         // Stripe checkout / customer portal
  | "bugEmail";       // Web3Forms email fallback in the bug report

export const CLOUD_FEATURES: Record<CloudFeature, boolean> = {
  accounts: true,
  cloudSave: true,
  share: true,
  gallery: true,
  cloudImport: true,
  watch: true,
  versionHistory: true,
  billing: true,
  bugEmail: true,
};

/** Server-feature check used by components. */
export function cloudFeature(feature: CloudFeature): boolean {
  return CLOUD_FEATURES[feature];
}

// ── Passkeys (WebAuthn) ─────────────────────────────────────────────────────

/**
 * The relying-party id every passkey ceremony uses, sign-in *and* decryption.
 *
 * Passkeys are cryptographically bound to it, so it has to match the value in
 * Supabase (Dashboard → Authentication → Passkeys) exactly, and it must be the
 * origin's bare hostname or a parent domain of it: `fewer.directory` covers
 * `app.fewer.directory`, while local development needs `localhost` (a loopback
 * RP id cannot be a subdomain of a real domain, and only loopback may run
 * without HTTPS). Set `NEXT_PUBLIC_PASSKEY_RP_ID=localhost` in `.env.local`.
 *
 * Changing this invalidates every passkey already enrolled against the old id,
 * which is why it is configuration and not derived from `location.hostname`, 
 * `passkeyLogin.rpIdProblem()` refuses a ceremony when the server disagrees.
 */
export const PASSKEY_RP_ID = process.env.NEXT_PUBLIC_PASSKEY_RP_ID || "fewer.directory";

