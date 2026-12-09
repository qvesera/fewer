import { test, expect } from "bun:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { purgeE2eeKeys } from "./e2eeServer";

/**
 * Fake Supabase client: every table delete resolves with the configured outcome
 * and records the order tables were cleared in. No mock.module — bun's registry
 * is process-wide and must not be shadowed for other suites.
 */
function fakeSupabase(failOn?: string) {
  const cleared: string[] = [];
  const supabase = {
    from(table: string) {
      return {
        delete: () => ({
          eq: async () => {
            if (failOn === table) return { error: { message: `${table} failed` } };
            cleared.push(table);
            return { error: null };
          },
        }),
      };
    },
  } as unknown as SupabaseClient;
  return { supabase, cleared };
}

test("purge clears passkey blobs before the account key", async () => {
  const { supabase, cleared } = fakeSupabase();
  const res = await purgeE2eeKeys(supabase, "u1");
  expect(res).toEqual({});
  // Revoking the alternate unlock path first keeps the irreversible delete last.
  expect(cleared).toEqual(["e2ee_passkey_keys", "e2ee_keys"]);
});

test("a failed passkey purge stops before touching the account key", async () => {
  const { supabase, cleared } = fakeSupabase("e2ee_passkey_keys");
  const res = await purgeE2eeKeys(supabase, "u1");
  expect(res.error).toContain("e2ee_passkey_keys failed");
  expect(cleared).toEqual([]); // the recoverable step never ran
});

test("a failed account-key purge is surfaced", async () => {
  const { supabase, cleared } = fakeSupabase("e2ee_keys");
  const res = await purgeE2eeKeys(supabase, "u1");
  expect(res.error).toContain("e2ee_keys failed");
  expect(cleared).toEqual(["e2ee_passkey_keys"]);
});