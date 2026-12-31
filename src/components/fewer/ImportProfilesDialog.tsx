"use client";

/**
 * Custom import profiles manager (T-420): save the import form as a profile,
 * apply/update/rename/delete the saved ones, and export or import one profile
 * as a `fewer-import-profile` JSON document. Opened from the profile picker's
 * Manage button, inside the import dialog.
 */
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Download, Pencil, RefreshCw, Save, Trash2, Upload } from "lucide-react";
import {
  MAX_IMPORT_PROFILES,
  MAX_PROFILE_NAME_LEN,
  buildCustomProfile,
  buildImportProfileDocument,
  customProfileId,
  importProfileDocumentFilename,
  mergeImportProfiles,
  parseImportProfileDocument,
  type CustomImportProfile,
  type ImportProfileRejection,
} from "@/lib/fewer/importProfileDoc";
import type { ImportOptions } from "@/lib/fewer/importOptions";
import { AUTO_PROFILE_ID } from "@/lib/fewer/importProfiles";
import { useGraphStore } from "@/store/graphStore";
import { cn } from "@/lib/utils";

interface ImportProfilesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The import form as it stands: what "Save" and "Update" capture. */
  options: ImportOptions;
  /** Apply a profile id, same contract as the picker's onSelect. */
  onSelect: (id: string) => void;
}

interface Note {
  kind: "ok" | "error";
  text: string;
}

const ROW_BUTTON_CLASS = "h-7 gap-1 px-2 text-2xs";
const ICON_BUTTON_CLASS = "h-7 w-7 p-0";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function rejectionText(r: ImportProfileRejection): string {
  return `${plural(r.count, "profile", "profiles")} did not fit (${
    r.reason === "limit" ? `${MAX_IMPORT_PROFILES}-profile limit` : "sync size limit"
  })`;
}

/** One line per saved profile: what it captures, in plain counts. */
function describeProfile(profile: CustomImportProfile): string {
  const parts = [
    plural(profile.ignoreFolders.length, "folder ignore", "folder ignores"),
    plural(profile.ignoreFiles.length, "file ignore", "file ignores"),
  ];
  const settings = Object.keys(profile.options).length;
  if (settings > 0) parts.push(plural(settings, "setting", "settings"));
  return parts.join(", ");
}

export function ImportProfilesDialog({
  open,
  onOpenChange,
  options,
  onSelect,
}: ImportProfilesDialogProps) {
  const profiles = useGraphStore((s) => (s.importProfiles as CustomImportProfile[] | undefined) ?? []);
  const setImportProfiles = useGraphStore(
    (s) => s.setImportProfiles as (next: unknown) => { ok: boolean; overBudget: boolean },
  );
  const [name, setName] = useState("");
  const [note, setNote] = useState<Note | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  /** Write the list; an over-budget write is refused and reported. */
  const write = (next: CustomImportProfile[], okText: string): boolean => {
    const result = setImportProfiles(next);
    if (!result.ok) {
      setNote({
        kind: "error",
        text: "Not saved: the profiles would exceed the settings sync size limit.",
      });
      return false;
    }
    setNote({ kind: "ok", text: okText });
    return true;
  };

  const saveCurrent = () => {
    const fallback = `Profile ${Math.min(profiles.length + 1, MAX_IMPORT_PROFILES)}`;
    const candidate = buildCustomProfile(name.trim() || fallback, options, customProfileId());
    const merged = mergeImportProfiles(profiles, [candidate]);
    const saved = merged.profiles[merged.profiles.length - 1];
    if (merged.added === 0 || !saved) {
      setNote({
        kind: merged.rejected ? "error" : "ok",
        text: merged.rejected ? `Not saved: ${rejectionText(merged.rejected)}.` : "That profile is already saved.",
      });
      return;
    }
    if (!write(merged.profiles, `Saved "${saved.name}".`)) return;
    setName("");
    onSelect(saved.id);
  };

  const updateFromForm = (profile: CustomImportProfile) => {
    const next = profiles.map((p) =>
      p.id === profile.id ? buildCustomProfile(p.name, options, p.id) : p,
    );
    write(next, `Updated "${profile.name}" from the current settings.`);
  };

  const commitRename = (profile: CustomImportProfile) => {
    const nextName = renameText.trim().slice(0, MAX_PROFILE_NAME_LEN);
    if (!nextName) {
      setNote({ kind: "error", text: "A profile needs a name." });
      return;
    }
    const next = profiles.map((p) => (p.id === profile.id ? { ...p, name: nextName } : p));
    if (write(next, `Renamed to "${nextName}".`)) {
      setRenamingId(null);
      setRenameText("");
    }
  };

  const remove = (profile: CustomImportProfile) => {
    const next = profiles.filter((p) => p.id !== profile.id);
    if (!write(next, `Deleted "${profile.name}".`)) return;
    // The form still holds that profile's own settings and ignores; switching
    // to Auto keeps the picker honest instead of showing a dangling id.
    if (options.profile === profile.id) onSelect(AUTO_PROFILE_ID);
  };

  const exportProfile = (profile: CustomImportProfile) => {
    const doc = buildImportProfileDocument(profile);
    const blob = new Blob([JSON.stringify(doc, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = importProfileDocumentFilename(doc.name);
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setNote({ kind: "ok", text: `Exported "${doc.name}".` });
  };

  const importFile = async (file: File) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      setNote({ kind: "error", text: "That file is not valid JSON." });
      return;
    }
    const result = parseImportProfileDocument(parsed);
    if (!result.ok) {
      setNote({ kind: "error", text: result.error });
      return;
    }
    const merged = mergeImportProfiles(profiles, [result.profile]);
    const imported = merged.profiles[merged.profiles.length - 1];
    if (merged.added === 0 || !imported) {
      setNote({
        kind: merged.rejected ? "error" : "ok",
        text: merged.rejected
          ? `Not imported: ${rejectionText(merged.rejected)}.`
          : `"${result.profile.name}" is already saved.`,
      });
      return;
    }
    if (!write(merged.profiles, `Imported "${imported.name}".`)) return;
    onSelect(imported.id);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        dialogTitle="Import profiles"
        minimizable={false}
        movable={false}
        className="max-h-[85vh] overflow-y-auto bg-background/95 p-6 shadow-xl backdrop-blur-md sm:max-w-lg"
      >
        <DialogHeader className="border-b border-border/20 pb-3">
          <DialogTitle className="text-base font-bold tracking-tight text-foreground">
            Import profiles
          </DialogTitle>
          <DialogDescription className="mt-1 text-xs leading-normal text-muted-foreground">
            Save the import settings as your own profile, or share one as a JSON file.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          <div className="space-y-2 rounded-xl border border-border/40 bg-muted/25 p-3.5">
            <Label htmlFor="ip-profile-name" className="text-xs font-medium">
              Save current settings as a profile
            </Label>
            <div className="flex items-center gap-2">
              <Input
                id="ip-profile-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    saveCurrent();
                  }
                }}
                maxLength={MAX_PROFILE_NAME_LEN}
                placeholder="Profile name"
                className="h-9 bg-muted/20 font-mono text-xs"
              />
              <Button
                type="button"
                size="sm"
                onClick={saveCurrent}
                className="h-9 shrink-0 gap-1.5 text-xs"
              >
                <Save className="h-3.5 w-3.5" /> Save
              </Button>
            </div>
            <p className="text-2xs leading-normal text-muted-foreground">
              Captures the import form as it is now, including the active profile&apos;s own
              ignores and your extra ignore patterns.
            </p>
          </div>
          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground/80">
              Your profiles ({profiles.length}/{MAX_IMPORT_PROFILES})
            </p>
            {profiles.length === 0 ? (
              <p className="text-xs text-muted-foreground">No saved profiles yet.</p>
            ) : (
              <ul className="space-y-2">
                {profiles.map((profile) => (
                  <li
                    key={profile.id}
                    className="rounded-xl border border-border/40 bg-card/10 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      {renamingId === profile.id ? (
                        <Input
                          aria-label={`New name for ${profile.name}`}
                          value={renameText}
                          onChange={(e) => setRenameText(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              commitRename(profile);
                            }
                          }}
                          maxLength={MAX_PROFILE_NAME_LEN}
                          className="h-8 font-mono text-xs"
                          autoFocus
                        />
                      ) : (
                        <span className="truncate text-xs font-medium text-foreground">
                          {profile.name}
                        </span>
                      )}
                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className={ROW_BUTTON_CLASS}
                          aria-label={`Apply ${profile.name}`}
                          onClick={() => {
                            onSelect(profile.id);
                            onOpenChange(false);
                          }}
                        >
                          Apply
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className={ICON_BUTTON_CLASS}
                          title="Update from current settings"
                          aria-label={`Update ${profile.name} from current settings`}
                          onClick={() => updateFromForm(profile)}
                        >
                          <RefreshCw className="h-3 w-3" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className={ICON_BUTTON_CLASS}
                          title="Rename"
                          aria-label={`Rename ${profile.name}`}
                          onClick={() => {
                            setRenamingId(profile.id);
                            setRenameText(profile.name);
                          }}
                        >
                          <Pencil className="h-3 w-3" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className={ICON_BUTTON_CLASS}
                          title="Export as JSON"
                          aria-label={`Export ${profile.name}`}
                          onClick={() => exportProfile(profile)}
                        >
                          <Download className="h-3 w-3" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className={ICON_BUTTON_CLASS}
                          title="Delete"
                          aria-label={`Delete ${profile.name}`}
                          onClick={() => remove(profile)}
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                    </div>
                    <p className="mt-1 text-2xs text-muted-foreground">
                      {describeProfile(profile)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/40 bg-card/10 p-3">
            <p className="text-xs text-muted-foreground">
              Have a profile file someone shared?
            </p>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              aria-label="Import profile file"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void importFile(file);
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 text-xs"
              onClick={() => fileRef.current?.click()}
            >
              <Upload className="h-3.5 w-3.5" /> Import file
            </Button>
          </div>

          {note && (
            <p
              role="status"
              className={cn(
                "text-xs leading-normal",
                note.kind === "error" ? "text-red-400 dark:text-red-300" : "text-muted-foreground",
              )}
            >
              {note.text}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
