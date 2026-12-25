/**
 * Automation rules (T-272), end to end: a rule built in the Rules panel tags
 * and moves a card on Run, one Ctrl+Z restores the graph, Check lists what a
 * run would do without touching the graph and reordering rules changes the
 * plan, importing a shared file can replace the account's sets (without
 * faking a duplicate import), the command palette runs the rules and opens
 * the panel, and below Pro the feature is not offered.
 */
import { test, expect, type Page } from "@playwright/test";
import { openMorePanels } from "./morePanels";

// Build + server startup happens inside each case on a shared machine.
test.describe.configure({ timeout: 90_000 });

interface RuleStore {
  state: () => {
    nodes: { id: string; data: { type: string; label: string; tagIds?: string[] } }[];
    edges: { source: string; target: string }[];
    tags: { label: string; color: string }[];
    ruleSets: { id?: string; name: string }[];
    past: unknown[];
    sidebarOpen: boolean;
    tier: string;
    setGraph: (nodes: unknown[], edges: unknown[], fit?: boolean) => void;
    setRuleSets: (next: unknown) => void;
  };
}

/** Open /app at a tier with a flat two-card canvas (one code file, one PNG). */
async function openSeededCanvas(page: Page, tier: "pro" | "free") {
  await page.addInitScript(() => {
    localStorage.setItem("fewer-tutorial-dismissed", "true");
    localStorage.setItem("fewer-tutorial-beginner-done", JSON.stringify([]));
  });
  // The test navigates here twice; drop the previous graph so the toolbar's
  // Load Sample button (disabled while a graph is open) is clickable again.
  await page.evaluate(() => { try { sessionStorage.clear(); } catch { /* first navigation is cross-origin */ } }).catch(() => {});
  await page.goto(`/app?tier=${tier}`);
  await page.getByRole("button", { name: "Load Sample" }).first().click();
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 15_000 });
  await page.waitForFunction(() => !!(window as unknown as { __fewer?: unknown }).__fewer);
  await page.evaluate(() => {
    const h = (window as unknown as { __fewer: RuleStore }).__fewer;
    const file = (id: string, ext: string, category: string) => ({
      id,
      type: "file",
      position: { x: 0, y: 0 },
      data: {
        label: id,
        path: `${id}.${ext}`,
        type: "file",
        extension: ext,
        category,
        size: 10,
        depth: 0,
        isRoot: true,
      },
      style: { width: 200, height: 58 },
    });
    h.state().setGraph([file("main", "ts", "code"), file("shot", "png", "image")], [], false);
  });
  // The canvas renders only the cards inside its viewport: fit to the seeded graph.
  await page.getByRole("button", { name: /Fit view/ }).click();
  await expect(page.locator(".react-flow__node")).toHaveCount(2);
  // Rules lives in the More panels group (T-407): reveal it for the spec.
  await openMorePanels(page);
}

const summary = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as { __fewer: RuleStore }).__fewer.state();
    return {
      tags: s.tags.map((t) => t.label),
      folders: s.nodes.filter((n) => n.data.type === "folder").map((n) => n.data.label),
      tagged: s.nodes.filter((n) => (n.data.tagIds ?? []).length > 0).map((n) => n.data.label),
      history: s.past.length,
    };
  });

const SHOT_RULE = [
  {
    name: "Studio",
    enabled: true,
    rules: [
      {
        name: "Tag PNGs",
        enabled: true,
        when: ["manual"],
        if: [{ field: "extension", op: "glob", value: "*.png" }],
        then: [{ type: "add-tag", label: "Images" }],
      },
    ],
  },
];

test("a rule built in the Rules panel tags and moves a card, and one Ctrl+Z undoes it", async ({ page }) => {
  await openSeededCanvas(page, "pro");

  const section = page.locator('[data-section-id="rules"]:visible');
  await expect(section).toBeVisible();
  // Expand the section, then build one rule: PNGs get the Images tag and go
  // into a Shots folder.
  await section.getByText("Rules", { exact: true }).first().click();
  await section.getByRole("button", { name: /Add rule set/i }).click();
  await section.getByRole("button", { name: /^Rule$/ }).click();

  const value = section.getByLabel("Condition value");
  await value.fill("*.png");
  await value.press("Tab");
  const label = section.getByLabel("Action label").first();
  await label.fill("Images");
  await label.press("Tab");

  await section.getByRole("button", { name: /^Action$/ }).click();
  // Radix Select (the app's dropdown), not a native select.
  await section.getByLabel("Action type").nth(1).click();
  await page.getByRole("option", { name: "Move into folder" }).click();
  const folderLabel = section.getByLabel("Action label").nth(1);
  await folderLabel.fill("Shots");
  await folderLabel.press("Tab");

  const before = await summary(page);
  await section.getByRole("button", { name: /^Run$/ }).click();
  await expect(page.getByText("Rules applied", { exact: true })).toBeVisible();

  await expect
    .poll(async () => await summary(page))
    .toEqual({
      tags: ["Images"],
      folders: ["Shots"],
      tagged: ["shot"],
      history: before.history + 1,
    });

  // One undo takes the tag, the folder and the move all back.
  await page.keyboard.press("Control+z");
  await expect
    .poll(async () => await summary(page))
    .toEqual({ tags: [], folders: [], tagged: [], history: before.history });
});

test("the palette runs the rules and opens the panel; below Pro the feature is not offered", async ({
  page,
}) => {
  await openSeededCanvas(page, "pro");
  await page.evaluate((ruleSets) => {
    (window as unknown as { __fewer: RuleStore }).__fewer.state().setRuleSets(ruleSets);
  }, SHOT_RULE);

  // Palette: run the rules on the open graph. The palette owns one dialog:
  // its combobox is the only one there (the Rules panel has selects).
  const palette = () => page.getByRole("dialog", { name: "Command palette" });
  await page.keyboard.press("Control+k");
  await expect(palette()).toBeVisible({ timeout: 10_000 });
  await palette().getByRole("combobox").fill("run rules on this graph");
  await palette().getByRole("option", { name: /Run rules on this graph/ }).click();
  await expect(page.getByText("Rules applied", { exact: true })).toBeVisible();
  expect((await summary(page)).tags).toEqual(["Images"]);

  // Palette: manage rules opens the sidebar and expands the section.
  await page.keyboard.press("Control+k");
  await expect(palette()).toBeVisible();
  await palette().getByRole("combobox").fill("manage rules");
  await palette().getByRole("option", { name: /Manage rules/ }).click();
  await expect(page.locator('[data-section-id="rules"]:visible')).toBeVisible();
  await expect(
    page.locator('[data-section-id="rules"]:visible').getByRole("button", { name: /Export/ }),
  ).toBeVisible();

  // Below Pro: no Rules section, and the palette row says why.
  await openSeededCanvas(page, "free");
  expect(await page.evaluate(() => (window as unknown as { __fewer: RuleStore }).__fewer.state().tier)).toBe(
    "free",
  );
  await expect(page.locator('[data-section-id="rules"]')).toHaveCount(0);
  await page.keyboard.press("Control+k");
  await expect(palette()).toBeVisible();
  await palette().getByRole("combobox").fill("run rules on this graph");
  const row = palette().getByRole("option", { name: /Run rules on this graph/ });
  await expect(row).toBeVisible();
  await expect(row).toHaveAttribute("aria-disabled", "true");
});

/** Rule order matters: a later rule sees tags an earlier one added. */
const ORDERED_RULES = [
  {
    id: "set-order",
    name: "Studio",
    enabled: true,
    rules: [
      {
        id: "r-review",
        name: "Review tagged",
        enabled: true,
        when: ["manual"],
        if: [{ id: "c-review", field: "tag", op: "has", value: "Images" }],
        then: [{ id: "a-review", type: "add-tag", label: "Review" }],
      },
      {
        id: "r-png",
        name: "Tag PNGs",
        enabled: true,
        when: ["manual"],
        if: [{ id: "c-png", field: "extension", op: "glob", value: "*.png" }],
        then: [{ id: "a-png", type: "add-tag", label: "Images" }],
      },
    ],
  },
];

test("Check lists what a run would do without changing the graph, and reordering rules changes the plan", async ({
  page,
}) => {
  await openSeededCanvas(page, "pro");
  await page.evaluate((ruleSets) => {
    (window as unknown as { __fewer: RuleStore }).__fewer.state().setRuleSets(ruleSets);
  }, ORDERED_RULES);

  const section = page.locator('[data-section-id="rules"]:visible');
  await section.getByText("Rules", { exact: true }).first().click();
  const checkResult = page.getByRole("status", { name: "Rule check result" });

  // Check first: the tag rule comes second, so "Review tagged" sees no Images tag yet.
  await section.getByRole("button", { name: /^Check$/ }).click();
  await expect(checkResult).toContainText("Review tagged: 0 match, 0 tagged, 0 moved");
  await expect(checkResult).toContainText("Tag PNGs: 1 match, 1 tagged, 0 moved");
  await expect(checkResult).toContainText("1 card would change.");
  // Dry run: nothing was tagged, no history entry.
  expect(await summary(page)).toMatchObject({ tags: [], tagged: [], history: 0 });

  // Move "Tag PNGs" above "Review tagged": now the review rule sees the new tag.
  await section.getByRole("button", { name: "Move rule up" }).nth(1).click();
  await expect(checkResult).toHaveCount(0); // an edit clears the stale check
  await section.getByRole("button", { name: /^Check$/ }).click();
  await expect(checkResult).toContainText("Review tagged: 1 match, 1 tagged, 0 moved");
  await expect(checkResult).toContainText("Tag PNGs: 1 match, 1 tagged, 0 moved");
  await expect(checkResult).toContainText("1 card would change.");

  await section.getByRole("button", { name: /^Run$/ }).click();
  await expect
    .poll(async () => (await summary(page)).tags)
    .toEqual(["Images", "Review"]);
  expect((await summary(page)).tagged).toEqual(["shot"]);
});

const SHARED_RULES_DOC = {
  kind: "fewer-rules",
  version: 1,
  name: "Shared Studio",
  tags: [{ label: "Photos", color: "#ff8800" }],
  ruleSets: [
    {
      id: "set-shared",
      name: "Shared set",
      enabled: true,
      rules: [
        {
          id: "r-shared",
          name: "Tag PNGs",
          enabled: true,
          when: ["manual"],
          if: [{ id: "c-shared", field: "extension", op: "glob", value: "*.png" }],
          then: [{ id: "a-shared", type: "add-tag", label: "Photos" }],
        },
      ],
    },
  ],
};

const ruleSetNames = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __fewer: RuleStore }).__fewer.state().ruleSets.map((s) => s.name),
  );

test("importing a rules file can replace your sets instead of merging, and never fakes an import", async ({
  page,
}) => {
  await openSeededCanvas(page, "pro");
  await page.evaluate((ruleSets) => {
    (window as unknown as { __fewer: RuleStore }).__fewer.state().setRuleSets(ruleSets);
  }, SHOT_RULE);

  const section = page.locator('[data-section-id="rules"]:visible');
  await section.getByText("Rules", { exact: true }).first().click();
  const fileInput = section.getByLabel("Import rules file");

  // Replace on: the account's own "Studio" set is dropped for the file's set.
  await section.getByLabel("Replace my rule sets on import").check();
  await fileInput.setInputFiles({
    name: "shared-studio.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(SHARED_RULES_DOC)),
  });
  await expect(section.getByRole("status")).toContainText(
    'Replaced your rule sets with 1 rule set from "Shared Studio".',
  );
  expect(await ruleSetNames(page)).toEqual(["Shared set"]);
  // Import runs the file's rules on the open graph; the tag takes the file's colour.
  await expect.poll(async () => (await summary(page)).tags).toEqual(["Photos"]);
  const photosColor = await page.evaluate(() => {
    const tag = (window as unknown as { __fewer: RuleStore }).__fewer
      .state()
      .tags.find((t) => t.label === "Photos");
    return tag?.color?.toLowerCase();
  });
  expect(photosColor).toBe("#ff8800");

  // Replace off: importing the same file again adds nothing instead of replacing.
  await section.getByLabel("Replace my rule sets on import").uncheck();
  await fileInput.setInputFiles({
    name: "shared-studio.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(SHARED_RULES_DOC)),
  });
  await expect(section.getByRole("status")).toContainText(
    '"Shared Studio" was already imported.',
  );
  expect(await ruleSetNames(page)).toEqual(["Shared set"]);
});
