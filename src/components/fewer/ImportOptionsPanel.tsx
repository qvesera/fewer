"use client";

import { useEffect, useState } from "react";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { EditableNumber } from "@/components/ui/editable-number";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import {
  Filter,
  Eye,
  EyeOff,
  FileArchive,
  Package,
  FolderX,
  FileIcon,
  Layers,
  Link2,
} from "lucide-react";
import {
  ARCHIVE_READ_LIMIT_MB,
  RELEVANT_OPTIONS,
  clampArchiveReadLimitMb,
  type ImportOptions,
  type OptionKey,
  type OptionScope,
} from "@/lib/fewer/importOptions";
import { parseIgnoreList } from "@/lib/fewer/importProfiles";
import { ImportProfilePicker } from "./ImportProfilePicker";
import { cn } from "@/lib/utils";

interface ImportOptionsPanelProps {
  options: ImportOptions;
  onChange: (partial: Partial<ImportOptions>) => void;
  advancedFormats: boolean;
  /** The source's option scope: decides which controls can exist on screen. */
  scope: OptionScope;
  /**
   * Picking a profile (T-419). The dialog applies the profile's base settings
   * and clamps hidden advanced values; without a handler the panel only sets
   * the id.
   */
  onSelectProfile?: (id: string) => void;
}

/**
 * A comma-separated pattern field (ignore folders / files): the text is local
 * while typing, like the extensions field, and committed on blur or Enter
 * through `parseIgnoreList`, so a half-typed comma never rewrites the list.
 */
function IgnoreListField({
  id,
  label,
  description,
  placeholder,
  values,
  onCommit,
}: {
  id: string;
  label: string;
  description: React.ReactNode;
  placeholder: string;
  values: string[];
  onCommit: (next: string[]) => void;
}) {
  const [text, setText] = useState(() => values.join(", "));
  useEffect(() => {
    setText((current) => {
      const parsed = parseIgnoreList(current);
      const same =
        parsed.length === values.length && parsed.every((p, i) => p === values[i]);
      return same ? current : values.join(", ");
    });
  }, [values]);
  const commit = () => {
    const parsed = parseIgnoreList(text);
    onCommit(parsed);
    setText(parsed.join(", "));
  };
  return (
    <div className="space-y-2.5 rounded-xl border border-border/40 bg-card/10 p-4">
      <Label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        {label}
      </Label>
      <p className="text-xs text-muted-foreground">{description}</p>
      <Input
        id={id}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          }
        }}
        placeholder={placeholder}
        className="font-mono text-xs h-9 bg-muted/20 border-border/50 focus-visible:ring-1 focus-visible:ring-ring"
      />
    </div>
  );
}

export function ImportOptionsPanel({
  options,
  onChange,
  advancedFormats,
  scope,
  onSelectProfile,
}: ImportOptionsPanelProps) {
  const update = (partial: Partial<ImportOptions>) => onChange(partial);

  // Per-origin scoping: show exactly the controls whose option can act on this
  // scope, and nothing else. The dispatcher scopes the values through the same
  // map (scopeOptionsToOrigin), so what is on screen is what applies, one
  // source of truth in RELEVANT_OPTIONS, so the UI and the behavior cannot
  // drift.
  const relevant = new Set(RELEVANT_OPTIONS[scope]);
  const show = (key: OptionKey) => relevant.has(key);

  // Extensions are edited as raw text; binding the input directly to the
  // parsed array eats commas/spaces while typing. Commit on blur/Enter.
  const [extText, setExtText] = useState(() => options.extensions.join(", "));
  // External change (e.g. dialog reset): sync unless it matches what's typed.
  useEffect(() => {
    setExtText((current) => {
      const parsed = current
        .split(",")
        .map((s) => s.trim().replace(/^\./, ""))
        .filter(Boolean);
      const same =
        parsed.length === options.extensions.length &&
        parsed.every((p, i) => p === options.extensions[i]);
      return same ? current : options.extensions.join(", ");
    });
  }, [options.extensions]);

  const commitExtensions = () => {
    const exts = extText
      .split(",")
      .map((s) => s.trim().replace(/^\./, ""))
      .filter(Boolean);
    update({ extensions: exts });
    setExtText(exts.join(", "));
  };

  return (
    <div className="space-y-4">
      {/* Import profile (T-419): a folder-walk concept, so the folder origin
          only. "Auto" resolves inside the walk, because the picker opens on
          Import, after these options were configured. */}
      {show("profile") && (
        <ImportProfilePicker
          value={options.profile}
          options={options}
          onSelect={(id) => (onSelectProfile ? onSelectProfile(id) : update({ profile: id }))}
        />
      )}

      {/* Depth: two different questions that used to be labelled almost the
          same (T-435). "Scan depth" is how far the walk reads on disk, and it
          is a scan concept: only where Fewer enumerates a filesystem, so a
          pasted file never shows it. "Show depth" is how many levels the
          canvas draws; the rest go to Hidden Cards. */}
      <div className="space-y-4 rounded-xl border border-border/40 bg-muted/25 p-4 transition-colors">
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 shrink-0 text-muted-foreground/80" />
          <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground/80">Depth</p>
        </div>
        {show("maxDepth") && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-medium text-foreground/90">
                Scan depth
              </Label>
              <span className="text-xs font-mono font-medium text-foreground/80">
                <EditableNumber value={options.maxDepth} onCommit={(v) => update({ maxDepth: v })} labelFn={(v) => (v === 0 ? "Unlimited" : `${v} levels`)} />
              </span>
            </div>
            <Slider
              value={[options.maxDepth]}
              onValueChange={([v]) => update({ maxDepth: v })}
              min={0}
              max={10}
              step={1}
              aria-label="Scan depth"
            />
            <p className="text-xs text-muted-foreground leading-normal">
              How many folder levels to read from disk. 0 = all of them.
            </p>
          </div>
        )}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label className="text-xs font-medium text-foreground/90">
              Show depth
            </Label>
            <span className="text-xs font-mono font-medium text-foreground/80">
              <EditableNumber value={options.displayMaxDepth} onCommit={(v) => update({ displayMaxDepth: v })} labelFn={(v) => (v === 0 ? "Unlimited" : `${v} levels`)} />
            </span>
          </div>
          <Slider
            value={[options.displayMaxDepth]}
            onValueChange={([v]) => update({ displayMaxDepth: v })}
            min={1}
            max={10}
            step={1}
            aria-label="Show depth"
          />
          <p className="text-xs text-muted-foreground leading-normal">
            How many levels to draw on the canvas. Deeper cards go to Hidden Cards.
          </p>
        </div>
      </div>

      {/* Show Files on Canvas: display-layer, so it is never behind the
          advanced gate: it applies to every origin that can import files. */}
      {show("includeFiles") && (
        <div className="flex items-center justify-between rounded-xl border border-border/40 p-3.5 hover:border-border/80 bg-card/10 transition-colors">
          <div className="flex items-center gap-3">
            <FileIcon className="h-4 w-4 text-muted-foreground/80 shrink-0" />
            <div className="space-y-0.5">
              <Label htmlFor="ip-show-files" className="text-xs font-medium cursor-pointer">
                Show Files on Canvas
              </Label>
              <p className="text-xs text-muted-foreground">
                Show file cards. Off = directories only.
              </p>
            </div>
          </div>
          <Switch
            id="ip-show-files"
            checked={options.includeFiles}
            onCheckedChange={(v) => update({ includeFiles: v })}
          />
        </div>
      )}

      {/* Advanced Options */}
      {advancedFormats && (
        <>
          <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground/85 block">
            Advanced Options
          </Label>

          {show("includeHidden") && (
            <div className="flex items-center justify-between rounded-xl border border-border/40 p-3.5 hover:border-border/80 bg-card/10 transition-colors">
              <div className="flex items-center gap-3">
                {options.includeHidden ? (
                  <Eye className="h-4 w-4 text-muted-foreground/80 shrink-0" />
                ) : (
                  <EyeOff className="h-4 w-4 text-muted-foreground/80 shrink-0" />
                )}
                <div className="space-y-0.5">
                  <Label htmlFor="ip-include-hidden" className="text-xs font-medium cursor-pointer">
                    Include Hidden Files
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Include hidden files (<code className="font-mono text-2xs bg-muted px-1 rounded">.gitignore</code>, <code className="font-mono text-2xs bg-muted px-1 rounded">.env</code>, etc.)
                  </p>
                </div>
              </div>
              <Switch
                id="ip-include-hidden"
                checked={options.includeHidden}
                onCheckedChange={(v) => update({ includeHidden: v })}
              />
            </div>
          )}

          {show("includeVendored") && (
            <div className="flex items-center justify-between rounded-xl border border-border/40 p-3.5 hover:border-border/80 bg-card/10 transition-colors">
              <div className="flex items-center gap-3">
                <Package className="h-4 w-4 text-muted-foreground/80 shrink-0" />
                <div className="space-y-0.5">
                  <Label htmlFor="ip-include-vendored" className="text-xs font-medium cursor-pointer">
                    Include dependency &amp; build folders
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    {scope === "file:text" ? (
                      <>
                        Drop <code className="font-mono text-2xs bg-muted px-1 rounded">node_modules</code>,{" "}
                        <code className="font-mono text-2xs bg-muted px-1 rounded">dist</code>,{" "}
                        <code className="font-mono text-2xs bg-muted px-1 rounded">.git</code>, and other generated
                        folders found in the file. Everything else imports exactly as given.
                      </>
                    ) : (
                      <>
                        Scan <code className="font-mono text-2xs bg-muted px-1 rounded">node_modules</code>,{" "}
                        <code className="font-mono text-2xs bg-muted px-1 rounded">dist</code>,{" "}
                        <code className="font-mono text-2xs bg-muted px-1 rounded">.git</code>, and other{" "}
                        generated folders.
                      </>
                    )}
                  </p>
                </div>
              </div>
              <Switch
                id="ip-include-vendored"
                checked={options.includeVendored}
                onCheckedChange={(v) => update({ includeVendored: v })}
              />
            </div>
          )}

          {/* Symlinks: consumed only by the server-side local-path walk, a
              browser folder pick can't detect links, and neither can the
              archive/url/cloud readers. Folder import only. */}
          {show("symlinks") && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/40 p-3.5 hover:border-border/80 bg-card/10 transition-colors">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <Link2 className="h-4 w-4 text-muted-foreground/80 shrink-0" />
                <div className="space-y-0.5">
                  <Label className="text-xs font-medium">Symlinks</Label>
                  <p className="text-xs text-muted-foreground">
                    Local-path imports only: browser folder picks can&apos;t detect links.
                  </p>
                </div>
              </div>
              <div
                role="radiogroup"
                aria-label="Symlink handling"
                className="flex shrink-0 overflow-hidden rounded-lg border border-border/50"
              >
                {(
                  [
                    ["skip", "Skip"],
                    ["leaf", "Show as links"],
                    ["follow", "Follow"],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={options.symlinks === mode}
                    onClick={() => update({ symlinks: mode })}
                    className={cn(
                      "px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                      options.symlinks === mode
                        ? "bg-primary text-primary-foreground"
                        : "bg-transparent text-muted-foreground hover:bg-foreground/10",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {show("skipEmptyFolders") && (
            <div className="flex items-center justify-between rounded-xl border border-border/40 p-3.5 hover:border-border/80 bg-card/10 transition-colors">
              <div className="flex items-center gap-3">
                <FolderX className="h-4 w-4 text-muted-foreground/80 shrink-0" />
                <div className="space-y-0.5">
                  <Label htmlFor="ip-skip-empty" className="text-xs font-medium cursor-pointer">
                    Skip Empty Folders
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Hide folders with no files inside.
                  </p>
                </div>
              </div>
              <Switch
                id="ip-skip-empty"
                checked={options.skipEmptyFolders}
                onCheckedChange={(v) => update({ skipEmptyFolders: v })}
              />
            </div>
          )}

          {show("expandArchives") && (
            <div className="flex items-center justify-between rounded-xl border border-border/40 p-3.5 hover:border-border/80 bg-card/10 transition-colors">
              <div className="flex items-center gap-3">
                <FileArchive className="h-4 w-4 text-muted-foreground/80 shrink-0" />
                <div className="space-y-0.5">
                  <Label htmlFor="ip-expand-archives" className="text-xs font-medium cursor-pointer">
                    Look Inside Archives
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Show what&apos;s inside{" "}
                    <code className="font-mono text-2xs bg-muted px-1 rounded">.zip</code>,{" "}
                    <code className="font-mono text-2xs bg-muted px-1 rounded">.tar</code>,{" "}
                    <code className="font-mono text-2xs bg-muted px-1 rounded">.7z</code>{" "}
                    and friends found in the folder, without extracting them.
                  </p>
                </div>
              </div>
              <Switch
                id="ip-expand-archives"
                checked={options.expandArchives}
                onCheckedChange={(v) => update({ expandArchives: v })}
              />
            </div>
          )}

          {/* Whole-read cap (T-270): only matters when Look Inside Archives is
              on, so it sits with that switch instead of standing alone. */}
          {show("archiveReadLimitMb") && options.expandArchives && (
            <div className="space-y-3 rounded-xl border border-border/40 bg-muted/25 p-4 transition-colors">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground/80">
                  Archive Read Limit
                </Label>
                <span className="text-xs font-mono font-medium text-foreground/80">
                  <EditableNumber
                    value={options.archiveReadLimitMb}
                    onCommit={(v) => update({ archiveReadLimitMb: clampArchiveReadLimitMb(v) })}
                    labelFn={(v) => `${v} MB`}
                  />
                </span>
              </div>
              <Slider
                value={[options.archiveReadLimitMb]}
                onValueChange={([v]) => update({ archiveReadLimitMb: clampArchiveReadLimitMb(v) })}
                min={ARCHIVE_READ_LIMIT_MB.min}
                max={ARCHIVE_READ_LIMIT_MB.max}
                step={ARCHIVE_READ_LIMIT_MB.step}
              />
              <p className="text-xs text-muted-foreground leading-normal">
                How large an archive that must be read whole (.gz, .7z, .rar, .xz, .bz2, .zst)
                may be looked inside. Bigger ones stay one file card. .zip and .tar always list,
                whatever their size.
              </p>
            </div>
          )}

          {show("extensions") && (
            <div className="space-y-2.5 rounded-xl border border-border/40 p-4 bg-card/10">
              <Label className="text-xs font-medium text-muted-foreground">File Extensions</Label>
              <p className="text-xs text-muted-foreground">
                Only scan these extensions. Comma-separated.
              </p>
              <Input
                value={extText}
                onChange={(e) => setExtText(e.target.value)}
                onBlur={commitExtensions}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    commitExtensions();
                  }
                }}
                placeholder="e.g. ts, tsx, js, json"
                className="font-mono text-xs h-9 bg-muted/20 border-border/50 focus-visible:ring-1 focus-visible:ring-ring"
              />
              <div className="flex items-center gap-2.5 pt-1">
                <Switch
                  checked={options.caseSensitiveExtensions}
                  onCheckedChange={(v) => update({ caseSensitiveExtensions: v })}
                  id="ip-case-sensitive"
                />
                <Label
                  htmlFor="ip-case-sensitive"
                  className="text-xs text-muted-foreground cursor-pointer font-medium"
                >
                  Case-Sensitive Match
                </Label>
              </div>
            </div>
          )}

          {/* Extra ignore patterns (T-419): the active profile's own skips are
              applied by the walk; these are the user's additions on top. */}
          {show("ignoreFolders") && (
            <IgnoreListField
              id="ip-ignore-folders"
              label="Ignore Folders"
              description={
                <>
                  Folder names to skip, comma-separated.{" "}
                  <code className="font-mono text-2xs bg-muted px-1 rounded">*</code> and{" "}
                  <code className="font-mono text-2xs bg-muted px-1 rounded">?</code> wildcards
                  allowed. Skipped unless Include dependency &amp; build folders is on.
                </>
              }
              placeholder="e.g. Library, Temp, *.cache"
              values={options.ignoreFolders}
              onCommit={(ignoreFolders) => update({ ignoreFolders })}
            />
          )}

          {show("ignoreFiles") && (
            <IgnoreListField
              id="ip-ignore-files"
              label="Ignore Files"
              description={
                <>
                  File names to skip, comma-separated. Same wildcards as folders, and the same
                  rule: skipped unless Include dependency &amp; build folders is on.
                </>
              }
              placeholder="e.g. *.bak, *.tmp, Thumbs.db"
              values={options.ignoreFiles}
              onCommit={(ignoreFiles) => update({ ignoreFiles })}
            />
          )}
        </>
      )}
    </div>
  );
}