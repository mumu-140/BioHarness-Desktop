//! 右栏：研究实况 / 项目文件 / 执行与工具。
//!
//! 三个页签都只重述 owner 给的事实：研究实况来自 Cells 与请求登记，项目文件来自
//! `bh-project file list`（owner 自己隐藏 `.bioharness/`、拒绝符号链接），执行与工具来自
//! 当前会话的 `tool.call` / `tool.result` 投影。没有数据就是没有数据，不留空格子。

import { useEffect, useState, type ReactElement, type ReactNode } from "react";

import type { ToolCard } from "./conversationView.js";
import { busyLabel, useElapsed } from "./elapsed.js";
import { projectFileList, toBridgeError, type ProjectFileEntry } from "./ipc.js";
import type { ProjectTree } from "./projectTree.js";
import { flattenTree } from "./projectTree.js";
import type { ResearchRow } from "./projects.js";
import { requestStatusLabel } from "./researchStatus.js";

type RailTab = "live" | "files" | "tools";

interface RailProps {
  readonly rawProfile: string;
  readonly root: string;
  readonly tree: ProjectTree;
  readonly rows: readonly ResearchRow[];
  readonly openRow: ResearchRow | null;
  readonly selection: { readonly cellId: string; readonly name: string } | null;
  readonly onSelectCell: (cellId: string, name: string) => void;
  readonly tools: readonly ToolCard[];
  readonly onPreviewFile: (path: string) => void;
}

/**
 * The right column of the workbench. Every field here is read from what the owner already
 * reported; where the owner hands nothing over the tab says so instead of drawing an empty box.
 */
export function ResearchRail({
  rawProfile,
  root,
  tree,
  rows,
  openRow,
  selection,
  onSelectCell,
  tools,
  onPreviewFile,
}: RailProps): ReactElement {
  const [tab, setTab] = useState<RailTab>("live");
  const flat = flattenTree(tree.roots);
  const selectedNode =
    selection === null ? undefined : flat.find((item) => item.node.cellId === selection.cellId)?.node;
  const latest = rows[0]?.updatedAt ?? null;

  return (
    <aside className="bh-rail" data-testid="research-rail">
      <div className="bh-rail-head">
        <RailTabButton active={tab === "live"} onClick={() => setTab("live")} label="研究实况" />
        <RailTabButton active={tab === "files"} onClick={() => setTab("files")} label="项目文件" />
        <RailTabButton
          active={tab === "tools"}
          onClick={() => setTab("tools")}
          label={tools.length === 0 ? "执行与工具" : `执行与工具 · ${tools.length}`}
        />
      </div>

      <div className="bh-rail-body">
        {tab === "live" && (
          <LiveTab
            root={root}
            tree={tree}
            openRow={openRow}
            latest={latest}
            selected={selectedNode ?? null}
            selection={selection}
            onSelectCell={onSelectCell}
          />
        )}
        {tab === "files" && (
          <FilesTab rawProfile={rawProfile} root={root} onPreviewFile={onPreviewFile} />
        )}
        {tab === "tools" && <ToolsTab tools={tools} />}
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
    <button type="button" className="bh-rail-tab" data-active={active ? "true" : "false"} onClick={onClick}>
      {label}
    </button>
  );
}

function Section({
  title,
  children,
}: {
  readonly title: string;
  readonly children: ReactNode;
}): ReactElement {
  return (
    <section className="bh-rail-section">
      <p className="bh-rail-title">{title}</p>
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
          <p className="bh-rail-empty">还没有打开具体研究。从左侧分支或中区列表选一项。</p>
        ) : (
          <div className="bh-rail-card">
            <p className="bh-rail-strong">{openRow.question ?? openRow.requestId}</p>
            <p className="bh-rail-meta">
              {requestStatusLabel(openRow.status)}
              {openRow.cellName === null ? "" : ` · ${openRow.cellName}`}
            </p>
            <p className="bh-rail-meta">
              {openRow.updatedAt === null ? "最近更新未读到" : `更新于 ${openRow.updatedAt}`}
            </p>
          </div>
        )}
      </Section>

      <Section title="分支">
        {selection === null ? (
          <p className="bh-rail-empty">未选中分支。</p>
        ) : (
          <button type="button" className="bh-rail-card bh-rail-card--link" onClick={() => onSelectCell(selection.cellId, selection.name)}>
            <p className="bh-rail-strong">{selection.name}</p>
            {selected !== null && selected.question !== null && selected.question !== "" ? (
              <p className="bh-rail-question">{selected.question}</p>
            ) : (
              <p className="bh-rail-meta">这个分支没有登记研究问题。</p>
            )}
            <p className="bh-rail-meta">
              登记研究 {selected?.recordCount ?? 0} 条 · 子分支 {selected?.children.length ?? 0}
            </p>
          </button>
        )}
      </Section>

      <Section title="项目">
        <div className="bh-rail-card">
          <p className="bh-rail-path">{root}</p>
          <p className="bh-rail-meta">
            分支 {tree.branchCount} · 研究 {tree.rowCount}
            {tree.unattributed.length === 0 ? "" : ` · 未登记 ${tree.unattributed.length}`}
          </p>
          <p className="bh-rail-meta">{latest === null ? "最近更新未读到" : `最近更新 ${latest}`}</p>
        </div>
      </Section>

      <p className="bh-rail-note">
        科学任务轮次、核心证据、结论与局限在中区详情页；这一栏只放一眼能看的状态。
      </p>
    </div>
  );
}

function parentOf(path: string): string {
  if (path === "." || path === "") {
    return ".";
  }
  const parts = path.split("/").filter((part) => part !== "");
  if (parts.length <= 1) {
    return ".";
  }
  return parts.slice(0, -1).join("/");
}

function joinPath(dir: string, name: string): string {
  return dir === "." || dir === "" ? name : `${dir}/${name}`;
}

function FilesTab({
  rawProfile,
  root,
  onPreviewFile,
}: {
  readonly rawProfile: string;
  readonly root: string;
  readonly onPreviewFile: (path: string) => void;
}): ReactElement {
  const [path, setPath] = useState(".");
  const [entries, setEntries] = useState<readonly ProjectFileEntry[] | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const seconds = useElapsed(loading);

  useEffect(() => {
    setPath(".");
  }, [root]);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const listed = await projectFileList(rawProfile, root, path === "." ? null : path);
        if (!live) return;
        setEntries(listed.entries);
        setTruncated(listed.truncated);
      } catch (caught: unknown) {
        if (!live) return;
        setEntries(null);
        setError(toBridgeError(caught).message);
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [path, rawProfile, root]);

  return (
    <div>
      <Section title="位置">
        <div className="bh-rail-tree-head">
          <button type="button" className="bh-rail-up" onClick={() => setPath(parentOf(path))} disabled={path === "."}>
            ↑ 上一级
          </button>
          <code className="bh-rail-path">{path === "." ? "项目根" : path}</code>
        </div>
        <p className="bh-rail-note">只显示 owner 允许读的内容：`.bioharness/` 与符号链接由 owner 自己隐藏。</p>
      </Section>

      <Section title={loading ? busyLabel("读取目录…", seconds) : "目录"}>
        {error !== null && <p className="bh-rail-warn">{error}</p>}
        {entries !== null && entries.length === 0 && <p className="bh-rail-empty">这个目录是空的。</p>}
        {entries !== null && entries.length > 0 && (
          <ul className="bh-rail-files">
            {entries.map((entry) => (
              <li key={entry.name}>
                <button
                  type="button"
                  className="bh-rail-file"
                  data-kind={entry.kind}
                  data-testid="rail-file-row"
                  onClick={() => {
                    const next = joinPath(path, entry.name);
                    if (entry.kind === "dir") {
                      setPath(next);
                    } else {
                      onPreviewFile(next);
                    }
                  }}
                >
                  <span className="bh-rail-file-glyph" aria-hidden="true">
                    {entry.kind === "dir" ? "▸" : "·"}
                  </span>
                  <span className="bh-rail-file-name">{entry.name}</span>
                  {entry.bytes !== null && <span className="bh-rail-file-size">{entry.bytes} B</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
        {truncated && <p className="bh-rail-note">这一页被 owner 截断：还有更多条目，下一版加分页。</p>}
      </Section>
    </div>
  );
}

function ToolsTab({ tools }: { readonly tools: readonly ToolCard[] }): ReactElement {
  if (tools.length === 0) {
    return (
      <div>
        <Section title="执行与工具">
          <p className="bh-rail-empty">
            这一支会话还没有工具调用。科研轮次里工具会以 `tool.call` / `tool.result` 出现，这里逐条列。
          </p>
        </Section>
      </div>
    );
  }
  return (
    <div>
      <Section title={`工具轨迹（${tools.length}）`}>
        <ul className="bh-rail-files">
          {tools.map((card) => (
            <li key={card.callId}>
              <div className="bh-rail-tool" data-state={card.ok === null ? "pending" : card.ok ? "ok" : "error"}>
                <p className="bh-rail-strong">{card.tool}</p>
                <p className="bh-rail-meta">
                  {card.server} · {card.ok === null ? "调用中" : card.ok ? "OK" : "ERROR"}
                  {card.state === null ? "" : ` · ${card.state}`}
                </p>
                {card.resultRef !== null && <p className="bh-rail-meta">{card.resultRef}</p>}
              </div>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
