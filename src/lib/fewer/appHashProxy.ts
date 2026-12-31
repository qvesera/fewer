/** Prefixes the app handles. A fill-in-the-blank share hash is raw LZ-string
 *  with no colon, so it stays with the marketing page (and its anchors). */
const APP_HASH_PREFIX = /^#(?:gm|s|i|t):/;

/**
 * Same-origin app URL for a landing-page hash, or null when the hash is not an
 * app link (an in-page anchor such as `#features`). Dependency-free: imported
 * by the marketing layout client component.
 */
export function appHashTarget(hash: string): string | null {
  return APP_HASH_PREFIX.test(hash) ? `/app${hash}` : null;
}

