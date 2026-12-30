//! 设置中心：全宽双栏，分节与甲方 v7 原型一致。内容只写本构建真的读写得到的东西。
//!
//! v0.3.0 的毛病是「该有表单的地方没有表单」：模型与宿主配置散在别处，设置里只剩只读键值表与
//! 一句写错的指引。现在 models 页签就是唯一的写入口，host 页签收编宿主与绑定，core 页签只留
//! 运行状态、重启/停止与折叠的「高级原始事件流」。

import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";

import { parseLocalProbe, type LocalProbeView } from "@bioharness/owner-contracts";
import { Panel } from "@bioharness/shared-ui";

import type { CellSelection } from "./CellAreas.js";
import { HostSettings, type HostFormState } from "./HostSettings.js";
import { ModelSettings } from "./ModelSettings.js";
import { ReceptorSettings } from "./ReceptorSettings.js";
import { isLocalRuntimeProfile, REMOTE_RUNTIME_NOTICE } from "./localRuntime.js";
import { TraceArea } from "./ScienceAreas.js";
import { localProbe, openLogDir, toBridgeError, type AppInfo } from "./ipc.js";
import { recentProjectRoots } from "./projects.js";

export interface SettingsAreaProps {
  readonly info: AppInfo | null;
  readonly tauri: boolean;
  /** The profile currently in the form, so the self-check probes the engine the operator chose. */
  readonly rawProfile: string;
  readonly form: HostFormState;
  readonly onFormChange: (next: HostFormState) => void;
  readonly selection: CellSelection | null;
  readonly openTab?: SettingsTab;
  readonly onConfiguredChange?: (configured: boolean) => void;
}

type CheckState = "ok" | "warn" | "idle";

interface LocalProbeSnapshot {
  readonly profile: string;
  readonly view: LocalProbeView | null;
  readonly error: string | null;
  readonly busy: boolean;
}

interface CheckLine {
  readonly label: string;
  readonly state: CheckState;
  readonly detail: string;
}

export type SettingsTab =
  | "models"
  | "host"
  | "modules"
  | "projects"
  | "core"
  | "skills"
  | "workflows"
  | "tools"
  | "knowledge";

interface NavItem {
  readonly id: SettingsTab;
  readonly label: string;
  /** false = 原型里有这一节，但 owner 还没给对应合同，这里只放说明，不放假控件。 */
  readonly ready: boolean;
}

// 分节顺序与甲方 v7 原型一致：先五节核心运行底座，再四节扩展能力。
const NAV: readonly { readonly group: string; readonly items: readonly NavItem[] }[] = [
  {
    group: "核心运行底座（已对齐后端合同）",
    items: [
      { id: "models", label: "模型与 API 路由", ready: true },
      { id: "host", label: "宿主与连接", ready: true },
      { id: "modules", label: "科研模块（公 / 私）", ready: true },
      { id: "projects", label: "项目与扫描根", ready: true },
      { id: "core", label: "Core 与系统诊断", ready: true },
    ],
  },
  {
    group: "扩展能力配置（预置 · 待后端接通）",
    items: [
      { id: "skills", label: "Skills 技能", ready: false },
      { id: "workflows", label: "Workflow 工作流", ready: false },
      { id: "tools", label: "工具（MCP / CLI）", ready: false },
      { id: "knowledge", label: "知识库与记忆", ready: false },
    ],
  },
];

const PLAIN_TEXT: Record<string, readonly { readonly label: string; readonly body: string }[]> = {
  skills: [
    {
      label: "技能清单与安装来源",
      body: "原型里这一节放 Skills 的启用状态、版本与来源。owner 侧还没有技能清单接口，这里不做可点的开关。",
    },
  ],
  workflows: [
    {
      label: "Workflow 编排",
      body: "原型里这一节编排多步工作流。当前桌面端只能发起单轮、续跑研究，编排接口未提供。",
    },
  ],
  tools: [
    {
      label: "MCP / CLI 工具白名单",
      body: "本机构建只放行白名单程序与参数校验，不允许拼接 shell。可配置的工具清单接口未提供，白名单仍是代码内固定的一份。",
    },
  ],
  knowledge: [
    {
      label: "知识库与记忆",
      body: "原型里这一节管理文献库与记忆向量化的落点。文献库离线标红、记忆命中由 owner 返回，这两件在会话里显示，配置面未提供。",
    },
  ],
};

/**
 * 设置中心：分节与甲方 v7 原型对齐，内容只写本构建真的读得到的东西。
 * 没有合同支撑的分节保留位置并写明缺什么，不放看着能用、点了没反应的控件。
 */
export function SettingsArea({
  info,
  tauri,
  rawProfile,
  form,
  onFormChange,
  selection,
  openTab,
  onConfiguredChange,
}: SettingsAreaProps): ReactElement {
  const [tab, setTab] = useState<SettingsTab>(openTab ?? "models");
  const [probeSnapshot, setProbeSnapshot] = useState<LocalProbeSnapshot | null>(null);
  const [logDir, setLogDir] = useState<string | null>(null);
  const [logError, setLogError] = useState<string | null>(null);
  const [recents] = useState<readonly string[]>(() => recentProjectRoots());
  const checkedProfile = useRef<string | null>(null);
  const probeGeneration = useRef(0);
  const localRuntime = form.transport === "local" && isLocalRuntimeProfile(rawProfile);
  const currentProbe = localRuntime && probeSnapshot?.profile === rawProfile ? probeSnapshot : null;
  const probe = currentProbe?.view ?? null;
  const probeError = currentProbe?.error ?? null;
  const probeBusy = currentProbe?.busy ?? false;

  // One check the operator can run on arrival: "install and it works" is three facts — the
  // engine is here, its CLIs start, and a model route exists — and a broken install fails on
  // exactly one of them.
  const runChecks = useCallback(async () => {
    if (!tauri || !localRuntime) return;
    const generation = ++probeGeneration.current;
    setProbeSnapshot({ profile: rawProfile, view: null, error: null, busy: true });
    try {
      const view = parseLocalProbe(await localProbe(rawProfile));
      if (probeGeneration.current === generation) setProbeSnapshot({ profile: rawProfile, view, error: null, busy: false });
    } catch (error) {
      if (probeGeneration.current === generation) setProbeSnapshot({ profile: rawProfile, view: null, error: toBridgeError(error).message, busy: false });
    }
  }, [rawProfile, tauri, localRuntime]);

  // Probe only the selected valid local profile, and never show stale local results in SSH.
  useEffect(() => {
    if (!tauri || !localRuntime) {
      checkedProfile.current = null;
      probeGeneration.current += 1;
      setProbeSnapshot(null);
      return;
    }
    if (tab !== "core" || checkedProfile.current === rawProfile) return;
    checkedProfile.current = rawProfile;
    void runChecks();
  }, [runChecks, tab, tauri, rawProfile, localRuntime]);

  const engineLine: CheckLine =
    info?.engineDir === null || info === null
      ? {
          label: "引擎载荷",
          state: info === null ? "idle" : "warn",
          detail: info === null ? "桌面壳未连上" : "未内置，按 PATH 查找 bh-project",
        }
      : { label: "引擎载荷", state: "ok", detail: info.engineDir };

  const cliLines: readonly CheckLine[] =
    probe === null
      ? [
          {
            label: "引擎 CLI",
            state: "idle",
            detail: probeError ?? (probeBusy ? "检查中…" : "未检查"),
          },
        ]
      : probe.programs.map((entry) => ({
          label: `CLI ${entry.program}`,
          state: entry.ok ? ("ok" as const) : ("warn" as const),
          detail: entry.ok ? "可启动" : entry.detail,
        }));

  const openLogs = useCallback(async () => {
    setLogError(null);
    try {
      setLogDir(await openLogDir());
    } catch (error) {
      setLogError(toBridgeError(error).message);
    }
  }, []);

  return (
    <div className="bh-settings" data-testid="settings-center">
      <nav className="bh-settings-nav self-start" data-testid="settings-nav">
        {NAV.map((group) => (
          <div key={group.group} className="mb-4 last:mb-0">
            <p className="bh-settings-group">{group.group}</p>
            {group.items.map((item) => (
              <button
                key={item.id}
                type="button"
                className="bh-settings-item"
                data-active={item.id === tab ? "true" : "false"}
                data-ready={item.ready ? "true" : "false"}
                data-testid="settings-tab"
                data-tab={item.id}
                onClick={() => setTab(item.id)}
              >
                <span>{item.label}</span>
                {item.ready ? null : <span className="bh-settings-badge">待接通</span>}
              </button>
            ))}
          </div>
        ))}
      </nav>

      <div className="bh-settings-pane" data-testid="settings-pane" data-tab={tab}>
        {tab === "models" && (localRuntime ? (
          <ModelSettings rawProfile={rawProfile} tauri={tauri} {...(onConfiguredChange === undefined ? {} : { onConfiguredChange })} />
        ) : (
          <Panel title="远端模型与 API 路由" state="pending" statusLabel="待授权接入"><p>{REMOTE_RUNTIME_NOTICE}</p></Panel>
        ))}

        {tab === "host" && <HostSettings form={form} onChange={onFormChange} />}

        {tab === "modules" && (
          <>
            {localRuntime ? <Panel
              title="已装载 CLI"
              state={probeBusy ? "pending" : probe === null ? "idle" : "ready"}
              {...(probeBusy ? { statusLabel: "检查中" } : {})}
            >
              <ul className="bh-checks" data-testid="module-clis">
                {cliLines.map((line) => (
                  <li key={line.label} className="bh-check" data-state={line.state}>
                    <span className="bh-check-mark" aria-hidden="true">
                      {line.state === "ok" ? "✓" : line.state === "warn" ? "!" : "·"}
                    </span>
                    <span className="bh-check-label">{line.label}</span>
                    <span className="bh-check-detail">{line.detail}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-[11px] leading-relaxed text-[var(--bh-ink-mute)]">
                CLI 起不起得来来自引擎自检的实测结果，不是配置里写的声明。
              </p>
            </Panel> : (
              <Panel title="远端模块与 CLI" state="pending" statusLabel="待授权接入"><p>{REMOTE_RUNTIME_NOTICE}</p></Panel>
            )}

            <Panel title="模块作用域（公 / 私）" state="idle" statusLabel="未提供">
              <ul className="bh-bullets">
                <li>安装、卸载模块与公私有作用域切换：需要 owner 的模块清单与安装接口。</li>
                <li>
                  <code className="bh-mono">config_drift</code> 与{" "}
                  <code className="bh-mono">OUTCOME_UNKNOWN</code> 提示需要模块运行结果合同。
                </li>
                <li>{localRuntime ? "当前本机模式能确认的只有「引擎载荷在哪」与「CLI 起不起得来」。" : "远端已授权模块目录与可调用能力未读取。"}</li>
              </ul>
            </Panel>
          </>
        )}

        {tab === "projects" && (localRuntime ? (
          <>
            <Panel title="本机最近项目" state={recents.length === 0 ? "idle" : "ready"}>
              {recents.length === 0 ? (
                <p className="text-xs text-[var(--bh-ink-mute)]">
                  还没有打开过项目。在工作台点「打开项目文件夹」后，这里会记住它的根路径。
                </p>
              ) : (
                <ul className="bh-bullets" data-testid="settings-recents">
                  {recents.map((root) => (
                    <li key={root}>
                      <code className="bh-mono">{root}</code>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-[11px] leading-relaxed text-[var(--bh-ink-mute)]">
                最近列表只是便利项：根路径能不能用，以 owner 当场识别结果为准，残留条目会被丢掉。
              </p>
            </Panel>

            <Panel title="扫描根" state="idle" statusLabel="未提供">
              <ul className="bh-bullets">
                <li>当前在左栏里一次扫一个目录，识别其中的 Project。</li>
                <li>原型里的多条扫描根持久化清单：需要 owner 的扫描根配置接口，暂不落盘。</li>
              </ul>
            </Panel>
          </>
        ) : (
          <Panel title="远端项目与扫描根" state="pending" statusLabel="待授权接入"><p>{REMOTE_RUNTIME_NOTICE}</p></Panel>
        ))}

        {tab === "core" && (
          <>
            {localRuntime ? (
              <Panel title="本机 Receptor" state="idle" statusLabel={tauri ? "以运行回执为准" : "预览构建"}>
                <ReceptorSettings
                  rawProfile={rawProfile}
                  tauri={tauri}
                  workspaceHint={selection?.root ?? null}
                  selection={selection}
                />
              </Panel>
            ) : (
              <Panel title="远端 Receptor" state="pending" statusLabel="待授权接入"><p>{REMOTE_RUNTIME_NOTICE}</p></Panel>
            )}

            <Panel title="关于本构建" state={info === null ? "idle" : "ready"}>
              {info === null ? (
                <p className="text-xs text-[var(--bh-ink-mute)]">当前在浏览器里预览：版本与路径信息由桌面壳提供。</p>
              ) : (
                <dl className="bh-kv" data-testid="app-info">
                  <dt>版本</dt>
                  <dd>
                    v{info.version}（Tauri {info.tauriVersion}）
                  </dd>
                  <dt>平台</dt>
                  <dd>
                    {info.platform} / {info.arch}
                  </dd>
                  <dt>引擎目录</dt>
                  <dd>
                    {info.engineDir === null ? (
                      <span className="bh-kv-muted">未内置，按 PATH 查找 bh-project</span>
                    ) : (
                      <code className="bh-mono">{info.engineDir}</code>
                    )}
                  </dd>
                  <dt>配置目录</dt>
                  <dd>
                    {info.configDir === null ? (
                      <span className="bh-kv-muted">不可用</span>
                    ) : (
                      <code className="bh-mono">{info.configDir}</code>
                    )}
                  </dd>
                  <dt>模型路由文件</dt>
                  <dd>
                    {info.modelRoutesFile === null ? (
                      <span className="bh-kv-muted">尚未生成</span>
                    ) : (
                      <code className="bh-mono">{info.modelRoutesFile}</code>
                    )}
                  </dd>
                </dl>
              )}
            </Panel>

            {localRuntime && <Panel
              title="本机环境自检"
              state={probeBusy ? "pending" : probe === null ? "idle" : "ready"}
              {...(probeBusy ? { statusLabel: "检查中" } : {})}
            >
              <ul className="bh-checks" data-testid="self-check">
                {[engineLine, ...cliLines].map((line) => (
                  <li key={line.label} className="bh-check" data-state={line.state}>
                    <span className="bh-check-mark" aria-hidden="true">
                      {line.state === "ok" ? "✓" : line.state === "warn" ? "!" : "·"}
                    </span>
                    <span className="bh-check-label">{line.label}</span>
                    <span className="bh-check-detail">{line.detail}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex items-center gap-3">
                <button
                  type="button"
                  className="bh-btn disabled:opacity-50"
                  disabled={!tauri || probeBusy}
                  onClick={() => void runChecks()}
                >
                  {probeBusy ? "检查中…" : "重新自检"}
                </button>
                <span className="text-[11px] text-[var(--bh-ink-mute)]">
                  自检只读：不启动服务、不写文件，失败原因原样显示。
                </span>
              </div>
            </Panel>}

            <Panel title="日志" state={info === null ? "idle" : "ready"}>
              <p className="text-xs leading-relaxed text-[var(--bh-ink-mute)]">
                界面调用失败的记录写在本机日志里，排障时先看它，不用复述现象。
              </p>
              <dl className="bh-kv mt-2">
                <dt>日志文件</dt>
                <dd>
                  {info?.logFile === undefined || info.logFile === null ? (
                    <span className="bh-kv-muted">不可用</span>
                  ) : (
                    <code className="bh-mono">{info.logFile}</code>
                  )}
                </dd>
              </dl>
              <div className="mt-3 flex items-center gap-3">
                <button
                  type="button"
                  className="bh-btn disabled:opacity-50"
                  disabled={!tauri}
                  onClick={() => void openLogs()}
                >
                  打开日志目录
                </button>
                {logDir !== null && <span className="text-[11px] text-[var(--bh-ink-mute)]">已打开：{logDir}</span>}
                {logError !== null && <span className="text-xs text-[var(--bh-warn)]">{logError}</span>}
              </div>
            </Panel>

            <Panel title="运行时与安全策略" state="ready">
              <ul className="bh-bullets">
                <li>WebView 直连外网已由 CSP 阻断，仅允许 IPC。</li>
                <li>远端命令只走白名单程序与参数校验，不拼接 shell 字符串。</li>
                <li>不持久化任何私钥本体，只记录私钥路径；模型 key 只写不读。</li>
                <li>科学写入一律由 owner 决定：界面只发起，不替 Core 写请求、不替 Core 判结论。</li>
              </ul>
            </Panel>

            {localRuntime && <details className="bh-advanced" data-testid="advanced-raw-events">
              <summary>
                <span className="font-medium">高级原始事件流 / 手动 ID 排障</span>
                <span className="bh-advanced-hint">日常不用打开；这里逐帧读，成功不等于交付</span>
              </summary>
              <div className="bh-advanced-body">
                <TraceArea rawProfile={rawProfile} selection={selection} />
              </div>
            </details>}
          </>
        )}

        {tab !== "models" && tab !== "host" && tab !== "modules" && tab !== "projects" && tab !== "core" && (
          <Panel title="扩展能力配置" state="idle" statusLabel="未接通">
            <ul className="bh-bullets" data-testid="settings-placeholder">
              {(PLAIN_TEXT[tab] ?? []).map((entry) => (
                <li key={entry.label}>
                  <strong>{entry.label}</strong>：{entry.body}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[11px] leading-relaxed text-[var(--bh-ink-mute)]">
              这一节的位置照原型留着，等 owner 给出对应接口再接；现在放开关只会变成点了没反应的控件。
            </p>
          </Panel>
        )}
      </div>
    </div>
  );
}
