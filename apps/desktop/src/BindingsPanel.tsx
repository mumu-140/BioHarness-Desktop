//! Hybrid execution bindings (ADR-002 §4.4 / Task C3).
//!
//! A binding is the operator's explicit answer to "which remote Linux root may this local Cell
//! drive, and where does its evidence land". The panel therefore never invents one: it shows
//! exactly what the bridge stored, saves only what the bridge accepted, and reports a refused
//! delete instead of pretending the row is gone.

import { useCallback, useEffect, useState, type ReactElement } from "react";

import { Panel } from "@bioharness/shared-ui";

import {
  bindingDelete,
  bindingDirectProfile,
  bindingSave,
  bindingsList,
  startMixedReceptor,
  toBridgeError,
  type LocalReceptorStatus,
} from "./ipc.js";
import { freshId, keepPortText, parsePort } from "./inputs.js";

interface StoredBinding {
  readonly binding_id: string;
  readonly project_id: string;
  readonly cell_id: string;
  readonly remote_device_id: string;
  readonly remote_execution_root: string;
  readonly local_cell_workdir: string;
  readonly local_evidence_subdir: string;
}

function parseSet(raw: string): StoredBinding[] {
  const payload: unknown = JSON.parse(raw);
  if (typeof payload !== "object" || payload === null) {
    throw "绑定文档不是对象";
  }
  const bindings = (payload as { bindings?: unknown }).bindings;
  if (!Array.isArray(bindings)) {
    throw "绑定文档缺少 bindings 数组";
  }
  return bindings as StoredBinding[];
}

function template(): string {
  return JSON.stringify(
    {
      schema_version: 1,
      binding_id: freshId(),
      project_id: "<Project UUID>",
      cell_id: "<Cell UUID>",
      local_cell_workdir: "/absolute/local/Cell/dir",
      remote_device_id: "dev_0123456789abcdef0123456789abcdef",
      remote_execution_root: "/srv/bioharness/runs/cell",
      local_evidence_subdir: "evidence/remote",
      require_sha256_verification: true,
    },
    null,
    2,
  );
}

export function BindingsPanel({ rawProfile }: { readonly rawProfile: string }): ReactElement {
  const [draft, setDraft] = useState("");
  const [stored, setStored] = useState<StoredBinding[]>([]);
  const [hop, setHop] = useState({ target: "", portText: "22", identity: "", knownHosts: "" });
  // Destructive rows ask twice: the first click arms, the second click deletes.
  const [confirming, setConfirming] = useState<string | null>(null);
  const [profile, setProfile] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState("");
  const [mixed, setMixed] = useState<LocalReceptorStatus | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setNotice(null);
    try {
      setStored(parseSet(await bindingsList()));
      setError(null);
    } catch (failure) {
      setError(toBridgeError(failure).message);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const save = useCallback(async () => {
    setNotice(null);
    setError(null);
    try {
      setStored(parseSet(await bindingSave(draft)));
      setDraft("");
      setNotice("绑定已保存并校验通过");
    } catch (failure) {
      setError(toBridgeError(failure).message);
    }
  }, [draft]);

  const derive = useCallback(
    async (binding: StoredBinding) => {
      setNotice(null);
      setError(null);
      try {
        setProfile(
          await bindingDirectProfile(
            JSON.stringify(binding),
            hop.target,
            parsePort(hop.portText) ?? 22,
            hop.identity,
            hop.knownHosts,
          ),
        );
        setNotice("SSH 配置已按该绑定派生：远端根与设备取自绑定本身，不能改写");
      } catch (failure) {
        setProfile(null);
        setError(toBridgeError(failure).message);
      }
    },
    [hop],
  );

  const startMixed = useCallback(
    async (binding: StoredBinding) => {
      setNotice(null);
      setError(null);
      try {
        const next = await startMixedReceptor(
          rawProfile,
          workspace.trim(),
          JSON.stringify(binding),
          JSON.stringify({
            target: hop.target,
            port: parsePort(hop.portText) ?? 22,
            identity_file: hop.identity,
            known_hosts: hop.knownHosts,
          }),
        );
        setMixed(next);
        setNotice("混合模式 Receptor 已就绪：本地 Cell 权威不变，执行走绑定远端根");
      } catch (failure) {
        setMixed(null);
        setError(toBridgeError(failure).message);
      }
    },
    [rawProfile, workspace, hop],
  );

  const remove = useCallback(async (bindingId: string) => {
    setNotice(null);
    setError(null);
    setConfirming(null);
    try {
      setStored(parseSet(await bindingDelete(bindingId)));
      setNotice(`已删除绑定 ${bindingId.slice(0, 8)}`);
    } catch (failure) {
      setError(toBridgeError(failure).message);
    }
  }, []);

  return (
    <Panel
      title="混合执行绑定（本机 Cell ⇄ 远端 Linux 根）"
      state={stored.length > 0 ? "ready" : "idle"}
      {...(stored.length > 0 ? {} : { statusLabel: "暂无绑定" })}
    >
      <div className="flex items-start gap-3">
        <p className="bh-label min-w-0">
          一个 Cell 只允许一个绑定；远端根必须是规范的 Linux 绝对路径，证据目录必须落在本机 Cell 内，
          产物未经 SHA-256 核验不会锚定。
        </p>
        <button
          type="button"
          onClick={() => void refresh()}
          className="ml-auto shrink-0 rounded-md border border-[var(--bh-line)] px-2 py-1 text-[11px] text-[var(--bh-ink-soft)] hover:bg-[var(--bh-surface-soft)]"
          data-testid="binding-refresh"
        >
          刷新
        </button>
      </div>

      {stored.length > 0 && (
        <ul className="mt-3 space-y-2" data-testid="binding-list">
          {stored.map((binding) => (
            <li
              key={binding.binding_id}
              className="flex items-start justify-between rounded-lg border border-[var(--bh-line)] px-3 py-2"
            >
              <div className="text-xs text-[var(--bh-ink-soft)]">
                <p className="font-mono text-[11px] text-[var(--bh-ink)]">
                  {binding.binding_id.slice(0, 8)} · {binding.remote_device_id}
                </p>
                <p className="mt-1 break-all">
                  Cell {binding.cell_id} → <span className="font-mono">{binding.remote_execution_root}</span>
                </p>
                <p className="mt-1 break-all text-[var(--bh-ink-faint)]">
                  证据落点 {binding.local_cell_workdir}/{binding.local_evidence_subdir}
                </p>
              </div>
              <div className="ml-3 flex shrink-0 flex-col gap-1">
                <button
                  type="button"
                  onClick={() => void derive(binding)}
                  className="rounded-md border border-[var(--bh-line)] px-2 py-1 text-[11px] text-[var(--bh-ink-soft)] hover:bg-[var(--bh-surface-soft)]"
                >
                  生成 SSH 配置
                </button>
                <button
                  type="button"
                  onClick={() => void startMixed(binding)}
                  className="rounded-md bg-[var(--bh-brand)] px-2 py-1 text-[11px] text-white"
                >
                  以混合模式启动
                </button>
                {confirming === binding.binding_id ? (
                  <span className="flex flex-col gap-1">
                    <button
                      type="button"
                      onClick={() => void remove(binding.binding_id)}
                      className="rounded-md bg-[var(--bh-danger)] px-2 py-1 text-[11px] text-white"
                    >
                      确认删除
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirming(null)}
                      className="rounded-md border border-[var(--bh-line)] px-2 py-1 text-[11px] text-[var(--bh-ink-mute)] hover:bg-[var(--bh-surface-soft)]"
                    >
                      取消
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirming(binding.binding_id)}
                    className="rounded-md border border-[var(--bh-line)] px-2 py-1 text-[11px] text-[var(--bh-ink-mute)] hover:bg-[var(--bh-surface-soft)]"
                  >
                    删除
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <label className="mt-4 block text-xs text-[var(--bh-ink-mute)]">
        本机 Cell 目录（必须等于绑定授权的本机根，否则桌面壳拒绝启动）
        <input
          className="mt-1 w-full bh-input"
          value={workspace}
          onChange={(event) => setWorkspace(event.target.value)}
        />
      </label>

      {mixed !== null && (
        <div className="mt-3 rounded-lg border border-[var(--bh-line)] px-3 py-2 text-xs text-[var(--bh-ink-soft)]">
          <p>
            服务地址 <span className="font-mono">{mixed.url ?? "—"}</span>
          </p>
          <p className="mt-1 break-all">
            令牌文件 <span className="font-mono">{mixed.tokenFile ?? "—"}</span>
          </p>
          <p className="mt-1 break-all">
            派生 Direct 配置 <span className="font-mono">{mixed.directProfile ?? "—"}</span>
          </p>
        </div>
      )}

      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        <label className="bh-label">
          SSH 目标（user@host）
          <input
            className="mt-1 w-full bh-input"
            value={hop.target}
            onChange={(event) => setHop({ ...hop, target: event.target.value })}
          />
        </label>
        <label className="bh-label">
          端口
          <input
            type="text"
            inputMode="numeric"
            className="mt-1 w-full bh-input"
            value={hop.portText}
            onChange={(event) => setHop({ ...hop, portText: keepPortText(event.target.value) })}
          />
        </label>
        <label className="bh-label">
          私钥（绝对路径）
          <input
            className="mt-1 w-full bh-input"
            value={hop.identity}
            onChange={(event) => setHop({ ...hop, identity: event.target.value })}
          />
        </label>
        <label className="bh-label">
          known_hosts（绝对路径，固定钉住）
          <input
            className="mt-1 w-full bh-input"
            value={hop.knownHosts}
            onChange={(event) => setHop({ ...hop, knownHosts: event.target.value })}
          />
        </label>
      </div>

      {profile !== null && (
        <textarea
          readOnly
          className="mt-3 h-48 w-full rounded-md border border-[var(--bh-line)] bg-[var(--bh-surface-soft)] px-2 py-1.5 font-mono text-[11px]"
          value={profile}
        />
      )}

      <div className="mt-3">
        <div className="mb-2 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setDraft(template())}
            className="rounded-md border border-[var(--bh-line)] px-2 py-1 text-[11px] text-[var(--bh-ink-soft)] hover:bg-[var(--bh-surface-soft)]"
          >
            填入模板
          </button>
          <button
            type="button"
            onClick={() => void save()}
            className="rounded-md bg-[var(--bh-brand)] px-2 py-1 text-[11px] text-white"
          >
            校验并保存
          </button>
        </div>
        <textarea
          className="h-40 w-full rounded-md border border-[var(--bh-line-strong)] px-2 py-1.5 font-mono text-[11px]"
          placeholder="粘贴 RemoteExecutionBinding JSON"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
      </div>

      {notice !== null && <p className="mt-2 text-xs text-[var(--bh-ok-ink)]">{notice}</p>}
      {error !== null && <p className="mt-2 text-xs text-[var(--bh-warn)]">{error}</p>}
    </Panel>
  );
}
