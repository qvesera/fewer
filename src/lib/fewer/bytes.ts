/**
 * The app's one byte formatter (T-271).
 *
 * Cards, the SVG/PNG exporter, the sidebar stats, the import flow and the
 * context menu all read this scale, so 2 GB cannot render as "2000.0 MB" on one
 * surface and "2.0 GB" on another. Dependency-free on purpose: graphRenderer
 * and the marketing preview use it without pulling the graph library in.
 *
 * 1024-based (the unit labels every existing surface already used). Bytes print
 * without a decimal, every larger unit with one. Zero — and anything that is not
 * a positive number — formats as the empty string: a card with no size has
 * nothing to say, and menuInfo/the preview rely on that to drop the row.
 * `stats.formatBytes` layers the sidebar's "0 B" on top.
 */
const UNITS = ["B", "KB", "MB", "GB", "TB", "PB"] as const;

export function formatBytes(bytes: number): string {
  if (!(bytes > 0)) return "";
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return unit === 0 ? `${Math.round(value)} B` : `${value.toFixed(1)} ${UNITS[unit]}`;
}
