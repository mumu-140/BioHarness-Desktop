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
    <div data-testid="console-project-tree" className="min-w-0">
      {visible.length === 0 && (
        <p className="mt-2 text-[11px] leading-5 text-slate-400">这个项目还没有研究分支。</p>
      )}
      <ul className="mt-1 space-y-0.5">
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
        <div className="mt-2 rounded-lg border border-dashed border-amber-200 bg-amber-50/40 px-2 py-1.5">
          <p className="text-[10px] font-medium text-amber-800">
            未登记到分支的研究（{tree.unattributed.length}）
          </p>
          <ul className="mt-1 space-y-0.5">
            {tree.unattributed.map((row) => (
              <li key={row.requestId}>
                <span className="block truncate text-[11px] text-amber-900">
                  {row.question ?? row.requestId}
                </span>
                <span className="block truncate text-[10px] text-amber-700/80">
                  先在该分支里登记，才能继续
                </span>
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
  return (
    <li>
      <div
        className={`group flex items-center gap-1 rounded-md pr-1 ${
          active ? "bg-indigo-50 ring-1 ring-indigo-200" : "hover:bg-slate-100/80"
        }`}
        style={{ paddingLeft: `${Math.min(depth, 6) * 12}px` }}
        data-depth={depth}
      >
        <button
          type="button"
          aria-label={collapsed ? "展开分支" : "收起分支"}
          onClick={() => onToggle(node.cellId)}
          className={`w-4 shrink-0 text-[10px] leading-5 text-slate-400 ${
            hasChildren ? "" : "invisible"
          }`}
        >
          {collapsed ? "▸" : "▾"}
        </button>
        <button
          type="button"
          data-testid="console-branch-row"
          onClick={() => onSelectCell(node.cellId, node.name)}
          className="flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left"
        >
          <span className="truncate text-[12px] text-slate-700">{node.name}</span>
          <span className="shrink-0 text-[10px] text-slate-400">{node.recordCount}</span>
        </button>
      </div>
      {node.rows.length > 0 && (
        <ul className="mt-0.5 space-y-0.5">
          {node.rows.map((row) => {
            const open = row.requestId === openRequestId;
            return (
              <li key={row.requestId} style={{ paddingLeft: `${Math.min(depth, 6) * 12 + 20}px` }}>
                <button
                  type="button"
                  data-testid="console-tree-row"
                  data-attributed="true"
                  onClick={() => onOpenRow(row.requestId)}
                  className={`w-full rounded-md px-2 py-1 text-left ${
                    open ? "bg-indigo-50 ring-1 ring-indigo-200" : "hover:bg-slate-100/80"
                  }`}
                >
                  <span className="block truncate text-[11px] leading-4 text-slate-700">
                    {row.question ?? row.requestId}
                  </span>
                  <span className="block truncate text-[10px] text-slate-400">
                    {row.status ?? "状态未读到"}
                    {row.updatedAt === null ? "" : ` · ${row.updatedAt}`}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}
