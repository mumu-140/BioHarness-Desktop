//! 「Core 与系统诊断」里的本机 Receptor 运维位：状态、启动、重启、停止。
//!
//! 日常发问时壳层会自己按需拉起 Receptor，用户看不到 `url / tokenFile / runId`。这一块留给
//! 排障：进程还在不在、跑在哪个工作区、要不要重来一次。技术细节折叠在「技术详情」里。

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactElement } from "react";

import type { CellSelection } from "./CellAreas.js";
import { busyLabel, useElapsed } from "./elapsed.js";
import { clearLocalStart, matchingService, peekMatchingService, recordLocalStart } from "./conversationFlow.js";
import { isLocalRuntimeProfile, REMOTE_RUNTIME_NOTICE, runLocalReceptorAction, type LocalReceptorAction } from "./localRuntime.js";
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

export function ReceptorSettings(props: ReceptorSettingsProps): ReactElement {
  // Do not mount the local child on SSH: its status/model effects and control callbacks are local IPC.
  if (!isLocalRuntimeProfile(props.rawProfile)) {
    return <p className="bh-runtime-hint">{REMOTE_RUNTIME_NOTICE}</p>;
  }
  return <LocalReceptorSettings key={JSON.stringify([props.rawProfile, props.tauri, props.workspaceHint, props.selection?.root])} {...props} />;
}

function LocalReceptorSettings({ rawProfile, tauri, workspaceHint, selection }: ReceptorSettingsProps): ReactElement {
  const [service, setService] = useState<LocalReceptorStatus | null>(null);
  const [workspace, setWorkspace] = useState(selection?.root ?? workspaceHint ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modelReady, setModelReady] = useState<boolean | null>(null);
  const seconds = useElapsed(busy);
  const mounted = useRef(false);
  const actionPending = useRef(false);
  const actionGeneration = useRef(0);

  // The layout cleanup runs synchronously on committed route/profile/workspace unmount.
  // Avoid layout effects in the static-markup tests.
  const useMountLease = typeof window === "undefined" ? useEffect : useLayoutEffect;
  useMountLease(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      actionGeneration.current += 1;
    };
  }, []);

  useEffect(() => {
    if (!tauri) return;
    let cancelled = false;
    const generation = actionGeneration.current;
    void localReceptorStatus()
      .then((status) => {
        if (!cancelled && generation === actionGeneration.current) setService(status);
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

  const act = useCallback(async (action: LocalReceptorAction) => {
    const root = workspace.trim();
    if (!mounted.current || actionPending.current || !tauri || !isLocalRuntimeProfile(rawProfile) || root === "") return;
    actionPending.current = true;
    const generation = ++actionGeneration.current;
    const active = (): boolean => mounted.current && actionGeneration.current === generation;
    setBusy(true);
    setError(null);
    try {
      const receipt = await runLocalReceptorAction(action, root,
        (status) => matchingService(status, root, rawProfile) !== null, active, {
          read: localReceptorStatus,
          stop: () => {
            clearLocalStart();
            return stopLocalReceptor();
          },
          start: async () => {
            const started = await startLocalReceptor(rawProfile, root);
            if (active()) recordLocalStart(rawProfile, root, started);
            return started;
          },
        });
      if (active() && receipt !== null) setService(receipt);
    } catch (caught: unknown) {
      if (active()) {
        setService(null);
        setError(toBridgeError(caught).message);
      }
    } finally {
      if (active()) {
        actionPending.current = false;
        setBusy(false);
      }
    }
  }, [rawProfile, workspace, tauri]);

  const running = service?.running === true;
  const verifiedLocal = service !== null && peekMatchingService(service, workspace.trim(), rawProfile) !== null;

  return (
    <div className="bh-runtime" data-testid="receptor-runtime">
      <p className="bh-runtime-line">
        <span className={`bh-dot ${running ? "" : "bh-dot--idle"}`} aria-hidden="true" />
        {service === null ? "本机 Receptor 状态未读取" : running ? "本机 Receptor 运行中" : "本机 Receptor 未运行"}
        {service?.workspace !== undefined && service.workspace !== "" ? ` · 工作区 ${service.workspace}` : ""}
      </p>
      <p className="bh-runtime-hint">
        {modelReady === false
          ? "还没有模型路由：先到「模型与 API 路由」填好并测通，Receptor 才起得来。"
          : "发问时壳层会按需拉起；手工停止或重启只针对已确认的本机当前工作区。切页后不会续启，已发出的停止命令无法撤回。"}
      </p>
      {running && !verifiedLocal && (
        <p className="bh-runtime-hint">当前工作区、本机模式或 owner 尚未确认；不替换已有服务，不执行停止或重启，请交由 owner 运维。</p>
      )}
      <div className="bh-runtime-actions">
        <label className="bh-label min-w-64">
          工作区（owner 根目录）
          <input
            className="mt-1 w-full bh-input"
            value={workspace}
            disabled={busy}
            onChange={(event) => setWorkspace(event.target.value)}
          />
        </label>
        <button
          type="button"
          className="bh-btn bh-btn--primary disabled:opacity-50"
          data-testid="receptor-start"
          disabled={busy || !tauri || workspace.trim() === ""}
          onClick={() => void act("start")}
        >
          {busy ? busyLabel("处理中…", seconds) : running ? "读取状态" : "启动"}
        </button>
        <button
          type="button"
          className="bh-btn disabled:opacity-50"
          data-testid="receptor-restart"
          disabled={busy || !tauri || workspace.trim() === "" || (running && !verifiedLocal)}
          onClick={() => void act("restart")}
        >
          重启
        </button>
        <button
          type="button"
          className="bh-btn disabled:opacity-50"
          data-testid="receptor-stop"
          disabled={busy || !tauri || !running || !verifiedLocal || workspace.trim() === ""}
          onClick={() => void act("stop")}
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
