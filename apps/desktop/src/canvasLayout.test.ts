import { describe, expect, it } from "vitest";

import type { CellView } from "@bioharness/owner-contracts";

import { badgeOf, layoutProjectGraph, NODE_H } from "./canvasLayout.js";
import { buildProjectTree } from "./projectTree.js";
import type { ResearchRow } from "./projects.js";

function cell(cellId: string, name: string, parentCellId: string | null, recordCount = 0): CellView {
  return { cellId, projectId: "p1", name, question: `${name} 的问题`, parentCellId, recordCount };
}

function row(requestId: string, cellId: string, status: string | null): ResearchRow {
  return { requestId, status, question: null, updatedAt: null, cellId, cellName: null };
}

describe("badgeOf", () => {
  it("reports an empty snapshot without claiming work never started", () => {
    expect(badgeOf([])).toBe("idle");
  });

  it("says delivered only when every registered line is delivered", () => {
    expect(badgeOf([{ status: "DELIVERED" }, { status: "DELIVERED" }])).toBe("delivered");
    expect(badgeOf([{ status: "DELIVERED" }, { status: "OPEN" }])).toBe("mixed");
    expect(badgeOf([{ status: null }])).toBe("unknown");
  });

  it("distinguishes homogeneous open, abandoned, unknown and mixed branches", () => {
    expect(badgeOf([{ status: "OPEN" }, { status: "OPEN" }])).toBe("open");
    expect(badgeOf([{ status: "ABANDONED" }])).toBe("abandoned");
    expect(badgeOf([{ status: "DELIVERED" }, { status: "ABANDONED" }])).toBe("mixed");
    expect(badgeOf([{ status: "DELIVERED" }, { status: null }])).toBe("mixed");
    expect(badgeOf([{ status: "FINISHED" }, { status: "FAILED" }])).toBe("unknown");
  });
});

describe("layoutProjectGraph", () => {
  it("draws only the Project anchor when the Project has no branch", () => {
    const graph = layoutProjectGraph(buildProjectTree([], []), "PPGR");
    expect(graph.nodes).toHaveLength(1);
    expect(graph.nodes[0]?.id).toBe("project");
    expect(graph.edges).toHaveLength(0);
    expect(graph.width).toBeGreaterThan(0);
    expect(graph.height).toBeGreaterThan(0);
  });

  it("gives every Cell one node and one ownership edge", () => {
    const tree = buildProjectTree(
      [cell("a", "根分支", null, 2), cell("b", "子分支", "a", 0), cell("c", "孙分支", "b", 1)],
      [row("r1", "a", "DELIVERED"), row("r2", "c", "OPEN")],
    );
    const graph = layoutProjectGraph(tree, "PPGR");
    expect(graph.nodes).toHaveLength(4);
    expect(graph.edges).toHaveLength(3);
    const byId = new Map(graph.nodes.map((node) => [node.id, node]));
    // 深度决定列：父在左，子在右。
    expect(byId.get("b")?.x).toBeGreaterThan(byId.get("a")?.x ?? 0);
    expect(byId.get("c")?.x).toBeGreaterThan(byId.get("b")?.x ?? 0);
    // 每个 Cell 的入边恰好一条，来源是项目锚点或它的父 Cell。
    for (const id of ["a", "b", "c"]) {
      const incoming = graph.edges.filter((edge) => edge.to === id);
      expect(incoming).toHaveLength(1);
    }
    expect(graph.edges.find((edge) => edge.to === "a")?.from).toBe("project");
    expect(graph.edges.find((edge) => edge.to === "c")?.from).toBe("b");
  });

  it("stacks rows without overlap and grows with the branch count", () => {
    const small = layoutProjectGraph(buildProjectTree([cell("a", "A", null)], []), "P");
    const big = layoutProjectGraph(
      buildProjectTree([cell("a", "A", null), cell("b", "B", "a"), cell("c", "C", "a")], []),
      "P",
    );
    expect(big.height).toBeGreaterThan(small.height);
    const ys = big.nodes.filter((node) => node.id !== "project").map((node) => node.y);
    for (let i = 1; i < ys.length; i += 1) {
      expect((ys[i] ?? 0) - (ys[i - 1] ?? 0)).toBeGreaterThanOrEqual(NODE_H);
    }
  });

  it("carries the research the tree attributed, and nothing else", () => {
    const tree = buildProjectTree(
      [cell("a", "A", null, 1)],
      [row("r1", "a", "DELIVERED"), row("r2", "ghost", "OPEN")],
    );
    const graph = layoutProjectGraph(tree, "P");
    const node = graph.nodes.find((item) => item.id === "a");
    expect(node?.research).toBe(1);
    expect(node?.records).toBe(1);
    expect(node?.badge).toBe("delivered");
    // 未归属研究不进画布节点，只体现在项目锚点的研究总数里。
    expect(graph.nodes.find((item) => item.id === "project")?.research).toBe(2);
  });
});
