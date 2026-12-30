"use client";

/**
 * Import profile picker (T-419/T-420): one select for the profile a folder
 * import runs. "Auto" lets the walk sniff the root; a built-in id forces one;
 * "Your profiles" lists the user's own saved profiles. The Manage button opens
 * the custom-profile dialog (save/update/rename/delete/export/import). The
 * panel owns no profile logic: it reports the chosen id and the dialog applies
 * it.
 *
 * Uses the app's Radix Select (the same one the Rules editor uses) rather than
 * a native <select>, whose popup the browser paints with OS colours and which
 * came out unreadable in the dark theme.
 */
import { useId, useState } from "react";
import { Boxes, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ImportOptions } from "@/lib/fewer/importOptions";
import type { CustomImportProfile } from "@/lib/fewer/importProfileDoc";
import {
  AUTO_PROFILE_ID,
  BUILT_IN_PROFILES,
  builtinProfile,
  profileLabel,
} from "@/lib/fewer/importProfiles";
import { useGraphStore } from "@/store/graphStore";
import { ImportProfilesDialog } from "./ImportProfilesDialog";

interface ImportProfilePickerProps {
  /** Active profile id: "auto", a built-in id, or "custom:<id>". */
  value: string;
  /** The import form as it stands: what the Manage dialog captures on save. */
  options: ImportOptions;
  /** Called with the chosen id; the dialog applies the profile's settings. */
  onSelect: (id: string) => void;
}

const TRIGGER_CLASS =
  "h-9 w-[180px] shrink-0 border-border/50 bg-muted/20 px-2.5 text-xs font-medium text-foreground";
const ITEM_CLASS = "py-1.5 pl-2 pr-7 text-xs";
const GROUP_LABEL_CLASS = "text-2xs uppercase tracking-wider text-muted-foreground/80";

/** One line describing what the active profile does, for the panel hint. */
function profileSummary(value: string, custom: readonly CustomImportProfile[]): string {
  if (value === AUTO_PROFILE_ID) {
    return "Detects the application at the folder root (Obsidian, Unity, Unreal, Godot, Blender, Maya, Houdini, Nuke) and applies its skips.";
  }
  const saved = custom.find((p) => p.id === value);
  if (saved) {
    const parts: string[] = [];
    if (saved.ignoreFolders.length > 0) {
      parts.push(`${saved.ignoreFolders.length} folder ignore${saved.ignoreFolders.length === 1 ? "" : "s"}`);
    }
    if (saved.ignoreFiles.length > 0) {
      parts.push(`${saved.ignoreFiles.length} file ignore${saved.ignoreFiles.length === 1 ? "" : "s"}`);
    }
    return parts.length > 0
      ? `Custom profile. Skips ${parts.join(" and ")}.`
      : "Custom profile. Its settings and ignore lists are applied to this import.";
  }
  const active = builtinProfile(value);
  if (!active) return "Custom profile: its settings and ignore lists are applied to this import.";
  const folders = [...(active.unconditionalSkips ?? []), ...(active.ignoreFolders ?? [])];
  if (folders.length === 0) return `${active.blurb}.`;
  const shown = folders.slice(0, 6).join(", ");
  const more = folders.length > 6 ? ` and ${folders.length - 6} more` : "";
  return `${active.blurb}. Skips ${shown}${more}.`;
}

export function ImportProfilePicker({
  value,
  options,
  onSelect,
}: ImportProfilePickerProps) {
  const selectId = useId();
  const custom =
    useGraphStore((s) => (s.importProfiles as CustomImportProfile[] | undefined) ?? []);
  const [manageOpen, setManageOpen] = useState(false);
  const activeLabel = custom.find((c) => c.id === value)?.name ?? profileLabel(value);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/40 p-3.5 hover:border-border/80 bg-card/10 transition-colors">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <Boxes className="h-4 w-4 shrink-0 text-muted-foreground/80" />
          <div className="space-y-0.5">
            <Label htmlFor={selectId} className="text-xs font-medium">
              Import Profile
            </Label>
            <p className="text-xs text-muted-foreground">{profileSummary(value, custom)}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Select value={value} onValueChange={onSelect}>
            <SelectTrigger
              id={selectId}
              aria-label="Import profile"
              className={TRIGGER_CLASS}
            >
              <SelectValue>{activeLabel}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={AUTO_PROFILE_ID} className={ITEM_CLASS}>
                Auto
              </SelectItem>
              <SelectSeparator />
              <SelectGroup>
                <SelectLabel className={GROUP_LABEL_CLASS}>Built-in</SelectLabel>
                {BUILT_IN_PROFILES.map((profile) => (
                  <SelectItem key={profile.id} value={profile.id} className={ITEM_CLASS}>
                    {profile.label}
                  </SelectItem>
                ))}
              </SelectGroup>
              {custom.length > 0 && (
                <SelectGroup>
                  <SelectLabel className={GROUP_LABEL_CLASS}>Your profiles</SelectLabel>
                  {custom.map((profile) => (
                    <SelectItem key={profile.id} value={profile.id} className={ITEM_CLASS}>
                      {profile.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              )}
            </SelectContent>
          </Select>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Manage import profiles"
            title="Save, export or import import profiles"
            className="h-9 w-9 border-border/50 bg-muted/20 p-0"
            onClick={() => setManageOpen(true)}
          >
            <Settings2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
      <ImportProfilesDialog
        open={manageOpen}
        onOpenChange={setManageOpen}
        options={options}
        onSelect={(id) => {
          onSelect(id);
          setManageOpen(false);
        }}
      />
    </>
  );
}
