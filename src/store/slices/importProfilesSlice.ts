"use client";
// Import profiles slice: the account-scoped custom import profiles (T-420).
// State only; the document and sanitizing live in lib/fewer/importProfileDoc.ts
// and the picker that edits them is components/fewer/ImportProfilesDialog.tsx.
// Writes go through sanitizeImportProfiles, and a list too big for the synced
// settings payload is refused instead of trimmed behind the user's back.
import type { StateCreator } from "zustand";
import type { GraphState } from "./types";
import {
  importProfilesOverBudget,
  sanitizeImportProfiles,
  type CustomImportProfile,
} from "@/lib/fewer/importProfileDoc";

/** What a custom-profile write did: `ok: false, overBudget: true` means the
 *  list was refused (the store keeps what it had) because it would not fit the
 *  sync payload budget. */
export interface ImportProfilesWriteResult {
  ok: boolean;
  overBudget: boolean;
  importProfiles: CustomImportProfile[];
}

export type ImportProfilesSliceCreator = StateCreator<
  GraphState,
  [],
  [],
  {
    importProfiles: CustomImportProfile[];
    setImportProfiles: (next: unknown) => ImportProfilesWriteResult;
  }
>;

export const createImportProfilesSlice: ImportProfilesSliceCreator = (set) => ({
  importProfiles: [],
  setImportProfiles: (next) => {
    const importProfiles = sanitizeImportProfiles(next, { enforceBudget: false });
    if (importProfilesOverBudget(importProfiles)) {
      return { ok: false, overBudget: true, importProfiles };
    }
    set({ importProfiles });
    return { ok: true, overBudget: false, importProfiles };
  },
});
