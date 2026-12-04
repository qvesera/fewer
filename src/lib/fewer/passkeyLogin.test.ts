import { test, expect } from "bun:test";
import { rpIdProblem, withPrfExtension } from "./passkeyLogin";

const salt = new Uint8Array(32).fill(9);

type WithPrf = { prf: { eval: { first: Uint8Array } } };

function prfOf(extensions: unknown): WithPrf {
  return extensions as WithPrf;
}

test("withPrfExtension adds the PRF eval salt without mutating the input", () => {
  const options = { challenge: "abc", rpId: "fewer.directory", extensions: { uvm: true } };
  const out = withPrfExtension(options, salt);

  expect(prfOf(out.extensions).prf.eval.first).toBe(salt);
  // Existing extension inputs survive.
  expect((out.extensions as { uvm?: boolean }).uvm).toBe(true);
  // The server's options are untouched: Supabase owns that object.
  expect(options).toEqual({ challenge: "abc", rpId: "fewer.directory", extensions: { uvm: true } });
});

test("withPrfExtension keeps the rest of the options identical", () => {
  const options = { challenge: "abc", rpId: "fewer.directory", allowCredentials: [] as unknown[] };
  const out = withPrfExtension(options, salt);
  expect(out.challenge).toBe("abc");
  expect(out.rpId).toBe("fewer.directory");
  expect(out.allowCredentials).toEqual([]);
});

test("withPrfExtension works when the server sent no extensions at all", () => {
  const out = withPrfExtension({ challenge: "abc" }, salt);
  expect(prfOf(out.extensions).prf.eval.first).toBe(salt);
});

test("rpIdProblem accepts a matching relying-party id", () => {
  expect(rpIdProblem("fewer.directory", "fewer.directory")).toBeNull();
});

test("rpIdProblem flags a mismatch, because passkeys cannot cross RP ids", () => {
  const problem = rpIdProblem("rzzbhboedvezamqjjuoe.supabase.co", "fewer.directory");
  expect(problem).toContain("mismatch");
  expect(problem).toContain("fewer.directory");
});

test("rpIdProblem flags a missing relying-party id", () => {
  expect(rpIdProblem(undefined, "fewer.directory")).toContain("no relying-party id");
});