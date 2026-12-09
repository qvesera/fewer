import { lookup } from "dns/promises";
import { isIP } from "net";

/**
 * Outbound URL guard for POST /api/crawl.
 *
 * The crawl route is an unauthenticated server-side fetcher, so every URL it
 * touches (root URL, redirect targets, and links discovered inside a listing)
 * must be screened before the server connects. This module runs only on the
 * server: it is imported only by the server route (src/app/api/crawl/route.ts).
 * The client-side crawl path in localImport.ts stays guard-free and is
 * CORS-bound by the browser anyway. Node's `dns`/`net` will fail loud if this
 * module is ever imported in a client bundle — intended, never silent.
 *
 * Checks, in order:
 *   1. URL parses and is http(s).
 *   2. IP literals are checked directly against the private/reserved ranges below.
 *      The URL parser keeps an IPv6 host in brackets (`[::1]`), and `isIP()`
 *      rejects that form, so the brackets are stripped first.
 *   3. Hostnames are resolved with dns.lookup({all: true}) and EVERY returned
 *      address is screened — DNS must not be able to bypass the guard by
 *      resolving to a private address. A hostname that fails to resolve, or
 *      resolves to nothing, is rejected (a crawl target must exist in public
 *      DNS).
 *
 * The order matters and used to be wrong: `isBlockedIp()` answers `true` for
 * anything that is not an IP literal (fail-closed), so calling it on a hostname
 * rejected every name before DNS ran — `/api/crawl` refused every real index
 * with "resolves to a private address" while saying nothing had resolved. A
 * literal is screened by `isBlockedIp()`; a name is only ever screened through
 * its resolved addresses.
 *
 * Blocked IPv4: RFC1918 (10/8, 172.16/12, 192.168/16), loopback (127/8),
 * link-local (169.254/16), CGNAT (100.64/10), multicast/reserved (224/4, 240/4),
 * 0/8, IETF protocol assignments (192.0.0/24), TEST-NET (192.0.2/24),
 * 6to4 relay (192.88.99/24), benchmarking (198.18/15).
 * Blocked IPv6: loopback (::1/128), unique local (fc00::/7), link-local
 * (fe80::/10), multicast (ff00::/8), documentation (2001:db8::/32), and
 * IPv4-mapped addresses (::ffff:a.b.c.d) screened as their IPv4 payload.
 */
const MAX_REDIRECT_HOPS = 8;

function ipv4ToInt(a: string): number | null {
  const parts = a.split(".");
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => {
    const n = Number(p);
    if (!Number.isFinite(n) || n < 0 || n > 255 || String(n) !== p) return null;
    return n;
  });
  if (nums.some((n) => n === null)) return null;
  return ((nums[0]! << 24) | (nums[1]! << 16) | (nums[2]! << 8) | nums[3]!) >>> 0;
}

function inRange(value: number, low: number, high: number): boolean {
  return value >= low && value <= high;
}

// [low, high] inclusive, as unsigned 32-bit ints.
const IPV4_BLOCKED: [number, number][] = [
  [ipv4ToInt("0.0.0.0")!, ipv4ToInt("0.255.255.255")!],
  [ipv4ToInt("10.0.0.0")!, ipv4ToInt("10.255.255.255")!],
  [ipv4ToInt("100.64.0.0")!, ipv4ToInt("100.127.255.255")!],
  [ipv4ToInt("127.0.0.0")!, ipv4ToInt("127.255.255.255")!],
  [ipv4ToInt("169.254.0.0")!, ipv4ToInt("169.254.255.255")!],
  [ipv4ToInt("172.16.0.0")!, ipv4ToInt("172.31.255.255")!],
  [ipv4ToInt("192.0.0.0")!, ipv4ToInt("192.0.0.255")!],
  [ipv4ToInt("192.0.2.0")!, ipv4ToInt("192.0.2.255")!],
  [ipv4ToInt("192.88.99.0")!, ipv4ToInt("192.88.99.255")!],
  [ipv4ToInt("192.168.0.0")!, ipv4ToInt("192.168.255.255")!],
  [ipv4ToInt("198.18.0.0")!, ipv4ToInt("198.19.255.255")!],
  [ipv4ToInt("224.0.0.0")!, ipv4ToInt("239.255.255.255")!],
  [ipv4ToInt("240.0.0.0")!, ipv4ToInt("255.255.255.255")!],
];

function isBlockedIpv4(value: number): boolean {
  return IPV4_BLOCKED.some(([low, high]) => inRange(value, low, high));
}

/** Two hextets → dotted quad ("7f00","1" → "127.0.0.1"). Null if not hex. */
function hextetsToIpv4(hi: string, lo: string): string | null {
  const h = Number.parseInt(hi, 16);
  const l = Number.parseInt(lo, 16);
  if (!Number.isFinite(h) || !Number.isFinite(l) || h < 0 || l < 0 || h > 0xffff || l > 0xffff) {
    return null;
  }
  return [h >> 8, h & 0xff, l >> 8, l & 0xff].join(".");
}

function isBlockedIpv6(addr: string): boolean {
  const a = addr.toLowerCase();
  // IPv4-mapped IPv6: screen the embedded IPv4 address. The URL parser rewrites
  // "[::ffff:127.0.0.1]" to "[::ffff:7f00:1]" (hex groups), so the dotted form
  // alone is not enough — a dotted-only check let `[::ffff:169.254.169.254]`
  // (cloud metadata) through as "public". An unparsable mapped address is
  // refused rather than trusted.
  if (a.startsWith("::ffff:")) {
    const rest = a.slice("::ffff:".length);
    let dotted: string | null = null;
    if (rest.includes(".")) {
      dotted = rest;
    } else {
      const [hi, lo] = rest.split(":");
      dotted = hi && lo ? hextetsToIpv4(hi, lo) : null;
    }
    const value = dotted === null ? null : ipv4ToInt(dotted);
    return value === null ? true : isBlockedIpv4(value);
  }
  // 6to4 and Teredo wrap an arbitrary IPv4 address that a relay would reach on
  // our behalf; both are deprecated, so refusing them costs nothing.
  if (a.startsWith("2002:") || a.startsWith("2001:0:")) return true;
  if (a === "::" || a.startsWith("::1")) return true; // unspecified / loopback
  if (a.startsWith("fc") || a.startsWith("fd")) return true; // unique local fc00::/7
  if (a.startsWith("fe8") || a.startsWith("fe9") || a.startsWith("fea") || a.startsWith("feb")) return true; // link-local fe80::/10
  if (a.startsWith("ff")) return true; // multicast ff00::/8
  if (a.startsWith("2001:0db8") || a.startsWith("2001:db8")) return true; // documentation
  return false;
}

function isBlockedIp(addr: string): boolean {
  const family = isIP(addr);
  if (family === 4) {
    const value = ipv4ToInt(addr);
    return value !== null && isBlockedIpv4(value);
  }
  if (family === 6) return isBlockedIpv6(addr);
  return true; // not an IP literal at all
}

type GuardResult = { ok: true } | { ok: false; reason: string };

/** Replaces `dns.lookup` in tests, so hostname outcomes are deterministic. */
type ResolveHost = (host: string) => Promise<{ address: string; family: number }[]>;

const defaultResolve: ResolveHost = (host) => lookup(host, { all: true, verbatim: true });

export async function isAllowedCrawlUrl(
  raw: string,
  resolve: ResolveHost = defaultResolve,
): Promise<GuardResult> {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { ok: false, reason: "not a valid URL" };
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    return { ok: false, reason: "only http and https URLs may be crawled" };
  }
  if (!u.hostname) {
    return { ok: false, reason: "URL has no host" };
  }

  // `new URL("http://[::1]/").hostname` is "[::1]" and isIP() answers 0 for it,
  // so an IPv6 literal would fall through to the hostname path and fail to
  // resolve. Strip the brackets the URL syntax requires.
  const host = u.hostname.replace(/^\[|\]$/g, "");

  // IP literal: screen it directly, no DNS involved. `isBlockedIp()` is
  // fail-closed for non-IPs, which is exactly why it may only ever see a
  // literal — a hostname goes through the resolution path below instead.
  if (isIP(host) !== 0) {
    return isBlockedIp(host)
      ? { ok: false, reason: `${host} is a private address` }
      : { ok: true };
  }

  // Hostname: resolve and screen every address. A name that will not resolve
  // is not a crawl target — reject rather than letting the fetch fail later.
  let addresses: string[];
  try {
    const resolved = await resolve(host);
    addresses = resolved.map((entry) => entry.address);
  } catch {
    return { ok: false, reason: `host ${host} does not resolve` };
  }
  // An empty answer must not slip through `some()`: nothing screened is not the
  // same as nothing blocked.
  if (addresses.length === 0) {
    return { ok: false, reason: `host ${host} does not resolve` };
  }
  if (addresses.some((a) => isBlockedIp(a))) {
    return { ok: false, reason: `${host} resolves to a private address` };
  }
  return { ok: true };
}

export { MAX_REDIRECT_HOPS };