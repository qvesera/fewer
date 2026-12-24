"use client";
// Rules slice: the account-scoped automation rule sets (T-272). State only;
// the engine is lib/fewer/rules.ts and the panel that edits them lands in
// child 3. Writes go through sanitizeRuleSets so the store can never hold a
// shape the settings sync or the engine would choke on.
import type { StateCreator } from "zustand";
import type { GraphState } from "./types";
import { sanitizeRuleSets, type RuleSet } from "@/lib/fewer/rules";

export type RulesSliceCreator = StateCreator<
  GraphState,
  [],
  [],
  {
    ruleSets: RuleSet[];
    setRuleSets: (next: unknown) => void;
  }
>;

export const createRulesSlice: RulesSliceCreator = (set) => ({
  ruleSets: [],
  setRuleSets: (next) => set({ ruleSets: sanitizeRuleSets(next) }),
});
