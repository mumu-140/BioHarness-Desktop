//! 桌面壳层：v7 单层三栏 + 顶栏四入口。
//!
//! v0.3.0 是「外层 9 项后台菜单套内层项目栏」，双层导航把视区挤没了，首屏还满屏过期文案。
//! 这里按甲方 v7 原型收成一层：顶栏（对话工作台 / 分屏联动 / 研究画布 / 设置中心 + 证据抽屉 +
//! 深色模式 + 宿主状态点）＋ 单层三栏（左工作区 / 中主区 / 可折叠右检查器）。
//!
//! 原「科学工作流 / 对话 / 执行追踪 / 证据 / 能力目录」五个调试页不再占一级导航：研究实况进
//! 右栏，原始事件流折叠进「设置 → Core 与系统诊断」，其余能力跟着上下文走。

import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";

import {
  locationOf,
  parseCellDetail,
  parseLocateAnswer,
  parseCellViews,
  parseCoreRequests,
  parseDiscoveryView,
  parseProjectInit,
  toBridgeJson,
  type CellView,
  type CoreRequestView,
} from "@bioharness/owner-contracts";

import { busyLabel, useElapsed } from "./elapsed.js";
import type { ToolCard } from "./conversationView.js";
import { EvidenceDrawer } from "./EvidenceDrawer.js";
import { ConversationWorkbench } from "./ConversationWorkbench.js";
import type { CellSelection } from "./CellAreas.js";
import { INITIAL_HOST_FORM, profileOf, type HostFormState } from "./HostSettings.js";
import { ResearchPage } from "./ResearchPage.js";
import { ResearchRail } from "./ResearchRail.js";
import { SettingsArea, type SettingsTab } from "./SettingsArea.js";
import { CanvasMap } from "./CanvasMap.js";
import { SidebarWorkspace } from "./SidebarWorkspace.js";
import { buildProjectTree, type ProjectTree } from "./projectTree.js";
import {
  mergeProjects,
  recentProjectRoots,
  rememberProject,
  researchRows,
  type BranchRef,
  type KnownProject,
  type ResearchRow,
} from "./projects.js";
import { applyTheme, readTheme, rememberTheme, type Theme } from "./theme.js";

import {
  appInfo,
  bundledEngineDir,
  cellDetail,
  coreRequests,
  discoverProjects,
  initProject,
  isTauriRuntime,
  linkRequest,
  listCells,
  localModelConfig,
  localReceptorStatus,
  locateRoot,
  pickFolder,
  stopLocalReceptor,
  toBridgeError,
  type AppInfo,
  type LocalReceptorStatus,
} from "./ipc.js";

/** Which of the four top-bar entries is showing. */
export type ShellPane = "chat" | "split" | "canvas" | "settings";

const PANES: readonly { readonly id: ShellPane; readonly label: string }[] = [
  { id: "chat", label: "对话工作台" },
  { id: "split", label: "分屏联动" },
  { id: "canvas", label: "研究画布" },
  { id: "settings", label: "设置中心" },
];

export function App(): ReactElement {
  const [pane, setPane] = useState<ShellPane>("chat");
  const [theme, setTheme] = useState<Theme>(() => readTheme());
  const [form, setForm] = useState<HostFormState>(INITIAL_HOST_FORM);
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [engineDir, setEngineDir] = useState<string | null>(null);
  const [root, setRoot] = useState(() => recentProjectRoots()[0] ?? "");
  const [selection, setSelection] = useState<CellSelection | null>(null);
  const [orphan, setOrphan] = useState<LocalReceptorStatus | null>(null);
  const [orphanBusy, setOrphanBusy] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [modelConfigured, setModelConfigured] = useState<boolean | null>(null);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("models");

  const tauri = isTauriRuntime();
  const profile = profileOf(form);
  const rawProfile = toBridgeJson(profile);

  // Theme lives on the root element, so the shell, the panels and the ad-hoc areas all switch
  // together; the choice is remembered per machine.
  useEffect(() => {
    applyTheme(theme);
    rememberTheme(theme);
  }, [theme]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const dir = await bundledEngineDir();
      if (cancelled || !dir) return;
      // A build that ships an engine payload should not make the user hunt for its path.
      setForm((current) => (current.localBinDir ? current : { ...current, localBinDir: dir }));
      setEngineDir(dir);
    })();
    void (async () => {
      try {
        const loaded = await appInfo();
        if (!cancelled) setInfo(loaded);
      } catch {
        // A preview build has no shell to ask; the footer simply omits the version.
      }
    })();
    void (async () => {
      // A force-quit leaves the Receptor listening with nothing on screen pointing at it.
      if (!isTauriRuntime()) return;
      try {
        const status = await localReceptorStatus();
        if (!cancelled && status.running) setOrphan(status);
      } catch {
        // No shell state to read: nothing to adopt.
      }
    })();
    void (async () => {
      try {
        const config = await localModelConfig();
        if (!cancelled) setModelConfigured(config.configured);
      } catch {
        // Preview build: the workbench keeps its neutral wording.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const stopOrphan = useCallback(async () => {
    setOrphanBusy(true);
    try {
      await stopLocalReceptor();
      setOrphan(null);
    } catch {
      // The settings page owns the diagnostics; a failed stop must not fake success here.
    } finally {
      setOrphanBusy(false);
    }
  }, []);

  const openSettings = useCallback((tab: SettingsTab = "models") => {
    setSettingsTab(tab);
    setPane("settings");
  }, []);

  // Wave 3 shortcuts: one handler at the shell, so they work from any pane.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!event.metaKey && !event.ctrlKey) {
        if (event.key === "Escape" && drawerOpen) {
          setDrawerOpen(false);
        }
        return;
      }
      const key = event.key.toLowerCase();
      if (key === "b") {
        event.preventDefault();
        setLeftOpen((open) => !open);
      } else if (key === "j") {
        event.preventDefault();
        setRightOpen((open) => !open);
      } else if (key === ",") {
        event.preventDefault();
        if (pane === "settings") {
          setPane("chat");
        } else {
          openSettings("models");
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen, openSettings, pane]);

  const hostState = !tauri ? "preview" : engineDir === null ? "warn" : "ready";
  const hostLabel =
    hostState === "preview" ? "浏览器预览 · 无桥接" : hostState === "warn" ? "引擎未内置" : "本机引擎就绪";

  return (
    <div className="bh-shell">
      <header className="bh-topbar">
        <div className="bh-topbar-brand">
          <span className="bh-brand-mark" aria-hidden="true">
            <BrandGlyph />
          </span>
          <div className="min-w-0">
            <p className="bh-brand-name">BioHarness</p>
            <p className="bh-brand-sub">桌面科研工作台</p>
          </div>
        </div>

        <nav className="bh-topbar-tabs" aria-label="工作台视图">
          {PANES.map((item) => (
            <button
              key={item.id}
              type="button"
              className="bh-topbar-tab"
              data-active={pane === item.id ? "true" : "false"}
              data-testid={`pane-${item.id}`}
              aria-pressed={pane === item.id}
              onClick={() => setPane(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="bh-topbar-meta">
          {pane !== "settings" && (
            <>
              <button
                type="button"
                className="bh-icon-btn"
                data-active={leftOpen ? "true" : "false"}
                title="折叠 / 展开左栏工作区"
                data-testid="toggle-left"
                onClick={() => setLeftOpen((open) => !open)}
              >
                ⇤
              </button>
              <button
                type="button"
                className="bh-icon-btn"
                data-active={rightOpen ? "true" : "false"}
                title="折叠 / 展开右栏检查器"
                data-testid="toggle-right"
                onClick={() => setRightOpen((open) => !open)}
              >
                ⇥
              </button>
              <button
                type="button"
                className="bh-btn bh-btn--ghost"
                data-testid="open-evidence-drawer"
                onClick={() => setDrawerOpen(true)}
              >
                证据抽屉
              </button>
            </>
          )}
          <span className="bh-host" data-state={hostState} data-testid="host-state" title={engineDir ?? ""}>
            <span className={`bh-dot ${hostState === "ready" ? "" : "bh-dot--idle"}`} aria-hidden="true" />
            {hostLabel}
          </span>
          {selection !== null && (
            <span className="bh-chip bh-chip--ready" title={selection.root}>
              研究分支 · {selection.name}
            </span>
          )}
          <button
            type="button"
            className="bh-btn bh-btn--ghost"
            data-testid="theme-toggle"
            aria-pressed={theme === "dark"}
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          >
            {theme === "dark" ? "浅色模式" : "深色模式"}
          </button>
        </div>
      </header>

      {(orphan !== null || (tauri && engineDir === null)) && (
        <div className="bh-shellbar">
          {tauri && engineDir === null && (
            <span className="bh-shellbar-line">
              <span className="bh-empty-icon" aria-hidden="true">
                !
              </span>
              这个构建没有内置引擎：owner 命令会按 PATH 查找。
              <button type="button" className="bh-btn bh-btn--ghost" onClick={() => openSettings("core")}>
                去自检
              </button>
            </span>
          )}
          {orphan !== null && (
            <span className="bh-shellbar-line">
              <span className="bh-empty-icon" aria-hidden="true">
                !
              </span>
              上一次退出留下了一个仍在运行的本机 Receptor：
              <code className="bh-mono">{orphan.url}</code>
              {orphan.workspace === undefined ? "" : `（工作区 ${orphan.workspace}）`}
              <button type="button" className="bh-btn bh-btn--ghost shrink-0" onClick={() => void stopOrphan()} disabled={orphanBusy}>
                {orphanBusy ? "停止中…" : "停止它"}
              </button>
            </span>
          )}
        </div>
      )}

      <div className="bh-body">
        {pane === "settings" ? (
          <div className="bh-settings-wrap">
            <SettingsArea
              info={info}
              tauri={tauri}
              rawProfile={rawProfile}
              form={form}
              onFormChange={setForm}
              selection={selection}
              openTab={settingsTab}
              onConfiguredChange={setModelConfigured}
            />
          </div>
        ) : (
          <Workbench
            rawProfile={rawProfile}
            view={pane}
            root={root}
            onRootChange={setRoot}
            selection={selection}
            onSelect={setSelection}
            leftOpen={leftOpen}
            rightOpen={rightOpen}
            modelConfigured={modelConfigured}
            onOpenSettings={() => openSettings("models")}
            drawerOpen={drawerOpen}
            onOpenDrawer={() => setDrawerOpen(true)}
            onCloseDrawer={() => setDrawerOpen(false)}
            transport={form.transport}
            onOpenChat={() => setPane("chat")}
          />
        )}
      </div>

    </div>
  );
}

/** A small molecular mark: two orbits and a nucleus, drawn with the brand gradient. */
function BrandGlyph(): ReactElement {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <ellipse cx="12" cy="12" rx="9" ry="4.2" stroke="currentColor" strokeWidth="1.5" />
      <ellipse cx="12" cy="12" rx="9" ry="4.2" stroke="currentColor" strokeWidth="1.5" transform="rotate(60 12 12)" />
      <ellipse cx="12" cy="12" rx="9" ry="4.2" stroke="currentColor" strokeWidth="1.5" transform="rotate(120 12 12)" />
      <circle cx="12" cy="12" r="2.1" fill="currentColor" />
    </svg>
  );
}

/** Everything the workbench reads for one Project, kept together so a switch cannot mix rows. */
interface ProjectData {
  readonly root: string;
  readonly cells: readonly CellView[];
  readonly branches: readonly BranchRef[];
  readonly requests: readonly CoreRequestView[] | null;
  readonly requestsError: string | null;
  readonly branchErrors: readonly string[];
}

/** Where the「打开文件夹」flow currently stands. */
type OpenState =
  | { readonly kind: "idle" }
  | { readonly kind: "checking"; readonly label: string }
  | { readonly kind: "plain"; readonly path: string }
  | { readonly kind: "initBusy"; readonly path: string };

/** How many branches the workbench reads in full to attribute requests. */
const BRANCH_DETAIL_LIMIT = 12;

function basename(path: string): string {
  const parts = path.split(/[\\/]/).filter((part) => part.length > 0);
  return parts[parts.length - 1] ?? path;
}

interface ConversationRef {
  readonly id: string;
  readonly mode: "chat" | "research";
  readonly label: string;
  readonly cellId: string | null;
}

interface WorkbenchProps {
  readonly rawProfile: string;
  readonly view: Exclude<ShellPane, "settings">;
  readonly root: string;
  readonly onRootChange: (value: string) => void;
  readonly selection: CellSelection | null;
  readonly onSelect: (value: CellSelection | null) => void;
  readonly leftOpen: boolean;
  readonly rightOpen: boolean;
  readonly modelConfigured: boolean | null;
  readonly onOpenSettings: () => void;
  readonly drawerOpen: boolean;
  readonly onOpenDrawer: () => void;
  readonly onCloseDrawer: () => void;
  readonly transport: "local" | "ssh";
  /** Canvas double-click hands the branch to the conversation pane. */
  readonly onOpenChat: () => void;
}

/**
 * Project-first workbench, in one layer of three panes.
 *
 * The operator opens a folder; the owner decides whether it is a Project, sits inside one, or is
 * plain (then the panel offers `init`). Left: projects, research branches, registered sessions.
 * Middle: the conversation workbench (default), split canvas + conversation, or the canvas.
 * Right: the live research inspector, collapsible. Opening a session still opens its detail page.
 */
function Workbench({
  rawProfile,
  view,
  root,
  onRootChange,
  selection,
  onSelect,
  leftOpen,
  rightOpen,
  modelConfigured,
  onOpenSettings,
  drawerOpen,
  onOpenDrawer,
  onCloseDrawer,
  transport,
  onOpenChat,
}: WorkbenchProps): ReactElement {
  const [projects, setProjects] = useState<readonly KnownProject[]>(() =>
    mergeProjects(recentProjectRoots(), []),
  );
  const [currentRoot, setCurrentRoot] = useState<string | null>(null);
  const [data, setData] = useState<ProjectData | null>(null);
  const [dataError, setDataError] = useState<string | null>(null);
  const [dataLoading, setDataLoading] = useState(false);
  const [open, setOpen] = useState<OpenState>({ kind: "idle" });
  const [openError, setOpenError] = useState<string | null>(null);
  const [initName, setInitName] = useState("");
  const [initQuestion, setInitQuestion] = useState("");
  const [initPurpose, setInitPurpose] = useState("");
  const [initScope, setInitScope] = useState("");
  const [initError, setInitError] = useState<string | null>(null);
  const [scanErrors, setScanErrors] = useState<readonly (readonly [string, string])[]>([]);
  const [pendingEntry, setPendingEntry] = useState<string | null>(null);
  const [openRequest, setOpenRequest] = useState<string | null>(null);
  const [chatMode, setChatMode] = useState(false);
  const [conversations, setConversations] = useState<readonly ConversationRef[]>([]);
  const [activeConversation, setActiveConversation] = useState<string | null>(null);
  const [tools, setTools] = useState<readonly ToolCard[]>([]);
  const [previewFile, setPreviewFile] = useState<string | null>(null);
  const token = useRef(0);

  const activeCellRef = useRef<{ cellId: string; name: string } | null>(null);

  const openSeconds = useElapsed(open.kind === "checking" || open.kind === "initBusy");
  const loadSeconds = useElapsed(dataLoading);

  const remember = useCallback((projectRoot: string, store: string, origin: "recent" | "scan") => {
    const recent = rememberProject(projectRoot);
    setProjects((previous) => {
      const rest = previous.filter((item) => item.root !== projectRoot);
      const carried = mergeProjects(recent, []).slice(1);
      return [{ root: projectRoot, store, origin }, ...rest, ...carried]
        .filter((item, index, all) => all.findIndex((candidate) => candidate.root === item.root) === index)
        .slice(0, 20);
    });
  }, []);

  const loadProject = useCallback(
    async (projectRoot: string) => {
      const mine = ++token.current;
      setCurrentRoot(projectRoot);
      setData(null);
      setOpenRequest(null);
      setDataError(null);
      setDataLoading(true);
      try {
        const [cellsRaw, requestsRaw] = await Promise.all([
          listCells(rawProfile, projectRoot),
          coreRequests(rawProfile, projectRoot).catch((caught: unknown) => {
            throw new Error(toBridgeError(caught).message);
          }),
        ]);
        const cells = parseCellViews(cellsRaw);
        let requests: readonly CoreRequestView[] | null = null;
        let requestsError: string | null = null;
        try {
          requests = parseCoreRequests(requestsRaw);
        } catch (caught) {
          requestsError = toBridgeError(caught).message;
        }
        const branchErrors: string[] = [];
        const branches: BranchRef[] = [];
        const limited = cells.slice(0, BRANCH_DETAIL_LIMIT);
        const details = await Promise.all(
          limited.map(async (cell) => {
            try {
              return parseCellDetail(await cellDetail(rawProfile, projectRoot, cell.cellId));
            } catch (caught) {
              branchErrors.push(`${cell.name}：${toBridgeError(caught).message}`);
              return null;
            }
          }),
        );
        details.forEach((detail, index) => {
          const cell = limited[index];
          if (detail === null || cell === undefined) return;
          branches.push({ cellId: cell.cellId, name: cell.name, requestIds: detail.requestIds });
        });
        if (mine !== token.current) return;
        setData({ root: projectRoot, cells, branches, requests, requestsError, branchErrors });
        setDataLoading(false);
      } catch (caught) {
        if (mine !== token.current) return;
        setDataError(toBridgeError(caught).message);
        setDataLoading(false);
      }
    },
    [rawProfile],
  );

  const scan = useCallback(async () => {
    if (root.trim().length === 0) {
      setOpenError("先在左栏的扫描框里填一个根目录，或用「打开项目文件夹」直接选一个");
      return;
    }
    setOpenError(null);
    setScanErrors([]);
    try {
      const found = parseDiscoveryView(await discoverProjects(rawProfile, root));
      setProjects((previous) => {
        const recent = recentProjectRoots();
        const merged = [...mergeProjects(recent, found.projects)];
        for (const item of previous) {
          if (!merged.some((candidate) => candidate.root === item.root)) merged.push(item);
        }
        return merged;
      });
      setScanErrors(found.scanErrors);
      if (found.projects.length === 0) {
        setOpenError("这个目录下没有发现 Project：可以打开一个具体项目文件夹，或把这里初始化成 Project");
      }
    } catch (caught) {
      setOpenError(toBridgeError(caught).message);
    }
  }, [rawProfile, root]);

  // Read the most recent Project once, so a restart lands on the work the operator had open.
  useEffect(() => {
    const first = recentProjectRoots()[0];
    if (first !== undefined) {
      void loadProject(first);
    }
    // Intentionally once: the recent list is read at mount, not on every render.
  }, []);

  // A Project always has a context: its entry branch (`cells[0]`), even with 0 registered research.
  useEffect(() => {
    if (data === null || chatMode) return;
    if (selection !== null && selection.root === data.root) return;
    const cell = data.cells[0];
    if (cell === undefined) return;
    onSelect({ root: data.root, cellId: cell.cellId, name: cell.name });
  }, [chatMode, data, onSelect, selection]);

  // After `init`, the entry branch the owner created is selected as soon as its Cell shows up.
  useEffect(() => {
    if (pendingEntry === null || data === null) return;
    const cell = data.cells.find((candidate) => candidate.cellId === pendingEntry);
    setPendingEntry(null);
    if (cell !== undefined) {
      setChatMode(false);
      onSelect({ root: data.root, cellId: cell.cellId, name: cell.name });
    }
  }, [data, onSelect, pendingEntry]);

  const openFolder = useCallback(async () => {
    setOpenError(null);
    setInitError(null);
    let path: string | null = null;
    try {
      path = await pickFolder();
    } catch (caught) {
      setOpenError(toBridgeError(caught).message);
      return;
    }
    if (path === null) return;
    setOpen({ kind: "checking", label: path });
    try {
      const located = locationOf(parseLocateAnswer(await locateRoot(rawProfile, path)));
      if (located.kind === "project") {
        setOpen({ kind: "idle" });
        onRootChange(located.root);
        remember(located.root, "unknown", "recent");
        await loadProject(located.root);
        return;
      }
      setOpen({ kind: "plain", path });
      setInitName(basename(path));
      setInitQuestion("");
      setInitPurpose("");
      setInitScope("");
    } catch (caught) {
      setOpen({ kind: "idle" });
      setOpenError(toBridgeError(caught).message);
    }
  }, [loadProject, onRootChange, rawProfile, remember]);

  const createProject = useCallback(async () => {
    if (open.kind !== "plain") return;
    const path = open.path;
    setOpen({ kind: "initBusy", path });
    setInitError(null);
    try {
      const created = parseProjectInit(
        await initProject(rawProfile, path, initName, initQuestion, initPurpose, initScope),
      );
      setOpen({ kind: "idle" });
      remember(created.workspaceRoot, "unknown", "recent");
      onRootChange(created.workspaceRoot);
      setPendingEntry(created.entryCellId);
      await loadProject(created.workspaceRoot);
    } catch (caught) {
      setOpen({ kind: "plain", path });
      setInitError(toBridgeError(caught).message);
    }
  }, [initName, initPurpose, initQuestion, initScope, loadProject, onRootChange, open, rawProfile, remember]);

  const rows: readonly ResearchRow[] | null =
    data !== null && data.requests !== null ? researchRows(data.requests, data.branches) : null;
  const detailRow =
    openRequest !== null && rows !== null ? (rows.find((row) => row.requestId === openRequest) ?? null) : null;
  const tree: ProjectTree | null = data === null ? null : buildProjectTree(data.cells, rows ?? []);
  const showOnboarding = currentRoot === null && projects.length === 0;
  const initPath = open.kind === "plain" || open.kind === "initBusy" ? open.path : null;
  const activeCell = selection !== null && selection.root === (data?.root ?? "") ? selection : null;
  const unbound = rows?.find((row) => row.cellId === null) ?? null;
  activeCellRef.current = activeCell === null ? null : { cellId: activeCell.cellId, name: activeCell.name };

  const archive = useCallback(
    async (requestId: string): Promise<string> => {
      if (data === null || activeCell === null) throw new Error("先选一个研究分支，归档需要一个归属");
      await linkRequest(rawProfile, data.root, activeCell.cellId, requestId);
      await loadProject(data.root);
      return `已把 ${requestId} 归档到「${activeCell.name}」`;
    },
    [activeCell, data, loadProject, rawProfile],
  );

  const startChat = useCallback(() => {
    setChatMode(true);
    setOpenRequest(null);
    setActiveConversation(null);
    setTools([]);
    onSelect(null);
  }, [onSelect]);

  const openConversation = useCallback((conversationId: string) => {
    const found = conversations.find((item) => item.id === conversationId);
    setActiveConversation(conversationId);
    setChatMode(found === undefined || found.mode === "chat");
    setOpenRequest(null);
  }, [conversations]);

  const noteConversation = useCallback(
    (conversationId: string) => {
      setConversations((previous) => {
        if (previous.some((item) => item.id === conversationId)) return previous;
        return [
          {
            id: conversationId,
            mode: (chatMode ? "chat" : "research") as "chat" | "research",
            label: chatMode ? "普通会话" : (activeCellRef.current?.name ?? "研究会话"),
            cellId: chatMode ? null : (activeCellRef.current?.cellId ?? null),
          },
          ...previous,
        ].slice(0, 20);
      });
      setActiveConversation(conversationId);
    },
    [chatMode],
  );

  const selectCell = useCallback(
    (rootPath: string, cellId: string, name: string) => {
      setChatMode(false);
      onSelect({ root: rootPath, cellId, name });
    },
    [onSelect],
  );

  return (
    <div className="bh-workbench" data-left={leftOpen ? "open" : "closed"} data-right={rightOpen ? "open" : "closed"}>
      {leftOpen && (
        <SidebarWorkspace
          projects={projects}
          currentRoot={currentRoot}
          onOpenProject={(projectRoot, store, origin) => {
            onRootChange(projectRoot);
            remember(projectRoot, store, origin);
            void loadProject(projectRoot);
          }}
          onPickFolder={() => void openFolder()}
          pickBusy={open.kind === "checking" || open.kind === "initBusy"}
          tree={tree}
          rows={rows}
          selectionCellId={activeCell?.cellId ?? null}
          openRequestId={openRequest}
          onOpenRow={(requestId) => {
            setOpenRequest(requestId);
            setChatMode(false);
          }}
          onSelectCell={(cellId, name) => {
            if (data === null) return;
            selectCell(data.root, cellId, name);
          }}
          onNewChat={startChat}
          chatMode={chatMode}
          branchErrors={data?.branchErrors ?? []}
          scanRoot={root}
          onScanRootChange={onRootChange}
          onScan={() => void scan()}
          scanErrors={scanErrors}
          loading={dataLoading}
          sessions={conversations.map((item) => ({
            id: item.id,
            label: item.label,
            mode: item.mode,
            active: item.id === activeConversation,
          }))}
          onOpenSession={openConversation}
        />
      )}

      <main className="bh-center">
        {openError !== null && <p className="bh-warn">{openError}</p>}
        {initPath !== null && (
          <div className="bh-init" data-testid="console-init-card">
            <p className="bh-init-title">{initPath} 还不是 Project</p>
            <p className="bh-init-body">
              可以在这里建一个 Project（写入该目录的 .bioharness/），也可以取消、按普通目录继续用。
            </p>
            <div className="bh-init-grid">
              <label className="bh-label">
                项目名称
                <input
                  className="mt-1 w-full bh-input"
                  data-testid="console-init-name"
                  value={initName}
                  onChange={(event) => setInitName(event.target.value)}
                />
              </label>
              <label className="bh-label">
                研究问题
                <input
                  className="mt-1 w-full bh-input"
                  data-testid="console-init-question"
                  placeholder="这个项目要回答什么"
                  value={initQuestion}
                  onChange={(event) => setInitQuestion(event.target.value)}
                />
              </label>
              <label className="bh-label">
                研究目的
                <input
                  className="mt-1 w-full bh-input"
                  data-testid="console-init-purpose"
                  placeholder="为什么做这项研究"
                  value={initPurpose}
                  onChange={(event) => setInitPurpose(event.target.value)}
                />
              </label>
              <label className="bh-label">
                研究范围
                <input
                  className="mt-1 w-full bh-input"
                  data-testid="console-init-scope"
                  placeholder="边界在哪里（数据 / 样本 / 时间）"
                  value={initScope}
                  onChange={(event) => setInitScope(event.target.value)}
                />
              </label>
            </div>
            {initError !== null && <p className="bh-init-error">{initError}</p>}
            <div className="bh-init-actions">
              <button
                type="button"
                data-testid="console-init-submit"
                onClick={() => void createProject()}
                disabled={
                  open.kind === "initBusy" ||
                  initName.trim() === "" ||
                  initQuestion.trim() === "" ||
                  initPurpose.trim() === "" ||
                  initScope.trim() === ""
                }
                className="bh-btn bh-btn--primary disabled:opacity-50"
              >
                {open.kind === "initBusy" ? busyLabel("初始化中…", openSeconds) : "初始化为 Project"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpen({ kind: "idle" });
                  setInitError(null);
                }}
                className="bh-btn bh-btn--ghost"
              >
                先不了
              </button>
            </div>
          </div>
        )}

        {showOnboarding && (
          <ol className="bh-steps">
            {CONSOLE_STEPS.map((step, index) => (
              <li key={step.title} className="bh-step">
                <span className="bh-step-index">0{index + 1}</span>
                <p className="bh-step-title">{step.title}</p>
                <p className="bh-step-body">{step.body}</p>
              </li>
            ))}
          </ol>
        )}

        {currentRoot !== null && dataLoading && <p className="bh-loading">{busyLabel("读取项目…", loadSeconds)}</p>}
        {dataError !== null && <p className="bh-warn">{dataError}</p>}

        {detailRow !== null && data !== null ? (
          <div className="bh-detail-wrap">
            <button type="button" className="bh-btn bh-btn--ghost" onClick={() => setOpenRequest(null)}>
              ← 回到对话工作台
            </button>
            <ResearchPage
              rawProfile={rawProfile}
              root={data.root}
              request={detailRow}
              cellId={detailRow.cellId}
              cellName={detailRow.cellName}
              onBack={() => setOpenRequest(null)}
              onOpenWorkflow={() => {
                setOpenRequest(null);
                if (detailRow.cellId === null) return;
                selectCell(data.root, detailRow.cellId, detailRow.cellName ?? "研究分支");
              }}
            />
          </div>
        ) : view === "canvas" ? (
          data !== null && tree !== null ? (
            <div className="bh-pane bh-pane--canvas">
              <CanvasMap
                root={data.root}
                projectName={basename(data.root)}
                tree={tree}
                selectedCellId={activeCell?.cellId ?? null}
                  onSelectCell={(cellId, name) => {
                  if (data === null) return;
                  selectCell(data.root, cellId, name);
                }}
                onOpenCell={(cellId, name) => {
                  if (data === null) return;
                  selectCell(data.root, cellId, name);
                  onOpenChat();
                }}
              />
            </div>
          ) : (
            <p className="bh-loading">打开一个 Project 后，这里显示它的研究画布。</p>
          )
        ) : view === "split" ? (
          <div className="bh-split">
            <div className="bh-pane bh-pane--canvas">
              {data !== null && tree !== null ? (
                <CanvasMap
                  root={data.root}
                  projectName={basename(data.root)}
                  tree={tree}
                  selectedCellId={activeCell?.cellId ?? null}
                  onSelectCell={(cellId, name) => {
                    if (data === null) return;
                    selectCell(data.root, cellId, name);
                  }}
                  onOpenCell={(cellId, name) => {
                    if (data === null) return;
                    selectCell(data.root, cellId, name);
                    onOpenChat();
                  }}
                />
              ) : (
                <p className="bh-loading">画布随 Project 打开。</p>
              )}
            </div>
            <ConversationWorkbench
              rawProfile={rawProfile}
              root={data?.root ?? null}
              cellId={chatMode ? null : (activeCell?.cellId ?? null)}
              cellName={chatMode ? null : (activeCell?.name ?? null)}
              unbound={unbound === null ? null : { requestId: unbound.requestId, question: unbound.question }}
              onArchive={archive}
              onTurnEnd={() => {
                if (data !== null) void loadProject(data.root);
              }}
              modelConfigured={modelConfigured}
              onOpenSettings={onOpenSettings}
              resetKey={`${data?.root ?? ""}:${chatMode ? "chat" : (activeCell?.cellId ?? "none")}`}
              conversationId={activeConversation}
              onConversation={noteConversation}
              onTools={setTools}
            />
          </div>
        ) : (
          <ConversationWorkbench
            rawProfile={rawProfile}
            root={data?.root ?? null}
            cellId={chatMode ? null : (activeCell?.cellId ?? null)}
            cellName={chatMode ? null : (activeCell?.name ?? null)}
            unbound={unbound === null ? null : { requestId: unbound.requestId, question: unbound.question }}
            onArchive={archive}
            onTurnEnd={() => {
              if (data !== null) void loadProject(data.root);
            }}
            modelConfigured={modelConfigured}
            onOpenSettings={onOpenSettings}
            resetKey={`${data?.root ?? ""}:${chatMode ? "chat" : (activeCell?.cellId ?? "none")}`}
            conversationId={activeConversation}
            onConversation={noteConversation}
            onTools={setTools}
          />
        )}
      </main>

      {rightOpen && view !== "canvas" && data !== null && tree !== null && (
        <ResearchRail
          rawProfile={rawProfile}
          root={data.root}
          tree={tree}
          rows={rows ?? []}
          openRow={detailRow}
          selection={activeCell === null ? null : { cellId: activeCell.cellId, name: activeCell.name }}
          onSelectCell={(cellId, name) => selectCell(data.root, cellId, name)}
          tools={tools}
          onPreviewFile={(path) => {
            setPreviewFile(path);
            onOpenDrawer();
          }}
        />
      )}

      <EvidenceDrawer
        open={drawerOpen}
        rawProfile={rawProfile}
        transport={transport}
        selection={activeCell}
        root={data?.root ?? null}
        file={previewFile}
        onClose={() => {
          setPreviewFile(null);
          onCloseDrawer();
        }}
      />
    </div>
  );
}

/** 空工作台时的三步引导，纯展示、不触发任何调用。 */
const CONSOLE_STEPS: ReadonlyArray<{ title: string; body: string }> = [
  { title: "打开一个项目文件夹", body: "选目录即可；owner 会判断它是不是 Project、还是在某个 Project 里面。" },
  { title: "不是 Project 就初始化", body: "给个名称和研究问题，一次 init 建成项目，之后打开就认得。" },
  { title: "首屏直接提问", body: "选中项目就能发第一句：0 条研究也不需要先选分支或手填 ID。" },
];
