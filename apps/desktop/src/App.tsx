import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";

import {
  CAPABILITY_AREAS,
  checkProfile,
  locationOf,
  parseCellDetail,
  parseCellViews,
  parseCoreRequests,
  parseDiscoveryView,
  parseLocalProbe,
  parseLocateAnswer,
  parseProjectInit,
  parseRunStream,
  toBridgeJson,
  type CellView,
  type CoreRequestView,
  type LocalProbeView,
  type RunStreamView,
} from "@bioharness/owner-contracts";
import { Panel, StatusBanner, type LayerReading } from "@bioharness/shared-ui";

import { BindingsPanel } from "./BindingsPanel.js";
import { busyLabel, useElapsed } from "./elapsed.js";
import { EvidenceArea, type CellSelection } from "./CellAreas.js";
import { BranchTreeView } from "./BranchTree.js";
import { ResearchPage } from "./ResearchPage.js";
import { ResearchRail } from "./ResearchRail.js";
import { buildProjectTree } from "./projectTree.js";
import { CanvasMap } from "./CanvasMap.js";
import { parsePort, keepPortText } from "./inputs.js";
import {
  mergeProjects,
  recentProjectRoots,
  rememberProject,
  researchRows,
  type BranchRef,
  type KnownProject,
} from "./projects.js";
import { SettingsArea } from "./SettingsArea.js";
import { applyTheme, readTheme, rememberTheme, type Theme } from "./theme.js";
import { CapabilitiesArea, TraceArea, WorkflowArea } from "./ScienceAreas.js";
import { SessionResume } from "./SessionResume.js";

import {
  appInfo,
  bundledEngineDir,
  cellDetail,
  coreRequests,
  discoverProjects,
  initProject,
  isTauriRuntime,
  layerBadge,
  listCells,
  localProbe,
  localReceptorStatus,
  locateRoot,
  pickFolder,
  stopLocalReceptor,
  readRunEvents,
  toBridgeError,
  validateProfile,
  type AppInfo,
  type LocalReceptorStatus,
} from "./ipc.js";

type AreaId = (typeof CAPABILITY_AREAS)[number]["id"];

interface FormState {
  id: string;
  displayName: string;
  transport: "local" | "ssh";
  host: string;
  /** Always derived from `sshPortText`; the contract wants a number. */
  sshPort: number;
  /** What the operator actually typed, so a cleared field is not silently rewritten to `0`. */
  sshPortText: string;
  user: string;
  identityFile: string;
  localBinDir: string;
}

const INITIAL_FORM: FormState = {
  id: "local",
  displayName: "本机",
  transport: "local",
  host: "",
  sshPort: 22,
  sshPortText: "22",
  user: "",
  identityFile: "",
  localBinDir: "",
};

/**
 * The profile the bridge may see. An unusable port falls back to the default here and is
 * reported by `checkProfile` when it matters, so a half-typed field never travels as `null`.
 */
function profileOf(form: FormState): FormState {
  return { ...form, sshPort: parsePort(form.sshPortText) ?? 22 };
}

/** Which workspace layout the operator is looking at; the mock-up's own three-way switch. */
type WorkspaceView = "chat" | "split" | "canvas";

export function App(): ReactElement {
  const [area, setArea] = useState<AreaId>("console");
  const [view, setView] = useState<WorkspaceView>("chat");
  const [theme, setTheme] = useState<Theme>(() => readTheme());

  // Theme lives on the root element, so the shell, the panels and the ad-hoc areas all switch
  // together; the choice is remembered per machine.
  useEffect(() => {
    applyTheme(theme);
    rememberTheme(theme);
  }, [theme]);
  const [form, setForm] = useState<FormState>(INITIAL_FORM);
  const [notice, setNotice] = useState<string | null>(null);
  const [engineDir, setEngineDir] = useState<string | null>(null);
  const [engineNoticeHidden, setEngineNoticeHidden] = useState(false);
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [badge, setBadge] = useState<string | null>(null);
  // Landing on the last Project the operator opened, instead of an empty path box.
  const [root, setRoot] = useState(() => recentProjectRoots()[0] ?? "");
  const [selection, setSelection] = useState<CellSelection | null>(null);
  const [localCheck, setLocalCheck] = useState<LocalProbeView | null>(null);
  const [localCheckError, setLocalCheckError] = useState<string | null>(null);
  const [orphan, setOrphan] = useState<LocalReceptorStatus | null>(null);
  const [orphanBusy, setOrphanBusy] = useState(false);

  const tauri = isTauriRuntime();
  const profile = profileOf(form);

  const checkLocal = useCallback(async () => {
    setLocalCheckError(null);
    setLocalCheck(null);
    try {
      setLocalCheck(parseLocalProbe(await localProbe(toBridgeJson(profile))));
    } catch (error) {
      setLocalCheckError(toBridgeError(error).message);
    }
  }, [profile]);

  // A build that ships an engine payload should not make the user hunt for its path: seed the
  // local profile once, and say so, instead of silently running against PATH.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const dir = await bundledEngineDir();
      if (cancelled || !dir) {
        return;
      }
      setForm((current) =>
        current.localBinDir ? current : { ...current, localBinDir: dir },
      );
      // Its own state, not the host panel's `notice`: this hint has to be visible on first
      // paint, whatever area the operator landed on.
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
      // The shell stops its Receptor on a normal exit, but a force-quit leaves the process
      // listening with nothing on screen pointing at it. Ask once at startup and offer to
      // adopt or stop it, instead of letting it quietly hold a port.
      if (!isTauriRuntime()) return;
      try {
        const status = await localReceptorStatus();
        if (!cancelled && status.running) setOrphan(status);
      } catch {
        // No shell state to read: nothing to adopt.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const probe = useCallback(async () => {
    setNotice(null);
    setBadge(null);
    const check = checkProfile(profile);
    if (!check.ok) {
      setNotice(`${check.field}：${check.message}`);
      return;
    }
    try {
      const [validated, label] = await Promise.all([
        validateProfile(toBridgeJson(profile)),
        layerBadge("OK", "SUCCEEDED", "OPEN"),
      ]);
      setNotice(`桥接已接受配置：${validated}`);
      setBadge(label);
    } catch (error) {
      const bridgeError = toBridgeError(error);
      setNotice(`${bridgeError.code}：${bridgeError.message}`);
    }
  }, [profile]);

  const stopOrphan = useCallback(async () => {
    setOrphanBusy(true);
    try {
      await stopLocalReceptor();
      setOrphan(null);
      setNotice("已停止上次遗留的本机 Receptor");
    } catch (error) {
      setNotice(`停止失败：${toBridgeError(error).message}`);
    } finally {
      setOrphanBusy(false);
    }
  }, []);

  const active = CAPABILITY_AREAS.find((item) => item.id === area);

  return (
    <div className="bh-shell">
      <nav className="bh-sidebar" aria-label="能力区">
        <div className="bh-brand">
          <span className="bh-brand-mark" aria-hidden="true">
            <BrandGlyph />
          </span>
          <div className="min-w-0">
            <p className="bh-brand-name">BioHarness</p>
            <p className="bh-brand-sub">桌面科研工作台</p>
          </div>
        </div>

        <div className="bh-nav">
          {CAPABILITY_AREAS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if (item.id === "canvas") {
                  setArea("console");
                  setView("canvas");
                  return;
                }
                if (item.id === "console" && view === "canvas") setView("chat");
                setArea(item.id);
              }}
              aria-current={area === item.id ? "page" : undefined}
              className="bh-nav-item"
            >
              <span className="bh-nav-icon" aria-hidden="true">
                <AreaGlyph id={item.id} />
              </span>
              {item.label}
            </button>
          ))}
        </div>

        <div className="bh-sidebar-foot">
          <span className="bh-runtime">
            <span className={`bh-dot ${tauri ? "" : "bh-dot--idle"}`} aria-hidden="true" />
            {tauri ? "桌面壳已就绪" : "浏览器预览：桥接不可用"}
          </span>
          <span>只读 owner · 不写入不执行</span>
          <span data-testid="app-version">
            {info === null ? "版本读取中" : `v${info.version} · ${info.platform}/${info.arch}`}
          </span>
        </div>
      </nav>

      <div className="bh-main">
        <header className="bh-header">
          <div className="min-w-0">
            <h1>{active?.label ?? "BioHarness"}</h1>
            <p className="bh-header-sub">{AREA_BLURB[area]}</p>
          </div>
          <div className="bh-header-meta">
            <div
              className="flex items-center gap-1 rounded-full border border-slate-200 bg-white p-0.5"
              data-testid="workspace-view-switch"
            >
              {(
                [
                  { id: "chat", label: "对话工作台" },
                  { id: "split", label: "分屏联动" },
                ] as const
              ).map((item) => {
                const on = area === "console" && view === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setArea("console");
                      setView(item.id);
                    }}
                    aria-pressed={on}
                    className={`rounded-full px-2.5 py-1 text-[11px] transition ${
                      on ? "bg-slate-900 text-white" : "text-slate-500 hover:bg-slate-100"
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  setArea("console");
                  setView("canvas");
                }}
                aria-pressed={area === "console" && view === "canvas"}
                className={`rounded-full px-2.5 py-1 text-[11px] transition ${
                  area === "console" && view === "canvas"
                    ? "bg-slate-900 text-white"
                    : "text-slate-500 hover:bg-slate-100"
                }`}
              >
                研究画布
              </button>
            </div>
            <button
              type="button"
              className="bh-btn bh-btn--ghost"
              data-testid="theme-toggle"
              aria-pressed={theme === "dark"}
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            >
              {theme === "dark" ? "浅色模式" : "深色模式"}
            </button>
            <span className="bh-chip" title={active?.surface ?? "local"}>
              {SURFACE_LABEL[active?.surface ?? "local"] ?? "只读 owner"}
            </span>
            {selection === null ? (
              <span className="bh-chip">未选 Cell</span>
            ) : (
              <span className="bh-chip bh-chip--ready" title={selection.root}>
                Cell · {selection.name}
              </span>
            )}
          </div>
        </header>

        <main className="bh-content">
          <div className="bh-stack">
            {engineDir !== null && !engineNoticeHidden && (
              <div className="bh-empty" role="status" data-testid="engine-notice">
                <span className="bh-empty-icon" aria-hidden="true">
                  i
                </span>
                <span className="min-w-0 break-all">
                  已使用安装包内置引擎：<code className="bh-mono">{engineDir}</code>
                </span>
                <button
                  type="button"
                  className="bh-btn bh-btn--ghost ml-auto shrink-0"
                  onClick={() => setEngineNoticeHidden(true)}
                >
                  知道了
                </button>
              </div>
            )}
            {orphan !== null && (
              <div className="bh-empty" role="status" data-testid="orphan-receptor">
                <span className="bh-empty-icon" aria-hidden="true">
                  !
                </span>
                <span className="min-w-0 break-all">
                  上一次退出的窗口留下了一个仍在运行的本机 Receptor：
                  <code className="bh-mono">{orphan.url}</code>
                  {orphan.workspace === undefined ? "" : `（工作区 ${orphan.workspace}）`}。
                </span>
                <button
                  type="button"
                  className="bh-btn bh-btn--ghost ml-auto shrink-0"
                  onClick={() => setArea("trace")}
                >
                  去接管
                </button>
                <button
                  type="button"
                  className="bh-btn bh-btn--ghost shrink-0 disabled:opacity-50"
                  disabled={orphanBusy}
                  onClick={() => void stopOrphan()}
                >
                  {orphanBusy ? "停止中…" : "停止它"}
                </button>
              </div>
            )}
            {selection === null && NEEDS_CELL.has(area) && (
              <p className="bh-empty" data-testid="select-cell-hint">
                <span className="bh-empty-icon" aria-hidden="true">
                  i
                </span>
                <span className="min-w-0">还没选 Cell：先连接工作区并选一个，这一页才有可读的对象。</span>
                <button
                  type="button"
                  className="bh-btn bh-btn--ghost ml-auto shrink-0"
                  onClick={() => setArea("console")}
                >
                  去工作台
                </button>
                <button
                  type="button"
                  className="bh-btn bh-btn--ghost shrink-0"
                  onClick={() => setArea("host")}
                >
                  连接配置
                </button>
              </p>
            )}
            {badge === null ? (
              <p className="bh-empty">
                <span className="bh-empty-icon" aria-hidden="true">
                  i
                </span>
                尚无链路记录：工作台只读取 owner，不写入、不执行任务。
              </p>
            ) : (
              <StatusBanner reading={DEFAULT_READING} detail={`桥接返回：${badge}`} />
            )}

        {area === "console" && (
          <ConsoleArea
            rawProfile={toBridgeJson(profile)}
            view={view}
            root={root}
            onRootChange={setRoot}
            selection={selection}
            onSelect={setSelection}
            onOpenResearch={(value) => {
              setSelection(value);
              setArea("workflow");
            }}
          />
        )}

        {area === "host" && (
          <Panel title="连接配置（本机 / SSH）" state="ready">
            <div className="grid max-w-2xl gap-3 sm:grid-cols-2">
              <label className="bh-label">
                标识
                <input
                  className="mt-1 w-full bh-input"
                  value={form.id}
                  onChange={(event) => setForm({ ...form, id: event.target.value })}
                />
              </label>
              <label className="bh-label">
                名称
                <input
                  className="mt-1 w-full bh-input"
                  value={form.displayName}
                  onChange={(event) => setForm({ ...form, displayName: event.target.value })}
                />
              </label>
              <label className="bh-label">
                通道
                <select
                  className="mt-1 w-full bh-input"
                  value={form.transport}
                  onChange={(event) =>
                    setForm({ ...form, transport: event.target.value as "local" | "ssh" })
                  }
                >
                  <option value="local">本机</option>
                  <option value="ssh">SSH</option>
                </select>
              </label>
              {form.transport === "local" && (
                <label className="text-xs text-slate-500 sm:col-span-2">
                  本机 CLI 目录（绝对路径，可留空走 PATH）
                  <input
                    className="mt-1 w-full bh-input"
                    value={form.localBinDir}
                    onChange={(event) => setForm({ ...form, localBinDir: event.target.value })}
                  />
                </label>
              )}
              {form.transport === "ssh" && (
                <>
                  <label className="bh-label">
                    主机
                    <input
                      className="mt-1 w-full bh-input"
                      value={form.host}
                      onChange={(event) => setForm({ ...form, host: event.target.value })}
                    />
                  </label>
                  <label className="bh-label">
                    端口
                    <input
                      type="text"
                      inputMode="numeric"
                      className="mt-1 w-full bh-input"
                      value={form.sshPortText}
                      onChange={(event) => {
                        const sshPortText = keepPortText(event.target.value);
                        setForm({ ...form, sshPortText });
                      }}
                    />
                  </label>
                  <label className="bh-label">
                    登录用户
                    <input
                      className="mt-1 w-full bh-input"
                      value={form.user}
                      onChange={(event) => setForm({ ...form, user: event.target.value })}
                    />
                  </label>
                  <label className="text-xs text-slate-500 sm:col-span-2">
                    私钥绝对路径（不保存密钥本体）
                    <input
                      className="mt-1 w-full bh-input"
                      value={form.identityFile}
                      onChange={(event) => setForm({ ...form, identityFile: event.target.value })}
                    />
                  </label>
                </>
              )}
            </div>
            <div className="mt-4 flex items-center gap-3">
              <button
                type="button"
                onClick={() => void probe()}
                className="bh-btn bh-btn--primary"
              >
                交给桥接校验
              </button>
              {notice !== null && <span className="bh-label">{notice}</span>}
            </div>

            {form.transport === "local" && (
              <div className="mt-5 border-t border-slate-200 pt-4">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => void checkLocal()}
                    className="bh-btn"
                  >
                    本机 CLI 探活（三个 CLI --help）
                  </button>
                  <span className="text-[11px] text-slate-500">
                    只有 ok 才说明这个程序能在本机启动；失败原样显示。
                  </span>
                </div>
                {localCheckError !== null && (
                  <p className="mt-3 text-xs text-amber-700">{localCheckError}</p>
                )}
                {localCheck !== null && (
                  <ul className="mt-3 space-y-1" data-testid="local-probe">
                    {localCheck.programs.map((entry) => (
                      <li key={entry.program} className="text-xs">
                        <span className="font-mono text-slate-700">{entry.program}</span>
                        <span
                          className={`ml-2 rounded px-1.5 py-0.5 ${
                            entry.ok
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-amber-50 text-amber-700"
                          }`}
                        >
                          {entry.ok ? "可启动" : "不可用"}
                        </span>
                        {entry.detail.length > 0 && (
                          <span className="ml-2 break-all text-[11px] text-slate-500">
                            {entry.detail}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </Panel>
        )}

        {area === "host" && <BindingsPanel rawProfile={toBridgeJson(profile)} />}

        {area === "settings" && (
          <SettingsArea info={info} tauri={tauri} rawProfile={toBridgeJson(profile)} />
        )}

        {area === "workflow" && (
          <WorkflowArea
            rawProfile={toBridgeJson(profile)}
            transport={form.transport}
            selection={selection}
          />
        )}

        {area === "trace" && (
          <TraceArea
            rawProfile={toBridgeJson(profile)}
            transport={form.transport}
            selection={selection}
          />
        )}

        {area === "capabilities" && (
          <CapabilitiesArea
            rawProfile={toBridgeJson(profile)}
            transport={form.transport}
            selection={selection}
          />
        )}

        {area === "evidence" && (
          <EvidenceArea
            rawProfile={toBridgeJson(profile)}
            transport={form.transport}
            selection={selection}
          />
        )}

        {area === "dialogue" && (
          <DialogueArea
            rawProfile={toBridgeJson(profile)}
            transport={form.transport}
            selection={selection}
          />
        )}

        {!WIRED_AREAS.has(area) && (
          <Panel title="尚未接入" state="pending">
            这一块等 Track A 的下一步：先只读 owner 契约，再接 Receptor 轮次。
          </Panel>
        )}
          </div>
        </main>
      </div>
    </div>
  );
}

/** A small molecular mark: two orbits and a nucleus, drawn with the brand gradient. */
function BrandGlyph(): ReactElement {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <ellipse cx="12" cy="12" rx="9" ry="4.2" stroke="currentColor" strokeWidth="1.5" />
      <ellipse
        cx="12"
        cy="12"
        rx="9"
        ry="4.2"
        stroke="currentColor"
        strokeWidth="1.5"
        transform="rotate(60 12 12)"
      />
      <ellipse
        cx="12"
        cy="12"
        rx="9"
        ry="4.2"
        stroke="currentColor"
        strokeWidth="1.5"
        transform="rotate(120 12 12)"
      />
      <circle cx="12" cy="12" r="2.1" fill="currentColor" />
    </svg>
  );
}

const AREA_GLYPHS: Record<string, string> = {
  console: "M4 13h5l2 4h2l2-4h5",
  canvas: "M4 5h16v11H4zM8 20h8M12 16v4",
  workflow: "M5 6h5v5H5zM14 13h5v5h-5zM10 8.5h4a2 2 0 0 1 2 2v2.5",
  dialogue: "M4 6h16v9H9l-5 4z",
  trace: "M4 15l4-6 4 4 4-7 4 5",
  evidence: "M7 4h7l4 4v12H7zM14 4v4h4",
  capabilities: "M12 3l7 4v10l-7 4-7-4V7zM12 12l7-5M12 12v9",
  host: "M4 6h16v5H4zM4 13h16v5H4zM8 8.5h.01M8 15.5h.01",
  settings: "M5 8h14M5 16h14M9 5.5v5M15 13.5v5",
};

function AreaGlyph({ id }: { readonly id: string }): ReactElement {
  const path = AREA_GLYPHS[id] ?? "M5 5h14v14H5z";
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={path} />
    </svg>
  );
}

/**
 * The contracts' own surface ids are package names, which mean nothing to a customer. The
 * chip says where the data comes from in the operator's vocabulary instead.
 */
const SURFACE_LABEL: Record<string, string> = {
  "owner-contracts": "只读 owner",
  "core-now": "Core 请求",
  receptor: "Receptor",
  "local-sandbox": "本机通道",
  local: "本机",
};

const AREA_BLURB: Record<AreaId, string> = {
  console: "以 Project 为主体：打开文件夹即识别，项目下直接看研究与分支，只读、不写、不执行",
  canvas: "一个 Cell 的意图、记录与本地产物，未声明的字段如实留白",
  workflow: "Core 的科学请求与阶段：计划、提交、交付各自独立评审",
  dialogue: "Receptor 的轮次与事件流，配三层状态显示",
  trace: "逐帧读执行事件，成功不等于交付",
  evidence: "证据引用与交付记录，空就是空",
  capabilities: "Cell 声明的能力引用，不推断任何工具箱",
  host: "本机与 SSH 通道配置、模块热插拔与绑定",
  settings: "运行时与安全策略：外网、远端命令与密钥各守什么线",
};

interface ConsoleProps {
  readonly rawProfile: string;
  /** `chat` keeps the two columns of the last release; `split` adds the live rail. */
  readonly view: WorkspaceView;
  readonly root: string;
  readonly onRootChange: (value: string) => void;
  readonly selection: CellSelection | null;
  readonly onSelect: (value: CellSelection) => void;
  /** Open one registered research line: select its branch *and* switch to the science panel. */
  readonly onOpenResearch: (value: CellSelection) => void;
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

/**
 * Project-first workbench.
 *
 * The operator opens a folder; the owner decides whether it is a Project, sits inside one, or
 * is plain (then the panel offers `init`). A Project is the subject: its registered research
 * comes first and its Cells are「研究分支」inside it — picking a Cell is no longer the price of
 * seeing a study. Reading stays read-only; the only write is the init the operator asked for.
 */
function ConsoleArea({
  rawProfile,
  view,
  root,
  onRootChange,
  selection,
  onSelect,
  onOpenResearch,
}: ConsoleProps): ReactElement {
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
  const token = useRef(0);

  const openSeconds = useElapsed(open.kind === "checking" || open.kind === "initBusy");
  const loadSeconds = useElapsed(dataLoading);

  const remember = useCallback((projectRoot: string, store: string, origin: "recent" | "scan") => {
    const recent = rememberProject(projectRoot);
    setProjects((previous) => {
      const rest = previous.filter((item) => item.root !== projectRoot);
      const carried = mergeProjects(recent, []).slice(1);
      return [{ root: projectRoot, store, origin }, ...rest, ...carried]
        .filter(
          (item, index, all) =>
            all.findIndex((candidate) => candidate.root === item.root) === index,
        )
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
          branches.push({
            cellId: cell.cellId,
            name: cell.name,
            requestIds: detail.requestIds,
          });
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
      setOpenError("先填一个扫描根目录，或用「打开项目文件夹」直接选一个");
      return;
    }
    setOpenError(null);
    setScanErrors([]);
    try {
      const view = parseDiscoveryView(await discoverProjects(rawProfile, root));
      setProjects((previous) => {
        const recent = recentProjectRoots();
        const merged = [...mergeProjects(recent, view.projects)];
        // Keep roots this session already opened even when the scan does not reach them.
        for (const item of previous) {
          if (!merged.some((candidate) => candidate.root === item.root)) merged.push(item);
        }
        return merged;
      });
      setScanErrors(view.scanErrors);
      if (view.projects.length === 0) {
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

  // After `init`, the entry branch the owner created is selected as soon as its Cell shows up.
  useEffect(() => {
    if (pendingEntry === null || data === null) return;
    const cell = data.cells.find((candidate) => candidate.cellId === pendingEntry);
    setPendingEntry(null);
    if (cell !== undefined) {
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
  }, [
    initName,
    initPurpose,
    initQuestion,
    initScope,
    loadProject,
    onRootChange,
    open,
    rawProfile,
    remember,
  ]);

  const rows =
    data !== null && data.requests !== null
      ? researchRows(data.requests, data.branches)
      : null;
  /** The one research page the operator opened, resolved against *this* Project's rows. */
  const detailRow =
    openRequest !== null && rows !== null
      ? (rows.find((row) => row.requestId === openRequest) ?? null)
      : null;
  const tree = data === null ? null : buildProjectTree(data.cells, rows ?? []);
  const showRail = view === "split" && data !== null;
  const showCanvas = view === "canvas" && data !== null;
  const showOnboarding = currentRoot === null && projects.length === 0;
  const initPath = open.kind === "plain" || open.kind === "initBusy" ? open.path : null;

  return (
    <Panel title="工作台 · 项目优先（只读）" state="ready">
      <div className="flex flex-wrap items-end gap-3">
        <button
          type="button"
          data-testid="console-open-folder"
          onClick={() => void openFolder()}
          disabled={open.kind === "checking" || open.kind === "initBusy"}
          className="bh-btn bh-btn--primary disabled:opacity-50"
        >
          {open.kind === "checking" ? busyLabel("识别中…", openSeconds) : "打开项目文件夹…"}
        </button>
        <label className="bh-label">
          扫描根目录（找它下面的 Project）
          <input
            className="mt-1 w-80 bh-input"
            placeholder="/srv/owner/workspace"
            value={root}
            onChange={(event) => onRootChange(event.target.value)}
          />
        </label>
        <button type="button" onClick={() => void scan()} className="bh-btn">
          扫描项目
        </button>
        <span className="text-[11px] text-slate-400">
          打开文件夹会先问 owner 这里是不是 Project；不是则可以选择初始化
        </span>
      </div>

      {open.kind === "checking" && (
        <p className="mt-3 text-[11px] text-slate-500">
          {busyLabel(`正在识别 ${open.label}…`, openSeconds)}
        </p>
      )}

      {openError !== null && (
        <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          {openError}
        </p>
      )}

      {initPath !== null && (
        <div
          data-testid="console-init-card"
          className="mt-4 max-w-2xl rounded-xl border border-dashed border-indigo-300 bg-indigo-50/50 px-3.5 py-3"
        >
          <p className="text-[13px] font-medium text-slate-800">
            {initPath} 还不是 Project
          </p>
          <p className="mt-1 text-[11px] leading-5 text-slate-500">
            可以在这里建一个 Project（写入该目录的 .bioharness/），也可以取消、按普通目录继续用。
          </p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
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
          {initError !== null && (
            <p className="mt-2 text-[11px] leading-5 text-rose-700">{initError}</p>
          )}
          <div className="mt-3 flex items-center gap-2">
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

      <div
        className={`mt-5 grid gap-4 ${
          showRail
            ? "xl:grid-cols-[248px_minmax(0,1fr)_300px]"
            : showCanvas
              ? "lg:grid-cols-[248px_minmax(0,1fr)]"
              : "lg:grid-cols-[260px_minmax(0,1fr)]"
        }`}
      >
        <aside className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
          <p className="text-[11px] font-semibold text-slate-500">
            项目（{projects.length}）· 最近打开在前
          </p>
          {projects.length === 0 && (
            <p className="mt-2 text-[11px] leading-5 text-slate-400">
              还没有项目。点上面的「打开项目文件夹…」选一个目录。
            </p>
          )}
          <ul className="mt-2 space-y-1">
            {projects.map((project) => {
              const active = project.root === currentRoot;
              return (
                <li key={project.root}>
                  <button
                    type="button"
                    data-testid="console-project-row"
                    data-active={active ? "true" : "false"}
                    onClick={() => {
                      onRootChange(project.root);
                      remember(project.root, project.store, project.origin);
                      void loadProject(project.root);
                    }}
                    className={`w-full rounded-lg border px-2.5 py-2 text-left transition ${
                      active
                        ? "border-indigo-300 bg-white ring-1 ring-indigo-200"
                        : "border-transparent bg-white/70 hover:border-slate-300"
                    }`}
                  >
                    <span className="block truncate text-[12px] font-medium text-slate-800">
                      {basename(project.root)}
                    </span>
                    <span className="block truncate text-[10px] text-slate-400">
                      {project.origin === "recent" ? "最近打开 · " : "扫描发现 · "}
                      {project.root}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {scanErrors.map(([where, reason]) => (
            <p key={where} className="mt-2 text-[10px] leading-4 text-amber-700">
              扫描告警 {where}：{reason}
            </p>
          ))}

          {tree !== null && (
            <div className="mt-3 border-t border-slate-200 pt-2">
              <p className="text-[11px] font-semibold text-slate-500">
                研究分支与已登记研究 · Cell 只是分支
              </p>
              <BranchTreeView
                tree={tree}
                selectionCellId={selection?.cellId ?? null}
                openRequestId={openRequest}
                onOpenRow={(requestId) => setOpenRequest(requestId)}
                onSelectCell={(cellId, name) => {
                  if (data === null) return;
                  onSelect({ root: data.root, cellId, name });
                }}
              />
              {data !== null && data.branchErrors.length > 0 && (
                <p className="mt-2 text-[10px] leading-4 text-amber-700">
                  有 {data.branchErrors.length} 个分支登记读取不全：{data.branchErrors[0]}
                </p>
              )}
            </div>
          )}
        </aside>

        <section className="min-w-0">
          {showCanvas && data !== null && tree !== null ? (
            <CanvasMap
              root={data.root}
              projectName={basename(data.root)}
              tree={tree}
              selectedCellId={selection?.cellId ?? null}
              onSelectCell={(cellId, name) => onSelect({ root: data.root, cellId, name })}
            />
          ) : (
            <>
          {showOnboarding && (
            <ol className="grid gap-3 sm:grid-cols-3">
              {CONSOLE_STEPS.map((step, index) => (
                <li
                  key={step.title}
                  className="rounded-xl border border-slate-200 bg-gradient-to-b from-white to-slate-50/70 px-3.5 py-3"
                >
                  <span className="text-[11px] font-semibold text-indigo-500">0{index + 1}</span>
                  <p className="mt-1 text-[13px] font-medium text-slate-800">{step.title}</p>
                  <p className="mt-1 text-[11px] leading-5 text-slate-500">{step.body}</p>
                </li>
              ))}
            </ol>
          )}

          {currentRoot !== null && dataLoading && (
            <p className="text-xs text-slate-500">{busyLabel("读取项目…", loadSeconds)}</p>
          )}
          {dataError !== null && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              {dataError}
            </p>
          )}

          {data !== null && (
            <div className="space-y-4">
              <header className="rounded-xl border border-slate-200 bg-white px-3.5 py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-[15px] font-semibold text-slate-800">{basename(data.root)}</p>
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">
                      {data.cells.length} 个研究分支
                    </span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">
                      {rows === null ? "研究未读取" : `${rows.length} 条研究`}
                    </span>
                  </div>
                </div>
                <p className="mt-1 break-all text-[11px] text-slate-400">{data.root}</p>
              </header>

              {detailRow !== null && data !== null ? (
                <ResearchPage
                  rawProfile={rawProfile}
                  root={data.root}
                  request={detailRow}
                  cellId={detailRow.cellId}
                  cellName={detailRow.cellName}
                  onBack={() => setOpenRequest(null)}
                  onOpenWorkflow={() => {
                    if (detailRow.cellId === null) return;
                    onOpenResearch({
                      root: data.root,
                      cellId: detailRow.cellId,
                      name: detailRow.cellName ?? "研究分支",
                      requestId: detailRow.requestId,
                    });
                  }}
                />
              ) : (
              <div>
                <p className="text-[11px] font-semibold text-slate-500">研究</p>
                {data.requestsError !== null && (
                  <p className="mt-1 text-[11px] leading-5 text-amber-700">
                    研究列表读取失败：{data.requestsError}
                  </p>
                )}
                {rows !== null && rows.length === 0 && (
                  <p className="mt-1 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-[11px] leading-5 text-slate-500">
                    这个项目还没有已登记研究。研究问题在对话里提出来之后（Core 记录请求），会出现在这里。
                  </p>
                )}
                {rows !== null && rows.length > 0 && (
                  <ul className="mt-1 space-y-1">
                    {rows.map((row) => {
                      const attributed = row.cellId !== null;
                      return (
                        <li key={row.requestId}>
                          <button
                            type="button"
                            data-testid="console-research-row"
                            data-attributed={attributed ? "true" : "false"}
                            disabled={!attributed}
                            onClick={() => setOpenRequest(row.requestId)}
                            className={`w-full rounded-xl border px-3 py-2 text-left transition ${
                              attributed
                                ? "border-slate-200 bg-white hover:border-indigo-300"
                                : "border-dashed border-slate-200 bg-slate-50/60"
                            }`}
                          >
                            <span className="block text-[13px] text-slate-800">
                              {row.question ?? row.requestId}
                            </span>
                            <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
                              <code className="font-mono text-slate-500">{row.requestId}</code>
                              {row.status !== null && (
                                <span className="rounded-full bg-slate-100 px-1.5 py-0.5">
                                  {row.status}
                                </span>
                              )}
                              <span
                                className={
                                  attributed ? "text-indigo-600" : "text-amber-700"
                                }
                              >
                                {attributed
                                  ? `分支：${row.cellName ?? row.cellId}`
                                  : "未登记到分支（先在分支里登记才能继续）"}
                              </span>
                              {row.updatedAt !== null && (
                                <span className="text-slate-400">{row.updatedAt}</span>
                              )}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
              )}

            </div>
          )}
            </>
          )}
        </section>

        {showRail && data !== null && tree !== null && (
          <ResearchRail
            root={data.root}
            tree={tree}
            rows={rows ?? []}
            openRow={detailRow}
            selection={
              selection === null ? null : { cellId: selection.cellId, name: selection.name }
            }
            onSelectCell={(cellId, name) => onSelect({ root: data.root, cellId, name })}
          />
        )}
      </div>
    </Panel>
  );
}

interface DialogueProps {
  readonly rawProfile: string;
  readonly transport: "local" | "ssh";
  readonly selection: CellSelection | null;
}

function DialogueArea({ rawProfile, transport, selection }: DialogueProps): ReactElement {
  const [url, setUrl] = useState("http://127.0.0.1:8197");
  const [tokenFile, setTokenFile] = useState("");
  const [runId, setRunId] = useState("");
  const [stream, setStream] = useState<RunStreamView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const streamSeconds = useElapsed(busy);

  const load = useCallback(
    async (cursor: number | null) => {
      setBusy(true);
      setError(null);
      try {
        const view = parseRunStream(
          await readRunEvents(rawProfile, url, tokenFile, runId, cursor, 8000),
        );
        setStream(view);
      } catch (caught) {
        setError(toBridgeError(caught).message);
      } finally {
        setBusy(false);
      }
    },
    [rawProfile, url, tokenFile, runId],
  );

  const resumePanel = (
    <div className="mb-6 rounded-md border border-slate-200 p-3">
      <p className="text-xs font-medium text-slate-700">会话恢复 · 硬 kill 之后从这里接回</p>
      <div className="mt-2">
        <SessionResume
          rawProfile={rawProfile}
          url={url}
          tokenFile={tokenFile}
          projectRoot={selection?.root ?? null}
          cellId={selection?.cellId ?? null}
        />
      </div>
    </div>
  );

  if (transport !== "ssh") {
    return (
      <Panel title="对话 · Receptor 事件流" state="idle" statusLabel="需切到 SSH">
        <p className="text-xs text-slate-600">
          事件流走宿主上的 loopback Receptor，需要先在「宿主与通道」切成 SSH。本机模式的会话恢复不受影响：
        </p>
        <div className="mt-3">{resumePanel}</div>
      </Panel>
    );
  }

  return (
    <Panel title="对话 · Receptor 事件流（只读，可续传）" state="ready">
      {resumePanel}
      <div className="grid max-w-3xl gap-3 sm:grid-cols-2">
        <label className="bh-label">
          Receptor 地址（仅 loopback）
          <input
            className="mt-1 w-full bh-input"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
          />
        </label>
        <label className="bh-label">
          token 文件绝对路径（不读取内容）
          <input
            className="mt-1 w-full bh-input"
            value={tokenFile}
            onChange={(event) => setTokenFile(event.target.value)}
          />
        </label>
        <label className="text-xs text-slate-500 sm:col-span-2">
          run id
          <input
            className="mt-1 w-full bh-input"
            value={runId}
            onChange={(event) => setRunId(event.target.value)}
          />
        </label>
      </div>
      <div className="mt-4 flex items-center gap-3">
        <button
          type="button"
          onClick={() => void load(null)}
          disabled={busy}
          className="bh-btn bh-btn--primary disabled:opacity-50"
        >
          {busy ? busyLabel("读取中…", streamSeconds) : "读取事件流"}
        </button>
        {stream !== null && !stream.cleanEnd && (
          <button
            type="button"
            onClick={() => void load(stream.lastEventId)}
            disabled={busy || stream.lastEventId === null}
            className="rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-700 disabled:opacity-50"
          >
            从 #{stream.lastEventId ?? "?"} 续传
          </button>
        )}
        {error !== null && <span className="text-xs text-amber-700">{error}</span>}
      </div>

      {stream !== null && (
        <div className="mt-4">
          <p
            className={`rounded-md border px-3 py-2 text-xs ${
              stream.cleanEnd
                ? "border-slate-300 bg-slate-50 text-slate-700"
                : "border-amber-300 bg-amber-50 text-amber-900"
            }`}
          >
            {stream.verdict}
            {stream.timedOut ? "（本次读取到时限即停，宿主上的运行不受影响）" : ""}
          </p>
          <ul className="mt-3 space-y-1">
            {stream.frames.map((frame, index) => (
              <li
                key={`${frame.id ?? "x"}-${index}`}
                className="flex items-baseline gap-2 overflow-hidden rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-600"
              >
                <span className="shrink-0 text-slate-400">#{frame.id ?? "-"}</span>
                <span className="shrink-0 font-medium text-slate-800">{frame.event}</span>
                <span className="truncate text-slate-500">{frame.data.slice(0, 160)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}

/** Every area that has a real surface wired. Anything else must stay explicitly 待接入. */
const NEEDS_CELL: ReadonlySet<AreaId> = new Set<AreaId>([
  "canvas",
  "workflow",
  "trace",
  "capabilities",
  "evidence",
  "dialogue",
]);

const WIRED_AREAS = new Set<AreaId>([
  "console",
  "canvas",
  "workflow",
  "dialogue",
  "trace",
  "evidence",
  "capabilities",
  "host",
  "settings",
]);

const DEFAULT_READING: LayerReading = {
  transport: "OK",
  execution: "SUCCEEDED",
  scientific: "OPEN",
};

/** 空工作台时的三步引导，纯展示、不触发任何调用。 */
const CONSOLE_STEPS: ReadonlyArray<{ title: string; body: string }> = [
  { title: "打开一个项目文件夹", body: "选目录即可；owner 会判断它是不是 Project、还是在某个 Project 里面。" },
  { title: "不是 Project 就初始化", body: "给个名称和研究问题，一次 init 建成项目，之后打开就认得。" },
  { title: "从研究进，不从 Cell 进", body: "项目下直接列已登记研究；Cell 只是项目内部的研究分支。" },
];
