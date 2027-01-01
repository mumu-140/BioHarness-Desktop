//! 「模型与 API 路由」：填地址、模型名、协议、API key，测通即保存——就在设置中心里。
//!
//! v0.3.0 把这张表单藏在「执行追踪」里，设置页反倒写着「去科学工作流改」。这里把写入面放回
//! 它该在的地方：key 只写进应用配置目录（0700/0600），不落进研究工作区，读取时永不回显。

import { useCallback, useEffect, useState, type ReactElement } from "react";

import { Panel } from "@bioharness/shared-ui";

import { busyLabel, useElapsed } from "./elapsed.js";
import { isLocalRuntimeProfile, REMOTE_RUNTIME_NOTICE } from "./localRuntime.js";
import {
  localModelConfig,
  saveLocalModelConfig,
  testLocalModelConfig,
  toBridgeError,
  type LocalModelConfig,
  type ModelProbeResult,
} from "./ipc.js";

export interface ModelSettingsProps {
  readonly rawProfile: string;
  readonly tauri: boolean;
  /** Lets the workbench show the one-line "去设置模型" guide without reading the disk twice. */
  readonly onConfiguredChange?: (configured: boolean) => void;
}

const FALLBACK_PROTOCOLS: readonly string[] = ["openai", "openai-responses", "anthropic", "google"];

export function ModelSettings(props: ModelSettingsProps): ReactElement {
  if (!isLocalRuntimeProfile(props.rawProfile)) {
    return <Panel title="远端模型与 API 路由" state="pending" statusLabel="待授权接入"><p>{REMOTE_RUNTIME_NOTICE}</p></Panel>;
  }
  return <LocalModelSettings key={props.rawProfile} {...props} />;
}

function LocalModelSettings({ rawProfile, tauri, onConfiguredChange }: ModelSettingsProps): ReactElement {
  const [form, setForm] = useState({ baseUrl: "", model: "", apiKey: "", protocol: "openai" });
  const [config, setConfig] = useState<LocalModelConfig | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [probe, setProbe] = useState<ModelProbeResult | null>(null);
  const [probeBusy, setProbeBusy] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const probeSeconds = useElapsed(probeBusy);

  useEffect(() => {
    if (!tauri) return;
    let cancelled = false;
    void localModelConfig()
      .then((next) => {
        if (cancelled) return;
        setConfig(next);
        onConfiguredChange?.(next.configured);
        if (next.protocol !== undefined && next.protocol !== "") {
          setForm((prev) => ({ ...prev, protocol: next.protocol ?? "openai" }));
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadError(toBridgeError(error).message);
      });
    return () => {
      cancelled = true;
    };
    // The reader runs once per mount; `onConfiguredChange` is a setter, not a dependency.
  }, [tauri]);

  const save = useCallback(async () => {
    if (!tauri || !isLocalRuntimeProfile(rawProfile)) return;
    setSaveBusy(true);
    setSaveError(null);
    try {
      const next = await saveLocalModelConfig(form.baseUrl, form.model, form.apiKey, form.protocol);
      setConfig(next);
      onConfiguredChange?.(next.configured);
      setForm({ baseUrl: "", model: "", apiKey: "", protocol: form.protocol });
    } catch (error) {
      setSaveError(toBridgeError(error).message);
    } finally {
      setSaveBusy(false);
    }
  }, [form, onConfiguredChange, rawProfile, tauri]);

  const probeNow = useCallback(async () => {
    if (!tauri || !isLocalRuntimeProfile(rawProfile)) return;
    setProbeBusy(true);
    setProbe(null);
    try {
      setProbe(await testLocalModelConfig(rawProfile, form.baseUrl, form.model, form.apiKey, form.protocol));
    } catch (error) {
      setProbe({
        ok: false,
        status: "PROBLEM",
        detail: toBridgeError(error).message,
        elapsedMs: 0,
      });
    } finally {
      setProbeBusy(false);
    }
  }, [form, rawProfile, tauri]);

  const protocols = config?.protocols ?? FALLBACK_PROTOCOLS;

  return (
    <div className="space-y-4">
      <Panel title="模型与 API 路由" state={config === null ? "idle" : "ready"}>
        {config === null ? (
          <p className="text-xs text-[var(--bh-ink-mute)]">{loadError ?? "读取中"}</p>
        ) : (
          <dl className="bh-kv" data-testid="model-route">
            <dt>状态</dt>
            <dd>{config.configured ? `已配置：${config.model}（${config.protocol ?? "openai"}）` : "尚未配置"}</dd>
            <dt>地址</dt>
            <dd>{config.configured ? config.baseUrl : "—"}</dd>
            <dt>路由文件</dt>
            <dd>
              <code className="bh-mono">{config.routesFile}</code>
            </dd>
            <dt>支持协议</dt>
            <dd>{protocols.join(" / ")}</dd>
          </dl>
        )}
        <p className="mt-2 text-[11px] leading-relaxed text-[var(--bh-ink-mute)]">
          本构建只有一条路由：写进路由文件后由本机 Receptor 使用。key 只写不读，保存在应用配置目录
          （目录 0700 / 文件 0600），不落进研究工作区。
        </p>
      </Panel>

      <Panel title="填写并测通" state="ready" statusLabel="写入本机">
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="bh-label sm:col-span-2">
            模型地址（https；本机或内网可用 http）
            <input
              className="mt-1 w-full bh-input"
              data-testid="model-base-url"
              placeholder="https://ark.cn-beijing.volces.com/api/v3"
              value={form.baseUrl}
              onChange={(event) => setForm((prev) => ({ ...prev, baseUrl: event.target.value }))}
            />
          </label>
          <label className="bh-label">
            模型名
            <input
              className="mt-1 w-full bh-input"
              data-testid="model-name"
              placeholder="doubao-seed-2-0-lite"
              value={form.model}
              onChange={(event) => setForm((prev) => ({ ...prev, model: event.target.value }))}
            />
          </label>
          <label className="bh-label">
            API key（只写不读）
            <input
              type="password"
              className="mt-1 w-full bh-input"
              data-testid="model-api-key"
              value={form.apiKey}
              onChange={(event) => setForm((prev) => ({ ...prev, apiKey: event.target.value }))}
            />
          </label>
          <label className="bh-label">
            协议
            <select
              className="mt-1 w-full bh-input"
              data-testid="model-protocol"
              value={form.protocol}
              onChange={(event) => setForm((prev) => ({ ...prev, protocol: event.target.value }))}
            >
              {protocols.map((protocol) => (
                <option key={protocol} value={protocol}>
                  {protocol}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="bh-btn bh-btn--primary disabled:opacity-50"
            data-testid="model-save"
            disabled={saveBusy || !tauri}
            onClick={() => void save()}
          >
            {saveBusy ? "保存中…" : "保存模型配置"}
          </button>
          <button
            type="button"
            className="bh-btn disabled:opacity-50"
            data-testid="model-test"
            disabled={probeBusy || !tauri}
            onClick={() => void probeNow()}
          >
            {probeBusy ? busyLabel("测试中…（真实调用一次模型）", probeSeconds) : "测试模型诊断"}
          </button>
          {saveError !== null && <span className="text-xs text-[var(--bh-warn)]">{saveError}</span>}
        </div>
        {probe !== null && (
          <p
            className={probe.ok ? "mt-3 text-[11px] leading-relaxed text-[var(--bh-ok-ink)]" : "mt-3 text-[11px] leading-relaxed text-[var(--bh-danger)]"}
            data-testid="model-probe"
          >
            {probe.ok ? "诊断通过" : "诊断未通过（见 owner 回执）"}（{probe.elapsedMs} ms）：{probe.detail}
            {probe.fix === undefined || probe.fix === null || probe.fix === "" ? "" : ` · 建议：${probe.fix}`}
            {probe.otherProblems !== undefined && probe.otherProblems.length > 0
              ? ` · 另有 ${probe.otherProblems.length} 项与模型无关的检查未通过`
              : ""}
          </p>
        )}
      </Panel>

      <Panel title="场景路由槽位（主模型 + 候选 Fallback 链）" state="idle" statusLabel="未提供">
        <ul className="bh-bullets" data-testid="route-slots">
          <li>科研主对话 / 科学评审顾问 / 记忆向量化 / 原生 SDK：多槽位与 fallback 链的命令行契约（G47/G48）尚未提供。</li>
        </ul>
        <p className="mt-2 text-[11px] leading-relaxed text-[var(--bh-ink-mute)]">
          <code className="bh-mono">model-api 0.3.1</code> 已支持有序 fallback 链，桌面端等命令行契约齐备后一次接上，现在不放点了不生效的下拉框。
        </p>
      </Panel>
    </div>
  );
}
