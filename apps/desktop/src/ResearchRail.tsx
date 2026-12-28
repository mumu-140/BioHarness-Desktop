import { useState, type ReactElement } from "react";

import type { ProjectTree } from "./projectTree.js";
import { flattenTree } from "./projectTree.js";
import type { ResearchRow } from "./projects.js";

type RailTab = "live" | "files";

interface RailProps {
  readonly root: string;
  readonly tree: ProjectTree;
  readonly rows: readonly ResearchRow[];
  readonly openRow: ResearchRow | null;
  readonly selection: { readonly cellId: string; readonly name: string } | null;
  readonly onSelectCell: (cellId: string, name: string) => void;
}

/**
 * The right column of the workbench. Every field here is read from what the owner already
 * reported; where the mock-up shows something the owner does not yet hand over (file browser,
 * tool calls, compute devices) the tab says so instead of drawing an empty box.
 */
export function ResearchRail({
  root,
  tree,
  rows,
  openRow,
  selection,
  onSelectCell,
}: RailProps): ReactElement {
  const [tab, setTab] = useState<RailTab>("live");
  const flat = flattenTree(tree.roots);
  const selectedNode =
    selection === null ? undefined : flat.find((item) => item.node.cellId === selection.cellId)?.node;
  const latest = rows[0]?.updatedAt ?? null;

  return (
    <aside
      data-testid="research-rail"
      className="flex min-h-0 flex-col rounded-2xl border border-slate-200 bg-white/80 shadow-[var(--bh-shadow-card)]"
    >
      <div className="flex items-center gap-1 border-b border-slate-100 px-2 py-1.5">
        <RailTabButton active={tab === "live"} onClick={() => setTab("live")} label="研究实况" />
        <RailTabButton active={tab === "files"} onClick={() => setTab("files")} label="项目文件" />
        <span
          title="调用工具与算力设备等 owner 侧接口到位后再接入"
          className="ml-auto rounded px-1.5 py-0.5 text-[10px] text-slate-400"
        >
          调用工具 · 待接入
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-auto px-3 py-3">
        {tab === "live" ? (
          <LiveTab
            root={root}
            tree={tree}
            openRow={openRow}
            latest={latest}
            selected={selectedNode ?? null}
            selection={selection}
            onSelectCell={onSelectCell}
          />
        ) : (
          <FilesTab root={root} flat={flat} rows={rows} />
        )}
      </div>
    </aside>
  );
}

function RailTabButton({
  active,
  onClick,
  label,
}: {
  readonly active: boolean;
  readonly onClick: () => void;
  readonly label: string;
}): ReactElement {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-md px-2 py-1 text-[11px] ${
        active ? "bg-slate-900 text-white" : "text-slate-500 hover:bg-slate-100"
      }`}
    >
      {label}
    </button>
  );
}

function Section({ title, children }: { readonly title: string; readonly children: ReactElement }): ReactElement {
  return (
    <section className="mb-4">
      <p className="mb-1 text-[10px] font-medium uppercase tracking-wide text-slate-400">{title}</p>
      {children}
    </section>
  );
}

function LiveTab({
  root,
  tree,
  openRow,
  latest,
  selected,
  selection,
  onSelectCell,
}: {
  readonly root: string;
  readonly tree: ProjectTree;
  readonly openRow: ResearchRow | null;
  readonly latest: string | null;
  readonly selected: ProjectTree["roots"][number] | null;
  readonly selection: { readonly cellId: string; readonly name: string } | null;
  readonly onSelectCell: (cellId: string, name: string) => void;
}): ReactElement {
  return (
    <div>
      <Section title="当前研究">
        {openRow === null ? (
          <p className="text-[11px] leading-5 text-slate-400">
            还没有打开具体研究。从左侧分支或中区列表选一项。
          </p>
        ) : (
          <div className="rounded-lg border border-slate-200 bg-slate-50/60 px-2 py-1.5">
            <p className="text-[12px] font-medium leading-5 text-slate-800">
              {openRow.question ?? openRow.requestId}
            </p>
            <p className="mt-0.5 truncate text-[10px] text-slate-500">
              {openRow.status ?? "状态未读到"}
              {openRow.cellName === null ? "" : ` · ${openRow.cellName}`}
            </p>
            <p className="mt-0.5 text-[10px] text-slate-400">
              {openRow.updatedAt === null ? "最近更新未读到" : `更新于 ${openRow.updatedAt}`}
            </p>
          </div>
        )}
      </Section>

      <Section title="分支">
        {selection === null ? (
          <p className="text-[11px] leading-5 text-slate-400">未选中分支。</p>
        ) : (
          <button
            type="button"
            onClick={() => onSelectCell(selection.cellId, selection.name)}
            className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-left hover:border-indigo-200 hover:bg-indigo-50/40"
          >
            <p className="truncate text-[12px] text-slate-800">{selection.name}</p>
            {selected !== null && selected.question !== null && selected.question !== "" ? (
              <p className="mt-0.5 line-clamp-3 text-[10px] leading-4 text-slate-500">
                {selected.question}
              </p>
            ) : (
              <p className="mt-0.5 text-[10px] text-slate-400">这个分支没有登记研究问题。</p>
            )}
            <p className="mt-1 text-[10px] text-slate-400">
              登记研究 {selected?.recordCount ?? 0} 条 · 子分支 {selected?.children.length ?? 0}
            </p>
          </button>
        )}
      </Section>

      <Section title="项目">
        <div className="rounded-lg border border-slate-200 px-2 py-1.5">
          <p className="text-[11px] leading-4 text-slate-600 [overflow-wrap:anywhere]">{root}</p>
          <p className="mt-1 text-[10px] text-slate-400">
            分支 {tree.branchCount} · 研究 {tree.rowCount}
            {tree.unattributed.length === 0 ? "" : ` · 未登记 ${tree.unattributed.length}`}
          </p>
          <p className="mt-0.5 text-[10px] text-slate-400">
            {latest === null ? "最近更新未读到" : `最近更新 ${latest}`}
          </p>
        </div>
      </Section>

      <p className="text-[10px] leading-4 text-slate-400">
        科学任务轮次、核心证据、结论与局限在中区详情页；这一栏只放一眼能看的状态。
      </p>
    </div>
  );
}

function FilesTab({
  root,
  flat,
  rows,
}: {
  readonly root: string;
  readonly flat: ReturnType<typeof flattenTree>;
  readonly rows: readonly ResearchRow[];
}): ReactElement {
  const withRecords = flat.filter((item) => item.node.recordCount > 0);
  return (
    <div>
      <Section title="项目根">
        <p className="rounded-lg border border-slate-200 px-2 py-1.5 text-[11px] leading-4 text-slate-600 [overflow-wrap:anywhere]">
          {root}
        </p>
      </Section>

      <Section title="分支记录">
        {withRecords.length === 0 ? (
          <p className="text-[11px] leading-5 text-slate-400">这个项目还没有记录。</p>
        ) : (
          <ul className="space-y-1">
            {withRecords.map(({ node, depth }) => (
              <li
                key={node.cellId}
                className="flex items-center justify-between gap-2 rounded-md px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-50"
                style={{ marginLeft: `${Math.min(depth, 4) * 8}px` }}
              >
                <span className="truncate">{node.name}</span>
                <span className="shrink-0 text-[10px] text-slate-400">{node.recordCount} 条</span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="研究条目">
        <p className="text-[10px] leading-4 text-slate-400">
          项目里已登记的研究共 {rows.length} 条；文件浏览与证据抽屉要等证据接口在本栏直接可用后再接入，
          现在证据在中区详情页里看。
        </p>
      </Section>
    </div>
  );
}
