# Repowise codebase intelligence for fewer (project agent)

Indexed by Repowise. Confidence high. Use repowise MCP tools for context instead
of grepping/reading files blindly.

## How to work in this repo

- **Trust the index.** `verified: true` means the bytes were checked against the live tree, so never re-read those lines. Re-read only on `bounds: "approximate"`, `_meta.stale_warning`, `search_method: "bm25"` or `confidence: "low"`; `index_behind: true` alone is informational.
- **Pre-edit, not instead-of-edit.** These tools decide *which* files to read and edit. Read before Edit/Write.
- **Noisy commands** (tests, builds, `git log`/`diff`, searches, listings): prefer `repowise distill <cmd>`: same command, exit code preserved, errors-first output. A `[repowise#: N lines omitted]` marker is recoverable via `repowise expand ` (add `-q <regex>` to filter); never re-run the command to see omitted output.
- **Recording a decision** you had to reason out: `repowise decision add --title T --decision D` records it without prompting and prints the id (`--format json` to parse it back). It lands `proposed`, for a person to confirm.

## Repowise MCP tools

| Tool | When and why |
| --- | --- |
| `get_overview()` | Architecture map. Call once, first, in an unfamiliar repo; skip it after that. |
| `search_codebase(query)` | Hybrid search, auto-routed by query shape; force with `mode=symbol|path|concept|hybrid`. A hit whose `sources` are `[fts]` only has no semantic agreement, so verify it. |
| `get_symbol(id, depth?)` | One verified body for an id a prior response named. Never walk a file symbol by symbol; Read it. |
| `get_context(targets=[...])` | Triage card for files/modules/symbols. No source bytes: `include=["skeleton"]` for the whole file verified, `["callers"|"decisions"]` for depth. Batch targets. |
| `get_why(query, targets?)` | Why the code is shaped this way: decision records, git archaeology, rationale comments. Call before a refactor or a pattern divergence. |
| `get_risk(targets, changed_files?, include?)` | File history and structural reach. Read typed test recommendations and coverage state first. |
| `get_change_risk(revspec?, extensions?, exclude_patterns?)` | Deterministic live-diff review signal for a commit or range. |
| `get_health(targets?, include?)` | Defect / maintainability / performance scores and findings. Self-check the files you touched before finishing. |
| `get_dead_code(tier?, min_confidence?, safe_only?)` | Confidence-tiered unreachable files / unused exports / zombie packages. |

## Architecture

**Files:** 323 | **Lines:** 43273 | **Import cycles:** 1
fewer is a typescript codebase of 323 files. Execution starts at `src/lib/fewer/cloud/server.ts`.

## Key modules

- `src` — entry points
- `src/lib/fewer` — 55 files, 292 public symbols / 404
- `src/components/ui` — 43 files, 212 public symbols / 245
- `src/lib` — 11 files, 24 public symbols / 74
- `src/components/fewer` — 39 files, 48 public symbols / 147
- `src/store` — 9 files, 31 public symbols / 47
- `src/app/api` — API routes
- `src/app` — App Router

## Files that need care (bug-fix history first, then churn)

- `src/components/fewer/GraphCanvas.tsx`: bug magnet
- `src/components/fewer/CustomNode.tsx`: bug magnet
- `scripts/tasks.py`: bug magnet
- `src/components/fewer/FewerApp.tsx`: bug magnet
- `e2e/app.spec.ts`: bug magnet

## Code health

Three co-equal signals: defect risk, hotspot health, performance risk. Detail: `get_health()`.

## Standing decisions (ask `get_why` before diverging)

- Native shell: Tauri v2 (Rust) thin shell, not a Swift/macOS-native shell.
- Archive is a source kind of the File origin, not its own origin.
- Import options act at three layers; explicit content is not scanned.

## Commands

- Build: `bun run build`
- Test: `bun run test`
- Lint: `bun run lint`
- Dev: `bun run dev`
