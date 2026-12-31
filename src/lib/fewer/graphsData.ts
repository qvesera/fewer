// Graph save/load data access (T-089 / #301). One interface, one backend:
//   - cloud: the existing /api/graphs fetches (web app, unchanged behavior)
// The SavedGraphsPanel talks only to this interface, so a future backend swap
// stays here and not spread across the component.
import type { SavedGraph, SavedGraphData, SharedGraph } from "./savedGraphs";
import { buildGraphSaveBody } from "./savedGraphsModel";
import { e2eeState, openGraphData, refreshE2ee, sealGraphData } from "./e2eeKeys";
import { isEnvelope } from "./e2ee";
import type { GraphInvite, GraphMember, MemberRole } from "./memberModel";

export interface GraphSaveInput {
  /** Existing graph id to update in place, or null for a new save. */
  id: string | null;
  name: string;
  data: SavedGraphData;
}

/** What POST /api/graphs answers with: the row as stored (an encrypted save
 *  returns the envelope, so only the identity fields are safe to reuse). */
export interface GraphSaveResult {
  id: string;
  name: string;
  updated_at?: string;
}

/** What GET /api/graphs/[id]/members answers. `me` is the caller's own id, so
 *  the panel can leave a shared graph without knowing its own account id. */
export interface MembersPayload {
  role: MemberRole | null;
  me?: string | null;
  members: GraphMember[];
  invites: GraphInvite[];
}

export interface GraphsBackend {
  /** The live saved graphs AND the graphs other accounts shared with the
   *  caller, from ONE request: `GET /api/graphs` answers `{ graphs, shared }`
   *  (T-413: it used to be two identical GETs). */
  listAll(): Promise<{ graphs: SavedGraph[]; shared: SharedGraph[] }>;
  /** Rows in Trash: deleted in the last 30 days, restorable (T-283). */
  listTrash(): Promise<SavedGraph[]>;
  /** Create or update a saved graph. Resolves with the stored row's identity so
   *  the caller can remember which directory the canvas now maps to. */
  save(input: GraphSaveInput): Promise<GraphSaveResult>;
  /** Move to Trash (soft delete in the cloud backend). */
  remove(id: string): Promise<void>;
  /** Bring a trashed graph back into the live list. */
  restore(id: string): Promise<void>;
  setFavorite(id: string, isFavorite: boolean): Promise<void>;
  /** Owner: invite an address with a role (T-370). An encrypted graph needs the
   *  encoded graph key so the invite link can carry it (T-371). */
  inviteMember(graphId: string, email: string, role: MemberRole, graphKey?: string | null): Promise<void>;
  /** Owner or member: who is in the graph, and the caller's own role. */
  listMembers(graphId: string): Promise<MembersPayload>;
  /** Owner: change a member's role. */
  setMemberRole(graphId: string, userId: string, role: MemberRole): Promise<void>;
  /** Owner removes a member, or a member leaves (same route). */
  removeMember(graphId: string, userId: string): Promise<void>;
  /** Owner: revoke a pending invite by its token. */
  revokeInvite(graphId: string, token: string): Promise<void>;
  /** Member: drop your own membership of a shared graph. */
  leaveShared(graphId: string): Promise<void>;
}

/** Make sure the E2EE status is known before touching payloads, so a save never
 *  races the key fetch (and a locked account never writes plaintext over
 *  ciphertext). */
async function ensureE2eeKnown(): Promise<void> {
  if (e2eeState().status === "unknown") await refreshE2ee();
}

/** One `GET /api/graphs` carries both lists (`graphs` and `shared`). */
async function cloudListAll(): Promise<{ graphs: SavedGraph[]; shared: SharedGraph[] }> {
  await ensureE2eeKnown();
  const res = await fetch("/api/graphs");
  if (res.status === 401) return { graphs: [], shared: [] };
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || `Failed to load (${res.status})`);
  const graphs = Array.isArray(json.graphs) ? (json.graphs as SavedGraph[]) : [];
  const shared = Array.isArray(json.shared) ? (json.shared as SharedGraph[]) : [];
  return {
    graphs: await openRows(graphs),
    shared: (await openRows(shared)) as SharedGraph[],
  };
}

async function cloudListTrash(): Promise<SavedGraph[]> {
  await ensureE2eeKnown();
  const res = await fetch("/api/graphs?trash=1");
  if (res.status === 401) return [];
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || `Failed to load (${res.status})`);
  const graphs = Array.isArray(json.graphs) ? (json.graphs as SavedGraph[]) : [];
  return openRows(graphs);
}

/** Encrypted rows are opened here (owner or member, in-browser). A locked
 *  session cannot read them: the row keeps its metadata but is flagged so the
 *  panel refuses to load or share it instead of showing an empty graph. */
async function openRows<T extends SavedGraph>(graphs: T[]): Promise<T[]> {
  const out: T[] = [];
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

/** JSON fetch for the membership routes: throws the API's error message. */
async function memberFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
  });
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}

export function cloudGraphsBackend(): GraphsBackend {
  return {
    listAll: () => cloudListAll(),
    listTrash: () => cloudListTrash(),
    async save({ id, name, data }) {
      await ensureE2eeKnown();
      // A locked session has no key: writing now would replace ciphertext with
      // plaintext, so refuse instead of silently downgrading the row.
      if (e2eeState().status === "locked") {
        throw new Error(
          "Saved graphs are encrypted. Unlock end-to-end encryption in Settings → Account to save.",
        );
      }
      const payload = await sealGraphData(data, "saved_graphs", id);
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
      const graph = (json as { graph?: GraphSaveResult }).graph;
      if (!graph?.id) throw new Error("Save failed (no graph id returned)");
      return graph;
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
    async inviteMember(graphId, email, role, graphKey?: string | null) {
      await memberFetch(`/api/graphs/${graphId}/members`, {
        method: "POST",
        body: JSON.stringify({ email, role, graph_key: graphKey ?? undefined }),
      });
    },
    listMembers(graphId) {
      return memberFetch<MembersPayload>(`/api/graphs/${graphId}/members`);
    },
    async setMemberRole(graphId, userId, role) {
      await memberFetch(`/api/graphs/${graphId}/members/${userId}`, {
        method: "PATCH",
        body: JSON.stringify({ role }),
      });
    },
    async removeMember(graphId, userId) {
      await memberFetch(`/api/graphs/${graphId}/members/${userId}`, { method: "DELETE" });
    },
    async revokeInvite(graphId, token) {
      await memberFetch(`/api/graphs/${graphId}/invites/${token}`, { method: "DELETE" });
    },
    async leaveShared(graphId) {
      // The members listing knows the caller's own id (`me`), so leaving needs
      // no account lookup in the panel.
      const payload = await memberFetch<MembersPayload>(`/api/graphs/${graphId}/members`);
      if (!payload.me) throw new Error("Leave failed");
      await memberFetch(`/api/graphs/${graphId}/members/${payload.me}`, { method: "DELETE" });
    },
  };
}

/** Backend for the current context. */
export function getGraphsBackend(): GraphsBackend {
  return cloudGraphsBackend();
}
