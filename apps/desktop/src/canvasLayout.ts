//! Place one Project's tree on a canvas: the anchor is the Project itself, every Cell is a node,
//! every edge is the `parentCellId` the owner declared. Nothing else is drawn.
//!
//! The mock-up also draws cross-branch references and negative counter-evidence; the owner gives
//! no relation data yet, so this layout only ever produces ownership edges, and the panel says so.

import type { ProjectTree } from "./projectTree.js";
import { flattenTree } from "./projectTree.js";
import { requestStatusKind, type RequestStatusKind } from "./researchStatus.js";

export type NodeBadge = RequestStatusKind | "idle" | "mixed";

export interface PlacedNode {
  /** `project` for the anchor, otherwise the Cell id. */
  readonly id: string;
  readonly label: string;
  readonly subtitle: string | null;
  readonly badge: NodeBadge;
  readonly records: number;
  readonly research: number;
  readonly depth: number;
  readonly x: number;
  readonly y: number;
}

export interface GraphEdge {
  readonly from: string;
  readonly to: string;
  readonly path: string;
}

export interface ProjectGraph {
  readonly nodes: readonly PlacedNode[];
  readonly edges: readonly GraphEdge[];
  readonly width: number;
  readonly height: number;
}

export const NODE_W = 208;
export const NODE_H = 92;
const COL_GAP = 76;
const ROW_GAP = 26;
const PAD = 28;

/**
 * Aggregate only the registered Core requests of a Cell. A homogeneous set shares the
 * same status; heterogeneous requests are mixed. A request's existence is not evidence
 * of execution, and an empty snapshot is not evidence that work never started.
 */
export function badgeOf(rows: readonly { readonly status: string | null }[]): NodeBadge {
  if (rows.length === 0) return "idle";
  const kinds = new Set(rows.map((row) => requestStatusKind(row.status)));
  return kinds.size === 1 ? requestStatusKind(rows[0]?.status ?? null) : "mixed";
}

function edgePath(fromX: number, fromY: number, toX: number, toY: number): string {
  const c = Math.max(36, (toX - fromX) / 2);
  return `M ${String(fromX)} ${String(fromY)} C ${String(fromX + c)} ${String(fromY)}, ${String(toX - c)} ${String(toY)}, ${String(toX)} ${String(toY)}`;
}

export function layoutProjectGraph(tree: ProjectTree, projectName: string): ProjectGraph {
  const flat = flattenTree(tree.roots);
  const rows = Math.max(flat.length, 1);
  const height = PAD * 2 + rows * NODE_H + (rows - 1) * ROW_GAP;
  const nodes: PlacedNode[] = [];
  const edges: GraphEdge[] = [];

  const anchorX = PAD;
  // 锚点与第一行对齐：从项目出发的边最短，读起来就是「项目 → 顶层分支」。
  const anchorY = PAD;
  nodes.push({
    id: "project",
    label: projectName,
    subtitle: tree.roots.length === 0 ? "这个项目还没有分支" : `${String(tree.branchCount)} 个分支 · ${String(tree.rowCount)} 条研究`,
    badge: badgeOf([...flat.flatMap((item) => item.node.rows), ...tree.unattributed]),
    records: 0,
    research: tree.rowCount,
    depth: -1,
    x: anchorX,
    y: anchorY,
  });

  const placed = new Map<string, PlacedNode>();
  flat.forEach((item, index) => {
    const node: PlacedNode = {
      id: item.node.cellId,
      label: item.node.name,
      subtitle: item.node.question,
      badge: badgeOf(item.node.rows),
      records: item.node.recordCount,
      research: item.node.rows.length,
      depth: item.depth,
      x: PAD + (item.depth + 1) * (NODE_W + COL_GAP),
      y: PAD + index * (NODE_H + ROW_GAP),
    };
    placed.set(node.id, node);
    nodes.push(node);
  });

  const connect = (from: PlacedNode, to: PlacedNode): void => {
    edges.push({
      from: from.id,
      to: to.id,
      path: edgePath(from.x + NODE_W, from.y + NODE_H / 2, to.x, to.y + NODE_H / 2),
    });
  };

  for (const root of tree.roots) {
    const node = placed.get(root.cellId);
    if (node !== undefined) connect(nodes[0] as PlacedNode, node);
  }
  for (const item of flat) {
    const child = placed.get(item.node.cellId);
    if (child === undefined) continue;
    for (const nested of item.node.children) {
      const target = placed.get(nested.cellId);
      if (target !== undefined) connect(child, target);
    }
  }

  // 项目锚点占第 0 列，Cell 从第 1 列开始，所以总列数是最大深度加 2。
  const maxDepth = flat.reduce((max, item) => Math.max(max, item.depth), 0);
  const width = PAD * 2 + NODE_W * (maxDepth + 2) + COL_GAP * (maxDepth + 1);
  return { nodes, edges, width, height };
}
