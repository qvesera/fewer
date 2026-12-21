# Perf baseline

Two harnesses, two jobs. Both exist to catch regressions, not to measure
precisely: budgets sit ~5-8x above the measured value on a dev box.

| Harness | Command | Runs in CI | What it drives |
| --- | --- | --- | --- |
| Bun benches and budgets | `bun run perf:bench` / `perfBudgets.test.ts` | yes (`bun run test`) | real lib code paths, no browser: layout, minimap, child rows, visibility |
| Browser harness | `bun run perf:e2e` | no, run on purpose | the production build in Chromium headless through `window.__fewer` (T-286) |

## Browser rows

Asserted by `e2e/perf.spec.ts` against `src/lib/fewer/perfBrowserBudgets.ts`,
which this table mirrors (a drift test fails when the two disagree). Measured
on a dev box: Chromium headless via Playwright, `bun run build` output, 25k
directories with 2 files each. Every row says what it is not measuring, so a
green run is never read as more than it is.

| Row | Budget | Unit | Not measuring |
| --- | --- | --- | --- |
| `open-5k` | 500 | ms | file import and disk walk; React commit and paint; only the synchronous setGraph + layout call |
| `open-25k` | 900 | ms | file import and disk walk; React commit and paint; only the synchronous setGraph + layout call |
| `relayout-25k` | 600 | ms | React commit and paint after the relayout; only the synchronous store relayout call |
| `mounted-cards-25k` | 400 | cards | total nodes in the graph and paint cost: counts only the React Flow cards React actually mounts after culling |
| `heap-25k` | 500 | MB | the desktop host process PSS, GPU memory, or a leak over time: one CDP heap reading after GC on a fresh page |

Measured when the table was calibrated (dev box, Chromium headless, production
build, 25k directories with 2 files each, 28,126 nodes): `open-5k` 66ms,
`open-25k` 160ms, `relayout-25k` 74ms, `mounted-cards-25k` 8 cards, `heap-25k`
78MB. The card count is a ceiling, not a measurement: 8 is what culling mounts
for the default viewport, and 400 leaves room for a larger window without
letting the culling guarantee slip.

## What this harness does not cover

- **Desktop host rows are not carried.** Cold start via `electron.launch`,
  process PSS from `/proc`, `--user-data-dir` isolation and installer size live
  in the private `qvesera/fewer-desktop` repo. This repo is the web app; there
  is no Electron host to measure, and `scripts/perf-host-gate.ts` stays there
  too.
- **Frame pacing is not a row.** rAF cadence in headless Chromium is noise, not
  signal. Zoom and pan smoothness is argued from the mounted card count and the
  layout timings, not from a frame-time assertion.
- **First paint as wall clock is not a row.** Waiting for the first card in
  Node would fold Playwright IPC into the number; the synchronous timings above
  stay in-page and the mounted count proves the render happened.
- **The browser harness is not a CI gate.** Shared runners make these rows
  flaky, and a gate that flakes gets ignored. Run it before and after touching
  layout, culling, card sizing or the open path, and note the numbers in the
  task.

## Bun rows

The budgets in `src/lib/fewer/perfBudgets.test.ts` (T-241) are the CI gate:
open path at 20k (1500ms budget), warm child rows at 125 cards (5ms same
arrays, 30ms fresh arrays), `nodeByIdOf` 125x500 (100ms), minimap at 20k
(100ms) and 100k (400ms), `capHiddenRows` at 100k (100ms), and
`filterVisibleNodes` at 20k with 5k hidden (100ms). `bun run perf:bench` prints
the measured values those budgets are derived from: re-run it after an
optimization pass and tighten.
