//! 「Core 与系统诊断」里的本机 Receptor 运维位：状态、启动、重启、停止。
//!
//! 日常发问时壳层会自己按需拉起 Receptor，用户看不到 `url / tokenFile / runId`。这一块留给
//! 排障：进程还在不在、跑在哪个工作区、要不要重来一次。技术细节折叠在「技术详情」里。

import { useCallback, useEffect, useState, type ReactElement } from "react";

import type { CellSelection } from "./CellAreas.js";
import { busyLabel, useElapsed } from "./elapsed.js";
import {
  localModelConfig,
  localReceptorStatus,
  startLocalReceptor,
  stopLocalReceptor,
  toBridgeError,
  type LocalReceptorStatus,
} from "./ipc.js";

export interface ReceptorSettingsProps {
  readonly rawProfile: string;
  readonly tauri: boolean;
  /** Default workspace: the Project the operator has open, so the service serves this study. */
  readonly workspaceHint: string | null;
  readonly selection: CellSelection | null;
}

export function ReceptorSettings({ rawProfile, tauri, workspaceHint, selection }: ReceptorSettingsProps): ReactElement {
  const [service, setService] = useState<LocalReceptorStatus | null>(null);
  const [workspace, setWorkspace] = useState(workspaceHint ?? selection?.root ?? "");
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modelReady, setModelReady] = useState<boolean | null>(null);
  const seconds = useElapsed(busy);

  useEffect(() => {
    // Follow the Project the operator opened until they type a path of their own.
    if (!dirty && workspaceHint !== null) setWorkspace(workspaceHint);
  }, [dirty, workspaceHint]);

  useEffect(() => {
    if (!tauri) return;
    let cancelled = false;
    void localReceptorStatus()
      .then((status) => {
        if (!cancelled) setService(status);
      })
      .catch(() => {
        // No shell, no service: nothing to adopt.
      });
    void localModelConfig()
      .then((config) => {
        if (!cancelled) setModelReady(config.configured);
      })
      .catch(() => {
        // A missing model route is reported by the models tab; here it only changes wording.
      });
    return () => {
      cancelled = true;
    };
  }, [tauri]);

  const start = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      setService(await startLocalReceptor(rawProfile, workspace.trim()));
    } catch (caught: unknown) {
      setError(toBridgeError(caught).message);
    } finally {
      setBusy(false);
    }
  }, [rawProfile, workspace]);

  const stop = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      setService(await stopLocalReceptor());
    } catch (caught: unknown) {
      setError(toBridgeError(caught).message);
    } finally {
      setBusy(false);
    }
  }, []);

  const restart = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      await stopLocalReceptor();
      setService(await startLocalReceptor(rawProfile, workspace.trim()));
    } catch (caught: unknown) {
      setError(toBridgeError(caught).message);
    } finally {
      setBusy(false);
    }
  }, [rawProfile, workspace]);

  const running = service?.running === true;

  return (
    <div className="bh-runtime" data-testid="receptor-runtime">
      <p className="bh-runtime-line">
        <span className={`bh-dot ${running ? "" : "bh-dot--idle"}`} aria-hidden="true" />
        {running ? "本机 Receptor 运行中" : "本机 Receptor 未运行"}
        {service?.workspace !== undefined && service.workspace !== "" ? ` · 工作区 ${service.workspace}` : ""}
      </p>
      <p className="bh-runtime-hint">
        {modelReady === false
          ? "还没有模型路由：先到「模型与 API 路由」填好并测通，Receptor 才起得来。"
          : "发问时壳层会按需自动拉起；这里只在排障时手工重启或停止。"}
      </p>
      <div className="bh-runtime-actions">
        <label className="bh-label min-w-64">
          工作区（owner 根目录）
          <input
            className="mt-1 w-full bh-input"
            value={workspace}
            onChange={(event) => {
              setDirty(true);
              setWorkspace(event.target.value);
            }}
          />
        </label>
        <button
          type="button"
          className="bh-btn bh-btn--primary disabled:opacity-50"
          data-testid="receptor-start"
          disabled={busy || !tauri || workspace.trim() === ""}
          onClick={() => void start()}
        >
          {busy ? busyLabel("处理中…", seconds) : "启动"}
        </button>
        <button
          type="button"
          className="bh-btn disabled:opacity-50"
          data-testid="receptor-restart"
          disabled={busy || !tauri || workspace.trim() === ""}
          onClick={() => void restart()}
        >
          重启
        </button>
        <button
          type="button"
          className="bh-btn disabled:opacity-50"
          data-testid="receptor-stop"
          disabled={busy || !tauri || !running}
          onClick={() => void stop()}
        >
          停止
        </button>
      </div>
      {error !== null && <p className="bh-runtime-error">{error}</p>}
      {running && (
        <details className="bh-runtime-tech">
          <summary>技术详情（地址与 token 文件）</summary>
          <dl className="bh-kv mt-2">
            <dt>地址</dt>
            <dd>
              <code className="bh-mono">{service?.url ?? "—"}</code>
            </dd>
            <dt>token 文件</dt>
            <dd>
              <code className="bh-mono">{service?.tokenFile ?? "—"}</code>
            </dd>
          </dl>
        </details>
      )}
    </div>
  );
}
