import { describe, expect, test } from "bun:test";
import { isAllowedCrawlUrl } from "./crawlGuard";

/*
 * Deterministic: IP literal cases never touch DNS, and every hostname case
 * injects its own resolver, so nothing here depends on the test machine's DNS.
 *
 * The hostname cases exist because this suite used to assert only IP literals —
 * which is why a guard that rejected every hostname stayed green (T-318).
 */

/** A resolver that answers with `addresses`, whatever the host. */
const resolvingTo =
  (...addresses: string[]) =>
  async () =>
    addresses.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));

const throwing = async () => {
  throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
};

describe("isAllowedCrawlUrl", () => {
  const allowed = (url: string, resolve?: Parameters<typeof isAllowedCrawlUrl>[1]) =>
    expect(isAllowedCrawlUrl(url, resolve)).resolves.toEqual({ ok: true });
  const rejected = (url: string, resolve?: Parameters<typeof isAllowedCrawlUrl>[1]) =>
    expect(isAllowedCrawlUrl(url, resolve)).resolves.toMatchObject({ ok: false });

  test("rejects malformed input", () => {
    rejected("not a url");
    rejected("");
    rejected("   ");
  });

  test("rejects non-http(s) schemes", () => {
    rejected("ftp://example.com/");
    rejected("file:///etc/passwd");
    rejected("javascript:alert(1)");
    rejected("data:text/html,<script>");
  });

  test("rejects private and reserved IPv4 literals", () => {
    rejected("http://127.0.0.1/");
    rejected("http://127.0.0.1:8080/");
    rejected("http://10.0.0.1/");
    rejected("http://172.16.0.1/");
    rejected("http://172.31.255.255/");
    rejected("http://192.168.1.1/");
    rejected("http://169.254.169.254/"); // link-local / IMDS
    rejected("http://100.64.0.1/"); // CGNAT
    rejected("http://0.0.0.0/");
    rejected("http://192.0.2.1/"); // TEST-NET
    rejected("http://224.0.0.1/"); // multicast
    rejected("http://240.0.0.1/"); // reserved
  });

  test("rejects private IPv6 literals", () => {
    rejected("http://[::1]/");
    rejected("http://[::1]/x");
    rejected("http://[fd00::1]/");
    rejected("http://[fe80::1]/");
    rejected("http://[ff02::1]/");
    rejected("http://[::ffff:127.0.0.1]/"); // IPv4-mapped loopback
    rejected("http://[2001:db8::1]/"); // documentation
  });

  test("allows public IPv4 literals", () => {
    allowed("http://93.184.216.34/"); // example.com
    allowed("https://1.1.1.1/");
  });

  // ── Hostnames (T-318) ──────────────────────────────────────────────────────
  // The reported bug: a public name was refused with "resolves to a private
  // address" without DNS ever being consulted.
  test("allows a public hostname", () => {
    allowed("http://robots.stanford.edu/", resolvingTo("171.64.68.174"));
    allowed(
      "https://example.com/",
      resolvingTo("93.184.216.34", "2606:2800:220:1:248:1893:25c8:1946"),
    );
    allowed("https://example.com/some/index", resolvingTo("93.184.216.34"));
  });

  test("a name that resolves to a private address is refused (DNS rebinding)", () => {
    rejected("http://localtest.me/", resolvingTo("127.0.0.1"));
    rejected("http://localtest.me/", resolvingTo("::1", "127.0.0.1"));
    rejected("http://internal.example/", resolvingTo("10.0.0.5"));
    rejected("http://internal.example/", resolvingTo("169.254.169.254")); // IMDS
    rejected("http://internal.example/", resolvingTo("fe80::1"));
  });

  test("one bad address in a mixed answer is enough to refuse", () => {
    rejected("http://mixed.example/", resolvingTo("93.184.216.34", "10.0.0.5"));
    rejected("http://mixed.example/", resolvingTo("2606:2800:220:1:248:1893:25c8:1946", "fd00::1"));
  });

  test("a name that does not resolve, or resolves to nothing, is refused", () => {
    rejected("http://nope.example/", throwing);
    rejected("http://empty.example/", resolvingTo());
  });

  test("an IPv6 literal is screened as a literal, brackets and all", () => {
    // Without stripping the URL's brackets these fall into the hostname path
    // and fail as "does not resolve" instead of being judged on the address.
    rejected("http://[::1]/", throwing);
    rejected("http://[fd00::1]/", throwing);
    rejected("http://[::ffff:127.0.0.1]/", throwing);
    allowed("http://[2606:4700:4700::1111]/", throwing); // a literal never resolves
  });

  test("an IPv4-mapped literal is refused in the form the URL parser produces", () => {
    // The URL parser rewrites [::ffff:127.0.0.1] to [::ffff:7f00:1]; a
    // dotted-only check screened neither form, so loopback and cloud metadata
    // came back as "public".
    rejected("http://[::ffff:169.254.169.254]/", throwing); // [::ffff:a9fe:a9fe]
    rejected("http://[::ffff:10.0.0.5]/", throwing);
    rejected("http://[::ffff:7f00:1]/", throwing); // hex form, written by hand
    rejected("http://[::ffff:127.0.0.1]/", throwing);
    // A public mapped address is still public.
    allowed("http://[::ffff:808:808]/", throwing); // 8.8.8.8
  });

  test("6to4 and Teredo are refused: both tunnel an arbitrary IPv4 address", () => {
    rejected("http://[2002:7f00:1::]/", throwing); // 6to4 for 127.0.0.1
    rejected("http://[2001:0:4136:e378:8000:63bf:3fff:fdd2]/", throwing); // Teredo
  });
});