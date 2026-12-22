import { describe, expect, it } from "bun:test";
import { decideHashForAuth, PENDING_AUTH_HASH_KEY, type HashAuthDecision } from "./authGate";

describe("decideHashForAuth", () => {
  const cases: [search: string, hash: string, hasUser: boolean, loading: boolean, expected: HashAuthDecision, why: string][] = [
    ["?auth=open", "t:abc", false, false, "hold", "gallery link, signed out → hold"],
    ["?auth=open", "s:abc", false, false, "hold", "graph links hold too"],
    ["?auth=open", "i:tok", false, false, "hold", "invite links hold too"],
    // T-370: a membership invite is claimed by the signed-in address, so a
    // signed-out visitor signs in first and the hash replays afterwards.
    ["", "gm:tok", false, false, "hold", "membership invite, signed out → hold"],
    ["", "gm:tok", true, false, "apply", "membership invite, signed in → apply"],
    ["", "gm:tok", false, true, "wait", "membership invite waits for the session"],
    ["?auth=open", "t:abc", true, false, "apply", "already signed in → apply at once"],
    ["", "t:abc", false, false, "apply", "no gate param → normal deep link"],
    ["", "t:abc", true, false, "apply", "no gate param + signed in → apply"],
    ["?auth=open", "", false, false, "apply", "nothing to hold (dialog-only)"],
    ["?auth=close", "t:abc", false, false, "apply", "unrelated param value ignored"],
    ["?foo=bar&auth=open", "t:abc", false, false, "hold", "param found among others"],
    ["?cloud=connected&auth=open", "t:abc", true, false, "apply", "gate lost once signed in"],
    // T-274: the session is still resolving at mount. Deciding here is what
    // either opened the sign-in dialog for a signed-in visitor or dropped a
    // signed-out visitor's link, so neither answer may be taken yet.
    ["?auth=open", "t:abc", false, true, "wait", "session still loading → decide later"],
    ["?auth=open", "t:abc", true, true, "apply", "a known user applies; loading only defers an unknown session"],
    ["", "t:abc", false, true, "wait", "even a plain deep link waits for the session"],
  ];

  for (const [search, hash, hasUser, loading, expected, why] of cases) {
    it(`${why}: "${search}" hash="${hash}" user=${hasUser} loading=${loading} → ${expected}`, () => {
      expect(decideHashForAuth(search, hash, hasUser, loading)).toBe(expected);
    });
  }
});

describe("PENDING_AUTH_HASH_KEY", () => {
  it("is a namespaced sessionStorage key", () => {
    expect(PENDING_AUTH_HASH_KEY).toMatch(/^fewer-[a-z-]+$/);
  });
});
