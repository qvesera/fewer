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
| Type | is, contains | File category: code, config, image, document, archive, data, media, geo, texture, cache, scene, editorial, audio, binary, text |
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

### The rule editor

Every control in the Rules panel uses the app's own dropdowns, not the browser's native menus:

- **Field**, **operator** and **action type** are picks from a list. Choosing **Type** as the field turns the value into a picker of the file categories (code, config, image, document, archive, data, media, geo, texture, cache, scene, editorial, audio, binary, text) instead of a text box.
- **Tag** and **folder** fields (a `has tag` / `lacks tag` condition, the tag of an add or remove action, the destination of a move) suggest the names that already exist in the graph. The chevron opens a searchable list; typing a new name works too, so a rule can create a tag or a folder that does not exist yet. A `has tag` condition naming a tag the graph does not have says so under the field.
- **Text fields save when you leave them or press Enter**; switches, dropdowns, picking a suggestion and adding or removing a row apply at once.
- **An add-tag action picks a colour for a tag the run would create**: click the colour dot to open the picker (colour area plus a hex field), or **Default colour** to go back to the default. If the graph already has a tag with that name, the dot shows that tag's own colour instead and the rule uses it; rename or recolour the tag from the Tags panel.
- **A rule that cannot run says why**: an empty condition or action value, a Size or Depth value that is not a number, or a regex pattern that is empty, invalid, longer than 200 characters or carries a nested quantifier such as `(a+)+` (which can hang the page) shows a line under the rule name starting with **Skipped:**. Such a rule is left out of a run instead of matching everything or stalling the graph.
- **Deleting a rule set or a rule asks first**: the trash button turns into a confirm check and a cancel cross, so one stray click cannot drop a rule.

## Checking before you run

**Check** (next to **Run**) is a dry run: it evaluates the enabled rule sets and lists, rule by rule, how many cards would match, be tagged or be moved, or why the rule would be skipped. Under the list it says how many cards would change overall (or that nothing would change) and how many folder cards would stay in place. Check changes nothing: no tags, no moves, no history entry. The result clears as soon as you edit a rule or run the rules.

## How a run works

**Run** evaluates every enabled rule set against the graph you have open, in list order:

- Tag actions stack. A later rule sees the tags an earlier rule added in the same run, so `Add tag "Asset"` followed by `if has tag Artist` → `Add tag "Review"` works.
- If one card matches several rules, its tag changes are combined into one final set.
- Cards already in a folder named after the rule's folder stay where they are, and a second run changes nothing.
- Rule sets run top to bottom, and the rules inside a set run top to bottom, so **list order is run order**. The up and down arrows on a rule set and on a rule move it one place; use them to put a tagging rule before a rule that tests the tag it adds.
- The whole run is **one undo step**: `Ctrl+Z` takes the new tags off, removes tags the run created and puts every moved card back. The toast says how many cards were tagged or moved; when nothing matches it says so and nothing is recorded in the history.
- Rule sets and individual rules each have an enable switch. A disabled set or rule is skipped, and a rule only runs on the trigger it lists.

## Sharing rule sets

At the bottom of the panel, a profile is a named bundle of your rule sets plus the tag names they mention:

- **Export** writes one JSON file (`fewer-rules-<name>.json`) with the rule sets and the tag definitions, including a tag colour (the graph's colour for a tag it has, the action's own colour for a tag the run would create).
- **Import** reads such a file, checks it is a rules document, adds its rule sets to yours and runs them on the current graph. Tags the run creates take the colours from the file. A rule set that is already in your list is skipped, so importing the same file twice adds nothing.
- **Replace my rule sets on import** (the checkbox under Import): when ticked, the import replaces your whole list with the file's rule sets instead of merging, which is what you want when applying a shared profile from scratch.
- A file is refused whole, with a message and no change, when it is not valid JSON, is not a rules document, carries a newer document version than this app reads, holds more than 20 rule sets, or is over the 64 KB sync budget. When a merge would overflow the 20-set limit or the 64 KB budget, the sets that fit are imported and the message says how many did not fit; they are never counted as imported.

## Saving, limits and conflicts

- Your rules are saved with your account (Settings sync), so they follow you across devices and graphs; they are never stored inside a saved graph.
- The footer under the panel shows the account budget in use: rule sets out of 20, the rule count, and the JSON size out of 64 KB synced. A rule set holds up to 50 rules, a rule holds up to 8 conditions and 8 actions, and each name and value is capped at 120 characters. An edit that would go over the 64 KB budget is refused with a message and not saved; remove a rule or a set to fit.
- If the rules change somewhere else while you are editing (another tab or device syncs an update), the panel does not overwrite what you are typing: a strip appears saying the rules changed elsewhere, with a **Reload** button that loads the newer copy. When nothing in the panel has focus, the newer copy is shown straight away.
