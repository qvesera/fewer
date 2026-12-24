---
title: Automation Rules
description: If/then rules that tag cards and move them into folders when you ask, saved to your account, shareable as one JSON file.
---

Rules automate the repetitive part of tidying a graph: "if a card matches something, then tag it or move it into a folder". A rule set is a list of rules; a rule is a small sentence with a **when**, an **if** and a **then**. Rules run when you ask: nothing runs behind your back.

> **Automation rules are a Pro feature.** The Rules section appears in the sidebar on a Pro account (and in the desktop app when licensed), and the command palette rows for it are greyed out below Pro.

## Opening the Rules panel

- **Sidebar → Rules**: the section lists your rule sets. Like the other sections it can be reordered, and with the panel workspace it can be docked into a column.
- **Command palette** (`Ctrl+K`): **Manage rules** opens the sidebar and expands the section; **Run rules on this graph** runs them straight from the palette.

## What a rule says

**When** is the trigger. Today the only trigger is **when you ask**: the Run button (or the palette row).

**If** is a list of conditions. Every condition has to hold for a card to match; a card that fails one does not match the rule.

| Field | Operators | Notes |
| --- | --- | --- |
| Name | contains, is, matches, matches regex | The card's label |
| Path | contains, is, matches, matches regex | Full path inside the graph |
| Extension | contains, is, matches, matches regex | Written with a dot either way: `png`, `.png` and `*.png` all mean PNG |
| Type | is, contains | File category: code, config, image, document, archive, data, media, binary, text |
| Size | is over, is under, is | Bytes, as the card reports them |
| Depth | is over, is under, is | Levels below the top of the graph |
| Tag | has tag, lacks tag | Matched by **name** (a tag's label), not by its internal id |

Text conditions ignore case. `matches` is a glob: anchored, `*` for any run of characters and `?` for one character, so `*.png` matches `shot.png` but not `shot.png.bak`. `matches regex` is a JavaScript regular expression with the `i` flag; an invalid pattern matches nothing instead of failing. Tag conditions always compare names: rule sets are saved to your account, not to a graph, and a graph's tags can be renamed or recreated.

A rule with no conditions, or with a condition whose value is still empty, is **skipped** rather than matching everything, so a half-written rule is safe to leave in the list.

**Then** is a list of actions, applied in order:

| Action | Effect |
| --- | --- |
| Add tag | Tags each matched card with the label; the tag is created if the graph does not have it yet |
| Remove tag | Removes the tag with that label from each matched card |
| Move into folder | Moves each matched **file** card into a folder with that name (see below) |

Folders are never moved by a rule, only file cards: a rule cannot move a folder into its own contents. A folder that already exists under the folder the cards share is reused; the placement rules are the same as **Organize into folders**.

## How a run works

**Run** evaluates every enabled rule set against the graph you have open, in list order:

- Tag actions stack. A later rule sees the tags an earlier rule added in the same run, so `Add tag "Asset"` followed by `if has tag Artist` → `Add tag "Review"` works.
- If one card matches several rules, its tag changes are combined into one final set.
- Cards already in a folder named after the rule's folder stay where they are, and a second run changes nothing.
- The whole run is **one undo step**: `Ctrl+Z` takes the new tags off, removes tags the run created and puts every moved card back. The toast says how many cards were tagged or moved; when nothing matches it says so and nothing is recorded in the history.
- Rule sets and individual rules each have an enable switch. A disabled set or rule is skipped, and a rule only runs on the trigger it lists.

## Sharing rule sets

At the bottom of the panel, a profile is a named bundle of your rule sets plus the tag names they mention:

- **Export** writes one JSON file (`fewer-rules-<name>.json`) with the rule sets and the tag definitions, including a tag colour where the open graph has one.
- **Import** reads such a file, checks it is a rules document, adds its rule sets to yours (a rule set that is already there is skipped, so importing the same file twice adds nothing) and runs them on the current graph. Tags the run creates take the colours from the file.
- Files that are not rules documents, or come from a newer version, are refused with a message and change nothing.

Rule sets live in your account settings (Settings sync), so they follow you across devices and graphs; they are never stored inside a saved graph.
