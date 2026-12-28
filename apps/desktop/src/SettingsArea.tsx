import { useCallback, useEffect, useState, type ReactElement } from "react";

import { parseLocalProbe, type LocalProbeView } from "@bioharness/owner-contracts";
import { Panel } from "@bioharness/shared-ui";

import {
  localModelConfig,
  localProbe,
  openLogDir,
  toBridgeError,
  type AppInfo,
  type LocalModelConfig,
} from "./ipc.js";
import { recentProjectRoots } from "./projects.js";

export interface SettingsAreaProps {
  readonly info: AppInfo | null;
  readonly tauri: boolean;
  /** The profile currently in the form, so the self-check probes the engine the operator chose. */
  readonly rawProfile: string;
}

type CheckState = "ok" | "warn" | "idle";

interface CheckLine {
  readonly label: string;
  readonly state: CheckState;
  readonly detail: string;
}

type SettingsTab =
  | "models"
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

// 分节顺序与甲方 v7 原型一致：先四节核心运行底座，再四节扩展能力。
const NAV: readonly { readonly group: string; readonly items: readonly NavItem[] }[] = [
  {
    group: "核心运行底座（已对齐后端合同）",
    items: [
      { id: "models", label: "模型与 API 路由", ready: true },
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

/** 原型里的四个场景路由槽位；owner 还没给路由链合同，所以只按名字排出来。 */
const ROUTE_SLOTS: readonly string[] = [
  "科研主对话",
  "科学评审顾问",
  "记忆向量化",
  "原生 SDK 目录与多模态",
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
export function SettingsArea({ info, tauri, rawProfile }: SettingsAreaProps): ReactElement {
  const [tab, setTab] = useState<SettingsTab>("core");
  const [model, setModel] = useState<LocalModelConfig | null>(null);
  const [modelError, setModelError] = useState<string | null>(null);
  const [probe, setProbe] = useState<LocalProbeView | null>(null);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [probeBusy, setProbeBusy] = useState(false);
  const [logDir, setLogDir] = useState<string | null>(null);
  const [logError, setLogError] = useState<string | null>(null);
  const [recents] = useState<readonly string[]>(() => recentProjectRoots());

  useEffect(() => {
    if (!tauri) return;
    let cancelled = false;
    void (async () => {
      try {
        const loaded = await localModelConfig();
        if (!cancelled) setModel(loaded);
      } catch (error) {
        if (!cancelled) setModelError(toBridgeError(error).message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tauri]);

  // One check the operator can run on arrival: "install and it works" is three facts — the
  // engine is here, its CLIs start, and a model route exists — and a broken install fails on
  // exactly one of them.
  const runChecks = useCallback(async () => {
    if (!tauri) return;
    setProbeBusy(true);
    setProbeError(null);
    try {
      setProbe(parseLocalProbe(await localProbe(rawProfile)));
    } catch (error) {
      setProbeError(toBridgeError(error).message);
    } finally {
      setProbeBusy(false);
    }
  }, [rawProfile, tauri]);

  useEffect(() => {
    void runChecks();
  }, [runChecks]);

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

  const modelLine: CheckLine =
    model === null
      ? { label: "模型路由", state: "idle", detail: modelError ?? "读取中" }
      : model.configured
        ? {
            label: "模型路由",
            state: "ok",
            detail: `${model.model} · ${model.protocol ?? "openai"} · ${model.baseUrl}`,
          }
        : { label: "模型路由", state: "warn", detail: "尚未配置，本机 Receptor 不会启动" };

  const lines: readonly CheckLine[] = [engineLine, ...cliLines, modelLine];

  const openLogs = useCallback(async () => {
    setLogError(null);
    try {
      setLogDir(await openLogDir());
    } catch (error) {
      setLogError(toBridgeError(error).message);
    }
  }, []);

  return (
    <div className="grid gap-4 lg:grid-cols-[228px_minmax(0,1fr)] xl:grid-cols-[248px_minmax(0,1fr)]">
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

      <div className="flex min-w-0 flex-col gap-4" data-testid="settings-pane" data-tab={tab}>
        {tab === "models" && (
          <>
            <Panel title="模型与 API 路由" state={model === null ? "idle" : "ready"}>
              {model === null ? (
                <p className="text-xs text-slate-500">{modelError ?? "读取中"}</p>
              ) : (
                <dl className="bh-kv" data-testid="model-route">
                  <dt>路由文件</dt>
                  <dd>
                    <code className="bh-mono">{model.routesFile}</code>
                  </dd>
                  <dt>当前模型</dt>
                  <dd>{model.configured ? model.model : "未配置"}</dd>
                  <dt>协议</dt>
                  <dd>{model.configured ? (model.protocol ?? "openai") : "—"}</dd>
                  <dt>地址</dt>
                  <dd>{model.configured ? model.baseUrl : "—"}</dd>
                  <dt>支持协议</dt>
                  <dd>{model.protocols?.join(" / ") ?? "—"}</dd>
                </dl>
              )}
              <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                本构建只有一条路由：写进路由文件后由本机 Receptor 使用。地址、模型与密钥的修改在「科学工作流 ·
                本机 Receptor」里，改完即时生效。
              </p>
            </Panel>

            <Panel title="场景路由槽位（主模型 + 候选 Fallback 链）" state="idle" statusLabel="未提供">
              <ul className="bh-bullets" data-testid="route-slots">
                {ROUTE_SLOTS.map((slot) => (
                  <li key={slot}>
                    {slot}：主模型与候选链未提供（需要{" "}
                    <code className="bh-mono">bioharness-model-api 0.3.0</code> 的路由链与{" "}
                    <code className="bh-mono">model-route-check</code> 合同）。
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                这里按原型的四个槽位排队，但不放看着能选、点了不生效的下拉框：合同到位后一次接上。
              </p>
            </Panel>
          </>
        )}

        {tab === "modules" && (
          <>
            <Panel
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
              <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                CLI 起不起得来来自引擎自检的实测结果，不是配置里写的声明。
              </p>
            </Panel>

            <Panel title="模块作用域（公 / 私）" state="idle" statusLabel="未提供">
              <ul className="bh-bullets">
                <li>安装、卸载模块与公私有作用域切换：需要 owner 的模块清单与安装接口。</li>
                <li>
                  <code className="bh-mono">config_drift</code> 与{" "}
                  <code className="bh-mono">OUTCOME_UNKNOWN</code> 提示需要模块运行结果合同。
                </li>
                <li>当前版本能确认的只有「引擎载荷在哪」与「CLI 起不起得来」，两件都在上面。</li>
              </ul>
            </Panel>
          </>
        )}

        {tab === "projects" && (
          <>
            <Panel title="最近项目" state={recents.length === 0 ? "idle" : "ready"}>
              {recents.length === 0 ? (
                <p className="text-xs text-slate-500">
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
              <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                最近列表只是便利项：根路径能不能用，以 owner 当场识别结果为准，残留条目会被丢掉。
              </p>
            </Panel>

            <Panel title="扫描根" state="idle" statusLabel="未提供">
              <ul className="bh-bullets">
                <li>当前在工作台里一次扫一个目录，识别其中的 Project。</li>
                <li>原型里的多条扫描根持久化清单：需要 owner 的扫描根配置接口，暂不落盘。</li>
              </ul>
            </Panel>
          </>
        )}

        {tab === "core" && (
          <>
            <Panel title="关于本构建" state={info === null ? "idle" : "ready"}>
              {info === null ? (
                <p className="text-xs text-slate-500">
                  当前在浏览器里预览：版本与路径信息由桌面壳提供。
                </p>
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
                    {model !== null ? (
                      <code className="bh-mono">{model.routesFile}</code>
                    ) : info.modelRoutesFile === null ? (
                      <span className="bh-kv-muted">尚未生成</span>
                    ) : (
                      <code className="bh-mono">{info.modelRoutesFile}</code>
                    )}
                  </dd>
                </dl>
              )}
            </Panel>

            <Panel
              title="环境自检"
              state={probeBusy ? "pending" : "ready"}
              {...(probeBusy ? { statusLabel: "检查中" } : {})}
            >
              <ul className="bh-checks" data-testid="self-check">
                {lines.map((line) => (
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
                <span className="text-[11px] text-slate-500">
                  自检只读：不启动服务、不写文件，失败原因原样显示。
                </span>
              </div>
            </Panel>

            <Panel title="日志" state={info === null ? "idle" : "ready"}>
              <p className="text-xs leading-relaxed text-slate-500">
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
                {logDir !== null && (
                  <span className="text-[11px] text-slate-500">已打开：{logDir}</span>
                )}
                {logError !== null && <span className="text-xs text-amber-700">{logError}</span>}
              </div>
            </Panel>

            <Panel title="运行时与安全策略" state="ready">
              <ul className="bh-bullets">
                <li>WebView 直连外网已由 CSP 阻断，仅允许 IPC。</li>
                <li>远端命令只走白名单程序与参数校验，不拼接 shell 字符串。</li>
                <li>不持久化任何密钥或 token，只记录私钥路径。</li>
                <li>本机构建只读 owner：不写入、不执行任务，写操作一律拒绝。</li>
              </ul>
            </Panel>
          </>
        )}

        {tab !== "models" && tab !== "modules" && tab !== "projects" && tab !== "core" && (
          <Panel title="扩展能力配置" state="idle" statusLabel="未接通">
            <ul className="bh-bullets" data-testid="settings-placeholder">
              {(PLAIN_TEXT[tab] ?? []).map((entry) => (
                <li key={entry.label}>
                  <strong>{entry.label}</strong>：{entry.body}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
              这一节的位置照原型留着，等 owner 给出对应接口再接；现在放开关只会变成点了没反应的控件。
            </p>
          </Panel>
        )}
      </div>
    </div>
  );
}
