// Auto-organize into folders by tag or by type (T-273).
// One store action: the plan comes from lib/fewer/autoOrganize.ts (pure), the
// ops are pushed as ONE history entry so Ctrl+Z reverts the whole run.
import { v4 as uuid } from "uuid";
import type { FewerEdge, FewerNode, HistoryOp } from "@/lib/fewer/types";
import { edgeTypeFromStyle } from "@/lib/fewer/types";
import { sortEdges } from "@/lib/fewer/importMerge";
import { applySearchHighlight } from "../../searchHighlight";
import {
  planAutoOrganize,
  type AutoOrganizeBy,
  type AutoOrganizeResult,
} from "@/lib/fewer/autoOrganize";

export function buildOrganizeMethods(set: any, get: any) {
  return {
    /**
     * Organize leaf cards into folders by tag or by file type (T-273).
     *
     * Scope is the selection when there is one, otherwise every leaf card.
     * Each group gets a folder named after it (an existing folder with that
     * name under the same parent is reused), then the cards move in. Folders
     * and untagged cards are left where they are. Every change is recorded as
     * one history entry (`add-node` per new folder, then `remove-edges` +
     * `connect` per move, the shape `moveNode` already emits), so a single
     * Ctrl+Z restores the graph: no new HistoryOp kind, no table to extend.
     */
    autoOrganizeGraph: (by: AutoOrganizeBy): AutoOrganizeResult => {
      const { nodes, edges, tags, selectedNodeIds, searchQuery, nodeWidth, nodeHeight } = get();
      const plan = planAutoOrganize(nodes, edges, tags, { by, selectedIds: selectedNodeIds });
      const empty = { ok: false, moved: 0, folders: 0, unscoped: plan.unscoped };
      if (plan.moves.length === 0) {
        return { ...empty, reason: plan.unscoped > 0 ? "no tag or type to group by" : "already organized" };
      }

      const ops: HistoryOp[] = [];
      let workNodes: FewerNode[] = [...nodes];
      let workEdges: FewerEdge[] = [...edges];
      const folderIdByKey = new Map<string, string>();
      let created = 0;

      for (const folder of plan.folders) {
        if (folder.existingId) {
          folderIdByKey.set(folder.key, folder.existingId);
          continue;
        }
        const parent = folder.parentId ? workNodes.find((n) => n.id === folder.parentId) ?? null : null;
        const id = `n-org-${uuid().slice(0, 8)}`;
        const path = parent ? `${parent.data.path}/${folder.label}` : folder.label;
        // Below the parent (or the top-left corner), nudged clear of cards; the
        // per-folder step keeps two new folders from landing on each other
        // because _findFreePositionForBounds only knows the pre-organize nodes.
        const baseX = (parent ? parent.position.x + 30 : 0) + created * (nodeWidth + 12);
        const baseY = parent ? parent.position.y + 80 : 0;
        const folderNode: FewerNode = {
          id,
          type: "folder",
          position: get()._findFreePositionForBounds(baseX, baseY, nodeWidth, nodeHeight),
          data: {
            label: folder.label,
            path,
            type: "folder",
            size: 0,
            depth: parent ? (parent.data.depth ?? 0) + 1 : 0,
            isRoot: folder.parentId === null,
          },
          style: { width: nodeWidth, height: nodeHeight, minHeight: undefined },
        };
        const folderEdge: FewerEdge | null = folder.parentId
          ? ({
              id: `e-${folder.parentId}-${id}`,
              source: folder.parentId,
              target: id,
              type: edgeTypeFromStyle(get().edgeStyle),
            } as FewerEdge)
          : null;
        ops.push({ type: "add-node", node: folderNode, edge: folderEdge });
        workNodes = [...workNodes, folderNode];
        if (folderEdge) workEdges = [...workEdges, folderEdge];
        folderIdByKey.set(folder.key, id);
        created++;
      }

      let moved = 0;
      for (const move of plan.moves) {
        const targetId = folderIdByKey.get(move.key);
        const target = targetId ? workNodes.find((n) => n.id === targetId) : undefined;
        const card = workNodes.find((n) => n.id === move.nodeId);
        if (!target || !card) continue;
        const oldEdge = workEdges.find((e) => e.target === card.id);
        if (oldEdge && oldEdge.source === target.id) continue;
        const full = card.data.extension ? `${card.data.label}.${card.data.extension}` : card.data.label;
        const oldPath = card.data.path;
        const newPath = `${target.data.path}/${full}`;
        const newEdge = {
          id: `e-${target.id}-${card.id}`,
          source: target.id,
          target: card.id,
          type: edgeTypeFromStyle(get().edgeStyle),
        } as FewerEdge;
        // Leaves only: the card has no descendants, so its path is the only one
        // that moves. Mirrors moveNode's surgery (path + isRoot, edge swap).
        workNodes = workNodes.map((n) =>
          n.id === card.id ? { ...n, data: { ...n.data, path: newPath, isRoot: false } } : n,
        );
        if (oldEdge) {
          workEdges = workEdges.filter((e) => e.id !== oldEdge.id);
          ops.push({ type: "remove-edges", edges: [oldEdge] });
        }
        workEdges = [...workEdges, newEdge];
        ops.push({
          type: "connect",
          edge: newEdge,
          prevPaths: [{ nodeId: card.id, path: oldPath }],
          nextPaths: [{ nodeId: card.id, path: newPath }],
        });
        moved++;
      }

      if (moved === 0) return { ...empty, folders: created, reason: "already organized" };

      get().pushOp(ops);
      set({
        nodes: applySearchHighlight(workNodes, searchQuery, get().categoryFilter),
        edges: sortEdges(workEdges, workNodes),
        graphVersion: get().graphVersion + 1,
      });
      return { ok: true, moved, folders: created, unscoped: plan.unscoped };
    },
  };
}
