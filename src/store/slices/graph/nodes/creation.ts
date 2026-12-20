// Node creation, position finding, duplicate, move.
// Split from nodes.ts: verbatim method bodies, wrapped in builder.
import { categorizeByExtension, getFileExtension } from "@/lib/fewer/categorize";
import { getDescendants, isAncestor, selectionRoots } from "@/lib/fewer/validation";
import { applySearchHighlight } from "../../searchHighlight";
import { fullName } from "@/lib/fewer/nodeName";
import type { FewerNode, FewerEdge } from "@/lib/fewer/types";
import { v4 as uuid } from "uuid";
import { edgeTypeFromStyle } from "@/lib/fewer/types";
import { sortEdges } from "@/lib/fewer/importMerge";
import { cardRect, findClearSpot } from "@/lib/fewer/creationPosition";
import { needsLayoutDerivation, offsetForNewCard, storePositionFromView } from "@/lib/fewer/viewState";
import type { HistoryOp } from "@/lib/fewer/types";

/**
 * The per-view position entries newly inserted cards need, or `null` when no
 * view needs one (T-345, T-347).
 *
 * Every graph pane paints from its own `positions` map once the user has
 * dragged a card in it (the first drag seeds the whole painted set), and
 * `applyViewPositions` leaves a card the map lacks at the shared store
 * position, which is the primary view's coordinate. So a card created, pasted,
 * duplicated or expanded from disk in one pane used to show up in another pane
 * at the primary's coordinate, next to none of its siblings.
 *
 * Two views are deliberately left alone:
 * - a view with no map: the shared layout (or its own derived one) already
 *   places the cards correctly;
 * - a view that derives its own layout (`needsLayoutDerivation`, or a collapsed
 *   group, which can force a pass on its own): pinning a coordinate into its
 *   map would override the layout pass and put the card in the wrong slot,
 *   which is what #205 left behind when the creating pane happened to be the
 *   active one.
 *
 * The inserted block is translated into each view's space as a unit
 * (`offsetForNewCard`), so a pasted subtree keeps its internal geometry, then
 * nudged against THAT view's arrangement, so it never lands on a card the view
 * has dragged somewhere else.
 */
export function newNodesPositionsForViews(
  get: any,
  args: {
    /** The nodes just inserted, positioned in store space. */
    newNodes: any[];
    /** Card the block was placed relative to: parent, wrapped card, source. */
    anchorId: string | null;
    /** Nodes BEFORE the insert: the nudge must not see the new cards themselves. */
    priorNodes: any[];
    /**
     * Nudge the block clear of the view's cards (default). A duplicate is placed
     * +40/+40 over its source on purpose, in the store as well, so it opts out:
     * otherwise the pane would push it away from the card it was copied from.
     */
    nudge?: boolean;
  },
): Record<string, any> | null {
  if (args.newNodes.length === 0) return null;
  const state = get();
  const viewSettings: Record<string, any> = state.viewSettings ?? {};
  const storePositions = new Map<string, { x: number; y: number }>(
    args.priorNodes.map((n: any) => [n.id, n.position] as const),
  );
  const fileIds = args.priorNodes
    .filter((n: any) => n.data.type === "file")
    .map((n: any) => n.id);
  const dimsOf = (n: any) => ({
    w: Number(n.style?.width ?? state.nodeWidth),
    h: Number(n.style?.height ?? (n.data.type === "folder" ? state.nodeHeight : 58)),
  });
  // The inserted block's box in store space: one nudge moves the whole subtree.
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const n of args.newNodes) {
    const { w, h } = dimsOf(n);
    minX = Math.min(minX, n.position.x);
    minY = Math.min(minY, n.position.y);
    maxX = Math.max(maxX, n.position.x + w);
    maxY = Math.max(maxY, n.position.y + h);
  }
  const boundsW = maxX - minX;
  const boundsH = maxY - minY;
  const anchorNode = args.anchorId ? args.priorNodes.find((n: any) => n.id === args.anchorId) : null;
  let next: Record<string, any> | null = null;
  for (const leafId of Object.keys(viewSettings)) {
    const vs = viewSettings[leafId];
    const positions = vs?.positions;
    if (!positions) continue;
    if ((vs.collapsedGroupIds?.length ?? 0) > 0) continue;
    if (needsLayoutDerivation(vs, { direction: state.direction, hiddenIds: state.hiddenIds ?? [] }, fileIds)) continue;
    const offset = offsetForNewCard(positions, storePositions, args.anchorId);
    if (!offset) continue;
    const baseX = minX + offset.x;
    const baseY = minY + offset.y;
    // This view's arrangement: its own map over the store, same overlay
    // GraphCanvas paints with.
    const viewNodes = args.priorNodes.map((n: any) => {
      const pos = positions[n.id];
      return pos && (pos.x !== n.position.x || pos.y !== n.position.y) ? { ...n, position: pos } : n;
    });
    const anchorPos = args.anchorId ? positions[args.anchorId] : undefined;
    const anchorDims = anchorNode ? dimsOf(anchorNode) : null;
    const placed = args.nudge === false
      ? { x: baseX, y: baseY }
      : get()._findCreationPosition(
        baseX, baseY, boundsW, boundsH,
        anchorPos && anchorDims ? anchorPos.x + anchorDims.w / 2 : baseX + boundsW / 2,
        anchorPos && anchorDims ? anchorPos.y + anchorDims.h / 2 : baseY + boundsH / 2,
        viewNodes,
      );
    const dx = placed.x - baseX;
    const dy = placed.y - baseY;
    const nextPositions = { ...positions };
    for (const n of args.newNodes) {
      nextPositions[n.id] = { x: n.position.x + offset.x + dx, y: n.position.y + offset.y + dy };
    }
    next = next ?? { ...viewSettings };
    next[leafId] = { ...vs, positions: nextPositions };
  }
  return next;
}

export function buildCreationMethods(_set: any, get: any) {
  return {
    /**
     * A point a canvas measured, in store coordinates (T-346).
     *
     * Every drop, handle-drag and mouse position arrives tagged with the view's
     * id: `screenToFlowPosition` answers in THAT canvas's space, and a pane with
     * its own card positions paints elsewhere than the store has them. Convert
     * once here, where `nodes` and `viewSettings` are already in hand, so no
     * consumer has to know which pane a coordinate came from and no pointer
     * handler pays for the scan.
     */
    _resolveViewPoint(point?: { x: number; y: number; viewId?: string }) {
      if (!point || !point.viewId) return point;
      const { nodes, viewSettings } = get();
      const positions = viewSettings?.[point.viewId]?.positions;
      // No map: this pane paints the store layout, so the point already is one.
      if (!positions) return { x: point.x, y: point.y };
      const storePositions = new Map<string, { x: number; y: number }>(
        nodes.map((n: any) => [n.id, n.position] as const),
      );
      return storePositionFromView(point, positions, storePositions);
    },
    _findFreePositionForBounds(baseX: number, baseY: number, boundsWidth: number, boundsHeight: number) {
      const { nodes, nodeWidth, nodeHeight } = get();
      const PADDING = 12;
      let x = baseX, y = baseY, attempts = 0;
      while (attempts < 50) {
        const overlapping = nodes.some((n: any) => {
          const nw = n.style?.width ?? nodeWidth;
          const nh = n.data.type === "folder" ? (n.style?.height ?? nodeHeight) : 60;
          return !(x + boundsWidth + PADDING < n.position.x || x > n.position.x + Number(nw) + PADDING || y + boundsHeight + PADDING < n.position.y || y > n.position.y + Number(nh) + PADDING);
        });
        if (!overlapping) break; x += boundsWidth + PADDING; if (x > baseX + boundsWidth * 3) { x = baseX; y += boundsHeight + PADDING; } attempts++;
      }
      return { x, y };
    },
    _findCreationPosition(baseX: number, baseY: number, boundsW: number, boundsH: number, originX: number | null, originY: number | null, nodeSource?: any[]) {
      const { nodes: storeNodes, nodeWidth, nodeHeight, hiddenIds, autoHiddenIds } = get();
      // `nodeSource` lets a caller measure against a view's own arrangement (its
      // per-view positions over the store nodes) instead of the shared one: a
      // card created for a dock pane has to miss the cards THAT pane paints
      // (T-345).
      const nodes = nodeSource ?? storeNodes;
      const hiddenSet = new Set([...hiddenIds, ...autoHiddenIds]);
      const boxes = nodes
        .filter((n: any) => !hiddenSet.has(n.id))
        .map((n: any) => cardRect(n, { width: nodeWidth, height: nodeHeight }));
      return findClearSpot(baseX, baseY, boundsW, boundsH, boxes, { x: originX, y: originY });
    },
    addNode: (parentId: any, label: any, type: any, position?: any) => {
      const { nodes, edges, nodeWidth, nodeHeight, searchQuery } = get();
      const dropAt = get()._resolveViewPoint(position);
      const parent = nodes.find((n: any) => n.id === parentId);
      const ext = type === "file" ? getFileExtension(label) : "";
      const baseLabel = ext ? label.slice(0, -(ext.length + 1)) : label;
      const siblingIds = parentId ? edges.filter((e: any) => e.source === parentId).map((e: any) => e.target) : [];
      const siblingFullNames = new Set(nodes.filter((n: any) => siblingIds.includes(n.id)).map(fullName));
      let finalLabel = ext ? `${baseLabel}.${ext}` : baseLabel;
      if (siblingFullNames.has(finalLabel)) {
        let counter = 1;
        while (siblingFullNames.has(`${baseLabel} (${counter})${ext ? `.${ext}` : ""}`)) counter++;
        finalLabel = `${baseLabel} (${counter})${ext ? `.${ext}` : ""}`;
      }
      const newPath = parent ? `${parent.data.path}/${finalLabel}` : finalLabel;
      const nodeLabel = ext ? finalLabel.slice(0, -(ext.length + 1)) : finalLabel;
      const nh = type === "folder" ? nodeHeight : 58;
      const rawPos = dropAt
        ? { x: dropAt.x - nodeWidth / 2, y: dropAt.y - nh / 2 }
        : parent ? { x: parent.position.x + 30, y: parent.position.y + 80 } : { x: 0, y: 0 };
      const originCx = parent ? parent.position.x + nodeWidth / 2 : rawPos.x + nodeWidth / 2;
      const originCy = parent ? parent.position.y + nodeHeight / 2 : rawPos.y + nh / 2;
      const resolvedPos = dropAt
        ? get()._findCreationPosition(rawPos.x, rawPos.y, nodeWidth, nh, originCx, originCy)
        : get()._findFreePositionForBounds(rawPos.x, rawPos.y, nodeWidth, nh);
      const newNode: FewerNode = { id: `n-new-${Date.now()}`, type, position: resolvedPos, data: { label: nodeLabel, path: newPath, type, extension: ext, category: type === "file" ? categorizeByExtension(ext) : undefined, size: 0, depth: parent ? (parent.data.depth ?? 0) + 1 : 0, isRoot: parentId === null }, style: { width: nodeWidth, height: type === "folder" ? nodeHeight : undefined, minHeight: undefined } };
      const newEdge: { id: string; source: string; target: string; type?: string } | null = parentId ? { id: `e-${parentId}-${newNode.id}`, source: parentId, target: newNode.id, type: edgeTypeFromStyle(get().edgeStyle) } : null;
      const newEdgesUnordered = newEdge ? [...edges, newEdge] : edges;
      const newNodes = [...nodes, newNode];
      const sorted = sortEdges(newEdgesUnordered, newNodes);
      get().pushOp({ type: "add-node", node: newNode, edge: newEdge as FewerEdge | null });
      const viewPositions = newNodesPositionsForViews(get, {
        newNodes: [newNode], anchorId: parentId ?? null, priorNodes: nodes,
      });
      _set({
        nodes: applySearchHighlight(newNodes, searchQuery, get().categoryFilter),
        edges: sorted, graphVersion: get().graphVersion + 1,
        ...(viewPositions ? { viewSettings: viewPositions } : {}),
      });
      return newNode.id;
    },
    addStandaloneNode: (label: any, type: any, position?: any) => {
      const { nodes, edges, nodeWidth, nodeHeight, searchQuery } = get();
      const dropAt = get()._resolveViewPoint(position) ?? { x: 0, y: 0 };
      const trimmed = label.trim() || (type === "folder" ? "New Folder" : "new-file.txt");
      const ext = type === "file" ? getFileExtension(trimmed) : "";
      const baseLabel = ext ? trimmed.slice(0, -(ext.length + 1)) : trimmed;
      const rootNodeLabels = new Set(nodes.filter((n: any) => !edges.some((e: any) => e.target === n.id)).map(fullName));
      let finalLabel = ext ? `${baseLabel}.${ext}` : baseLabel;
      if (rootNodeLabels.has(finalLabel)) {
        let counter = 1;
        while (rootNodeLabels.has(`${baseLabel} (${counter})${ext ? `.${ext}` : ""}`)) counter++;
        finalLabel = `${baseLabel} (${counter})${ext ? `.${ext}` : ""}`;
      }
      const nodeLabel = ext ? finalLabel.slice(0, -(ext.length + 1)) : finalLabel;
      const nh = type === "folder" ? nodeHeight : 58;
      const resolvedPos = get()._findCreationPosition(dropAt.x, dropAt.y, nodeWidth, nh);
      const newNode: FewerNode = { id: `n-${uuid().slice(0, 8)}`, type, position: resolvedPos, data: { label: nodeLabel, path: finalLabel, type, extension: ext, category: type === "file" ? categorizeByExtension(ext) : undefined, size: 0, depth: 0, isRoot: true }, style: { width: nodeWidth, height: type === "folder" ? nodeHeight : undefined, minHeight: undefined } };
      const newNodes = [...nodes, newNode];
      get().pushOp({ type: "add-node", node: newNode, edge: null });
      const viewPositions = newNodesPositionsForViews(get, {
        newNodes: [newNode], anchorId: null, priorNodes: nodes,
      });
      _set({
        nodes: applySearchHighlight(newNodes, searchQuery, get().categoryFilter),
        graphVersion: get().graphVersion + 1,
        ...(viewPositions ? { viewSettings: viewPositions } : {}),
      });
      return newNode.id;
    },
    addParentNode: (nodeId: any, label?: any, position?: any) => {
      const { nodes, edges, searchQuery, nodeWidth, nodeHeight } = get();
      const dropAt = get()._resolveViewPoint(position);
      const node = nodes.find((n: any) => n.id === nodeId);
      if (!node) return { ok: false, reason: "Node not found." };
      const oldEdge = edges.find((e: any) => e.target === nodeId);
      const oldParent = oldEdge ? nodes.find((n: any) => n.id === oldEdge.source) : null;
      const trimmed = (label || node.data.label).trim();
      if (!trimmed) return { ok: false, reason: "Name cannot be empty." };
      const siblingIds = oldParent ? edges.filter((e: any) => e.source === oldParent.id).map((e: any) => e.target) : null;
      const siblingFullNames = siblingIds
        ? new Set(nodes.filter((n: any) => n.id !== nodeId && siblingIds.includes(n.id)).map(fullName))
        : new Set(nodes.filter((n: any) => n.id !== nodeId && !edges.some((e: any) => e.target === n.id)).map(fullName));
      if (siblingFullNames.has(trimmed)) return { ok: false, reason: `A node named "${trimmed}" already exists here.` };
      const newPath = oldParent ? `${oldParent.data.path}/${trimmed}` : trimmed;
      const edgeType = edgeTypeFromStyle(get().edgeStyle);
      const rawPos = dropAt
        ? { x: dropAt.x - nodeWidth / 2, y: dropAt.y - nodeHeight / 2 }
        : { x: node.position.x - 40, y: node.position.y - 120 };
      const originCx = node.position.x + nodeWidth / 2;
      const originCy = node.position.y + nodeHeight / 2;
      const resolvedPos = dropAt
        ? get()._findCreationPosition(rawPos.x, rawPos.y, nodeWidth, nodeHeight, originCx, originCy)
        : get()._findFreePositionForBounds(rawPos.x, rawPos.y, nodeWidth, nodeHeight);
      const newNode: FewerNode = {
        id: `n-${uuid().slice(0, 8)}`, type: "folder",
        position: resolvedPos,
        data: { label: trimmed, path: newPath, type: "folder", size: 0, depth: oldParent ? (oldParent.data.depth ?? 0) + 1 : 0, isRoot: !oldParent },
        style: { width: nodeWidth, height: nodeHeight, minHeight: undefined },
      };
      const parentEdge: FewerEdge | null = oldParent ? { id: `e-${oldParent.id}-${newNode.id}`, source: oldParent.id, target: newNode.id, type: edgeType } : null;
      const childEdge: FewerEdge = { id: `e-${newNode.id}-${nodeId}`, source: newNode.id, target: nodeId, type: edgeType };
      const nodeFullLabel = node.data.extension ? `${node.data.label}.${node.data.extension}` : node.data.label;
      const oldChildPath = node.data.path;
      const newChildPath = `${newPath}/${nodeFullLabel}`;
      const isFolder = node.data.type === "folder";
      const descendantIds = isFolder ? getDescendants(nodeId, edges) : [];
      const changedNodeIds = [nodeId, ...descendantIds];
      const prevPaths = changedNodeIds.map((nid: any) => ({ nodeId: nid, path: nodes.find((n: any) => n.id === nid)?.data.path ?? "" })).filter((p: any) => p.path !== "");
      const nextPaths = changedNodeIds.map((nid: any) => {
        if (nid === nodeId) return { nodeId: nid, path: newChildPath };
        const d = nodes.find((n: any) => n.id === nid);
        return { nodeId: nid, path: d ? d.data.path.replace(oldChildPath, newChildPath) : "" };
      }).filter((p: any) => p.path !== "");
      const updatedNodes = nodes.map((n: any) => {
        if (n.id === nodeId) return { ...n, data: { ...n.data, path: newChildPath, isRoot: false } };
        if (descendantIds.includes(n.id) && n.data.path.startsWith(oldChildPath)) return { ...n, data: { ...n.data, path: n.data.path.replace(oldChildPath, newChildPath) } };
        return n;
      });
      let nextEdges = oldEdge ? edges.filter((e: any) => e.id !== oldEdge.id) : edges;
      nextEdges = [...nextEdges, ...(parentEdge ? [parentEdge] : []), childEdge];
      nextEdges = sortEdges(nextEdges, [...updatedNodes, newNode]);
      const ops: HistoryOp[] = [{ type: "add-node", node: newNode, edge: parentEdge }];
      if (oldEdge) ops.push({ type: "remove-edges", edges: [oldEdge] });
      ops.push({ type: "connect", edge: childEdge, prevPaths, nextPaths });
      get().pushOp(ops);
      // The new folder wraps `nodeId`, so that card is the anchor: in a view
      // that has moved it, the folder has to appear above where THAT view
      // paints it, not above the shared position (T-345).
      const viewPositions = newNodesPositionsForViews(get, {
        newNodes: [newNode], anchorId: nodeId, priorNodes: nodes,
      });
      _set({
        nodes: applySearchHighlight([...updatedNodes, newNode], searchQuery, get().categoryFilter),
        edges: nextEdges, graphVersion: get().graphVersion + 1, selectedNodeIds: [newNode.id],
        ...(viewPositions ? { viewSettings: viewPositions } : {}),
      });
      return { ok: true, id: newNode.id };
    },
    /**
     * Give every pane that keeps its own arrangement entries for nodes inserted
     * outside the creation actions: paste, duplicate and expand-from-disk all
     * append rule-built subtrees straight into `nodes`, so without this they
     * paint at the primary view's coordinate in every docked pane (T-347).
     *
     * One store write, one `graphVersion` bump, however many panes and nodes.
     */
    placeNewNodesInViews: (newNodes: any[], anchorId: string | null) => {
      if (!newNodes || newNodes.length === 0) return;
      const ids = new Set(newNodes.map((n: any) => n.id));
      const priorNodes = get().nodes.filter((n: any) => !ids.has(n.id));
      const viewPositions = newNodesPositionsForViews(get, { newNodes, anchorId, priorNodes });
      if (viewPositions) _set({ viewSettings: viewPositions, graphVersion: get().graphVersion + 1 });
    },
    /**
     * Move a whole drag set under a folder (or to the top level) from a drop
     * (T-363). One card keeps `reparentNodeToDrop` and its per-card copy; two or
     * more go through `parentNodesTo` / `unparentNodes`, which already act on a
     * selection in one undo step and skip the cards that cannot travel.
     *
     * The group keeps the arrangement it had in the pane it was dropped into,
     * anchored on the card that was dragged: that card lands under the pointer
     * and every other moved card keeps its offset from it. Positions are written
     * once, batched, so this stays a single store write.
     */
    reparentNodesToDrop: (
      ids: string[],
      targetFolderId: string | null,
      point?: { x: number; y: number; viewId?: string },
    ) => {
      const unique = Array.from(new Set(ids.filter((id: string) => typeof id === "string" && id !== "")));
      if (unique.length === 0) return { ok: false, reason: "Nothing to move." };
      if (unique.length === 1) return get().reparentNodeToDrop(unique[0], targetFolderId, point);

      const { nodes, edges, nodeWidth, nodeHeight } = get();
      const byId = new Map<string, any>(nodes.map((n: any) => [n.id, n] as const));
      const target = targetFolderId ? byId.get(targetFolderId) : null;
      if (targetFolderId && !target) return { ok: false, reason: "That folder is no longer here." };
      if (target && target.data.type !== "folder") return { ok: false, reason: "Cards can only go inside a folder." };
      if (targetFolderId && unique.includes(targetFolderId)) {
        return { ok: false, reason: "A folder cannot go inside itself." };
      }
      const roots = selectionRoots(unique, edges);
      if (targetFolderId && roots.some((id) => isAncestor(id, targetFolderId, edges))) {
        return { ok: false, reason: "A folder cannot go inside its own contents." };
      }
      const parentOf = new Map(edges.map((e: any) => [e.target, e.source] as const));

      let movedIds: string[];
      if (targetFolderId) {
        const result = get().parentNodesTo(unique, targetFolderId);
        movedIds = result?.movedIds ?? [];
        if (movedIds.length === 0) {
          return { ok: false, reason: result?.reason ?? "None of the selected cards can be moved there." };
        }
      } else {
        // `unparentNodes` answers with a count, so read the set it will detach
        // from the same roots and the same edge rule it uses.
        movedIds = roots.filter((id) => {
          const parent = parentOf.get(id);
          return parent && parent !== "root";
        });
        if (movedIds.length === 0) return { ok: false, reason: "Already at the top level." };
        get().unparentNodes(unique);
      }

      if (point?.viewId && movedIds.length > 0) {
        const view = point.viewId;
        const positions: Record<string, { x: number; y: number }> = get().viewSettings[view]?.positions ?? {};
        const painted = (id: string) => positions[id] ?? byId.get(id)?.position ?? { x: 0, y: 0 };
        const anchorNode = byId.get(unique[0]);
        const anchorH = anchorNode?.data.type === "folder" ? nodeHeight : 58;
        const base = painted(unique[0]);
        const dx = point.x - nodeWidth / 2 - base.x;
        const dy = point.y - anchorH / 2 - base.y;
        const batch = movedIds.map((id) => {
          const p = painted(id);
          return { id, pos: { x: p.x + dx, y: p.y + dy } };
        });
        get().setNodePositionsBatch(view, batch);
      }

      return { ok: true, moved: movedIds.length, requested: roots.length };
    },
    /**
     * Move one card under a folder (or to the top level) from a drag that
     * ended in another pane (T-354).
     *
     * `moveNode` rewrites the edge and the subtree's paths and records the undo
     * op, but it trusts its caller: dropping a folder into its own descendant
     * would cut that subtree out of the tree. So the guard lives here, and a
     * rejected drop answers with a reason the caller toasts.
     *
     * `point` is the drop, tagged with the view it landed in (T-346): the card
     * stays under the pointer in THAT pane, and every other pane keeps its own
     * arrangement.
     */
    reparentNodeToDrop: (id: string, targetFolderId: string | null, point?: { x: number; y: number; viewId?: string }) => {
      const { nodes, edges, nodeWidth, nodeHeight } = get();
      const node = nodes.find((n: any) => n.id === id);
      if (!node) return { ok: false, reason: "That card is no longer here." };
      if (targetFolderId === id) return { ok: false, reason: "A folder cannot go inside itself." };
      // `moveNode(id)` writes a phantom "root" source for a top-level card.
      const currentParent = edges.find((e: any) => e.target === id)?.source ?? null;
      if (targetFolderId) {
        const target = nodes.find((n: any) => n.id === targetFolderId);
        if (!target) return { ok: false, reason: "That folder is no longer here." };
        if (target.data.type !== "folder") return { ok: false, reason: "Cards can only go inside a folder." };
        if (isAncestor(id, targetFolderId, edges)) return { ok: false, reason: "A folder cannot go inside its own contents." };
        if (currentParent === targetFolderId) return { ok: false, reason: `Already in "${target.data.label}".` };
      } else if (!currentParent || currentParent === "root") {
        return { ok: false, reason: "Already at the top level." };
      }
      get().moveNode(id, targetFolderId ?? null);
      if (point?.viewId) {
        const nh = node.data.type === "folder" ? nodeHeight : 58;
        get().setNodePositionForLeaf(point.viewId, id, { x: point.x - nodeWidth / 2, y: point.y - nh / 2 });
      }
      return { ok: true };
    },
    duplicateNode: (id: string, newParentId: string | null) => {
      return get().addNode(
        newParentId,
        get().nodes.find((n: any) => n.id === id)?.data.label ?? "copy",
        get().nodes.find((n: any) => n.id === id)?.data.type ?? "folder",
      );
    },
    moveNode: (id: string, newParentId: string | null) => {
      const { nodes, edges, searchQuery } = get();
      const node = nodes.find((n: any) => n.id === id);
      if (!node) return;
      const oldEdge = edges.find((e: any) => e.target === id);
      if (oldEdge && oldEdge.source === newParentId) return;
      const edgeType = edgeTypeFromStyle(get().edgeStyle);
      let nextEdges = oldEdge ? edges.filter((e: any) => e.id !== oldEdge.id) : edges;
      const newEdge: any = { id: `e-${newParentId ?? "root"}-${id}`, source: newParentId ?? "root", target: id, type: edgeType };
      nextEdges = [...nextEdges, newEdge];
      const nodeFullLabel = node.data.extension ? `${node.data.label}.${node.data.extension}` : node.data.label;
      const newParent = newParentId ? nodes.find((n: any) => n.id === newParentId) : null;
      const oldPath = node.data.path;
      const newPath = newParent ? `${newParent.data.path}/${nodeFullLabel}` : nodeFullLabel;
      const isFolder = node.data.type === "folder";
      const descIds = isFolder ? getDescendants(id, edges) : [];
      const changedIds = [id, ...descIds];
      const prevPaths = changedIds.map((nid: any) => ({ nodeId: nid, path: nodes.find((n: any) => n.id === nid)?.data.path ?? "" })).filter((p: any) => p.path);
      const nextPaths = changedIds.map((nid: any) => ({ nodeId: nid, path: (nodes.find((n: any) => n.id === nid)?.data.path ?? "").replace(oldPath, newPath) })).filter((p: any) => p.path);
      const updatedNodes = nodes.map((n: any) => {
        if (n.id === id) return { ...n, data: { ...n.data, path: newPath, isRoot: !newParentId } };
        if (descIds.includes(n.id)) return { ...n, data: { ...n.data, path: n.data.path.replace(oldPath, newPath) } };
        return n;
      });
      nextEdges = sortEdges(nextEdges, updatedNodes);
      const ops: HistoryOp[] = [];
      if (oldEdge) ops.push({ type: "remove-edges", edges: [oldEdge] });
      ops.push({ type: "connect", edge: newEdge, prevPaths, nextPaths });
      get().pushOp(ops);
      _set({
        nodes: applySearchHighlight(updatedNodes, searchQuery, get().categoryFilter),
        edges: nextEdges, graphVersion: get().graphVersion + 1,
      });
    },
  };
}
