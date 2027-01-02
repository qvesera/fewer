"use client";

/**
 * Unified 3-step import dialog for ALL origins (folder, file, URL, cloud):
 *
 *   step 1: select origin (+ pick the origin's source)
 *   step 2: configure import options (ONE shared ImportOptionsPanel)
 *   step 3: import (per-origin action, summary + Import button)
 *
 * Only the import action changes per origin; steps 2 is identical everywhere.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ArrowLeft, ArrowRight, Download, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { useGraphStore } from "@/store/graphStore";
import { useToast } from "@/hooks/use-toast";
import { useImport } from "@/hooks/use-github-import";
import { useWatch } from "@/hooks/use-watch";
import { ImportOptionsPanel } from "./ImportOptionsPanel";
import { ImportOriginStep, ORIGIN_ICONS } from "./ImportOriginStep";
import { optionScopeFor, type ImportOptions } from "@/lib/fewer/importOptions";
import { DEFAULT_IMPORT_OPTIONS } from "@/lib/fewer/importOptions";
import { applyProfile, profileLabel } from "@/lib/fewer/importProfiles";
import type { CustomImportProfile } from "@/lib/fewer/importProfileDoc";
import { Progress } from "@/components/ui/progress";
import {
  ORIGIN_META,
  defaultSourceFor,
  isSourceReady,
  sourceLabel,
} from "@/lib/fewer/importFlow";
import type { ImportOrigin, ImportProgress, OriginSource } from "@/lib/fewer/importFlow";
import { runImport } from "@/lib/fewer/importAction";
import { parseGraphDocument } from "@/lib/fewer/localLibrary";
import { can } from "@/lib/fewer/tiers";

type Step = 1 | 2 | 3;

const STEP_LABELS: Record<Step, string> = {
  1: "Origin",
  2: "Options",
  3: "Import",
};

const BASIC_MODE_OPTION_DEFAULTS: Partial<ImportOptions> = {
  includeHidden: DEFAULT_IMPORT_OPTIONS.includeHidden,
  includeVendored: DEFAULT_IMPORT_OPTIONS.includeVendored,
  skipEmptyFolders: DEFAULT_IMPORT_OPTIONS.skipEmptyFolders,
  includeFiles: DEFAULT_IMPORT_OPTIONS.includeFiles,
  extensions: DEFAULT_IMPORT_OPTIONS.extensions,
  caseSensitiveExtensions: DEFAULT_IMPORT_OPTIONS.caseSensitiveExtensions,
  symlinks: DEFAULT_IMPORT_OPTIONS.symlinks,
  // Advanced-only: the switch is hidden in basic mode, so the value must not
  // leak in from a saved/synced advanced preference.
  expandArchives: DEFAULT_IMPORT_OPTIONS.expandArchives,
  archiveReadLimitMb: DEFAULT_IMPORT_OPTIONS.archiveReadLimitMb,
};

interface ImportFlowDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Which origin card is preselected when the dialog opens. */
  initialOrigin?: ImportOrigin;
  /** Called once when the dialog is first opened (for lazy-mount tracking). */
  onFirstOpen?: () => void;
  /** Whether server-backed origins (URL, cloud) are reachable at all. The
   *  desktop shell passes false: no server exists there (T-099); the parent
   *  decides via cloudFeature() so this dialog stays server-agnostic. */
  cloudAvailable?: boolean;
  /** Shell (T-102): URL + GitHub import work via the host fetch bridge, 
   *  show the "url" origin even though there is no cloud/server behind it. */
  hostImportAvailable?: boolean;
}

export function ImportFlowDialog({
  open,
  onOpenChange,
  initialOrigin = "folder",
  onFirstOpen,
  cloudAvailable = true,
  hostImportAvailable = false,
}: ImportFlowDialogProps) {
  const firstOpenDone = useRef(false);
  const handleFirstOpen = () => {
    if (!firstOpenDone.current) {
      firstOpenDone.current = true;
      onFirstOpen?.();
    }
  };
  const { toast } = useToast();
  const tier = useGraphStore((s) => s.tier);
  const advancedFormats = can("advancedImportFormats", tier);
  const { importUrl, getResult: getUrlResult } = useImport();
  const { add: watchAdd } = useWatch();

  const [step, setStep] = useState<Step>(1);
  const [origin, setOrigin] = useState<ImportOrigin>(initialOrigin);
  const [source, setSource] = useState<OriginSource>(
    defaultSourceFor(initialOrigin),
  );
  // Seed from the user's saved import preferences (cloud/db synced).
  const [options, setOptions] = useState<ImportOptions>(() => ({
    ...useGraphStore.getState().importOptions,
  }));
  const [importing, setImporting] = useState(false);
  // A Fewer graph document is a SNAPSHOT: it lands whole (ids, positions, tags,
  // groups), so the scan/filter options cannot act on it. Parsed once per source
  // change so the steps 2 and 3 panels never advertise controls that do nothing (T-145).
  // ponytail: this re-parses the payload the origin step already parsed for
  // detection (one extra JSON.parse per edit of a pasted file). The upgrade path
  // is threading a `graphDocument` flag through OriginSource's change handlers.
  const isGraphDocument = useMemo(
    () =>
      source.origin === "file" &&
      source.kind === "text" &&
      parseGraphDocument(source.content) !== null,
    [source],
  );
  const [actionError, setActionError] = useState<string | null>(null);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  // Bumped on every start and on every close, so a run that settles after the
  // dialog was closed (or reopened) is dropped instead of toasting, writing an
  // error, or closing a dialog the user is looking at fresh.
  const runIdRef = useRef(0);

  // Reset the flow on each genuine open transition (open false->true).
  // Re-seed options from the store (the source of truth): this dialog stays
  // mounted while closed, so a long-lived instance would otherwise keep stale
  // options after a cloud sync rewrote them. In basic mode the advanced fields
  // are clamped to defaults, so a saved/synced advanced value can't leak into an
  // import the user can no longer see or change.
  useEffect(() => {
    if (open) {
      handleFirstOpen();
      setStep(1);
      setOrigin(initialOrigin);
      setSource(defaultSourceFor(initialOrigin));
      const { importOptions, advancedModeEnabled: advanced } =
        useGraphStore.getState();
      setOptions(
        advanced
          ? { ...importOptions }
          : { ...importOptions, ...BASIC_MODE_OPTION_DEFAULTS },
      );
      setActionError(null);
      setImporting(false);
      setProgress(null);
    }
  }, [open, initialOrigin]);

  // Advanced mode off → advanced options fall back to defaults (same as old dialog).
  useEffect(() => {
    if (!advancedFormats) {
      setOptions((prev) => ({ ...prev, ...BASIC_MODE_OPTION_DEFAULTS }));
    }
  }, [advancedFormats]);

  // Persist the user's import preferences so the next session/dialog remembers
  // them (and so they're synced to the account in the cloud).
  useEffect(() => {
    useGraphStore.setState((s) => ({ importOptions: { ...s.importOptions, ...options } }));
  }, [options]);

  // Picking a profile applies its settings (T-419): a built-in merges its
  // option overrides, a custom profile (T-420) also copies its own ignore
  // lists into the form. In basic mode the hidden advanced fields are clamped
  // back to their defaults, so a preset cannot leak a value the user cannot
  // see or change.
  const handleSelectProfile = (id: string) => {
    setOptions((prev) => {
      const custom =
        (useGraphStore.getState().importProfiles as CustomImportProfile[] | undefined) ?? [];
      const applied = applyProfile(prev, id, custom);
      return advancedFormats ? applied : { ...applied, ...BASIC_MODE_OPTION_DEFAULTS };
    });
  };

  const handleImport = async () => {
    if (importing) return;
    const runId = ++runIdRef.current;
    setImporting(true);
    setActionError(null);
    setProgress(null);

    const result = await runImport(
      source,
      options,
      {
        importUrl,
        getUrlResult,
        watchUrl: watchAdd,
      },
      (p) => {
        if (runIdRef.current === runId) setProgress(p);
      },
    );

    // The dialog was closed (or reopened) while this run was in flight.
    if (runIdRef.current !== runId) return;

    setImporting(false);
    setProgress(null);

    if (result.cancelled) return; // e.g. native picker dismissed → stay on step 3
    if (!result.ok) {
      setActionError(result.error ?? "Import failed.");
      return;
    }

    toast({ title: result.title, description: result.description });
    result.notes?.forEach((n) =>
      toast({ title: n.title, description: n.description }),
    );
    onOpenChange(false);
  };

  const OriginIcon = ORIGIN_ICONS[origin];

  // null = we don't know the total yet → indeterminate bar, no fake percentage.
  const progressPercent =
    progress?.total && progress.processed !== undefined
      ? Math.min(100, Math.round((progress.processed / progress.total) * 100))
      : null;

  // Closing mid-import ends the *run*, not the work already in flight: bumping
  // the run id makes the orphaned promise inert (it can no longer toast, show an
  // error, or close a freshly reopened dialog) and clears the spinner, so a
  // stuck import can never wedge the dialog again.
  // ponytail: no AbortSignal plumbing into the walkers, an import that finishes
  // after the close still applies its result to the store. The upgrade path is a
  // signal threaded through runImport if that ever becomes a problem.
  const handleOpenChange = (next: boolean) => {
    if (!next) {
      runIdRef.current++;
      setImporting(false);
      setProgress(null);
    }
    onOpenChange(next);
  };

  // Enter-to-advance on the options (2) and summary (3) steps. Only fires when
  // focus is NOT on a button (buttons trigger their own Enter) or an editable
  // field (inputs/textareas keep their own Enter). Step 1 is handled inside
  // ImportOriginStep.
/** Returns true if the keyboard event target is an editable element that should consume Enter instead of advancing the dialog step. */
function isEditableTarget(el: HTMLElement): boolean {
  return el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "BUTTON" || el.tagName === "A" || el.isContentEditable;
}
  const handleStepKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (importing) return;
    if (isEditableTarget(e.target as HTMLElement)) return;
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (step === 2) setStep(3);
    else if (step === 3) handleImport();
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        dialogTitle="Import"
        minimizable
        onKeyDown={handleStepKeyDown}
        className="flex max-h-[85vh] flex-col bg-background/95 p-6 shadow-xl backdrop-blur-md sm:max-w-xl"
      >
        <DialogHeader className="border-b border-border/20 pb-3">
          <DialogTitle className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-foreground">
            <OriginIcon className="h-5 w-5 text-muted-foreground/80" />
            Import {step === 1 ? "" : `· ${ORIGIN_META[origin].label}`}
          </DialogTitle>
          <DialogDescription className="mt-1 text-xs font-normal leading-normal text-muted-foreground">
            fewer does not store or upload any data. All data is processed locally, in browser.
          </DialogDescription>

          {/* Stepper: exactly 3 steps for every origin */}
          <div className="mt-3 flex items-center gap-1.5">
            {([1, 2, 3] as Step[]).map((s) => (
              <div key={s} className="flex flex-1 items-center gap-1.5">
                <div
                  className={cn(
                    "flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-2xs font-bold transition-colors",
                    s === step
                      ? "bg-primary text-primary-foreground"
                      : s < step
                        ? "bg-primary/25 text-primary"
                        : "bg-muted text-muted-foreground/70",
                  )}
                >
                  {s}
                </div>
                <span
                  className={cn(
                    "text-2xs font-medium",
                    s === step
                      ? "text-foreground"
                      : "text-muted-foreground/70",
                  )}
                >
                  {STEP_LABELS[s]}
                </span>
                {s < 3 && (
                  <div
                    className={cn(
                      "h-px flex-1",
                      s < step ? "bg-primary/40" : "bg-border/50",
                    )}
                  />
                )}
              </div>
            ))}
          </div>
        </DialogHeader>

        <DialogBody className="gm-scroll px-0 pr-1 py-4">
          {/* All 3 steps stay mounted; inactive ones are hidden. This keeps
              local source state (e.g. cloud browse position) alive across
              Back navigation. */}
          <div className={cn(step !== 1 && "hidden")}>
            <ImportOriginStep
              origin={origin}
              onOriginChange={(o) => {
                setOrigin(o);
                setActionError(null);
              }}
              source={source}
              onSourceChange={setSource}
              cloudImport={cloudAvailable && can("cloudImport", tier)}
              hostImport={hostImportAvailable}
              onRequireAuth={() =>
                useGraphStore.getState().setAuthOpen(true)
              }
              onOpenCloudSettings={() =>
                useGraphStore.getState().setSettingsOpen(true)
              }
              onAdvance={() => setStep(2)}
            />
          </div>

          <div data-testid="import-options-panel" className={cn(step !== 2 && "hidden")}>
            {/* A graph document is restored whole, so the filter controls would
                promise things they cannot do: say so instead of showing them. */}
            {isGraphDocument ? (
              <div className="rounded-xl border border-primary/40 bg-primary/10 p-4 text-xs leading-relaxed text-foreground/85">
                <p className="font-semibold">Fewer graph document</p>
                <p className="mt-1 text-muted-foreground">
                  Cards, positions, tags and groups are restored exactly as saved, so there is
                  nothing to configure here.
                </p>
              </div>
            ) : (
              <ImportOptionsPanel
                options={options}
                onChange={(partial) =>
                  setOptions((prev) => ({ ...prev, ...partial }))
                }
                advancedFormats={advancedFormats}
                scope={optionScopeFor(source)}
                onSelectProfile={handleSelectProfile}
              />
            )}
          </div>

          <div className={cn("space-y-3", step !== 3 && "hidden")}>
              <div className="space-y-2.5 rounded-xl border border-border/40 bg-muted/25 p-4 text-xs text-muted-foreground">
                <div className="flex justify-between gap-3 border-b border-border/10 pb-1.5">
                  <span>Origin</span>
                  <span className="flex items-center gap-1.5 font-medium text-foreground/85">
                    <OriginIcon className="h-3.5 w-3.5" />
                    {ORIGIN_META[origin].label}
                  </span>
                </div>
                <div className="flex justify-between gap-3 border-b border-border/10 pb-1.5">
                  <span>Source</span>
                  <span className="max-w-[240px] truncate text-right font-mono text-xs font-medium text-foreground/85">
                    {sourceLabel(source)}
                  </span>
                </div>
                {!isGraphDocument && (
                <>
                <div className="flex justify-between gap-3 border-b border-border/10 pb-1.5">
                  <span>Scan depth</span>
                  <span className="font-mono font-medium text-foreground/80">
                    {options.maxDepth === 0 ? "No limit" : `${options.maxDepth} levels`}
                  </span>
                </div>
                <div className="flex justify-between gap-3 border-b border-border/10 pb-1.5">
                  <span>Show depth</span>
                  <span className="font-mono font-medium text-foreground/80">
                    {options.displayMaxDepth === 0
                      ? "No limit"
                      : `${options.displayMaxDepth} levels`}
                  </span>
                </div>
                <div className="flex justify-between gap-3 border-b border-border/10 pb-1.5">
                  <span>Profile</span>
                  <span className="font-medium text-foreground/85">
                    {profileLabel(options.profile)}
                  </span>
                </div>
                <div className="flex justify-between gap-3 border-b border-border/10 pb-1.5">
                  <span>Show files</span>
                  <span className="font-medium text-foreground/85">
                    {options.includeFiles ? "Yes" : "No"}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span>Extensions</span>
                  <span className="rounded bg-secondary px-2 py-0.5 font-mono text-2xs font-medium text-secondary-foreground">
                    {options.extensions.length > 0
                      ? `${options.extensions.length} ext`
                      : "All (*)"}
                  </span>
                </div>
                </>
                )}
                {isGraphDocument && (
                <div className="flex justify-between gap-3">
                  <span>Restores</span>
                  <span className="font-medium text-foreground/85">
                    Cards, positions, tags, groups
                  </span>
                </div>
                )}
              </div>

              {importing && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-2xs text-muted-foreground">
                    <span aria-live="polite">
                      {progress?.phase ?? "Starting import…"}
                    </span>
                    {progressPercent !== null && (
                      <span className="font-mono tabular-nums">
                        {progressPercent}%
                      </span>
                    )}
                  </div>
                  <Progress
                    aria-label="Import progress"
                    className="h-1.5"
                    value={progressPercent ?? undefined}
                  />
                </div>
              )}

              {actionError && (
                <div className="rounded-xl border border-red-500/35 bg-red-500/10 p-3 text-xs font-medium leading-normal text-red-400 dark:text-red-300">
                  {actionError}
                </div>
              )}

              <p className="text-2xs leading-relaxed text-muted-foreground/70">
                {isGraphDocument
                  ? "Pressing Import restores the graph document exactly as saved."
                  : <>Pressing Import {origin === "folder"
                  ? "opens your folder picker, then builds the graph."
                  : "builds the graph with the options above."}</>}
              </p>
          </div>
        </DialogBody>

        {(step === 2 || step === 3) && (
          <p className="pb-1 text-right text-2xs text-muted-foreground/60">
            Press <kbd>Enter</kbd> to {step === 2 ? "continue" : "import"}
          </p>
        )}

        <DialogFooter className="mt-2 flex w-full flex-row items-center justify-end gap-3 border-t border-border/20 pt-4">
          {step === 1 && (
            <>
              <Button
                variant="outline"
                size="default"
                onClick={() => handleOpenChange(false)}
                className="h-10 flex-1 border-border/80 text-xs font-medium text-foreground hover:bg-muted/50 sm:flex-initial"
              >
                Cancel
              </Button>
              <Button
                size="default"
                onClick={() => setStep(3)}
                disabled={!isSourceReady(source)}
                className="h-10 flex-1 gap-1.5 text-xs font-medium sm:flex-initial"
              >
                Continue
                <ArrowRight className="h-4 w-4" />
              </Button>
            </>
          )}

          {step === 2 && (
            <>
              <Button
                variant="outline"
                size="default"
                onClick={() => setStep(3)}
                className="h-10 flex-1 gap-1.5 border-border/80 text-xs font-medium text-foreground hover:bg-muted/50 sm:flex-initial"
              >
                <ArrowLeft className="h-4 w-4" />
                Back
              </Button>
              <Button
                size="default"
                onClick={() => setStep(3)}
                className="h-10 flex-1 gap-1.5 text-xs font-medium sm:flex-initial"
              >
                Continue
                <ArrowRight className="h-4 w-4" />
              </Button>
            </>
          )}

          {step === 3 && (
            <>
              <Button
                variant="outline"
                size="default"
                onClick={() => setStep(1)}
                disabled={importing}
                className="h-10 flex-1 gap-1.5 border-border/80 text-xs font-medium text-foreground hover:bg-muted/50 sm:flex-initial"
              >
                <ArrowLeft className="h-4 w-4" />
                Back
              </Button>
              <Button
                variant="ghost"
                size="default"
                onClick={() => setStep(2)}
                disabled={importing}
                className="h-10 flex-1 gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground sm:flex-initial"
              >
                Options
              </Button>
              <Button
                size="default"
                onClick={handleImport}
                disabled={importing}
                className="h-10 flex-1 gap-1.5 text-xs font-medium sm:flex-initial"
              >
                {importing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
                {importing ? "Importing..." : origin === "folder" ? "Choose folder" : "Import"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}