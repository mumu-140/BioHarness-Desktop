import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { BranchTreeView } from "./BranchTree.js";
import { CanvasMap } from "./CanvasMap.js";
import { ResearchRail } from "./ResearchRail.js";
import { SidebarWorkspace } from "./SidebarWorkspace.js";
import { buildProjectTree } from "./projectTree.js";
import { researchRows } from "./projects.js";

function fixture(status: string | null, bound = true) {
  const cells = [{ cellId: "c1", projectId: "p1", name: "Branch", question: null, parentCellId: null, recordCount: 1 }];
  const requests = [{ requestId: "r1", status, question: "Research", updatedAt: null }];
  const rows = researchRows(requests, bound ? [{ cellId: "c1", name: "Branch", requestIds: ["r1"] }] : []);
  return { rows, tree: buildProjectTree(cells, rows) };
}

const noop = () => undefined;

describe("Core Request status across workbench views", () => {
  it.each([
    ["DELIVERED", "delivered", "已交付"],
    ["OPEN", "open", "请求开放"],
    ["ABANDONED", "abandoned", "已放弃"],
    ["FINISHED", "unknown", "状态未知"],
    ["FAILED", "unknown", "状态未知"],
    ["PARTIAL", "unknown", "状态未知"],
    ["QUESTION_FOR_USER", "unknown", "状态未知"],
    ["UNKNOWN", "unknown", "状态未知"],
    [null, "unknown", "状态未知"],
  ] as const)("projects %s consistently without inventing run status", (status, kind, label) => {
    const { rows, tree } = fixture(status);
    const sidebar = renderToStaticMarkup(<BranchTreeView tree={tree} selectionCellId="c1" openRequestId="r1" onOpenRow={noop} onSelectCell={noop} />);
    const canvas = renderToStaticMarkup(<CanvasMap root="project" projectName="P" tree={tree} selectedCellId="c1" onSelectCell={noop} />);
    const inspector = renderToStaticMarkup(<ResearchRail rawProfile="" root="project" tree={tree} rows={rows} openRow={rows[0] ?? null} selection={null} onSelectCell={noop} tools={[]} onPreviewFile={noop} />);
    expect(sidebar).toContain(`data-status="${kind}"`);
    expect(canvas).toContain(`data-badge="${kind}"`);
    expect(canvas).toContain(label);
    expect(inspector).toContain(status === null ? "状态未记录" : label);
    if (status !== null) {
      expect(sidebar).toContain(status);
      expect(inspector).toContain(status);
    }
    expect(canvas).not.toContain("已完成");
    expect(canvas).not.toContain("进行中");
  });

  it("does not erase the status of a delivered request just because it has no Cell attribution", () => {
    const { tree } = fixture("DELIVERED", false);
    const sidebar = renderToStaticMarkup(<BranchTreeView tree={tree} selectionCellId={null} openRequestId="r1" onOpenRow={noop} onSelectCell={noop} />);
    expect(sidebar).toContain("未登记到分支的研究");
    expect(sidebar).toContain('data-status="delivered"');
    expect(sidebar).toContain("DELIVERED");
    const { rows } = fixture("DELIVERED", false);
    const workspace = renderToStaticMarkup(<SidebarWorkspace
      projects={[]} currentRoot={null} onOpenProject={noop} onPickFolder={noop}
      pickBusy={false} tree={tree} rows={rows} selectionCellId={null} openRequestId="r1"
      onOpenRow={noop} onSelectCell={noop} onNewChat={noop} chatMode={false}
      branchErrors={[]} scanRoot="" onScanRootChange={noop} onScan={noop} scanErrors={[]} loading={false}
    />);
    expect(workspace).toContain('class="bh-session-bar bh-session-bar--plain" data-status="delivered"');
    expect(workspace).toContain("已交付（DELIVERED） · 未登记到分支");
  });

  it("renders mixed branch status without implying completion or ongoing execution", () => {
    const { rows, tree } = fixture("DELIVERED");
    const mixed = buildProjectTree(
      [{ cellId: "c1", projectId: "p1", name: "Branch", question: null, parentCellId: null, recordCount: 1 }],
      [...rows, { requestId: "r2", status: "OPEN", question: null, updatedAt: null, cellId: "c1", cellName: "Branch" }],
    );
    expect(tree.roots[0]?.rows).toHaveLength(1);
    const canvas = renderToStaticMarkup(<CanvasMap root="project" projectName="P" tree={mixed} selectedCellId="c1" onSelectCell={noop} />);
    expect(canvas).toContain('data-badge="mixed"');
    expect(canvas).toContain("状态混合");
    expect(canvas).not.toContain("已完成");
    expect(canvas).not.toContain("进行中");
  });
});
