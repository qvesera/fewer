"use client";

import { File as FileIcon, Folder } from "lucide-react";
import type { CustomTheme } from "@/lib/fewer/types";
import { toCssValue } from "@/lib/fewer/themeColors";
import { effectiveCardLevelColor, levelInkOf } from "@/lib/fewer/cardLevels";
import { cn } from "@/lib/utils";
import { previewDim, type PreviewPart } from "@/lib/fewer/themeUi";

const DIM_CLASS = "opacity-40";

/**
 * Live preview for the Custom Theme dialog (T-408): a miniature tree painted
 * from the theme on screen, so a slot name means something before you try it.
 * Every piece carries a `data-part`. The selected slot's pieces stay outlined
 * while another row is only hovered, and fading is decided by `previewDim`: it
 * never lands on an ancestor of a highlighted piece (the old bug that dimmed
 * the whole preview from the canvas root), so the titles under a ring are
 * always at full strength. Bodies and ink go through the same helpers the
 * canvas uses (level body, then the derived ink).
 */
export function ThemePreview({
  theme,
  selected,
  hover,
}: {
  theme: CustomTheme;
  selected?: PreviewPart[] | null;
  hover?: PreviewPart[] | null;
}) {
  const selectedParts = selected ?? [];
  const hoverParts = hover ?? [];
  const dim = new Set(previewDim([...new Set([...selectedParts, ...hoverParts])]));
  const part = (id: PreviewPart) => ({ "data-part": id });
  // Outline rather than ring: the selection-ring piece paints its own inline
  // box-shadow, which a ring class would be lost under.
  const pcls = (id: PreviewPart, base: string) =>
    cn(
      base,
      "transition",
      dim.has(id) && DIM_CLASS,
      hoverParts.includes(id)
        ? "outline outline-2 outline-offset-1 outline-primary"
        : selectedParts.includes(id)
          ? "outline outline-2 outline-offset-1 outline-primary/70"
          : null,
    );

  const ink0 = levelInkOf(theme, "folder", 0);
  const ink1 = levelInkOf(theme, "folder", 1);
  const fileInk = levelInkOf(theme, "file", 2);
  const folderBody = (slot: number) => toCssValue(effectiveCardLevelColor(theme, "folder", slot) ?? theme.folderBg);
  const fileBody = toCssValue(effectiveCardLevelColor(theme, "file", 2) ?? theme.fileBg);

  return (
    <div
      {...part("canvas")}
      className={pcls("canvas", "rounded-xl border border-border/40 p-2")}
      style={{ background: toCssValue(theme.background) }}
      aria-hidden="true"
    >
      {/* Level 0 folder */}
      <div
        {...part("folder0")}
        className={pcls("folder0", "rounded-lg border p-2")}
        style={{ background: folderBody(0), borderColor: ink0.border }}
      >
        <div className="flex items-center gap-1.5">
          <span {...part("folder0Icon")} className={pcls("folder0Icon", "inline-flex")} style={{ color: ink0.icon }}>
            <Folder className="h-3 w-3" />
          </span>
          <span
            {...part("folder0Title")}
            className={pcls("folder0Title", "text-[11px] font-semibold")}
            style={{ color: ink0.text }}
          >
            exports
          </span>
          <span
            {...part("handle")}
            className={pcls("handle", "ml-auto h-1.5 w-1.5 rounded-full")}
            style={{ background: toCssValue(theme.handle) }}
          />
        </div>
        <div
          {...part("folder0Path")}
          className={pcls("folder0Path", "truncate text-[9px]")}
          style={{ color: ink0.subtle }}
        >
          brand-assets/exports
        </div>

        {/* A child row (painted in its hover state, so itemHover has something to show) */}
        <div
          {...part("folder0Row")}
          className={pcls("folder0Row", "mt-1.5 flex items-center justify-between rounded px-1 py-0.5")}
          style={{ background: toCssValue(theme.itemHover) }}
        >
          <span
            {...part("folder0RowLabel")}
            className={pcls("folder0RowLabel", "text-[10px]")}
            style={{ color: toCssValue(theme.defaultText) }}
          >
            png
          </span>
          <span
            {...part("folder0RowMeta")}
            className={pcls("folder0RowMeta", "text-[9px]")}
            style={{ color: toCssValue(theme.subtleText) }}
          >
            2 items
          </span>
        </div>

        {/* Level 1 folder */}
        <div
          {...part("folder1")}
          className={pcls("folder1", "ml-3 mt-1.5 rounded-md border p-1.5")}
          style={{ background: folderBody(1), borderColor: ink1.border }}
        >
          <div className="flex items-center gap-1.5">
            <span {...part("folder1Icon")} className={pcls("folder1Icon", "inline-flex")} style={{ color: ink1.icon }}>
              <Folder className="h-2.5 w-2.5" />
            </span>
            <span
              {...part("folder1Title")}
              className={pcls("folder1Title", "text-[10px] font-semibold")}
              style={{ color: ink1.text }}
            >
              png
            </span>
          </div>
          <div {...part("folder1Path")} className={pcls("folder1Path", "text-[9px]")} style={{ color: ink1.subtle }}>
            exports/png
          </div>
        </div>

        <div
          {...part("folder0Footer")}
          className={pcls("folder0Footer", "mt-1.5 text-[9px]")}
          style={{ color: ink0.subtle }}
        >
          3 items · 2.4 MB
        </div>
      </div>

      {/* The connection to the next card */}
      <div
        {...part("edge")}
        className={pcls("edge", "mx-auto h-3 w-0.5")}
        style={{ background: toCssValue(theme.edge) }}
      />

      {/* A file card, selected, so the selection ring has something to show */}
      <div className="relative">
        <div
          {...part("file")}
          className={pcls("file", "flex items-center gap-2 rounded-lg border px-2 py-1.5")}
          style={{ background: fileBody, borderColor: fileInk.border }}
        >
          <span {...part("fileIcon")} className={pcls("fileIcon", "inline-flex")} style={{ color: fileInk.icon }}>
            <FileIcon className="h-3 w-3" />
          </span>
          <span
            {...part("fileTitle")}
            className={pcls("fileTitle", "truncate text-[11px] font-semibold")}
            style={{ color: fileInk.text }}
          >
            mark-10.png
          </span>
          <span {...part("fileMeta")} className={pcls("fileMeta", "ml-auto text-[9px]")} style={{ color: fileInk.subtle }}>
            78.1 KB
          </span>
        </div>
        <span
          {...part("selectRing")}
          className={pcls("selectRing", "pointer-events-none absolute -inset-[3px] rounded-lg")}
          style={{ boxShadow: `0 0 0 2px ${toCssValue(theme.selectRing)}` }}
        />
      </div>
    </div>
  );
}
