//! 「宿主与连接」：本机 / SSH 通道、绑定与模块热插拔，全部收进设置中心一页。
//!
//! v0.3.0 把这块做成一级菜单，还要求用户自己看 `url / tokenFile / runId`。这里只留「选了哪个
//! 宿主、桥接认不认」这一层：本机 Receptor 由壳层按需拉起，运维入口在「Core 与系统诊断」。

import { useCallback, useState, type ReactElement } from "react";

import {
  checkProfile,
  parseLocalProbe,
  toBridgeJson,
  type LocalProbeView,
} from "@bioharness/owner-contracts";
import { Panel } from "@bioharness/shared-ui";

import { BindingsPanel } from "./BindingsPanel.js";
import { busyLabel, useElapsed } from "./elapsed.js";
import { parsePort, keepPortText } from "./inputs.js";
import { localProbe, toBridgeError, validateProfile } from "./ipc.js";
import { isLocalRuntimeProfile, REMOTE_RUNTIME_NOTICE } from "./localRuntime.js";

export interface HostFormState {
  id: string;
  displayName: string;
  transport: "local" | "ssh";
  host: string;
  sshPort: number;
  sshPortText: string;
  user: string;
  identityFile: string;
  localBinDir: string;
}

export const INITIAL_HOST_FORM: HostFormState = {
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
export function profileOf(form: HostFormState): HostFormState {
  return { ...form, sshPort: parsePort(form.sshPortText) ?? (form.transport === "ssh" ? 0 : 22) };
}

/** The bridge validates a profile document, not a host session or scientific request. */
export async function validateHostConfiguration(form: HostFormState): Promise<string> {
  if (form.transport === "ssh" && parsePort(form.sshPortText) === null) {
    return "sshPort：端口需在 1–65535 之间";
  }
  const check = checkProfile(profileOf(form));
  if (!check.ok) return `${check.field}：${check.message}`;
  await validateProfile(toBridgeJson(check.profile));
  return "桥接已接受配置（仅配置校验；未探活或连接宿主，不代表运行或科学状态）。";
}

interface ScopedResult<T> {
  readonly profile: string;
  readonly value: T;
}

export interface HostSettingsProps {
  readonly form: HostFormState;
  readonly onChange: (next: HostFormState) => void;
}

export function HostSettings({ form, onChange }: HostSettingsProps): ReactElement {
  const [noticeResult, setNotice] = useState<ScopedResult<string> | null>(null);
  const [localCheckResult, setLocalCheck] = useState<ScopedResult<LocalProbeView> | null>(null);
  const [localCheckErrorResult, setLocalCheckError] = useState<ScopedResult<string> | null>(null);
  const [busy, setBusy] = useState(false);
  const seconds = useElapsed(busy);
  const profile = profileOf(form);
  const rawProfile = toBridgeJson(profile);
  const localRuntime = form.transport === "local" && isLocalRuntimeProfile(rawProfile);
  const noticeScope = JSON.stringify([rawProfile, form.sshPortText]);
  const notice = noticeResult?.profile === noticeScope ? noticeResult.value : null;
  const localCheck = localRuntime && localCheckResult?.profile === rawProfile ? localCheckResult.value : null;
  const localCheckError = localRuntime && localCheckErrorResult?.profile === rawProfile ? localCheckErrorResult.value : null;

  const probe = useCallback(async () => {
    setNotice(null);
    setBusy(true);
    try {
      setNotice({ profile: noticeScope, value: await validateHostConfiguration(form) });
    } catch (error) {
      const bridgeError = toBridgeError(error);
      setNotice({ profile: noticeScope, value: `${bridgeError.code}：${bridgeError.message}` });
    } finally {
      setBusy(false);
    }
  }, [form, noticeScope]);

  const checkLocal = useCallback(async () => {
    if (!localRuntime) return;
    setLocalCheckError(null);
    setLocalCheck(null);
    try {
      setLocalCheck({ profile: rawProfile, value: parseLocalProbe(await localProbe(rawProfile)) });
    } catch (error) {
      setLocalCheckError({ profile: rawProfile, value: toBridgeError(error).message });
    }
  }, [localRuntime, rawProfile]);

  return (
    <div className="space-y-4">
      <Panel title="连接配置（本机 / SSH）" state="idle" statusLabel="配置表单">
        <div className="grid max-w-2xl gap-3 sm:grid-cols-2">
          <label className="bh-label">
            标识
            <input
              className="mt-1 w-full bh-input"
              value={form.id}
              onChange={(event) => onChange({ ...form, id: event.target.value })}
            />
          </label>
          <label className="bh-label">
            名称
            <input
              className="mt-1 w-full bh-input"
              value={form.displayName}
              onChange={(event) => onChange({ ...form, displayName: event.target.value })}
            />
          </label>
          <label className="bh-label">
            通道
            <select
              className="mt-1 w-full bh-input"
              value={form.transport}
              onChange={(event) => onChange({ ...form, transport: event.target.value as "local" | "ssh" })}
            >
              <option value="local">本机</option>
              <option value="ssh">SSH</option>
            </select>
          </label>
          {form.transport === "local" && (
            <label className="text-xs text-[var(--bh-ink-mute)] sm:col-span-2">
              本机 CLI 目录（绝对路径，可留空走 PATH）
              <input
                className="mt-1 w-full bh-input"
                value={form.localBinDir}
                onChange={(event) => onChange({ ...form, localBinDir: event.target.value })}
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
                  onChange={(event) => onChange({ ...form, host: event.target.value })}
                />
              </label>
              <label className="bh-label">
                端口
                <input
                  type="text"
                  inputMode="numeric"
                  className="mt-1 w-full bh-input"
                  value={form.sshPortText}
                  onChange={(event) => onChange({ ...form, sshPortText: keepPortText(event.target.value) })}
                />
              </label>
              <label className="bh-label">
                登录用户
                <input
                  className="mt-1 w-full bh-input"
                  value={form.user}
                  onChange={(event) => onChange({ ...form, user: event.target.value })}
                />
              </label>
              <label className="text-xs text-[var(--bh-ink-mute)] sm:col-span-2">
                私钥绝对路径（不保存密钥本体）
                <input
                  className="mt-1 w-full bh-input"
                  value={form.identityFile}
                  onChange={(event) => onChange({ ...form, identityFile: event.target.value })}
                />
              </label>
            </>
          )}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => void probe()} disabled={busy} className="bh-btn bh-btn--primary disabled:opacity-50">
            {busy ? busyLabel("校验中…", seconds) : "交给桥接校验"}
          </button>
          {localRuntime && (
            <button type="button" onClick={() => void checkLocal()} className="bh-btn">
              本机 CLI 探活
            </button>
          )}
          {notice !== null && <span className="bh-label">{notice}</span>}
        </div>

        {localCheckError !== null && <p className="mt-3 text-xs text-[var(--bh-warn)]">{localCheckError}</p>}
        {localCheck !== null && (
          <ul className="mt-3 space-y-1" data-testid="local-probe">
            {localCheck.programs.map((entry) => (
              <li key={entry.program} className="text-xs">
                <span className="font-mono text-[var(--bh-ink)]">{entry.program}</span>
                <span
                  className={`ml-2 rounded px-1.5 py-0.5 ${
                    entry.ok ? "bg-[var(--bh-ok-soft)] text-[var(--bh-ok-ink)]" : "bg-[var(--bh-warn-soft)] text-[var(--bh-warn)]"
                  }`}
                >
                  {entry.ok ? "可启动" : "不可用"}
                </span>
                {entry.detail.length > 0 && (
                  <span className="ml-2 break-all text-[11px] text-[var(--bh-ink-mute)]">{entry.detail}</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {localRuntime ? <BindingsPanel key={rawProfile} rawProfile={rawProfile} /> : (
        <Panel title="远端 Receptor" state="pending" statusLabel="待授权接入"><p>{REMOTE_RUNTIME_NOTICE}</p></Panel>
      )}
    </div>
  );
}
