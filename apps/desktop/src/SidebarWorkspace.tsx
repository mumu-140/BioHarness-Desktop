//! 左栏：工作区。项目色标切换、研究分支树、研究会话流，三件都只重述 owner 给的事实。
//!
//! v0.3.0 把「打开 / 扫描」堆在主区顶部、把 Cell 术语暴露给用户、还不能建子分支。这里把入口
//! 收成一行（打开文件夹 / + 普通会话 / 搜索），分支统一叫「研究分支」，并把已登记研究单独
//! 列成「研究会话」——科研会话带项目色条，普通会话中性灰。

import { useMemo, useState, type ReactElement } from "react";

import type { ResearchRow } from "./projects.js";
import type { ProjectTree } from "./projectTree.js";
import { BranchTreeView } from "./BranchTree.js";
import { busyLabel, useElapsed } from "./elapsed.js";

export interface SidebarWorkspaceProps {
  readonly projects: readonly { readonly root: string; readonly store: string; readonly origin: "recent" | "scan" }[];
  readonly currentRoot: string | null;
  readonly onOpenProject: (root: string, store: string, origin: "recent" | "scan") => void;
  readonly onPickFolder: () => void;
  readonly pickBusy: boolean;
  readonly tree: ProjectTree | null;
  readonly rows: readonly ResearchRow[] | null;
  readonly selectionCellId: string | null;
  readonly openRequestId: string | null;
  readonly onOpenRow: (requestId: string) => void;
  readonly onSelectCell: (cellId: string, name: string) => void;
  readonly onNewChat: () => void;
  readonly chatMode: boolean;
  readonly branchErrors: readonly string[];
  readonly scanRoot: string;
  readonly onScanRootChange: (value: string) => void;
  readonly onScan: () => void;
  readonly scanErrors: readonly (readonly [string, string])[];
  readonly loading: boolean;
  readonly onCollapse?: () => void;
  /** Conversations opened in this run, newest first (`ledger` is the source of their history). */
  readonly sessions?: readonly {
    readonly id: string;
    readonly label: string;
    readonly mode: "chat" | "research";
    readonly active: boolean;
  }[];
  readonly onOpenSession?: (conversationId: string) => void;
}

function shortPath(path: string): string {
  const parts = path.split(/[\\/]/).filter((part) => part.length > 0);
  return parts.length <= 2 ? path : `…/${parts.slice(-2).join("/")}`;
}

export function SidebarWorkspace({
  projects,
  currentRoot,
  onOpenProject,
  onPickFolder,
  pickBusy,
  tree,
  rows,
  selectionCellId,
  openRequestId,
  onOpenRow,
  onSelectCell,
  onNewChat,
  chatMode,
  branchErrors,
  scanRoot,
  onScanRootChange,
  onScan,
  scanErrors,
  loading,
  onCollapse,
  sessions = [],
  onOpenSession,
}: SidebarWorkspaceProps): ReactElement {
  const [query, setQuery] = useState("");
  const [scanOpen, setScanOpen] = useState(false);
  const pickSeconds = useElapsed(pickBusy);

  const filteredRows = useMemo(() => {
    if (rows === null) return null;
    const needle = query.trim();
    if (needle === "") return rows;
    return rows.filter((row) =>
      `${row.question ?? ""} ${row.requestId} ${row.cellName ?? ""}`.toLowerCase().includes(needle.toLowerCase()),
    );
  }, [query, rows]);

  return (
    <aside className="bh-workspace" data-testid="sidebar-workspace">
      <div className="bh-workspace-actions">
        <button
          type="button"
          className="bh-btn bh-btn--primary"
          data-testid="sidebar-open-folder"
          onClick={onPickFolder}
          disabled={pickBusy}
        >
          {pickBusy ? busyLabel("识别中…", pickSeconds) : "打开项目文件夹…"}
        </button>
        <button type="button" className="bh-btn" data-testid="sidebar-new-chat" onClick={onNewChat}>
          + 普通会话
        </button>
      </div>

      <input
        className="bh-input bh-workspace-search"
        data-testid="sidebar-search"
        placeholder="搜索项目或研究问题"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />

      <div className="bh-workspace-scroll">
        <section className="bh-workspace-section">
          <p className="bh-workspace-title">项目（{projects.length}）</p>
          {projects.length === 0 && (
            <p className="bh-workspace-empty">还没有项目：点上面「打开项目文件夹」选一个目录。</p>
          )}
          <ul className="bh-projects">
            {projects.map((project, index) => {
              const active = project.root === currentRoot;
              return (
                <li key={project.root}>
                  <button
                    type="button"
                    className="bh-project"
                    data-testid="console-project-row"
                    data-active={active ? "true" : "false"}
                    title={project.root}
                    onClick={() => onOpenProject(project.root, project.store, project.origin)}
                  >
                    <span className={`bh-project-dot bh-project-dot--${index % 5}`} aria-hidden="true" />
                    <span className="min-w-0">
                      <span className="bh-project-name">{project.root.split(/[\\/]/).filter(Boolean).at(-1) ?? project.root}</span>
                      <span className="bh-project-path">{shortPath(project.root)}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          <button
            type="button"
            className="bh-workspace-more"
            onClick={() => setScanOpen((open) => !open)}
            aria-expanded={scanOpen}
          >
            {scanOpen ? "收起扫描目录" : "扫描一个目录下的项目"}
          </button>
          {scanOpen && (
            <div className="bh-workspace-scan">
              <input
                className="bh-input"
                placeholder="/srv/owner/workspace"
                value={scanRoot}
                onChange={(event) => onScanRootChange(event.target.value)}
              />
              <button type="button" className="bh-btn" onClick={onScan}>
                扫描
              </button>
            </div>
          )}
          {scanErrors.map(([where, reason]) => (
            <p key={where} className="bh-workspace-warn">
              扫描告警 {where}：{reason}
            </p>
          ))}
        </section>

        {tree !== null && (
          <section className="bh-workspace-section">
            <p className="bh-workspace-title">研究分支</p>
            <BranchTreeView
              tree={tree}
              selectionCellId={selectionCellId}
              openRequestId={openRequestId}
              onOpenRow={onOpenRow}
              onSelectCell={onSelectCell}
            />
            {branchErrors.length > 0 && (
              <p className="bh-workspace-warn">
                有 {branchErrors.length} 个分支登记读取不全：{branchErrors[0]}
              </p>
            )}
          </section>
        )}

        <section className="bh-workspace-section">
          <p className="bh-workspace-title">
            研究会话{chatMode ? "（当前是普通对话）" : ""}
            {loading ? " · 读取中" : ""}
          </p>
          {filteredRows === null && <p className="bh-workspace-empty">研究列表未读取。</p>}
          {filteredRows !== null && filteredRows.length === 0 && (
            <p className="bh-workspace-empty">
              {query.trim() === ""
                ? "这一支还没有已登记研究：在对话工作台里提问，Core 记录后会出现在这里。"
                : "没有匹配的研究。"}
            </p>
          )}
          {filteredRows !== null && filteredRows.length > 0 && (
            <ul className="bh-sessions">
              {filteredRows.map((row) => {
                const attributed = row.cellId !== null;
                return (
                  <li key={row.requestId}>
                    <button
                      type="button"
                      className="bh-session"
                      data-testid="console-research-row"
                      data-attributed={attributed ? "true" : "false"}
                      data-active={row.requestId === openRequestId ? "true" : "false"}
                      onClick={() => onOpenRow(row.requestId)}
                    >
                      <span className={`bh-session-bar ${attributed ? "bh-session-bar--research" : "bh-session-bar--plain"}`} aria-hidden="true" />
                      <span className="min-w-0">
                        <span className="bh-session-title">{row.question ?? row.requestId}</span>
                        <span className="bh-session-meta">
                          {row.status ?? "状态未给出"}
                          {attributed ? ` · ${row.cellName ?? row.cellId}` : " · 未登记到分支"}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {sessions.length > 0 && onOpenSession !== undefined && (
            <ul className="bh-sessions bh-sessions--runtime">
              {sessions.map((session) => (
                <li key={session.id}>
                  <button
                    type="button"
                    className="bh-session"
                    data-testid="sidebar-session-row"
                    data-active={session.active ? "true" : "false"}
                    onClick={() => onOpenSession(session.id)}
                  >
                    <span
                      className={`bh-session-bar ${session.mode === "research" ? "bh-session-bar--research" : "bh-session-bar--plain"}`}
                      aria-hidden="true"
                    />
                    <span className="min-w-0">
                      <span className="bh-session-title">{session.label}</span>
                      <span className="bh-session-meta">
                        {session.mode === "research" ? "科研会话" : "普通会话"} · 点开从 Ledger 还原
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {onCollapse !== undefined && (
            <p className="bh-workspace-empty">左栏可以随时用顶栏的「工作区」按钮收起。</p>
          )}
        </section>
      </div>
    </aside>
  );
}
