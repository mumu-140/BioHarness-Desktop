import { describe, expect, it } from "vitest";

import type { CellView } from "@bioharness/owner-contracts";

import { buildProjectTree, flattenTree } from "./projectTree.js";
import type { ResearchRow } from "./projects.js";

function cell(
  cellId: string,
  name: string,
  parentCellId: string | null = null,
  recordCount = 0,
  question: string | null = null,
): CellView {
  return { cellId, projectId: "p1", name, question, parentCellId, recordCount };
}

function row(requestId: string, cellId: string | null, cellName: string | null = cellId): ResearchRow {
  return { requestId, status: "OPEN", question: null, updatedAt: null, cellId, cellName };
}

describe("buildProjectTree", () => {
  it("nests a Cell under the parent the owner named", () => {
    const tree = buildProjectTree(
      [cell("a", "演化"), cell("b", "祖先状态", "a"), cell("c", "选择压力", "a")],
      [],
    );
    expect(tree.roots.map((node) => node.cellId)).toEqual(["a"]);
    // zh collation is by pinyin: 选择压力 (xuan) sorts before 祖先状态 (zu).
    expect(tree.roots[0]?.children.map((node) => node.cellId)).toEqual(["c", "b"]);
    expect(tree.roots[0]?.children[0]?.depth).toBe(1);
    expect(tree.branchCount).toBe(3);
  });

  it("sorts siblings by name and keeps the incoming order of rows", () => {
    const tree = buildProjectTree(
      [cell("root", "根"), cell("z", "Z 分支", "root"), cell("y", "B 分支", "root")],
      [row("r2", "z"), row("r1", "z")],
    );
    expect(tree.roots[0]?.children.map((node) => node.name)).toEqual(["B 分支", "Z 分支"]);
    expect(tree.roots[0]?.children[1]?.rows.map((item) => item.requestId)).toEqual(["r2", "r1"]);
  });

  it("shows a Cell whose parent is outside this Project as a root", () => {
    const tree = buildProjectTree([cell("a", "孤儿分支", "elsewhere")], []);
    expect(tree.roots.map((node) => node.cellId)).toEqual(["a"]);
    expect(tree.roots[0]?.depth).toBe(0);
  });

  it("breaks a parent cycle instead of looping or hiding branches", () => {
    const tree = buildProjectTree([cell("a", "A", "b"), cell("b", "B", "a")], []);
    expect(tree.branchCount).toBe(2);
    expect(flattenTree(tree.roots).map((item) => item.node.cellId).sort()).toEqual(["a", "b"]);
  });

  it("treats a Cell that names itself as a root", () => {
    const tree = buildProjectTree([cell("a", "自指", "a")], []);
    expect(tree.roots.map((node) => node.cellId)).toEqual(["a"]);
  });

  it("keeps research the owner never registered in its own bucket", () => {
    const tree = buildProjectTree(
      [cell("a", "有归属")],
      [row("r1", "a"), row("r2", null, null), row("r3", "unknown", null)],
    );
    expect(tree.attributedCount).toBe(1);
    expect(tree.unattributed.map((item) => item.requestId)).toEqual(["r2", "r3"]);
    expect(tree.rowCount).toBe(3);
  });

  it("flattens depth-first so a parent is always drawn before its children", () => {
    const tree = buildProjectTree(
      [cell("a", "A"), cell("a1", "A1", "a"), cell("a11", "A11", "a1"), cell("b", "B")],
      [],
    );
    const flat = flattenTree(tree.roots);
    expect(flat.map((item) => `${item.node.cellId}@${item.depth}`)).toEqual([
      "a@0",
      "a1@1",
      "a11@2",
      "b@0",
    ]);
  });
});
