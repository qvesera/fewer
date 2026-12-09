// Server-side E2EE key lifecycle. Kept out of the route so the delete order —
// a data-safety decision — is unit-tested with a fake client (same shape as
// versions.ts).
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Remove every stored key blob for this account: passkey blobs first, then the
 * account key.
 *
 * The order is deliberate. A passkey blob is an independent wrap of the same
 * account key, so it is a second way in — turning encryption off must revoke it
 * too. The account-key delete is the irreversible step for anyone still holding
 * encrypted rows, so it goes last: if it fails, the response is an error, the
 * client leaves E2EE on, and the account is still recoverable. (Deleting the
 * account key first and then failing would strand a half-revoked account.)
 */
export async function purgeE2eeKeys(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ error?: string }> {
  const passkeys = await supabase.from("e2ee_passkey_keys").delete().eq("user_id", userId);
  if (passkeys.error) return { error: passkeys.error.message };

  const account = await supabase.from("e2ee_keys").delete().eq("user_id", userId);
  if (account.error) return { error: account.error.message };

  return {};
}