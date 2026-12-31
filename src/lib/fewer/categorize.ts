import type { FileCategory, FewerNode } from "./types";

const EXTENSION_MAP: Record<string, FileCategory> = {
  // code
  ts: "code",
  tsx: "code",
  js: "code",
  jsx: "code",
  mjs: "code",
  cjs: "code",
  py: "code",
  rb: "code",
  go: "code",
  rs: "code",
  java: "code",
  kt: "code",
  swift: "code",
  c: "code",
  h: "code",
  cpp: "code",
  cs: "code",
  php: "code",
  sh: "code",
  bash: "code",
  zsh: "code",
  // config
  json: "config",
  yaml: "config",
  yml: "config",
  toml: "config",
  ini: "config",
  env: "config",
  xml: "config",
  conf: "config",
  // image
  png: "image",
  jpg: "image",
  jpeg: "image",
  gif: "image",
  webp: "image",
  svg: "image",
  ico: "image",
  bmp: "image",
  // document
  md: "document",
  txt: "document",
  pdf: "document",
  doc: "document",
  docx: "document",
  rtf: "document",
  // archive
  zip: "archive",
  tar: "archive",
  gz: "archive",
  rar: "archive",
  "7z": "archive",
  // data
  csv: "data",
  tsv: "data",
  sql: "data",
  db: "data",
  sqlite: "data",
  // media (video; audio formats are their own bucket, T-003)
  mp4: "media",
  mkv: "media",
  mov: "media",
  avi: "media",
  // studio: geometry (USD, FBX, OBJ, glTF, Houdini bgeo)
  usd: "geo",
  usda: "geo",
  usdc: "geo",
  usdz: "geo",
  fbx: "geo",
  obj: "geo",
  gltf: "geo",
  glb: "geo",
  geo: "geo",
  bgeo: "geo",
  // studio: textures (EXR, TIFF/PSD, RenderMan/SolidAngle maps, HDRIs)
  exr: "texture",
  tif: "texture",
  tiff: "texture",
  psd: "texture",
  tx: "texture",
  rat: "texture",
  sbsar: "texture",
  mtlx: "texture",
  hdr: "texture",
  // studio: caches (Alembic is a baked cache, so it lands here rather than geo)
  vdb: "cache",
  abc: "cache",
  sim: "cache",
  // studio: DCC project files
  hip: "scene",
  hipnc: "scene",
  hiplc: "scene",
  nk: "scene",
  ma: "scene",
  mb: "scene",
  blend: "scene",
  max: "scene",
  c4d: "scene",
  aep: "scene",
  // studio: editorial (edit lists, clip metadata, review sessions)
  edl: "editorial",
  ale: "editorial",
  otio: "editorial",
  otioz: "editorial",
  rv: "editorial",
  aaf: "editorial",
  // audio
  wav: "audio",
  mp3: "audio",
  flac: "audio",
  ogg: "audio",
  aif: "audio",
  aiff: "audio",
  m4a: "audio",
  // binary
  exe: "binary",
  bin: "binary",
  dll: "binary",
  so: "binary",
  dylib: "binary",
  wasm: "binary",
  // text (fallback)
  log: "text",
  css: "text",
  scss: "text",
  html: "text",
  htm: "text",
};

export function categorizeByExtension(ext: string): FileCategory {
  if (!ext) return "text";
  const normalized = ext.toLowerCase().replace(/^\./, "");
  return EXTENSION_MAP[normalized] ?? "text";
}

export function getFileExtension(name: string): string {
  const lastDot = name.lastIndexOf(".");
  if (lastDot <= 0 || lastDot === name.length - 1) return "";
  return name.slice(lastDot + 1).toLowerCase();
}

/**
 * Ids of file nodes to hide when category filters are active, every file whose
 * category is NOT in the selected set (folders are never hidden, so the tree
 * stays intact). Returns [] when no filter.
 */
export function categoryHiddenNodeIds(nodes: FewerNode[], filter: FileCategory[]): string[] {
  if (filter.length === 0) return [];
  const catSet = new Set(filter);
  return nodes
    .filter((n) => n.data.type !== "folder" && !catSet.has(n.data.category!))
    .map((n) => n.id);
}

export function isHiddenName(name: string): boolean {
  return name.startsWith(".");
}
