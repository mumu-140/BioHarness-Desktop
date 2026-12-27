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

/**
 * "Which build is this, and where does it keep things" — the question a signed-off installer
 * has to answer without a terminal. Every path here is a location, never a secret: the route
 * file is named, its key is not read.
 */
export function SettingsArea({ info, tauri, rawProfile }: SettingsAreaProps): ReactElement {
  const [model, setModel] = useState<LocalModelConfig | null>(null);
  const [modelError, setModelError] = useState<string | null>(null);
  const [probe, setProbe] = useState<LocalProbeView | null>(null);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [probeBusy, setProbeBusy] = useState(false);
  const [logDir, setLogDir] = useState<string | null>(null);
  const [logError, setLogError] = useState<string | null>(null);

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
            <dt>模型</dt>
            <dd>
              {model === null
                ? (modelError ?? "读取中")
                : model.configured
                  ? `${model.model} · ${model.protocol ?? "openai"} · ${model.baseUrl}`
                  : "未配置"}
            </dd>
            <dt>支持协议</dt>
            <dd>{model === null ? "—" : (model.protocols?.join(" / ") ?? "—")}</dd>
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
          {logDir !== null && <span className="text-[11px] text-slate-500">已打开：{logDir}</span>}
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
  );
}
