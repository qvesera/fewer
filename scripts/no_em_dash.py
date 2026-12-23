#!/usr/bin/env python3
"""Sweep em dashes (U+2014) out of the repo's text, per .clinerules/writing-style.md.

Two modes:

    python3 scripts/no_em_dash.py            # rewrite in place
    python3 scripts/no_em_dash.py --check    # list offenders, exit 1 if any

The rewrite is context aware on purpose, because a blind ", " reads badly:

  * paired dashes inside one sentence become parentheses  (an aside)
  * a short lead-in takes a colon                          ("One job: get in.")
  * a following capital starts a new sentence              (". ")
  * everything else takes a comma, which is the common case
  * a table cell that is a bare dash becomes "none"        (the shortcut tables)
  * an unspaced dash (12: 15) becomes a hyphen

Markdown fenced blocks and inline code spans are left alone; code files only
ever carry the dash in comments and string literals.

The ledger (TASKS.yaml) is excluded: it is owned by scripts/tasks.py, and its
notes are a record of what was written at the time, not prose we author here.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

DASH = "\u2014"
SKIP_DIRS = {
    ".git", "node_modules", ".next", "out", "coverage", "playwright-report",
    "blob-report", "test-results", ".repowise", "public", "lighthouse", "db",
    ".vercel", ".turbo",
    # Repowise writes .claude/CLAUDE.md and says not to edit it: generated text,
    # so its prose is not ours to police (and it is gitignored).
    ".claude",
}
SKIP_FILES = {"TASKS.yaml", "bun.lock", "package-lock.json", "skills-lock.json"}
TEXT_SUFFIXES = {
    ".md", ".mdx", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json",
    ".yml", ".yaml", ".html", ".css", ".py", ".sh", ".txt",
}


def vendored_skill_dirs(root: Path) -> set[str]:
    """Skills pinned in skills-lock.json carry a computed hash. Their bytes are
    the upstream vendor's, not ours, so a rewrite here would break the lock
    without improving anything we wrote."""
    lock = root / "skills-lock.json"
    if not lock.exists():
        return set()
    try:
        names = json.loads(lock.read_text(encoding="utf-8")).get("skills", {})
    except (json.JSONDecodeError, OSError):
        return set()
    return {f".agents/skills/{name}/" for name in names}

CAP = re.compile(r"^(\*\*)?[\"'`(*]?[A-Z]")
# A dash before one of these joins two coordinated clauses, so a comma is right
# ("unchanged (and a group keeps ...", "link) then Open ...").
CONJ = re.compile(r"^(\*\*)?[\"'`(*]?(and|but|or|so|yet|nor|for|then|which|who|while|whereas)\b", re.I)


def pick_sep(left: str, right: str, *, heading: bool = False, cell: bool = False) -> str:
    """The punctuation that replaces one spaced dash between `left` and `right`."""
    if heading or cell:
        return ": "
    if CONJ.match(right):
        return ", "
    words = left.split()
    # A capital after a full clause is a new sentence. Inside a short lead-in
    # ("the frame") the capital belongs to a title, so it takes a colon.
    if CAP.match(right) and len(words) >= 4:
        return ". "
    if len(words) <= 5 and not left.rstrip().endswith((",", ";", ":", "(", ".", "!", "?")):
        return ": "
    # A short tail is an appositive (a comma); a longer one explains (a colon).
    if len(right.split()) <= 4:
        return ", "
    return ": "


def rewrite_prose(text: str, *, heading: bool = False, cell: bool = False) -> str:
    if DASH not in text:
        return text
    # A prose segment can begin with the dash when the sentence continues on the
    # next line (a comment whose continuation starts with the dash): drop it and
    # keep the word lowercase.
    lead = re.match(r"^(\s*)\u2014\s+(.*)$", text)
    if lead:
        rest = lead.group(2)
        text = lead.group(1) + (rest[:1].lower() + rest[1:] if rest else rest)
    # Paired dashes are an aside: turn the pair into parentheses.
    pair = re.compile(r"\s\u2014\s(.+?)\s\u2014(?=\s|$)")
    while True:
        m = pair.search(text)
        if not m:
            break
        text = f"{text[:m.start()]} ({m.group(1)}){text[m.end():]}"
    # Remaining spaced dashes: comma, colon or full stop, chosen per occurrence.
    spaced = re.compile(r"\s*\u2014\s*")
    pos = 0
    while True:
        m = spaced.search(text, pos)
        if not m:
            break
        sep = pick_sep(text[: m.start()], text[m.end():], heading=heading, cell=cell)
        text = f"{text[:m.start()]}{sep}{text[m.end():]}"
        pos = m.start() + len(sep)
    # Anything still unspaced (a range like 12, 15) is a hyphen.
    return text.replace(DASH, "-")


def rewrite_md_line(line: str) -> str:
    stripped = line.strip()
    heading = stripped.startswith("#")
    # Table row: cells are independent; a bare dash cell means "none".
    if stripped.startswith("|") and stripped.endswith("|"):
        cells = line.split("|")
        for i, cell in enumerate(cells):
            if cell.strip() == DASH:
                cells[i] = cell.replace(DASH, "none")
            else:
                cells[i] = rewrite_prose(cell, cell=True)
        return "|".join(cells)
    # A line that opens with the dash continues the previous sentence, so the
    # dash goes away and the word stays lowercase.
    lead = re.match(r"^(\s*)(?:[-*]\s+)?\u2014\s+(.*)$", line)
    if lead:
        rest = lead.group(2)
        line = lead.group(1) + (rest[:1].lower() + rest[1:] if rest else rest)
    # Inline code spans stay untouched: process the odd (outside) segments only.
    parts = line.split("`")
    for i in range(0, len(parts), 2):
        parts[i] = rewrite_prose(parts[i], heading=heading)
    return "`".join(parts)


def transform_text(path: Path, text: str) -> str:
    """Rewrite every authorable line of one file. Markdown fences are code."""
    if path.suffix not in {".md", ".mdx"}:
        return "".join(rewrite_prose(line.rstrip("\n")) + ("\n" if line.endswith("\n") else "")
                       for line in text.splitlines(keepends=True))
    out: list[str] = []
    in_fence = False
    for line in text.splitlines(keepends=True):
        body = line.rstrip("\n")
        newline = "\n" if line.endswith("\n") else ""
        if body.strip().startswith("```"):
            in_fence = not in_fence
            out.append(line)
            continue
        if in_fence:
            out.append(line)
            continue
        out.append(rewrite_md_line(body) + newline)
    return "".join(out)


def rewrite_file(path: Path) -> int:
    text = path.read_text(encoding="utf-8")
    if DASH not in text:
        return 0
    before = text.count(DASH)
    new = transform_text(path, text)
    if new != text:
        path.write_text(new, encoding="utf-8")
    return before


def preview_file(path: Path, root: Path) -> int:
    """Print the lines a rewrite would change, without touching the file."""
    text = path.read_text(encoding="utf-8")
    shown = 0
    in_fence = False
    for n, line in enumerate(text.splitlines(), 1):
        if DASH not in line:
            continue
        body = line
        if path.suffix in {".md", ".mdx"}:
            if body.strip().startswith("```"):
                in_fence = not in_fence
                continue
            if in_fence:
                continue
            new = rewrite_md_line(body)
        else:
            new = rewrite_prose(body)
        print(f"{path.relative_to(root)}:{n}\n  - {body.strip()}\n  + {new.strip()}")
        shown += 1
    return shown


def iter_files(root: Path):
    vendor = vendored_skill_dirs(root)
    for path in root.rglob("*"):
        if not path.is_file():
            continue
        if any(part in SKIP_DIRS for part in path.parts):
            continue
        rel = str(path.relative_to(root))
        if any(rel.startswith(prefix) for prefix in vendor):
            continue
        if path.name in SKIP_FILES or path.suffix not in TEXT_SUFFIXES:
            continue
        yield path


def main(argv: list[str]) -> int:
    check = "--check" in argv
    dry = "--dry-run" in argv
    only = [a for a in argv if not a.startswith("--")]
    limit = 200
    root = Path(__file__).resolve().parent.parent
    files = 0
    hits = 0
    changed = 0
    shown = 0
    for path in iter_files(root):
        rel = str(path.relative_to(root))
        if only and not any(rel.startswith(prefix) for prefix in only):
            continue
        try:
            text = path.read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            continue
        count = text.count(DASH)
        if not count:
            continue
        files += 1
        hits += count
        if check:
            # Report exactly what a rewrite would touch: fences, inline code and
            # vendored skills are exempt, so the gate matches the tool.
            new = transform_text(path, text)
            for n, (old_line, new_line) in enumerate(
                zip(text.splitlines(), new.splitlines()), 1
            ):
                if old_line != new_line:
                    changed += 1
                    print(f"{rel}:{n}: {old_line.strip()[:120]}")
        elif dry:
            if shown < limit:
                shown += preview_file(path, root)
        else:
            rewrite_file(path)
    if check:
        print(f"no-em-dash: {changed} line(s) to change in {files} file(s)")
        return 1 if changed else 0
    if dry:
        print(f"no-em-dash: would rewrite {hits} occurrence(s) in {files} file(s)")
        return 0
    print(f"no-em-dash: rewrote {hits} occurrence(s) in {files} file(s)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
