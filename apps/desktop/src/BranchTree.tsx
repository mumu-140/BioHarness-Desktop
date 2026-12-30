import { useState, type ReactElement } from "react";

import type { BranchNode, ProjectTree } from "./projectTree.js";
import { flattenTree } from "./projectTree.js";

interface TreeProps {
  readonly tree: ProjectTree;
  readonly selectionCellId: string | null;
  readonly openRequestId: string | null;
  readonly onOpenRow: (requestId: string) => void;
  readonly onSelectCell: (cellId: string, name: string) => void;
}

/**
 * The Project's own structure, as the owner states it: Cells nest by `parentCellId`, research
 * hangs under the Cell that registered it. The panel draws nothing it was not told — no topic
 * categories, no inferred parents.
 */
export function BranchTreeView({
  tree,
  selectionCellId,
  openRequestId,
  onOpenRow,
  onSelectCell,
}: TreeProps): ReactElement {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set<string>());
  const flat = flattenTree(tree.roots);

  const toggle = (cellId: string): void => {
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (next.has(cellId)) next.delete(cellId);
      else next.add(cellId);
      return next;
    });
  };

  const visible = flat.filter((item) => item.ancestors.every((cellId) => !collapsed.has(cellId)));

  return (
    <div data-testid="console-project-tree" className="bh-tree">
      {visible.length === 0 && <p className="bh-workspace-empty">这个项目还没有研究分支。</p>}
      <ul className="bh-tree-list">
        {visible.map(({ node, depth }) => (
          <BranchItem
            key={node.cellId}
            node={node}
            depth={depth}
            collapsed={collapsed.has(node.cellId)}
            active={selectionCellId === node.cellId}
            openRequestId={openRequestId}
            onToggle={toggle}
            onOpenRow={onOpenRow}
            onSelectCell={onSelectCell}
          />
        ))}
      </ul>
      {tree.unattributed.length > 0 && (
        <div className="bh-tree-note">
          <p className="bh-tree-note-title">未登记到分支的研究（{tree.unattributed.length}）</p>
          <ul className="bh-tree-list">
            {tree.unattributed.map((row) => (
              <li key={row.requestId}>
                <button
                  type="button"
                  className="bh-tree-row"
                  style={{ paddingLeft: 26 }}
                  onClick={() => onOpenRow(row.requestId)}
                >
                  <span className="bh-status-dot" data-status="unbound" aria-hidden="true" />
                  <span className="bh-tree-label">{row.question ?? row.requestId}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

interface ItemProps {
  readonly node: BranchNode;
  readonly depth: number;
  readonly collapsed: boolean;
  readonly active: boolean;
  readonly openRequestId: string | null;
  readonly onToggle: (cellId: string) => void;
  readonly onOpenRow: (requestId: string) => void;
  readonly onSelectCell: (cellId: string, name: string) => void;
}

// demo 的左栏是两层：分类（📁，indent-1）下面挂分支（状态点，indent-2），一律单行。
function BranchItem({
  node,
  depth,
  collapsed,
  active,
  openRequestId,
  onToggle,
  onOpenRow,
  onSelectCell,
}: ItemProps): ReactElement {
  const hasChildren = node.children.length > 0;
  const indent = 20 + Math.min(depth, 6) * 14;
  return (
    <li>
      <div className="bh-tree-row" data-active={active ? "true" : "false"} style={{ paddingLeft: indent }}>
        <button
          type="button"
          aria-label={collapsed ? "展开分支" : "收起分支"}
          onClick={() => onToggle(node.cellId)}
          className="bh-tree-caret"
          data-hidden={hasChildren ? "false" : "true"}
        >
          {collapsed ? "▸" : "▾"}
        </button>
        <button
          type="button"
          data-testid="console-branch-row"
          onClick={() => onSelectCell(node.cellId, node.name)}
          className="bh-tree-hit"
        >
          <span className="bh-tree-glyph" aria-hidden="true">
            📁
          </span>
          <span className="bh-tree-label">{node.name}</span>
          <span className="bh-tree-meta">{node.recordCount}</span>
        </button>
      </div>
      {node.rows.length > 0 && (
        <ul className="bh-tree-list">
          {node.rows.map((row) => {
            const open = row.requestId === openRequestId;
            return (
              <li key={row.requestId}>
                <button
                  type="button"
                  data-testid="console-tree-row"
                  data-attributed="true"
                  data-active={open ? "true" : "false"}
                  className="bh-tree-row"
                  style={{ paddingLeft: indent + 14 }}
                  onClick={() => onOpenRow(row.requestId)}
                  title={row.status ?? "状态未读到"}
                >
                  <span
                    className="bh-status-dot"
                    data-status={row.status === null ? "unknown" : statusKind(row.status)}
                    aria-hidden="true"
                  />
                  <span className="bh-tree-label">{row.question ?? row.requestId}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}

// 状态只取「完成 / 进行 / 失败 / 其他」四档，颜色由 CSS 决定，不在行里堆文字。
function statusKind(status: string): string {
  const text = status.toLowerCase();
  if (text.includes("fail") || text.includes("error") || text.includes("失败")) return "error";
  if (text.includes("run") || text.includes("progress") || text.includes("进行")) return "active";
  if (text.includes("finish") || text.includes("done") || text.includes("完成")) return "done";
  return "unknown";
}
