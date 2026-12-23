import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

/**
 * Browser perf harness config (T-286). The perf rows are noisy on a shared
 * runner, so they live outside playwright.config.ts (which ignores perf.spec.ts)
 * and never gate CI. Run on purpose: `bun run perf:e2e`.
 *
 * Inherits the base webServer (production build, `NEXT_PUBLIC_E2E_STORE_HOOK=1`
 * for `window.__fewer`), then pins one worker, no retries and a plain list
 * reporter: a perf run is a measurement, not a retry-until-green gate.
 */
export default defineConfig({
  ...base,
  testMatch: ["perf.spec.ts"],
  testIgnore: [],
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 180_000,
  reporter: [["list"]],
});