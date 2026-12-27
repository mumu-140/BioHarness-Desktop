import { useCallback, useEffect, useState, type ReactElement } from "react";

import {
  CAPABILITY_AREAS,
  checkProfile,
  parseCellViews,
  parseDiscoveryView,
  parseLocalProbe,
  parseRunStream,
  toBridgeJson,
  type CellView,
  type DiscoveryView,
  type LocalProbeView,
  type RunStreamView,
} from "@bioharness/owner-contracts";
import { Panel, StatusBanner, type LayerReading } from "@bioharness/shared-ui";

import { BindingsPanel } from "./BindingsPanel.js";
import { busyLabel, useElapsed } from "./elapsed.js";
import { CanvasArea, EvidenceArea, type CellSelection } from "./CellAreas.js";
import { parsePort, keepPortText } from "./inputs.js";
import { SettingsArea } from "./SettingsArea.js";
import { CapabilitiesArea, TraceArea, WorkflowArea } from "./ScienceAreas.js";
import { SessionResume } from "./SessionResume.js";

import {
  appInfo,
  bundledEngineDir,
  discoverProjects,
  isTauriRuntime,
  layerBadge,
  listCells,
  localProbe,
  localReceptorStatus,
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

export function App(): ReactElement {
  const [area, setArea] = useState<AreaId>("console");
  const [form, setForm] = useState<FormState>(INITIAL_FORM);
  const [notice, setNotice] = useState<string | null>(null);
  const [engineDir, setEngineDir] = useState<string | null>(null);
  const [engineNoticeHidden, setEngineNoticeHidden] = useState(false);
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [badge, setBadge] = useState<string | null>(null);
  const [root, setRoot] = useState("");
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
              onClick={() => setArea(item.id)}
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
            root={root}
            onRootChange={setRoot}
            selection={selection}
            onSelect={setSelection}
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

        {area === "canvas" && (
          <CanvasArea
            rawProfile={toBridgeJson(profile)}
            transport={form.transport}
            selection={selection}
            onSelect={setSelection}
          />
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
  console: "读取 owner 工作区里的 Project 与 Cell，只读、不写、不执行",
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
  readonly root: string;
  readonly onRootChange: (value: string) => void;
  readonly selection: CellSelection | null;
  readonly onSelect: (value: CellSelection) => void;
}

type Phase = "idle" | "discovering" | "cells" | "failed";

function ConsoleArea({
  rawProfile,
  root,
  onRootChange,
  selection,
  onSelect,
}: ConsoleProps): ReactElement {
  const [phase, setPhase] = useState<Phase>("idle");
  const discoverSeconds = useElapsed(phase === "discovering");
  const [discovery, setDiscovery] = useState<DiscoveryView | null>(null);
  const [cells, setCells] = useState<readonly CellView[] | null>(null);
  const [activeRoot, setActiveRoot] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadProjects = useCallback(async () => {
    setPhase("discovering");
    setError(null);
    setCells(null);
    setActiveRoot(null);
    try {
      const view = parseDiscoveryView(await discoverProjects(rawProfile, root));
      setDiscovery(view);
      setPhase("idle");
      if (view.projects.length === 0) {
        setError("owner 没有发现任何 Project：检查 --root 是否指向工作区");
      }
    } catch (caught) {
      setDiscovery(null);
      setPhase("failed");
      setError(toBridgeError(caught).message);
    }
  }, [rawProfile, root]);

  const loadCells = useCallback(
    async (projectRoot: string) => {
      setPhase("cells");
      setError(null);
      setCells(null);
      setActiveRoot(projectRoot);
      try {
        const views = parseCellViews(await listCells(rawProfile, projectRoot));
        setCells(views);
        setPhase("idle");
      } catch (caught) {
        setPhase("failed");
        setError(toBridgeError(caught).message);
      }
    },
    [rawProfile],
  );

  return (
    <Panel title="工作台 · 只读读取 owner" state="ready">
      <div className="flex flex-wrap items-end gap-3">
        <label className="bh-label">
          owner 工作区根目录（绝对路径）
          <input
            className="mt-1 w-96 bh-input"
            placeholder="/srv/owner/workspace"
            value={root}
            onChange={(event) => onRootChange(event.target.value)}
          />
        </label>
        <button
          type="button"
          onClick={() => void loadProjects()}
          disabled={phase === "discovering"}
          className="bh-btn bh-btn--primary disabled:opacity-50"
        >
          {phase === "discovering" ? busyLabel("读取中…", discoverSeconds) : "读取项目"}
        </button>
      </div>

      {error !== null && (
        <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          {error}
        </p>
      )}

      {discovery === null && cells === null && phase !== "failed" && (
        <ol className="mt-5 grid gap-3 sm:grid-cols-3">
          {CONSOLE_STEPS.map((step, index) => (
            <li
              key={step.title}
              className="rounded-xl border border-slate-200 bg-gradient-to-b from-white to-slate-50/70 px-3.5 py-3"
            >
              <span className="text-[11px] font-semibold text-indigo-500">
                0{index + 1}
              </span>
              <p className="mt-1 text-[13px] font-medium text-slate-800">{step.title}</p>
              <p className="mt-1 text-[11px] leading-5 text-slate-500">{step.body}</p>
            </li>
          ))}
        </ol>
      )}

      {discovery !== null && (
        <div className="mt-5">
          <p className="text-xs font-medium text-slate-500">
            发现 {discovery.projects.length} 个 Project
            {discovery.scanErrors.length > 0
              ? `，另有 ${discovery.scanErrors.length} 处扫描告警`
              : ""}
          </p>
          <ul className="mt-2 space-y-2">
            {discovery.projects.map((project) => (
              <li
                key={project.root}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm text-slate-800">{project.root}</p>
                  <p className="text-[11px] text-slate-400">store={project.store}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadCells(project.root)}
                  className="shrink-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-indigo-300 hover:text-indigo-600"
                >
                  {activeRoot === project.root && phase === "cells" ? "读取中…" : "读取 Cell"}
                </button>
              </li>
            ))}
          </ul>
          {discovery.scanErrors.map(([where, reason]) => (
            <p key={where} className="mt-1 text-[11px] text-amber-700">
              扫描告警 {where}：{reason}
            </p>
          ))}
        </div>
      )}

      {cells !== null && (
        <div className="mt-5">
          <p className="text-xs font-medium text-slate-500">
            {activeRoot} 下 {cells.length} 个 Cell
            {cells.length === 0 ? "（空的 Project，需要甲方先建入口分支）" : ""}
          </p>
          <ul className="mt-2 space-y-1">
            {cells.map((cell) => {
              const active = selection?.cellId === cell.cellId;
              return (
                <li
                  key={cell.cellId}
                  className={`rounded-xl border px-3 py-2 transition ${
                    active
                      ? "border-indigo-300 bg-indigo-50/70 ring-1 ring-indigo-200"
                      : "border-slate-200 bg-white hover:border-slate-300"
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="text-sm text-slate-800">{cell.name}</p>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="text-[11px] text-slate-400">记录 {cell.recordCount} 条</span>
                      <button
                        type="button"
                        onClick={() =>
                          onSelect({
                            root: activeRoot ?? root,
                            cellId: cell.cellId,
                            name: cell.name,
                          })
                        }
                        className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                          active
                            ? "border-indigo-500 bg-indigo-500 text-white"
                            : "border-slate-300 text-slate-600 hover:border-indigo-300 hover:text-indigo-600"
                        }`}
                      >
                        {active ? "已选中" : "选中"}
                      </button>
                    </div>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {cell.question ?? "尚未填写科学问题"}
                  </p>
                </li>
              );
            })}
          </ul>
        </div>
      )}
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
  { title: "填根目录", body: "指向 owner 工作区根目录，只读扫描其中的 Project。" },
  { title: "选 Project", body: "读到 Project 后挑一个，继续读它下面的 Cell。" },
  { title: "选中 Cell", body: "选中后上方状态条会带上该 Cell，其余面板跟着联动。" },
];
