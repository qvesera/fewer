import { test, expect } from "bun:test";
import { buildGraphSVG, truncateToWidth, estimateTextWidth } from "./graphRenderer";
import type { FewerNode, FewerEdge } from "./types";
import type { RenderPalette, GraphRenderOptions } from "./graphRenderer";
import type { Tag } from "./tags";

const palette: RenderPalette = {
  background: "#0b0b13",
  text: "#f8f9fa",
  subtle: "#adb5bd",
  edge: "rgba(173, 181, 189, 0.5)",
  selectRing: "#22d3ee",
  folderBg: "rgba(253, 126, 20, 0.12)",
  folderBorder: "rgba(253, 126, 20, 0.45)",
  folderText: "#ffd8a8",
  folderSubtle: "#adb5bd",
  folderIcon: "#ffa94d",
  fileBg: "rgba(190, 75, 219, 0.18)",
  fileBorder: "rgba(190, 75, 219, 0.45)",
  fileText: "#f8f9fa",
  fileSubtle: "#adb5bd",
  fileIcon: "#e599f7",
};

function makeNode(
  id: string,
  label: string,
  opts: { type?: "folder" | "file"; x?: number; y?: number; w?: number; h?: number; dir?: "TB" | "LR" | "BT" | "RL"; category?: string } = {},
): FewerNode {
  const type = opts.type ?? "folder";
  return {
    id,
    type,
    position: { x: opts.x ?? 0, y: opts.y ?? 0 },
    data: {
      label,
      path: `/${label}`,
      type,
      category: (opts.category as never) ?? "text",
      layoutDirection: opts.dir ?? "TB",
      isHorizontal: opts.dir === "LR" || opts.dir === "RL",
    },
    style: { width: opts.w ?? (type === "folder" ? 240 : 220), height: opts.h ?? (type === "folder" ? 200 : 58) },
  } as unknown as FewerNode;
}

function makeEdge(id: string, source: string, target: string, type: "smoothstep" | "default" | "straight" = "smoothstep"): FewerEdge {
  return { id, source, target, type } as FewerEdge;
}

function opts(extra: Partial<GraphRenderOptions> = {}): GraphRenderOptions {
  return { palette, fontFamily: "sans-serif", ...extra };
}

test("renders theme colors + background rect", () => {
  const nodes = [
    makeNode("r", "root"),
    makeNode("c", "child", { type: "file", x: 300, w: 220 }),
    makeNode("e", "empty", { x: 300, y: 300 }),
  ];
  const edges = [makeEdge("e0", "r", "c")];
  const scene = buildGraphSVG(nodes, edges, opts());
  expect(scene.svg).toContain("#ffa94d"); // folderIcon in header
  expect(scene.svg).toContain("rgba(173, 181, 189, 0.5)"); // edge stroke fallback
  expect(scene.svg).toContain(`fill="${palette.background}"`);
  expect(scene.svg).toContain("Empty folder");
});

test("selection draws the accent ring around the selected card only", () => {
  const nodes = [makeNode("r", "root"), makeNode("c", "child", { type: "file", x: 300, w: 220 })];
  const edges = [makeEdge("e0", "r", "c")];
  const scene = buildGraphSVG(nodes, edges, opts({ selectedIds: new Set(["c"]) }));
  // The selected card gets an outline ring outside its border, the canvas's
  // `.gm-selected-ring`: at 2px, in the themed selection color.
  expect(scene.svg).toContain(`fill="none" stroke="${palette.selectRing}" stroke-width="2"`);
  // Exactly one ring: the unselected card has none.
  const rings = scene.svg.match(new RegExp(`stroke="${palette.selectRing}"`, "g")) ?? [];
  expect(rings.length).toBe(1);
  // Both cards keep their own themed border: the ring never replaces it.
  expect(scene.svg).toContain('stroke="rgba(190, 75, 219, 0.45)"');
});

test("no selection ring is drawn when nothing is selected", () => {
  const nodes = [makeNode("r", "root"), makeNode("c", "child", { x: 300 })];
  const scene = buildGraphSVG(nodes, [makeEdge("e0", "r", "c")], opts({ selectedIds: new Set() }));
  expect(scene.svg).not.toContain(palette.selectRing);
});

test("selecting a card highlights every ancestor-path edge, and only those", () => {
  // root -> mid -> leaf ; selecting `leaf` lights up both edges on its path.
  const nodes = [
    makeNode("root", "root"),
    makeNode("mid", "mid", { x: 300 }),
    makeNode("leaf", "leaf", { type: "file", x: 600, w: 220 }),
    makeNode("other", "other", { type: "file", x: 900, y: 300, w: 220 }),
  ];
  const edges = [
    makeEdge("e0", "root", "mid"),
    makeEdge("e1", "mid", "leaf"),
    makeEdge("e2", "root", "other"),
  ];
  const scene = buildGraphSVG(nodes, edges, opts({ selectedIds: new Set(["leaf"]) }));
  // Path edges stroke with the TARGET node's themed icon color, floor 3px wide, 
  // the same rule the canvas's buildSelectedEdgeHighlight applies.
  expect(scene.svg).toContain(`stroke="${palette.folderIcon}" stroke-width="3"`); // root->mid (target folder)
  expect(scene.svg).toContain(`stroke="${palette.fileIcon}" stroke-width="3"`); // mid->leaf (target file)
  // The unrelated edge keeps the theme edge color.
  expect(scene.svg).toContain(`stroke="${palette.edge}"`);
  const highlighted = scene.svg.match(/stroke-width="3"/g) ?? [];
  expect(highlighted.length).toBe(2);
});

test("an empty selection leaves every edge in the theme color", () => {
  const nodes = [makeNode("r", "root"), makeNode("c", "child", { x: 300 })];
  const scene = buildGraphSVG(nodes, [makeEdge("e0", "r", "c")], opts({ selectedIds: new Set() }));
  expect(scene.svg).toContain(`stroke="${palette.edge}"`);
  expect(scene.svg).not.toContain('stroke-width="3"');
});

test("edge path geometry differs per edge style", () => {
  const nodes = [makeNode("r", "root"), makeNode("c", "child", { x: 300 })];
  const straight = buildGraphSVG(nodes, [makeEdge("e0", "r", "c", "straight")], opts());
  const smooth = buildGraphSVG(nodes, [makeEdge("e1", "r", "c", "smoothstep")], opts());
  expect(straight.svg).toContain('stroke="rgba(173, 181, 189, 0.5)"');
  const extract = (s: string) => (s.match(/<path d="([^"]+)"/) ?? ["", ""])[1];
  expect(extract(straight.svg)).not.toBe(extract(smooth.svg));
  // Straight path has no curve or rounded-corner segments.
  expect(extract(straight.svg)).toMatch(/^M /);
  expect(extract(straight.svg)).not.toContain("Q");
  expect(extract(smooth.svg)).toContain("Q"); // smoothstep rounds corners when cornerRadius set
});

test("LR layout places source anchor on the right edge", () => {
  const nodes = [
    makeNode("r", "root", { dir: "LR" }),
    makeNode("c", "child", { dir: "LR", x: 300 }),
  ];
  const scene = buildGraphSVG(nodes, [makeEdge("e0", "r", "c", "straight")], opts());
  // source anchor on the right edge of root at y-centre => M 240,100
  expect(scene.svg).toContain('d="M 240,100');
});

test("edge anchors follow the view direction, not a card's stale layout stamp", () => {
  // Cards were laid out TB (their stamps still say so) but the exported view
  // overrides the direction to LR: the canvas puts handles on the view's sides,
  // so the source must anchor on its right edge, not its bottom.
  const nodes = [
    makeNode("r", "root", { dir: "TB" }),
    makeNode("c", "child", { dir: "TB", x: 300 }),
  ];
  const edges = [makeEdge("e0", "r", "c", "straight")];
  const path = (svg: string) => (svg.match(/<path d="([^"]+)"/) ?? ["", ""])[1];

  // Fallback (no view direction given): the stamp wins, as before.
  expect(path(buildGraphSVG(nodes, edges, opts()).svg)).toContain("M 120,200");
  // View direction wins over the stamp.
  expect(path(buildGraphSVG(nodes, edges, opts({ direction: "LR" })).svg)).toContain("M 240,100");
});

test("file card text is aligned to the icon box and vertically centered", () => {
  const file = makeNode("f", "index.ts", { type: "file", category: "code" });
  file.measured = { width: 240, height: 36 };
  const scene = buildGraphSVG([file], [], opts());
  // Icon sits flush (centered in 36px box) at x=9; text column starts after gap.
  expect(scene.svg).toContain('<g transform="translate(9, 8)">');
  const labelY = scene.svg.match(/<text x="49" y="(\d+)"/)?.[1];
  // The meta line is no longer uppercased (the UI's type floor dropped
  // uppercase below 12px), so it is pinned by its size instead of its style.
  const metaY = scene.svg.match(/<text x="49" y="(\d+)"[^>]*font-size="11"/)?.[1];
  const lY = Number(labelY);
  const mY = Number(metaY);
  expect(Number.isInteger(lY) && Number.isInteger(mY)).toBe(true);
  expect(lY).toBeLessThan(mY);
  // Both lines sit inside a 36px card.
  expect(lY).toBeGreaterThan(0);
  expect(mY).toBeLessThan(36);
});

test("hidden nodes are excluded from the scene, kept as folder rows", () => {
  const nodes = [
    makeNode("r", "root"),
    makeNode("a", "ama", { x: 300 }),
    makeNode("b", "bbb", { x: 300, y: 300 }),
  ];
  const edges = [makeEdge("e0", "r", "a"), makeEdge("e1", "a", "b")];
  const scene = buildGraphSVG(nodes, edges, opts({ hiddenIds: new Set(["b"]) }));
  // b is hidden: not drawn as its own card (path text absent), only as a child
  // row inside folder "a" (mirroring how the canvas shows hidden children).
  expect(scene.svg).not.toContain(">/bbb<");
  expect(scene.svg).toContain(">ama<");
  // ...and that row is faded, exactly like CustomNode desaturates hidden entries.
  expect(scene.svg).toContain('opacity="0.4"');
});

test("collapsed folder renders the one-line pill, not a card", () => {
  const nodes = [makeNode("r", "root"), makeNode("c", "kid", { type: "file", x: 300, w: 220 })];
  const edges = [makeEdge("e0", "r", "c")];

  const expanded = buildGraphSVG(nodes, edges, opts());
  expect(expanded.svg).toContain('y="76"'); // first child-list row (HEADER 52 + 6 + 18)
  expect(expanded.svg).toContain('rx="16"'); // full folder card radius
  expect(expanded.height).toBe(200 + 80); // folder height + scene padding

  const collapsed = buildGraphSVG(nodes, edges, opts({ collapsedIds: new Set(["r"]) }));
  // Pill: label + item count remain, the child list (and its rows) is gone.
  expect(collapsed.svg).toContain(">root<");
  expect(collapsed.svg).toContain(">1 item<");
  expect(collapsed.svg).not.toContain('y="76"');
  expect(collapsed.svg).toContain('rx="12"'); // pill corner radius, not the card's
  // The pill's own height drives the scene box, so it shrinks: the 58px file card
  // now sets the bottom edge instead of the folder's 200px card.
  expect(collapsed.height).toBe(58 + 80);
  expect(collapsed.height).toBeLessThan(expanded.height);
});

test("tag ring and dots use the registry colors; selection hides the ring", () => {
  const tags: Tag[] = [
    { id: "t1", label: "One", color: "#f87171" },
    { id: "t2", label: "Two", color: "#38bdf8" },
  ];
  const file = makeNode("f", "index.ts", { type: "file", category: "code" });
  file.measured = { width: 240, height: 36 };
  file.data.tagIds = ["t1", "t2"];

  const scene = buildGraphSVG([file], [], opts({ tags }));
  // Two ring bands (dashed strokes) …
  expect(scene.svg.match(/stroke-dasharray/g)?.length).toBe(2);
  expect(scene.svg).toContain('stroke="#f87171"');
  expect(scene.svg).toContain('stroke="#38bdf8"');
  // … plus one dot per tag (ring stroke + dot fill each carry the color).
  expect(scene.svg.match(/#f87171/g)?.length).toBe(2);

  // No registry → no ring and no dots (nothing to resolve colors from).
  expect(buildGraphSVG([file], [], opts()).svg).not.toContain("#f87171");

  // Selected cards hide the ring on the canvas (the selection ring wins), so the
  // export must not paint one either.
  const selected = buildGraphSVG([file], [], opts({ tags, selectedIds: new Set(["f"]) }));
  expect(selected.svg).not.toContain("stroke-dasharray");
  expect(selected.svg).toContain('fill="#f87171"'); // the dot remains

  // A single tag is a solid band, not a split one.
  file.data.tagIds = ["t1"];
  const single = buildGraphSVG([file], [], opts({ tags }));
  expect(single.svg).not.toContain("stroke-dasharray");
  expect(single.svg.match(/#f87171/g)?.length).toBe(2); // ring + dot
});

test("ring bands start at the bottom-left fillet's midpoint: the canvas seam", () => {
  // The canvas splits the card's SHARP rect; the exporter walks the rounded
  // outline of the band's OUTER rect (+3px either side from TAG_RING_WIDTH),
  // stroked at the band centreline r = FILE_RADIUS(12) + 1.5 = 13.5.
  const tags: Tag[] = [
    { id: "t1", label: "One", color: "#f87171" },
    { id: "t2", label: "Two", color: "#38bdf8" },
  ];
  const file = makeNode("f", "index.ts", { type: "file", category: "code", w: 240 });
  file.measured = { width: 240, height: 36 };
  file.data.tagIds = ["t1", "t2"];

  const svg = buildGraphSVG([file], [], opts({ tags })).svg;
  const bands = [...svg.matchAll(/stroke-dasharray="([^"]+)" stroke-dashoffset="([^"]+)"/g)].map(
    (m) => [m[1], m[2]],
  );
  expect(bands.length).toBe(2);

  // Outer rect 243×39, r=13.5 → straight edges a=216 (top/bottom), b=12
  // (left/right); perimeter = 2a + 2b + 2πr = 540.82, so each band is 270.41.
  // Arc length from the path start (top edge, top-left) to the seam: the top
  // edge `a`, the top-right fillet πr/2, the right edge `b`, the bottom-right
  // fillet πr/2, the bottom edge `a`, then HALF the bottom-left fillet πr/4, 
  // the sharp corner is that fillet's midpoint:
  //   seam = 2a + b + πr + πr/4 = 432 + 12 + 42.41 + 10.60 = 497.01
  // Running to the fillet's END instead (πr/2 → 507.62) rotates every band by
  // the other πr/4, which is the bug this pins.
  expect(bands[0]![0]).toBe("270.41 540.82");
  expect(bands[0]![1]).toBe("-497.01");
  expect(bands[1]![1]).toBe("-767.43"); // seam + one band
});

test("label truncation is width-aware so long names never spill past the card", () => {
  // Short runs are returned untouched.
  expect(truncateToWidth("index.ts", 181, 14, 600)).toBe("index.ts");
  // A long uppercase run (14px semibold) truncates to a width that fits the
  // card's 181px text budget (240px card minus icon column + padding).
  const long = "AGILEXEL PRIVATE LIMITED DIRECTORY";
  const cut = truncateToWidth(long, 181, 14, 600);
  expect(cut).toMatch(/…$/);
  expect(estimateTextWidth(cut, 14, 600)).toBeLessThanOrEqual(181);
  // The old fixed-pixel assumption would keep far too many chars.
  expect(cut.length).toBeLessThan(23);

  // End-to-end: a drawn file card must render a label whose estimated width
  // stays within its text column (text x=49, right padding ~10 for w=240).
  const file = makeNode("f", "AGILEXEL PRIVATE LIMITED DIRECTORY.ts", {
    type: "file",
    category: "document",
  });
  file.measured = { width: 240, height: 36 };
  const scene = buildGraphSVG([file], [], opts());
  const label = (scene.svg.match(/<text x="49" y="\d+"[^>]*>(.*?)<\/text>/) ?? ["", ""])[1];
  const clean = label.replace(/&#x26;|&amp;|&lt;|&gt;|&quot;/g, (m) =>
    m === "&amp;" ? "&" : m === "&lt;" ? "<" : m === "&gt;" ? ">" : m === "&quot;" ? '"' : "&",
  );
  if (clean.includes("…")) {
    expect(estimateTextWidth(clean, 14, 600)).toBeLessThanOrEqual(240 - 59);
  }
  // And the folder header label (w - 48 budget) also stays inside bounds.
  const froot = makeNode("r", "SOME REALLY LONG UPPERCASE FOLDER HEADER TITLE");
  const fscene = buildGraphSVG([froot], [], opts());
  const header = (fscene.svg.match(/<text x="36" y="20"[^>]*>(.*?)<\/text>/) ?? ["", ""])[1];
  const fclean = header.replace(/&amp;|&lt;|&gt;|&quot;/g, (m) =>
    m === "&amp;" ? "&" : m === "&lt;" ? "<" : m === "&gt;" ? ">" : '"',
  );
  if (fclean.includes("…")) {
    expect(estimateTextWidth(fclean, 14, 600)).toBeLessThanOrEqual(240 - 48);
  }
});
test("symlink export parity: link card draws badge + link icon, edge contrasts and carries an arrowhead", () => {
  const root = makeNode("r", "root");
  const latest = makeNode("latest", "latest", { x: 300 });
  latest.data.symlink = { target: "v012", resolvedPath: "/show/v012", insideTree: true, followed: false };
  const regular = makeNode("reg", "reg", { x: 600 });
  const scene = buildGraphSVG([root, latest, regular], [makeEdge("e-1", "r", "latest"), makeEdge("e-2", "r", "regular")], opts());

  // Folder header: badge text leads the path line (canvas twin).
  expect(scene.svg).toContain("\u21b7 v012");
  // Link edge contrasts the solid view (dashed) and carries the filled arrowhead
  // triangle at the target anchor; the regular sibling edge stays solid.
  expect(scene.svg).toContain('stroke-dasharray="8 4"');
  expect(scene.svg).toMatch(/<path d="M -?[\d.]+ -?[\d.]+ L -?[\d.]+ -?[\d.]+ L -?[\d.]+ -?[\d.]+ Z" fill="[^"]+" stroke="none"\/>/);
  // The symlink glyph is drawn (folder-symlink path data from lucide).
  expect(scene.svg).toContain("m8 16 3-3-3-3");
});

test("symlink export parity: broken link renders the amber warning ring + badge", () => {
  const root = makeNode("r", "root");
  const dangling = makeNode("dangling", "dangling", { x: 300 });
  dangling.data.symlink = { target: "nowhere", broken: true, insideTree: true };
  const scene = buildGraphSVG([root, dangling], [makeEdge("e-1", "r", "dangling")], opts());
  expect(scene.svg).toContain("\u26a0 broken \u2192 nowhere");
  expect(scene.svg).toContain('stroke="#fbbf24"');
});

test("colour-vision preferences ride into the export (T-215)", () => {
  const registry: Tag[] = [{ id: "t1", label: "One", color: "#f87171" }];
  const file = makeNode("f", "index.ts", { type: "file", category: "code" });
  file.measured = { width: 240, height: 36 };
  file.data.tagIds = ["t1"];

  // Safe palette: #f87171 sits at TAG_PALETTE[0], whose safe counterpart is
  // sky blue: the canvas reads the same preference, so both repaint together.
  const safe = buildGraphSVG([file], [], opts({ tags: registry, a11yColorBlindSafe: true }));
  expect(safe.svg).toContain("#56b4e9");
  expect(safe.svg).not.toContain("#f87171");

  // Initials: a 7px-radius chip carrying an 11px letter instead of a bare dot.
  const initials = buildGraphSVG([file], [], opts({ tags: registry, a11yInitials: true }));
  expect(initials.svg).toContain('r="7"');
  expect(initials.svg).toContain('font-size="11"');
  expect(initials.svg).toContain(">O</text>");

  // Default stays the plain dot.
  const plain = buildGraphSVG([file], [], opts({ tags: registry }));
  expect(plain.svg).toContain('r="5"');
  expect(plain.svg).not.toContain(">O</text>");
});

/* -------------------------------------------------------------------------- */
/*  Well-formedness: the scene must decode in an <img>                       */
/* -------------------------------------------------------------------------- */

/**
 * T-219: `exportPNG` hands this exact string to `<img>` as a blob URL. An
 * undeclared namespace prefix makes the XML parser refuse the whole document, 
 * the image errors, and until T-219 that failure was swallowed, so the user got
 * a success toast and no file. Every prefix the scene uses in an attribute name
 * must therefore be declared somewhere in it.
 *
 * Substring assertions (the rest of this suite) cannot see this class of bug,
 * and happy-dom never decodes images: this check is what covers the seam.
 */
test("the scene declares every namespace prefix it uses (T-219)", () => {
  const nodes = [makeNode("r", "root"), makeNode("c", "child", { type: "file", x: 300 })];
  const edges = [makeEdge("e0", "r", "c")];
  // Branding on: the watermark mark is the only part that uses a prefix
  // (`xlink:href` on its gradient, copied from public/logo.svg).
  const scene = buildGraphSVG(nodes, edges, opts({ includeBranding: true }));
  expect(scene.svg).toContain("xlink:href"); // the watermark really is in the scene
  const declared = new Set(
    [...scene.svg.matchAll(/xmlns:([\w-]+)=/g)].map((m) => m[1]),
  );
  // Attribute (and element) names only: the `=` keeps values like
  // `style="stop-color:#f9771d"` out of the count, and `xmlns:*` itself is a
  // declaration, not a use of the prefix it binds.
  const used = new Set(
    [...scene.svg.matchAll(/(?:<|[\s])([\w-]+:[\w-]+)=/g)]
      .map((m) => m[1].split(":")[0])
      .filter((p) => p !== "xmlns"),
  );
  expect([...used].filter((p) => !declared.has(p))).toEqual([]);
  expect(used.size).toBeGreaterThan(0);
});

/* -------------------------------------------------------------------------- */
/*  T-221: the scene carries the app's font with it                          */
/* -------------------------------------------------------------------------- */

test("an inlined @font-face block rides inside the scene, not after it", () => {
  const nodes = [makeNode("r", "root")];
  const fontCss =
    '<style type="text/css"><![CDATA[\n@font-face{font-family:Geist;src:url(data:font/woff2;base64,aGk=) format("woff2");}\n]]></style>';
  const scene = buildGraphSVG(nodes, [], opts({ fontFaceCss: fontCss }));

  expect(scene.svg).toContain("<![CDATA[");
  expect(scene.svg).toContain("font-family:Geist");
  const open = scene.svg.indexOf("<style");
  expect(open).toBeGreaterThan(0);
  expect(open).toBeLessThan(scene.svg.indexOf("</svg>"));
});

test("the scene is unchanged when no font is supplied", () => {
  const nodes = [makeNode("r", "root")];
  expect(buildGraphSVG(nodes, [], opts()).svg).not.toContain("<style");
});
/* -------------------------------------------------------------------------- */
/*  T-291: the disk-usage overlay paints folder bytes in the footer          */
/* -------------------------------------------------------------------------- */

test("a folder footer names its subtree bytes when the overlay supplies them", () => {
  const nodes = [
    makeNode("r", "root"),
    makeNode("f", "file", { type: "file", x: 300, w: 220 }),
  ];
  const edges = [makeEdge("e0", "r", "f")];
  const withBytes = buildGraphSVG(nodes, edges, opts({ folderBytes: new Map([["r", 2048]]) }));
  expect(withBytes.svg).toContain("1 item · 2.0 KB");

  // No map (overlay off): the footer is the item count alone, as before.
  const plain = buildGraphSVG(nodes, edges, opts());
  expect(plain.svg).toContain("1 item");
  expect(plain.svg).not.toContain("1 item ·");
});

test("export paints each hierarchy level with its own body color (T-385)", () => {
  const nodes = [
    makeNode("r", "root"),
    makeNode("f1", "sub", { x: 300, w: 240 }),
    makeNode("leaf", "index.ts", { type: "file", x: 600, w: 220 }),
  ];
  const edges = [makeEdge("e0", "r", "f1"), makeEdge("e1", "f1", "leaf")];
  const leveled: RenderPalette = {
    ...palette,
    folderBgLevels: ["#aa0000", "#00bb00"],
    fileBgLevels: ["", "", "#0000cc"],
  };
  const { svg } = buildGraphSVG(nodes, edges, opts({ palette: leveled }));
  // root folder = slot 0, sub folder = slot 1, file = slot 2 of the file list
  expect(svg).toContain('fill="#aa0000"');
  expect(svg).toContain('fill="#00bb00"');
  expect(svg).toContain('fill="#0000cc"');

  // No level colors = the flat body, exactly as before.
  const flat = buildGraphSVG(nodes, edges, opts());
  expect(flat.svg).not.toContain('fill="#aa0000"');
});

test("custom-mode export derives the ink per card body (T-385)", () => {
  const nodes = [makeNode("r", "root")];
  // A light folder body with light ink: the export must not paint #f8f9fa text
  // on it, it must repair the ink the way the canvas does.
  const lightBody = "rgba(241, 243, 245, 1)";
  const custom: RenderPalette = {
    ...palette,
    folderBg: lightBody,
    folderText: "#f8f9fa",
    cardInkAuto: true,
  };
  const svg = buildGraphSVG(nodes, [], opts({ palette: custom })).svg;
  expect(svg).not.toContain('fill="#f8f9fa"');

  // Same palette in light/dark mode: the palette is hand-tuned, left alone.
  const handTuned = buildGraphSVG(nodes, [], opts({ palette: { ...custom, cardInkAuto: false } })).svg;
  expect(handTuned).toContain('fill="#f8f9fa"');
});
