//! 桌面壳层：v7 单层三栏 + 顶栏四入口。
//!
//! v0.3.0 是「外层 9 项后台菜单套内层项目栏」，双层导航把视区挤没了，首屏还满屏过期文案。
//! 这里按甲方 v7 原型收成一层：顶栏（对话工作台 / 分屏联动 / 研究画布 / 设置中心 + 证据抽屉 +
//! 深色模式 + 宿主状态点）＋ 单层三栏（左工作区 / 中主区 / 可折叠右检查器）。
//!
//! 原「科学工作流 / 对话 / 执行追踪 / 证据 / 能力目录」五个调试页不再占一级导航：研究实况进
//! 右栏，原始事件流折叠进「设置 → Core 与系统诊断」，其余能力跟着上下文走。

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactElement } from "react";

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
  verifiedResearchRows,
  projectDataForRefresh,
  selectEntryCell,
  sessionsForProject,
  workbenchScopeKey,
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

  const hostState = !tauri ? "preview" : form.transport === "ssh" || engineDir === null ? "warn" : "ready";
  const hostLabel =
    hostState === "preview" ? "浏览器预览 · 无桥接" : form.transport === "ssh" ? "远程宿主 · 待附着" : hostState === "warn" ? "引擎未内置" : "本机引擎已内置";

  return (
    <div className="bh-shell">
      <header className="bh-topbar">
        <div className="bh-topbar-brand">
          <span className="bh-brand-mark" aria-hidden="true">
            <BrandGlyph />
          </span>
          <p className="bh-brand-name">BioHarness 科研工作台</p>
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

      {form.transport === "local" && (orphan !== null || (tauri && engineDir === null)) && (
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
              启动时读取到一个本机 Receptor 记录（当前模式与归属待核验）：
              <code className="bh-mono">{orphan.url}</code>
              {orphan.workspace === undefined ? "" : `（工作区 ${orphan.workspace}）`}
              <button type="button" className="bh-btn bh-btn--ghost shrink-0" onClick={() => openSettings("core")}>
                查看运行状态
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
        ) : null}
        {/* Keep one Workbench alive when Settings has focus. The view is not the session. */}
        <div className="bh-workbench-host" hidden={pane === "settings"}>
          <Workbench
            rawProfile={rawProfile}
            view={pane === "settings" ? "chat" : pane}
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
        </div>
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

function basename(path: string): string {
  const parts = path.split(/[\\/]/).filter((part) => part.length > 0);
  return parts[parts.length - 1] ?? path;
}

interface ConversationRef {
  readonly id: string;
  readonly root: string;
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
    mergeProjects(transport === "local" ? recentProjectRoots() : [], []),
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
  const [pendingEntry, setPendingEntry] = useState<{ root: string; id: string } | null>(null);
  const [openRequest, setOpenRequest] = useState<string | null>(null);
  const [chatMode, setChatMode] = useState(false);
  const [chatGeneration, setChatGeneration] = useState(0);
  const [conversations, setConversations] = useState<readonly ConversationRef[]>([]);
  const [activeConversation, setActiveConversation] = useState<string | null>(null);
  const [tools, setTools] = useState<readonly ToolCard[]>([]);
  const [previewFile, setPreviewFile] = useState<string | null>(null);
  const token = useRef(0);
  const hostScope = useRef(rawProfile);
  const hostGeneration = useRef(0);
  const currentRootRef = useRef<string | null>(null);

  // A changed profile is a changed owner. Invalidate the old loads before painting
  // and never send local recent paths or a prior selection to a remote profile.
  useLayoutEffect(() => {
    if (hostScope.current === rawProfile) return;
    hostScope.current = rawProfile;
    ++hostGeneration.current;
    ++token.current;
    currentRootRef.current = null;
    setCurrentRoot(null);
    setData(null);
    setDataError(null);
    setDataLoading(false);
    setOpen({ kind: "idle" });
    setOpenError(null);
    setInitError(null);
    setPendingEntry(null);
    setOpenRequest(null);
    setChatMode(false);
    setActiveConversation(null);
    setConversations([]);
    setTools([]);
    setPreviewFile(null);
    setScanErrors([]);
    onSelect(null);
    const recent = transport === "local" ? recentProjectRoots() : [];
    setProjects(mergeProjects(recent, []));
    onRootChange(recent[0] ?? "");
  }, [rawProfile, transport, onRootChange, onSelect]);

  const openSeconds = useElapsed(open.kind === "checking" || open.kind === "initBusy");
  const loadSeconds = useElapsed(dataLoading);

  const remember = useCallback((projectRoot: string, store: string, origin: "recent" | "scan") => {
    if (hostScope.current !== rawProfile) return;
    const recent = transport === "local" ? rememberProject(projectRoot) : [];
    setProjects((previous) => {
      const rest = previous.filter((item) => item.root !== projectRoot);
      const carried = mergeProjects(recent, []).filter((item) => item.root !== projectRoot);
      return [{ root: projectRoot, store, origin }, ...rest, ...carried]
        .filter((item, index, all) => all.findIndex((candidate) => candidate.root === item.root) === index);
    });
  }, [rawProfile, transport]);

  const loadProject = useCallback(
    async (projectRoot: string) => {
      if (hostScope.current !== rawProfile) return;
      const mine = ++token.current;
      if (currentRootRef.current !== projectRoot) {
        currentRootRef.current = projectRoot;
        setOpenRequest(null);
        setActiveConversation(null);
        setChatMode(false);
        setTools([]);
        setPreviewFile(null);
        onSelect(null);
      }
      setCurrentRoot(projectRoot);
      setData((previous) => projectDataForRefresh(previous, projectRoot));
      setDataError(null);
      setDataLoading(true);
      try {
        const [cellsResult, requestsResult] = await Promise.allSettled([
          listCells(rawProfile, projectRoot),
          coreRequests(rawProfile, projectRoot),
        ]);
        if (mine !== token.current) return;
        if (cellsResult.status === "rejected") throw new Error(toBridgeError(cellsResult.reason).message);
        const cells = parseCellViews(cellsResult.value);
        let requests: readonly CoreRequestView[] | null = null;
        let requestsError: string | null = null;
        try {
          if (requestsResult.status === "rejected") throw new Error(toBridgeError(requestsResult.reason).message);
          requests = parseCoreRequests(requestsResult.value);
        } catch (caught) {
          requestsError = toBridgeError(caught).message;
        }
        const branchErrors: string[] = [];
        const branches: BranchRef[] = [];
        // Read every owner Cell detail without flooding remote hosts. Missing details
        // cannot establish that a Request has no branch.
        for (const cell of cells) {
          if (mine !== token.current) return;
          try {
            const detail = parseCellDetail(await cellDetail(rawProfile, projectRoot, cell.cellId));
            if (mine !== token.current) return;
            if (detail.cellId !== cell.cellId || detail.projectId !== cell.projectId) {
              throw new Error("Cell detail 的 owner 身份不匹配");
            }
            branches.push({ cellId: cell.cellId, name: cell.name, requestIds: detail.requestIds });
          } catch (caught) {
            branchErrors.push(`${cell.name}：${toBridgeError(caught).message}`);
          }
        }
        if (mine !== token.current) return;
        setData({ root: projectRoot, cells, branches, requests, requestsError, branchErrors });
        setDataLoading(false);
      } catch (caught) {
        if (mine !== token.current) return;
        setDataError(toBridgeError(caught).message);
        setDataLoading(false);
      }
    },
    [rawProfile, onSelect],
  );

  const scan = useCallback(async () => {
    if (root.trim().length === 0) {
      setOpenError("先在左栏的扫描框里填一个根目录，或用「打开项目文件夹」直接选一个");
      return;
    }
    setOpenError(null);
    setScanErrors([]);
    const generation = hostGeneration.current;
    try {
      const found = parseDiscoveryView(await discoverProjects(rawProfile, root));
      if (generation !== hostGeneration.current) return;
      setProjects((previous) => {
        const recent = transport === "local" ? recentProjectRoots() : [];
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
      if (generation === hostGeneration.current) setOpenError(toBridgeError(caught).message);
    }
  }, [rawProfile, root, transport]);

  // Only local profiles may restore a local recent root. Remote discovery requires
  // an explicit owner-side path, never the local folder picker or localStorage.
  useEffect(() => {
    if (transport !== "local") return;
    const first = recentProjectRoots()[0];
    if (first !== undefined) void loadProject(first);
  }, [loadProject, transport]);

  // Projects enforces a complete single tree rooted at its authoritative entry Cell.
  // A missing/ambiguous tree does not silently turn research into ordinary chat.
  useEffect(() => {
    if (data === null || chatMode) return;
    if (selection !== null && selection.root === data.root && data.cells.some((cell) => cell.cellId === selection.cellId)) return;
    const cell = selectEntryCell(data.cells);
    if (cell === null) return;
    onSelect({ root: data.root, cellId: cell.cellId, name: cell.name });
  }, [chatMode, data, onSelect, selection]);

  // After `init`, the entry branch the owner created is selected as soon as its Cell shows up.
  useEffect(() => {
    if (pendingEntry === null || data === null) return;
    const cell = pendingEntry.root === data.root
      ? data.cells.find((candidate) => candidate.cellId === pendingEntry.id)
      : undefined;
    setPendingEntry(null);
    if (cell !== undefined) {
      setChatMode(false);
      onSelect({ root: data.root, cellId: cell.cellId, name: cell.name });
    }
  }, [data, onSelect, pendingEntry]);

  const openFolder = useCallback(async () => {
    setOpenError(null);
    setInitError(null);
    if (transport !== "local") {
      setOpenError("远程宿主需通过扫描输入已授权的远程目录；不能将本机目录转发至 SSH。");
      return;
    }
    const generation = hostGeneration.current;
    let path: string | null = null;
    try {
      path = await pickFolder();
    } catch (caught) {
      if (generation === hostGeneration.current) setOpenError(toBridgeError(caught).message);
      return;
    }
    if (path === null || generation !== hostGeneration.current) return;
    setOpen({ kind: "checking", label: path });
    try {
      const located = locationOf(parseLocateAnswer(await locateRoot(rawProfile, path)));
      if (generation !== hostGeneration.current) return;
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
      if (generation !== hostGeneration.current) return;
      setOpen({ kind: "idle" });
      setOpenError(toBridgeError(caught).message);
    }
  }, [loadProject, onRootChange, rawProfile, remember, transport]);

  const createProject = useCallback(async () => {
    if (open.kind !== "plain" || transport !== "local" || hostScope.current !== rawProfile) return;
    const path = open.path;
    const generation = hostGeneration.current;
    setOpen({ kind: "initBusy", path });
    setInitError(null);
    try {
      const created = parseProjectInit(
        await initProject(rawProfile, path, initName, initQuestion, initPurpose, initScope),
      );
      if (generation !== hostGeneration.current) return;
      setOpen({ kind: "idle" });
      remember(created.workspaceRoot, "unknown", "recent");
      onRootChange(created.workspaceRoot);
      setPendingEntry({ root: created.workspaceRoot, id: created.entryCellId });
      await loadProject(created.workspaceRoot);
    } catch (caught) {
      if (generation !== hostGeneration.current) return;
      setOpen({ kind: "plain", path });
      setInitError(toBridgeError(caught).message);
    }
  }, [initName, initPurpose, initQuestion, initScope, loadProject, onRootChange, open, rawProfile, remember, transport]);

  const rows: readonly ResearchRow[] | null =
    data === null ? null : verifiedResearchRows(data.cells, data.branches, data.requests);
  const detailRow =
    openRequest !== null && rows !== null ? (rows.find((row) => row.requestId === openRequest) ?? null) : null;
  const tree: ProjectTree | null = data === null || rows === null ? null : buildProjectTree(data.cells, rows);
  const initPath = open.kind === "plain" || open.kind === "initBusy" ? open.path : null;
  const activeCell = selection !== null && selection.root === data?.root && data.cells.some((cell) => cell.cellId === selection.cellId) ? selection : null;
  const unbound = rows?.find((row) => row.cellId === null) ?? null;
  const projectSessions = sessionsForProject(conversations, data?.root ?? null);
  const mode = chatMode ? "chat" : "research";

  const archive = useCallback(
    async (requestId: string): Promise<string> => {
      if (data === null || activeCell === null || dataLoading || dataError !== null || rows === null ||
          !rows.some((row) => row.requestId === requestId && row.cellId === null)) {
        throw new Error("当前项目或 Request 归属尚未核验，暂停归档");
      }
      const generation = hostGeneration.current;
      await linkRequest(rawProfile, data.root, activeCell.cellId, requestId);
      if (generation === hostGeneration.current && currentRootRef.current === data.root) await loadProject(data.root);
      return `已把 ${requestId} 归档到「${activeCell.name}」`;
    },
    [activeCell, data, dataError, dataLoading, loadProject, rawProfile, rows],
  );

  const startChat = useCallback(() => {
    setChatMode(true);
    setChatGeneration((value) => value + 1);
    setOpenRequest(null);
    setActiveConversation(null);
    setTools([]);
    onSelect(null);
  }, [onSelect]);

  const openConversation = useCallback((conversationId: string) => {
    if (data === null) return;
    const found = sessionsForProject(conversations, data.root).find((item) => item.id === conversationId);
    if (found === undefined) return;
    if (found.mode === "research") {
      const cell = data.cells.find((item) => item.cellId === found.cellId);
      if (cell === undefined) {
        setOpenError("会话归属的分支尚未核验，不能在当前分支接管。");
        return;
      }
      onSelect({ root: data.root, cellId: cell.cellId, name: cell.name });
    } else {
      onSelect(null);
    }
    setActiveConversation(conversationId);
    setChatMode(found.mode === "chat");
    setOpenRequest(null);
    setTools([]);
  }, [conversations, data, onSelect]);

  const noteConversation = useCallback(
    (conversationId: string) => {
      if (data === null || hostScope.current !== rawProfile || currentRootRef.current !== data.root) return;
      if (mode === "research" && activeCell === null) return;
      setConversations((previous) => {
        if (previous.some((item) => item.id === conversationId && item.root === data.root)) return previous;
        return [{
          id: conversationId,
          root: data.root,
          mode,
          label: mode === "chat" ? "普通会话" : (activeCell?.name ?? "研究会话"),
          cellId: mode === "chat" ? null : activeCell?.cellId ?? null,
        }, ...previous];
      });
      setActiveConversation(conversationId);
    },
    [activeCell, data, mode, rawProfile],
  );

  const selectCell = useCallback(
    (rootPath: string, cellId: string, name: string) => {
      if (currentRootRef.current !== rootPath) return;
      if (chatMode || activeCell?.cellId !== cellId || activeCell.root !== rootPath) {
        setActiveConversation(null);
        setTools([]);
      }
      setChatMode(false);
      setOpenRequest(null);
      onSelect({ root: rootPath, cellId, name });
    },
    [activeCell, chatMode, onSelect],
  );

  return (
    <div
      className="bh-workbench"
      data-left={leftOpen ? "open" : "closed"}
      data-right={rightOpen && tree !== null && view !== "canvas" ? "open" : "closed"}
    >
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
          pickUnavailable={transport === "ssh" ? "远程宿主请扫描已授权的远程目录" : undefined}
          tree={tree}
          rows={rows}
          selectionCellId={activeCell?.cellId ?? null}
          openRequestId={openRequest}
          onOpenRow={(requestId) => {
            setOpenRequest(requestId);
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
          sessions={projectSessions.map((item) => ({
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

        {currentRoot !== null && dataLoading && <p className="bh-loading">{busyLabel("读取项目…", loadSeconds)}</p>}
        {dataError !== null && <p className="bh-warn">{dataError}</p>}
        {data !== null && rows === null && (
          <p className="bh-warn">研究登记或归属尚未核验（UNKNOWN）：{data.requestsError ?? "Cell 登记不完整或不一致"}。保留已读取的项目范围；研究列表、画布、右栏与归档待核验，不计为零条研究。</p>
        )}

        {detailRow !== null && data !== null && (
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
                onOpenChat();
              }}
            />
          </div>
        )}
        <div className={view === "split" ? "bh-workbench-content bh-split" : "bh-workbench-content"} hidden={detailRow !== null}>
          {view !== "chat" && (
            <div className="bh-pane bh-pane--canvas" key="canvas">
              {data !== null && tree !== null ? (
                <CanvasMap
                  root={data.root}
                  projectName={basename(data.root)}
                  tree={tree}
                  selectedCellId={activeCell?.cellId ?? null}
                  onSelectCell={(cellId, name) => {
                    if (data !== null) selectCell(data.root, cellId, name);
                  }}
                  onOpenCell={(cellId, name) => {
                    if (data === null) return;
                    selectCell(data.root, cellId, name);
                    onOpenChat();
                  }}
                />
              ) : (
                <p className="bh-loading">{data === null ? "打开一个 Project 后，这里显示它的研究画布。" : "研究登记尚未核验，暂不绘制画布。"}</p>
              )}
            </div>
          )}
          {/* Stable parent/key: switching chat/split/canvas/detail must not remount the composer. */}
          <div className="bh-conversation-slot" key="conversation" hidden={view === "canvas"}>
            <ConversationWorkbench
              rawProfile={rawProfile}
              transport={transport}
              mode={mode}
              scopeFresh={!dataLoading && dataError === null && data !== null && selectEntryCell(data.cells) !== null && (mode === "chat" || activeCell !== null)}
              root={data?.root ?? null}
              cellId={mode === "chat" ? null : (activeCell?.cellId ?? null)}
              cellName={mode === "chat" ? null : (activeCell?.name ?? null)}
              unbound={mode === "research" && unbound !== null ? { requestId: unbound.requestId, question: unbound.question } : null}
              onArchive={archive}
              onTurnEnd={() => {
                if (data !== null && hostScope.current === rawProfile && currentRootRef.current === data.root) void loadProject(data.root);
              }}
              modelConfigured={transport === "local" ? modelConfigured : null}
              onOpenSettings={onOpenSettings}
              resetKey={workbenchScopeKey(data?.root ?? null, mode, activeCell?.cellId ?? null, chatGeneration)}
              conversationId={activeConversation}
              onConversation={noteConversation}
              onTools={setTools}
            />
          </div>
        </div>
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

