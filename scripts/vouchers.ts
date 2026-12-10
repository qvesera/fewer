#!/usr/bin/env bun
/**
 * vouchers.ts — mint and inspect voucher codes (T-313).
 *
 * A voucher is an operator-issued promo code that grants a fixed number of Pro
 * months to whoever redeems it in Settings → Account. This script is the ONLY
 * way to create one, and it needs SUPABASE_SERVICE_ROLE_KEY (never in this
 * repo, never in the client bundle) — that is the whole reason the feature is
 * safe to develop in the open: the public code has no mint path, the operator's
 * key does. The script refuses to run with anything but a service-role key.
 *
 * Usage (args after `--`):
 *   bun run voucher:new -- --months 3 --label "Launch 2027"
 *   bun run voucher:new -- --months 1 --code BLACKFRIDAY --max-uses 100 --expires 2027-01-31
 *   bun run voucher:list
 *   bun run voucher:list -- --code BLACKFRIDAY     # who redeemed it, with emails
 *
 * `--months` is required (1–60, enforced by the table). `--code` is optional: a
 * random VCHR… code is minted when omitted, which is the safe default. An
 * operator-chosen code must be at least 8 characters (a promotion code is
 * public, so a short one is guessable) and is normalised to uppercase letters
 * and digits. `--max-uses` omitted = unlimited; `--expires` takes YYYY-MM-DD
 * and expires at the end of that day (UTC).
 *
 * Env required: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 */
import { createClient } from "@supabase/supabase-js";
import {
  VOUCHER_CODE_MIN_LENGTH,
  adminKeyProblem,
  generateVoucherCode,
  isValidVoucherCode,
  normalizeVoucherCode,
} from "../src/lib/fewer/voucher";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url) {
  console.error("Missing env: NEXT_PUBLIC_SUPABASE_URL");
  process.exit(1);
}
const keyProblem = adminKeyProblem(key);
if (keyProblem) {
  console.error(`Refusing to run: ${keyProblem}`);
  console.error(
    "Minting needs the service-role key. The publishable/anon key ships in the client bundle and cannot write vouchers.",
  );
  process.exit(1);
}
const supabase = createClient(url, key as string, { auth: { persistSession: false } });

const argv = process.argv.slice(2);
const command = argv.find((a) => !a.startsWith("--")) ?? "";
const flags = new Map<string, string>();
for (let i = 0; i < argv.length; i += 1) {
  if (!argv[i].startsWith("--")) continue;
  const name = argv[i].slice(2);
  const next = argv[i + 1];
  if (next === undefined || next.startsWith("--")) {
    flags.set(name, "true");
    continue;
  }
  flags.set(name, next);
  i += 1;
}

function die(message: string): never {
  console.error(message);
  process.exit(1);
}

/** Positive integer from a flag, or a hard error (a typo must not mint 30 years). */
function intFlag(name: string, { min, max }: { min: number; max: number }): number | null {
  const raw = flags.get(name);
  if (raw === undefined) return null;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    die(`--${name} must be an integer between ${min} and ${max} (got "${raw}")`);
  }
  return value;
}

/** `YYYY-MM-DD` → end of that day UTC, so "expires on the 31st" lasts all day. */
function expiryFlag(): string | null {
  const raw = flags.get("expires");
  if (raw === undefined) return null;
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(raw);
  const date = new Date(dateOnly ? `${raw}T23:59:59Z` : raw);
  if (Number.isNaN(date.getTime())) die(`--expires is not a date (got "${raw}")`);
  return date.toISOString();
}

interface UsageRow {
  code: string;
  label: string | null;
  months: number;
  max_uses: number | null;
  used_count: number;
  expires_at: string | null;
  user_id: string | null;
  email: string | null;
  granted_months: number | null;
  granted_until: string | null;
  redeemed_at: string | null;
}

async function mint(): Promise<void> {
  const months = intFlag("months", { min: 1, max: 60 });
  if (months === null) die("--months is required, e.g. --months 3");
  const maxUses = intFlag("max-uses", { min: 1, max: 1_000_000 });
  const expiresAt = expiryFlag();

  const requested = flags.get("code");
  const code = requested ? normalizeVoucherCode(requested) : generateVoucherCode();
  if (!isValidVoucherCode(code)) {
    die(
      `--code must be ${VOUCHER_CODE_MIN_LENGTH}–32 letters/digits after normalisation (got "${code}")`,
    );
  }

  const row = {
    code,
    label: flags.get("label") ?? null,
    months,
    max_uses: maxUses,
    expires_at: expiresAt,
  };
  const { error } = await supabase.from("vouchers").insert(row);
  if (error) {
    if (error.code === "23505") die(`Voucher ${code} already exists.`);
    die(`Could not create the voucher: ${error.message}`);
  }

  console.log(`Voucher created: ${code}`);
  console.log(`  grants:  ${months} month${months === 1 ? "" : "s"} of Pro`);
  console.log(`  label:   ${row.label ?? "-"}`);
  console.log(`  uses:    ${maxUses === null ? "unlimited" : `up to ${maxUses}`}`);
  console.log(`  expires: ${expiresAt ?? "never"}`);
  console.log("");
  console.log("Redeem it in Settings → Account → Redeem a voucher.");
  console.log(
    `Revoke it early:  update public.vouchers set expires_at = now() where code = '${code}';`,
  );
}

/** `2027-01-31 09:12` — compact, sorts by eye, no locale surprises. */
function stamp(value: string | null): string {
  if (!value) return "-";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toISOString().slice(0, 16).replace("T", " ");
}

async function list(): Promise<void> {
  const only = flags.get("code");
  let query = supabase.from("voucher_usage").select("*");
  if (only) query = query.eq("code", normalizeVoucherCode(only));
  const { data, error } = await query.order("code", { ascending: true });
  if (error) die(`Could not read vouchers: ${error.message}`);

  const rows = (data ?? []) as UsageRow[];
  if (rows.length === 0) {
    console.log(only ? `No voucher ${normalizeVoucherCode(only)}.` : "No vouchers yet.");
    return;
  }

  // The view is one row per redemption (or one row of NULLs for an unused
  // voucher), so group by code and keep the voucher fields from the first row.
  const byCode = new Map<string, UsageRow[]>();
  for (const row of rows) {
    const group = byCode.get(row.code) ?? [];
    group.push(row);
    byCode.set(row.code, group);
  }

  for (const [code, group] of byCode) {
    const first = group[0];
    const used = group.filter((r) => r.redeemed_at).length;
    console.log(
      `${code}  ${String(first.months).padStart(2)}mo  used ${used}/${first.max_uses ?? "∞"}  ` +
        `expires ${stamp(first.expires_at)}  ${first.label ?? ""}`.trimEnd(),
    );
    if (only) {
      for (const r of group) {
        if (!r.redeemed_at) continue;
        console.log(
          `    ${stamp(r.redeemed_at)}  ${r.email ?? r.user_id ?? "-"}  ` +
            `granted ${r.granted_months}mo until ${stamp(r.granted_until)}`,
        );
      }
    }
  }
  if (!only) {
    console.log(`\n${byCode.size} voucher(s). Add --code <CODE> for the redemptions.`);
  }
}

switch (command) {
  case "new":
    await mint();
    break;
  case "list":
    await list();
    break;
  default:
    console.error(
      "Usage: bun run voucher:new -- --months <n> [--code C] [--label L] [--max-uses N] [--expires YYYY-MM-DD]",
    );
    console.error("       bun run voucher:list [-- --code C]");
    process.exit(1);
}

