//! Group one Project's registered research under its Cells, as a tree.
//!
//! The owner already states the ownership twice: a Cell names its `parentCellId`, and a request
//! says which Cell registered it. The workbench must not invent a grouping of its own (topic
//! categories in the customer's mock-up are presentational there), so this module only re-states
//! what the owner gave: Cells nest by `parentCellId`, research sits under the Cell that owns it,
//! and anything the owner did not attribute stays in its own honest bucket.

import type { CellView } from "@bioharness/owner-contracts";

import type { ResearchRow } from "./projects.js";

export interface BranchNode {
  readonly cellId: string;
  readonly name: string;
  readonly question: string | null;
  readonly recordCount: number;
  /** Distance from the Project root: a root Cell is 0, its children 1, and so on. */
  readonly depth: number;
  readonly rows: readonly ResearchRow[];
  readonly children: readonly BranchNode[];
}

export interface ProjectTree {
  readonly roots: readonly BranchNode[];
  /** Research the owner logged but never registered to a Cell of this Project. */
  readonly unattributed: readonly ResearchRow[];
  readonly branchCount: number;
  readonly rowCount: number;
  readonly attributedCount: number;
}

/**
 * A Cell whose `parentCellId` points outside this Project, at itself, or into a cycle is shown as
 * a root: the panel would rather flatten one level than hide a branch or loop forever.
 */
function isRoot(cell: CellView, known: ReadonlyMap<string, CellView>): boolean {
  const parent = cell.parentCellId;
  if (parent === null || parent === cell.cellId) return true;
  if (!known.has(parent)) return true;
  const seen = new Set<string>([cell.cellId]);
  let cursor: string | null = parent;
  while (cursor !== null) {
    if (seen.has(cursor)) return true;
    seen.add(cursor);
    cursor = known.get(cursor)?.parentCellId ?? null;
  }
  return false;
}

function byName(left: CellView, right: CellView): number {
  return left.name.localeCompare(right.name, "zh-Hans-CN");
}

export function buildProjectTree(
  cells: readonly CellView[],
  rows: readonly ResearchRow[],
): ProjectTree {
  const known = new Map(cells.map((cell) => [cell.cellId, cell]));
  const rowsByCell = new Map<string, ResearchRow[]>();
  const unattributed: ResearchRow[] = [];
  for (const row of rows) {
    if (row.cellId === null || !known.has(row.cellId)) {
      unattributed.push(row);
      continue;
    }
    const bucket = rowsByCell.get(row.cellId);
    if (bucket === undefined) rowsByCell.set(row.cellId, [row]);
    else bucket.push(row);
  }

  const childrenOf = new Map<string, CellView[]>();
  const roots: CellView[] = [];
  for (const cell of cells) {
    if (isRoot(cell, known)) {
      roots.push(cell);
      continue;
    }
    const parent = cell.parentCellId as string;
    const bucket = childrenOf.get(parent);
    if (bucket === undefined) childrenOf.set(parent, [cell]);
    else bucket.push(cell);
  }

  const build = (cell: CellView, depth: number): BranchNode => {
    const children = (childrenOf.get(cell.cellId) ?? [])
      .slice()
      .sort(byName)
      .map((child) => build(child, depth + 1));
    return {
      cellId: cell.cellId,
      name: cell.name,
      question: cell.question,
      recordCount: cell.recordCount,
      depth,
      rows: rowsByCell.get(cell.cellId) ?? [],
      children,
    };
  };

  const treeRoots = roots
    .slice()
    .sort(byName)
    .map((cell) => build(cell, 0));

  const attributedCount = rows.length - unattributed.length;
  return {
    roots: treeRoots,
    unattributed,
    branchCount: cells.length,
    rowCount: rows.length,
    attributedCount,
  };
}

export interface FlatBranch {
  readonly node: BranchNode;
  readonly depth: number;
  /** Cell ids of the ancestors, outermost first, so a collapsed parent hides its subtree. */
  readonly ancestors: readonly string[];
}

/** Depth-first order, which is the order the sidebar draws (parents before their children). */
export function flattenTree(roots: readonly BranchNode[]): readonly FlatBranch[] {
  const out: FlatBranch[] = [];
  const walk = (node: BranchNode, depth: number, ancestors: readonly string[]): void => {
    out.push({ node, depth, ancestors });
    for (const child of node.children) walk(child, depth + 1, [...ancestors, node.cellId]);
  };
  for (const root of roots) walk(root, 0, []);
  return out;
}
