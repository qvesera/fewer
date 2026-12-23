# Writing style: no em dashes

Applies to every piece of text an agent writes in this repo or about it.

## The rule

Never use the em dash character (U+2014). Not in docs, README, CHANGELOG, UI
copy, code comments, commit messages, PR or issue bodies, rule files, or replies
to the user. Its HTML entity (`&mdash;`) and its JavaScript escape (`\u2014`)
are the same glyph once rendered, so they are banned too.

## What to write instead

- **A comma** when the clause is an aside: `The key never leaves the browser, so nobody can read it.`
- **A colon** when the second half explains the first: `One job per state: get back in.`
- **Parentheses** for a true aside that would otherwise break the sentence.
- **Two sentences** when the dash was joining two independent thoughts. Most
  cases are this one.
- **A hyphen** only inside a compound word (`end-to-end`, `read-only`), never as
  punctuation between clauses.

If a sentence needs the dash to stay readable, it is usually two sentences.

## Allowed dashes

The hyphen-minus (`-`) and the en dash (U+2013) are still fine for ranges and
compounds (`12-15`, `v0.9.0`, `end-to-end`). Prefer the plain hyphen in ranges:
consistency beats typography.

## Scope

Forward looking, and now enforced: the repo was swept clean in `T-335`, and
`python3 scripts/no_em_dash.py --check` runs in the `lint` CI job, so a new one
fails the build. Fenced code blocks and inline code spans are exempt (a sample
may need the glyph), as are the skills pinned in `skills-lock.json` (their bytes
are the vendor's, and an edit would break the lock hash).

`TASKS.yaml` is exempt too: it is owned by `scripts/tasks.py`, and its notes are
a record of what was written at the time.
