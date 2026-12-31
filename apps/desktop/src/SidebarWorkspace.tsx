//! 左栏：工作区。项目色标切换、研究分支树、研究会话流，三件都只重述 owner 给的事实。
//!
//! v0.5 按甲方 demo 收形：顶部只有一行「工作区」+ 三个图标按钮，下面两节「科研项目 / 研究会话」，
//! 一律单行行项（项目圆点 + 名称、分支 📁 + 名称、会话色条 + 标题）。搜索框、路径副标题、
//! 说明文案、大按钮全部去掉——甲方对 0.4.0 的原话是「侧边栏太乱了」。

import { useMemo, useState, type ReactElement } from "react";

import type { ResearchRow } from "./projects.js";
import type { ProjectTree } from "./projectTree.js";
import { BranchTreeView } from "./BranchTree.js";
import { requestStatusKind, requestStatusLabel } from "./researchStatus.js";
import { busyLabel, useElapsed } from "./elapsed.js";

export interface SidebarWorkspaceProps {
  readonly projects: readonly { readonly root: string; readonly store: string; readonly origin: "recent" | "scan" }[];
  readonly currentRoot: string | null;
  readonly onOpenProject: (root: string, store: string, origin: "recent" | "scan") => void;
  readonly onPickFolder: () => void;
  readonly pickBusy: boolean;
  readonly pickUnavailable?: string | undefined;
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

function projectName(path: string): string {
  return path.split(/[\\/]/).filter((part) => part.length > 0).at(-1) ?? path;
}

export function SidebarWorkspace({
  projects,
  currentRoot,
  onOpenProject,
  onPickFolder,
  pickBusy,
  pickUnavailable,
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
  sessions = [],
  onOpenSession,
}: SidebarWorkspaceProps): ReactElement {
  const [scanOpen, setScanOpen] = useState(false);
  const pickSeconds = useElapsed(pickBusy);

  // Requests that never reached a branch have no place in the tree; they live in「会话」instead.
  const unboundRows = useMemo(
    () => (rows === null ? null : rows.filter((row) => row.cellId === null)),
    [rows],
  );

  return (
    <aside className="bh-workspace" data-testid="sidebar-workspace">
      <div className="bh-workspace-head">
        <span className="bh-workspace-head-title">工作区</span>
        <div className="bh-workspace-head-actions">
          <button
            type="button"
            className="bh-icon-btn"
            data-testid="sidebar-open-folder"
            onClick={onPickFolder}
            disabled={pickBusy || pickUnavailable !== undefined}
            title={pickUnavailable ?? (pickBusy ? busyLabel("识别中…", pickSeconds) : "打开项目文件夹…")}
            aria-label="打开项目文件夹"
          >
            {pickBusy ? "…" : "＋"}
          </button>
          <button
            type="button"
            className="bh-icon-btn"
            data-testid="sidebar-new-chat"
            onClick={onNewChat}
            title="新开一个普通会话"
            aria-label="新开普通会话"
          >
            ✎
          </button>
          <button
            type="button"
            className="bh-icon-btn"
            data-active={scanOpen ? "true" : "false"}
            onClick={() => setScanOpen((open) => !open)}
            aria-expanded={scanOpen}
            title="扫描一个目录下的项目"
            aria-label="扫描目录"
          >
            ⋯
          </button>
        </div>
      </div>

      <div className="bh-workspace-scroll">
        <section className="bh-workspace-section">
          <p className="bh-workspace-title">
            <span>科研项目</span>
            <span className="bh-workspace-count">{projects.length}</span>
          </p>
          {projects.length === 0 && <p className="bh-workspace-empty">{pickUnavailable ?? "还没有项目，点右上「＋」选一个目录。"}</p>}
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
                    <span className="bh-project-name">{projectName(project.root)}</span>
                  </button>
                  {active && tree !== null && (
                    <BranchTreeView
                      tree={tree}
                      selectionCellId={selectionCellId}
                      openRequestId={openRequestId}
                      onOpenRow={onOpenRow}
                      onSelectCell={onSelectCell}
                    />
                  )}
                </li>
              );
            })}
          </ul>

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
          {branchErrors.length > 0 && (
            <p className="bh-workspace-warn">
              有 {branchErrors.length} 个分支登记读取不全：{branchErrors[0]}
            </p>
          )}
        </section>

        <section className="bh-workspace-section">
          <p className="bh-workspace-title">
            <span>{chatMode ? "研究会话 · 当前普通对话" : "研究会话"}</span>
            {loading ? <span className="bh-workspace-count">读取中</span> : null}
          </p>
          {unboundRows !== null && unboundRows.length > 0 && (
            <ul className="bh-sessions">
              {unboundRows.map((row) => (
                <li key={row.requestId}>
                  <button
                    type="button"
                    className="bh-session"
                    data-testid="console-research-row"
                    data-attributed="false"
                    data-active={row.requestId === openRequestId ? "true" : "false"}
                    onClick={() => onOpenRow(row.requestId)}
                    title={`${requestStatusLabel(row.status)} · 未登记到分支`}
                  >
                    <span className="bh-session-bar bh-session-bar--plain" data-status={requestStatusKind(row.status)} aria-hidden="true" />
                    <span className="bh-session-title">{row.question ?? row.requestId}</span>
                  </button>
                </li>
              ))}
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
                    title={session.label}
                  >
                    <span
                      className={`bh-session-bar ${session.mode === "research" ? "bh-session-bar--research" : "bh-session-bar--plain"}`}
                      aria-hidden="true"
                    />
                    <span className="bh-session-title">{session.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {unboundRows !== null && unboundRows.length === 0 && sessions.length === 0 && (
            <p className="bh-workspace-empty">还没有会话。</p>
          )}
        </section>
      </div>
    </aside>
  );
}
