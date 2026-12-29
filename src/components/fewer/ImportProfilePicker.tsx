"use client";

/**
 * Import profile picker (T-419): one select for the profile a folder import
 * runs. "Auto" lets the walk sniff the root; a built-in id forces one; a
 * "Your profiles" group lists the user's own profiles (T-420). The panel owns
 * no profile logic: it reports the chosen id and the dialog applies it.
 */
import { useId } from "react";
import { Boxes } from "lucide-react";
import { Label } from "@/components/ui/label";
import {
  AUTO_PROFILE_ID,
  BUILT_IN_PROFILES,
  builtinProfile,
} from "@/lib/fewer/importProfiles";

/** A user-defined profile row: enough to list and select it. */
export interface CustomProfileChoice {
  id: string;
  label: string;
}

interface ImportProfilePickerProps {
  /** Active profile id: "auto", a built-in id, or "custom:<id>". */
  value: string;
  /** Called with the chosen id; the dialog applies the profile's settings. */
  onSelect: (id: string) => void;
  /** The user's own profiles, listed under "Your profiles". */
  custom?: readonly CustomProfileChoice[];
}

/** One line describing what the active profile does, for the panel hint. */
function profileSummary(value: string): string {
  if (value === AUTO_PROFILE_ID) {
    return "Detects the project type at the folder root (Obsidian vault, Unity, Unreal) and applies its skips.";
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
  onSelect,
  custom = [],
}: ImportProfilePickerProps) {
  const selectId = useId();
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/40 p-3.5 hover:border-border/80 bg-card/10 transition-colors">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <Boxes className="h-4 w-4 shrink-0 text-muted-foreground/80" />
        <div className="space-y-0.5">
          <Label htmlFor={selectId} className="text-xs font-medium">
            Import Profile
          </Label>
          <p className="text-xs text-muted-foreground">{profileSummary(value)}</p>
        </div>
      </div>
      <select
        id={selectId}
        value={value}
        onChange={(event) => onSelect(event.target.value)}
        className="h-9 max-w-[190px] shrink-0 cursor-pointer rounded-lg border border-border/50 bg-muted/20 px-2.5 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        <option value={AUTO_PROFILE_ID}>Auto</option>
        <optgroup label="Built-in">
          {BUILT_IN_PROFILES.map((profile) => (
            <option key={profile.id} value={profile.id}>
              {profile.label}
            </option>
          ))}
        </optgroup>
        {custom.length > 0 && (
          <optgroup label="Your profiles">
            {custom.map((profile) => (
              <option key={profile.id} value={profile.id}>
                {profile.label}
              </option>
            ))}
          </optgroup>
        )}
      </select>
    </div>
  );
}
