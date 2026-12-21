// Graph save/load data access (T-089 / #301). One interface, one backend:
//   - cloud: the existing /api/graphs fetches (web app, unchanged behavior)
// The SavedGraphsPanel talks only to this interface, so a future backend swap
// stays here and not spread across the component.
import type { SavedGraph, SavedGraphData } from "./savedGraphs";
import { buildGraphSaveBody } from "./savedGraphsModel";
import { e2eeState, openGraphData, refreshE2ee, sealGraphData } from "./e2eeKeys";
import { isEnvelope } from "./e2ee";

export interface GraphSaveInput {
  /** Existing graph id to update in place, or null for a new save. */
  id: string | null;
  name: string;
  data: SavedGraphData;
}

export interface GraphsBackend {
  list(): Promise<SavedGraph[]>;
  /** Rows in Trash: deleted in the last 30 days, restorable (T-283). */
  listTrash(): Promise<SavedGraph[]>;
  save(input: GraphSaveInput): Promise<void>;
  /** Move to Trash (soft delete in the cloud backend). */
  remove(id: string): Promise<void>;
  /** Bring a trashed graph back into the live list. */
  restore(id: string): Promise<void>;
  setFavorite(id: string, isFavorite: boolean): Promise<void>;
}

/** Make sure the E2EE status is known before touching payloads, so a save never
 *  races the key fetch (and a locked account never writes plaintext over
 *  ciphertext). */
async function ensureE2eeKnown(): Promise<void> {
  if (e2eeState().status === "unknown") await refreshE2ee();
}

async function cloudList(trash = false): Promise<SavedGraph[]> {
  await ensureE2eeKnown();
  const res = await fetch(trash ? "/api/graphs?trash=1" : "/api/graphs");
  if (res.status === 401) return [];
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || `Failed to load (${res.status})`);
  const graphs = Array.isArray(json.graphs) ? (json.graphs as SavedGraph[]) : [];
  // Encrypted rows are opened here (owner-only, in-browser). A locked session
  // cannot read them: the row keeps its metadata but is flagged so the panel
  // refuses to load or share it instead of showing an empty graph.
  const out: SavedGraph[] = [];
  for (const graph of graphs) {
    const data = await openGraphData(graph.data);
    if (data == null) {
      out.push({ ...graph, data: { nodes: [], edges: [] }, locked: true });
      continue;
    }
    out.push({ ...graph, data: data as SavedGraphData });
  }
  return out;
}

export function cloudGraphsBackend(): GraphsBackend {
  return {
    list: () => cloudList(false),
    listTrash: () => cloudList(true),
    async save({ id, name, data }) {
      await ensureE2eeKnown();
      // A locked session has no key: writing now would replace ciphertext with
      // plaintext, so refuse instead of silently downgrading the row.
      if (e2eeState().status === "locked") {
        throw new Error(
          "Saved graphs are encrypted. Unlock end-to-end encryption in Settings → Account to save.",
        );
      }
      const payload = await sealGraphData(data);
      // Encrypted payloads have no readable nodes server-side, so the version
      // row gets the count from here. Plaintext stays byte-identical to before
      // (the server counts those itself).
      const nodeCount =
        isEnvelope(payload) && Array.isArray(data.nodes) ? data.nodes.length : undefined;
      const res = await fetch("/api/graphs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildGraphSaveBody(name, payload, id, nodeCount)),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Save failed (${res.status})`);
    },
    async remove(id) {
      const res = await fetch(`/api/graphs/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Delete failed");
    },
    async restore(id) {
      const res = await fetch(`/api/graphs/${id}/restore`, { method: "POST" });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error || "Restore failed");
      }
    },
    async setFavorite(id, is_favorite) {
      const res = await fetch(`/api/graphs/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_favorite }),
      });
      if (!res.ok) throw new Error("Pin failed");
    },
  };
}

/** Backend for the current context. */
export function getGraphsBackend(): GraphsBackend {
  return cloudGraphsBackend();
}
