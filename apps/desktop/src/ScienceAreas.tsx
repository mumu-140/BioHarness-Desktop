//! Science surfaces: 科学工作流 / 执行追踪 / 能力目录.
//!
//! Three rules hold across all three areas:
//! 1. Core is asked with an **explicit** `request_id` — G18 says `now` without one would pick
//!    the newest request on our behalf, so a Cell with no `request_ids` is not asked at all.
//! 2. A technical `FINISHED` never becomes a scientific `DELIVERED`; `request_open: null`
//!    renders `UNKNOWN` (FI-06).
//! 3. Anything the upstream contracts do not publish is declared `UNAVAILABLE (Gap ID)`
//!    instead of being approximated.

import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";

import { busyLabel, useElapsed } from "./elapsed.js";

import {
  parseCoreNow,
  parseCoreRequests,
  parseRunStream,
  unregisteredRequests,
  parseRunStreamEnd,
  summariseRunEnd,
  type CoreNowView,
  type CoreRequestView,
  type RunEndSummary,
  type RunFrame,
  type RunStreamView,
} from "@bioharness/owner-contracts";
import {
  CapabilityPanel,
  ExecutionTracePanel,
  Panel,
  ResearchAlertBanners,
  WorkflowPanel,
  type AlertSignals,
} from "@bioharness/shared-ui";

import { NoSelection, useCellDetail, type AreaProps } from "./CellAreas.js";
import { followWorkspace } from "./inputs.js";
import {
  coreNow,
  coreRequests,
  linkRequest,
  localModelConfig,
  readRunEvents,
  localReceptorStatus,
  saveLocalModelConfig,
  testLocalModelConfig,
  startLocalReceptor,
  stopLocalReceptor,
  streamRunEvents,
  toBridgeError,
  type LocalModelConfig,
  type LocalReceptorStatus,
  type ModelProbeResult,
} from "./ipc.js";

/** Convert Core's answer into the four-banner signals we can actually justify. */
function bannersFor(now: CoreNowView | null): AlertSignals {
  if (now === null || !now.ok) {
    return {};
  }
  // `BEGIN` is Core asking for the user's own words; anything else is not a "waiting" verdict.
  return now.action === "BEGIN" ? { waitForUser: now.instruction } : {};
}

export function WorkflowArea({ rawProfile, selection }: AreaProps): ReactElement {
  const { detail, error, loading, reload } = useCellDetail(rawProfile, selection);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [now, setNow] = useState<CoreNowView | null>(null);
  const [nowError, setNowError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  // The requests Core already recorded for this workspace. Core keeps them on disk and
  // publishes no listing call, so the shell reads the custody; `null` means "not read yet",
  // never "none".
  const [inventory, setInventory] = useState<readonly CoreRequestView[] | null>(null);
  const [inventoryError, setInventoryError] = useState<string | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  // Pick the starting id once per Cell so that clearing the manual field stays cleared.
  const autopicked = useRef(false);

  const requestIds = detail?.requestIds ?? [];
  // Requests the custody holds that this Cell does not own yet: exactly the ones worth a
  // registration button, because Core will accept them and the owner will then remember them.
  const unregistered =
    inventory === null ? [] : unregisteredRequests(inventory, requestIds);
  // A hand-typed id the Cell does not own yet.
  const handTyped =
    requestId !== null && detail !== null && !requestIds.includes(requestId);

  const loadInventory = useCallback(async () => {
    if (selection === null) {
      return;
    }
    setInventoryError(null);
    try {
      setInventory(parseCoreRequests(await coreRequests(rawProfile, selection.root)));
    } catch (caught) {
      setInventory(null);
      setInventoryError(toBridgeError(caught).message);
    }
  }, [rawProfile, selection]);

  useEffect(() => {
    // A study opened from the workbench carries its own request id; anything else starts from
    // the Cell's first request, so switching rows never re-reads the previous row's id.
    const carried = selection?.requestId ?? null;
    autopicked.current = carried !== null;
    setRequestId(carried);
    void loadInventory();
  }, [loadInventory, selection?.requestId]);

  // Choose which explicit id the panel starts on — the Cell's own first, otherwise the newest
  // one the custody holds. Core is never asked without an id (G18); this only decides which
  // explicit id the button would send.
  useEffect(() => {
    if (autopicked.current || requestId !== null) {
      return;
    }
    const first = requestIds[0] ?? inventory?.[0]?.requestId;
    if (first !== undefined) {
      autopicked.current = true;
      setRequestId(first);
    }
  }, [inventory, requestId, requestIds]);

  const ask = useCallback(async () => {
    if (selection === null || requestId === null) {
      return;
    }
    setBusy(true);
    setNowError(null);
    try {
      setNow(parseCoreNow(await coreNow(rawProfile, selection.root, requestId)));
    } catch (caught) {
      setNow(null);
      setNowError(toBridgeError(caught).message);
    } finally {
      setBusy(false);
    }
  }, [rawProfile, selection, requestId]);

  // Hand the owner an ID Core already returned. This is the write that turns a discovered or
  // hand-typed request into the Cell's own request, which is how G18 stops firing.
  const register = useCallback(
    async (id: string): Promise<boolean> => {
      if (selection === null) {
        return false;
      }
      setLinkBusy(true);
      setLinkError(null);
      try {
        await linkRequest(rawProfile, selection.root, selection.cellId, id);
        setRequestId(id);
        reload();
        await loadInventory();
        return true;
      } catch (caught) {
        setLinkError(toBridgeError(caught).message);
        return false;
      } finally {
        setLinkBusy(false);
      }
    },
    [loadInventory, rawProfile, reload, selection],
  );

  const registerAll = useCallback(async () => {
    if (unregistered.length === 0) {
      return;
    }
    setBatchBusy(true);
    try {
      for (const candidate of unregistered) {
        // Stop at the owner's first refusal: its own words explain why the rest would fail.
        if (!(await register(candidate.requestId))) {
          break;
        }
      }
    } finally {
      setBatchBusy(false);
    }
  }, [register, unregistered]);

  if (selection === null) {
    return <NoSelection />;
  }

  const gaps: string[] = ["G20"];
  if (requestIds.length === 0) {
    gaps.unshift("G18");
  }

  return (
    <div className="space-y-4">
      <ResearchAlertBanners signals={bannersFor(now)} />
      <Panel
        title={`科学工作流 · ${selection.name}`}
        state={detail === null ? "idle" : "ready"}
      >
        {loading && <p className="bh-label">读取 cell show…</p>}
        {error !== null && (
          <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <p>{error}</p>
            <button
              type="button"
              onClick={reload}
              className="mt-2 rounded-md border border-amber-400 px-2 py-0.5 text-[11px]"
            >
              重试
            </button>
          </div>
        )}

        {detail !== null && requestIds.length === 0 && now === null && (
          <p
            data-testid="workflow-no-request"
            className="rounded-md border border-dashed border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"
          >
            这个 Cell 还没有 request：按 G18，不传 `request_id` 问 `now` 会让 Core 隐式选取最新
            Request，所以这里不调用。
            {unregistered.length > 0
              ? "Core 存档里已有请求，登记到该 Cell 之后就能按显式 id 继续。"
              : "等 Cell 有了 Core Request 之后再读。"}
          </p>
        )}

        {detail !== null && (
          <div
            data-testid="workflow-inventory"
            className="mb-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-slate-500">
                {inventory === null && inventoryError === null && "读取 Core 请求存档…"}
                {inventory !== null &&
                  (inventory.length === 0
                    ? "Core 存档里还没有请求"
                    : `Core 存档里 ${inventory.length} 个请求，${unregistered.length} 个还没登记到这个 Cell`)}
              </p>
              {unregistered.length > 1 && (
                <button
                  type="button"
                  data-testid="workflow-link-all"
                  onClick={() => void registerAll()}
                  disabled={batchBusy || linkBusy}
                  className="rounded-md border border-slate-300 px-2 py-0.5 text-[11px] text-slate-700 disabled:opacity-50"
                >
                  {batchBusy ? "全部登记中…" : `全部登记（${unregistered.length}）`}
                </button>
              )}
            </div>
            {inventoryError !== null && (
              <p
                data-testid="workflow-inventory-error"
                className="mt-2 text-[11px] text-slate-500"
              >
                {inventoryError}（仍可手填 request id）
              </p>
            )}
            {unregistered.length > 0 && (
              <ul className="mt-2 space-y-1">
                {unregistered.map((request) => (
                  <li
                    key={request.requestId}
                    data-testid="workflow-inventory-row"
                    className="flex flex-wrap items-center gap-2 text-[11px]"
                  >
                    <code className="font-mono text-slate-700">{request.requestId}</code>
                    {request.status !== null && (
                      <span className="text-slate-400">{request.status}</span>
                    )}
                    {request.question !== null && (
                      <span className="text-slate-500">{request.question}</span>
                    )}
                    <button
                      type="button"
                      data-testid="workflow-inventory-link"
                      onClick={() => void register(request.requestId)}
                      disabled={linkBusy || batchBusy}
                      className="rounded border border-slate-300 px-2 py-0.5 text-slate-700 disabled:opacity-50"
                    >
                      登记
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="mb-3 flex flex-wrap items-center gap-2">
          {requestIds.length > 0 && (
            <span className="text-[11px] text-slate-400">Cell 登记的 request</span>
          )}
          {requestIds.map((id) => (
            <button
              key={id}
              type="button"
              data-testid="workflow-request"
              data-selected={id === requestId ? "true" : "false"}
              onClick={() => setRequestId(id)}
              className={`rounded border px-2 py-0.5 font-mono text-[11px] ${
                id === requestId
                  ? "border-slate-900 bg-slate-900 text-white"
                  : "border-slate-300 text-slate-700"
              }`}
            >
              {id}
            </button>
          ))}
          <label className="text-[11px] text-slate-400">
            或手填 request id
            <input
              data-testid="workflow-request-input"
              className="ml-1 w-52 rounded-md border border-slate-300 px-2 py-0.5 font-mono text-[11px]"
              value={requestId ?? ""}
              placeholder="sci-YYYYMMDD-xxxxxx"
              onChange={(event) => {
                const next = event.target.value.trim();
                setRequestId(next.length === 0 ? null : next);
              }}
            />
          </label>
          <button
            type="button"
            onClick={() => void ask()}
            disabled={busy || requestId === null}
            className="rounded-md bg-slate-900 px-3 py-1 text-[11px] font-medium text-white disabled:opacity-50"
          >
            {busy ? "读取中…" : "读取 Core now"}
          </button>
          {handTyped && (
            <button
              type="button"
              data-testid="workflow-link-request"
              onClick={() => void register(requestId ?? "")}
              disabled={linkBusy || batchBusy}
              className="rounded-md border border-slate-300 px-3 py-1 text-[11px] text-slate-700 disabled:opacity-50"
            >
              {linkBusy ? "登记中…" : "登记到该 Cell"}
            </button>
          )}
        </div>

        {handTyped && (
          <p className="mb-3 text-[11px] text-slate-400">
            这个 id 还不是该 Cell 的 request：Core 把 id 交给执行方，登记是 owner 侧的一次写操作
            （`request link`），登记后 Cell 自己就记得它。
          </p>
        )}

        {linkError !== null && (
          <p
            data-testid="workflow-link-error"
            className="mb-3 rounded-md border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800"
          >
            {linkError}
          </p>
        )}

        {nowError !== null && (
          <p className="mb-3 rounded-md border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {nowError}
          </p>
        )}

        <WorkflowPanel
          guidance={now !== null && now.ok ? now : null}
          refusal={now !== null && !now.ok ? now : null}
          gaps={gaps}
        />
      </Panel>
    </div>
  );
}

export function TraceArea({ rawProfile, transport, selection }: AreaProps): ReactElement {
  const [url, setUrl] = useState("http://127.0.0.1:8197");
  const [tokenFile, setTokenFile] = useState("");
  const [runId, setRunId] = useState("");
  const [stream, setStream] = useState<RunStreamView | null>(null);
  const [runEnd, setRunEnd] = useState<RunEndSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState<{ active: boolean; timedOut: boolean } | null>(null);

  // Local service controls. Kept in this panel because this is the only place that needs a
  // running Receptor, and filling the two inputs below is the whole point of starting one.
  const [modelForm, setModelForm] = useState({
    baseUrl: "",
    model: "",
    apiKey: "",
    protocol: "openai",
  });
  const [config, setConfig] = useState<LocalModelConfig | null>(null);
  // Kept apart from `serviceError`: a failed probe is a statement about the values in the
  // form, not about the service that is already saved and running.
  const [probe, setProbe] = useState<ModelProbeResult | null>(null);
  const [probeBusy, setProbeBusy] = useState(false);
  const [service, setService] = useState<LocalReceptorStatus | null>(null);
  const [serviceError, setServiceError] = useState<string | null>(null);
  const [serviceBusy, setServiceBusy] = useState(false);
  const [workspace, setWorkspace] = useState(selection?.root ?? "");
  // Once the operator edits the path it is theirs; until then it must follow the Cell, or the
  // service gets started against whichever workspace happened to be selected at mount time.
  const [workspaceDirty, setWorkspaceDirty] = useState(false);

  const readSeconds = useElapsed(busy);
  const probeSeconds = useElapsed(probeBusy);
  const serviceSeconds = useElapsed(serviceBusy);

  useEffect(() => {
    setWorkspace((current) => followWorkspace(workspaceDirty, selection?.root, current));
  }, [selection?.root, workspaceDirty]);

  useEffect(() => {
    if (transport !== "local") {
      return;
    }
    let cancelled = false;
    void localModelConfig()
      .then((next) => {
        if (!cancelled) {
          setConfig(next);
          // An installed route keeps the protocol it was written with; an empty form starts
          // from whatever is on disk instead of silently offering to rewrite it as `openai`.
          if (next.protocol !== undefined && next.protocol !== "") {
            setModelForm((prev) => ({ ...prev, protocol: next.protocol ?? "openai" }));
          }
        }
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setServiceError(toBridgeError(caught).message);
        }
      });
    // The shell may already own a Receptor from an earlier visit to this page. Adopt it, so a
    // running service stays visible and stoppable instead of turning into an orphan process.
    void localReceptorStatus()
      .then((status) => {
        if (cancelled || status.running !== true) {
          return;
        }
        setService(status);
        if (status.url !== undefined) setUrl(status.url);
        if (status.tokenFile !== undefined) setTokenFile(status.tokenFile);
        if (status.workspace !== undefined && status.workspace !== "") {
          // The service's workspace is a fact, not a suggestion: do not let the Cell follow
          // effect overwrite what the running process actually serves.
          setWorkspaceDirty(true);
          setWorkspace(status.workspace);
        }
      })
      .catch(() => {
        // No shell, no service: nothing to adopt.
      });
    return () => {
      cancelled = true;
    };
  }, [transport]);

  const saveModel = useCallback(async () => {
    setServiceBusy(true);
    setServiceError(null);
    try {
      setConfig(
        await saveLocalModelConfig(
          modelForm.baseUrl,
          modelForm.model,
          modelForm.apiKey,
          modelForm.protocol,
        ),
      );
      setModelForm({ baseUrl: "", model: "", apiKey: "", protocol: modelForm.protocol });
    } catch (caught) {
      setServiceError(toBridgeError(caught).message);
    } finally {
      setServiceBusy(false);
    }
  }, [modelForm]);

  const probeModel = useCallback(async () => {
    setProbeBusy(true);
    setProbe(null);
    try {
      setProbe(
        await testLocalModelConfig(
          rawProfile,
          modelForm.baseUrl,
          modelForm.model,
          modelForm.apiKey,
          modelForm.protocol,
        ),
      );
    } catch (caught) {
      // A transport-level refusal (no engine, bad profile) has no engine verdict to show, so
      // it is reported as a failed probe with the shell's own words.
      setProbe({
        ok: false,
        status: "PROBLEM",
        detail: toBridgeError(caught).message,
        elapsedMs: 0,
      });
    } finally {
      setProbeBusy(false);
    }
  }, [modelForm, rawProfile]);

  const startService = useCallback(async () => {
    setServiceBusy(true);
    setServiceError(null);
    try {
      const next = await startLocalReceptor(rawProfile, workspace.trim());
      setService(next);
      // The address and token file come from the shell, never from a guess.
      if (next.url !== undefined) {
        setUrl(next.url);
      }
      if (next.tokenFile !== undefined) {
        setTokenFile(next.tokenFile);
      }
    } catch (caught) {
      setServiceError(toBridgeError(caught).message);
    } finally {
      setServiceBusy(false);
    }
  }, [rawProfile, workspace]);

  const stopService = useCallback(async () => {
    setServiceBusy(true);
    setServiceError(null);
    try {
      setService(await stopLocalReceptor());
    } catch (caught) {
      setServiceError(toBridgeError(caught).message);
    } finally {
      setServiceBusy(false);
    }
  }, []);

  const load = useCallback(async () => {
    setBusy(true);
    setError(null);
    setLive(null);
    try {
      const view = parseRunStream(await readRunEvents(rawProfile, url, tokenFile, runId, null, 8000));
      setStream(view);
      // A stream that stopped before `run.ended` has no verdict to show — and must not inherit
      // the previous run's.
      setRunEnd(summariseRunEnd(view.frames));
    } catch (caught) {
      setError(toBridgeError(caught).message);
    } finally {
      setBusy(false);
    }
  }, [rawProfile, url, tokenFile, runId]);

  // Live push: frames are appended as they arrive, and nothing is called a success until a
  // terminal `run.ended` shows up in those very frames.
  const push = useCallback(async () => {
    setBusy(true);
    setError(null);
    setRunEnd(null);
    setLive({ active: true, timedOut: false });
    const arrived: RunFrame[] = [];
    const view = (frames: readonly RunFrame[], verdict: string): RunStreamView => ({
      frames,
      cleanEnd: false,
      lastEventId: frames[frames.length - 1]?.id ?? null,
      verdict,
      timedOut: false,
    });
    setStream(view([], "推流中：帧到即显示；未收到 run.ended 前不判成功"));
    try {
      const raw = await streamRunEvents(
        rawProfile,
        url,
        tokenFile,
        runId,
        null,
        120_000,
        (frame) => {
          arrived.push(frame);
          setStream(
            view([...arrived], "推流中：帧到即显示；未收到 run.ended 前不判成功"),
          );
          const summary = summariseRunEnd(arrived);
          if (summary !== null) {
            setRunEnd(summary);
          }
        },
        (message) => setError(message),
      );
      const end = parseRunStreamEnd(raw);
      setStream({
        frames: [...arrived],
        cleanEnd: end.cleanEnd,
        lastEventId: end.lastEventId,
        verdict: end.verdict,
        timedOut: end.timedOut,
      });
      setRunEnd(summariseRunEnd(arrived));
      setLive({ active: false, timedOut: end.timedOut });
    } catch (caught) {
      setError(toBridgeError(caught).message);
      setLive({ active: false, timedOut: false });
    } finally {
      setBusy(false);
    }
  }, [rawProfile, url, tokenFile, runId]);


  return (
    <Panel
      title={selection === null ? "执行追踪" : `执行追踪 · ${selection.name}`}
      state={stream === null ? "idle" : "ready"}
    >
      {transport === "local" && (
        <div className="mb-4 max-w-3xl space-y-3 rounded-md border border-slate-200 bg-slate-50 p-3">
          <p className="text-xs text-slate-600">
            本机科研服务：模型路由与 Receptor 都由桌面壳管。模型 key 只写进应用配置目录
            （目录 0700 / 文件 0600），不落进研究工作区。
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="bh-label">
              模型地址（https；本机或内网可用 http）
              <input
                className="mt-1 w-full bh-input"
                placeholder="https://api.example.com/v1"
                value={modelForm.baseUrl}
                onChange={(event) =>
                  setModelForm((prev) => ({ ...prev, baseUrl: event.target.value }))
                }
              />
            </label>
            <label className="bh-label">
              模型名
              <input
                className="mt-1 w-full bh-input"
                placeholder="gpt-4o-mini"
                value={modelForm.model}
                onChange={(event) =>
                  setModelForm((prev) => ({ ...prev, model: event.target.value }))
                }
              />
            </label>
            <label className="bh-label">
              API key（只写不读）
              <input
                type="password"
                className="mt-1 w-full bh-input"
                value={modelForm.apiKey}
                onChange={(event) =>
                  setModelForm((prev) => ({ ...prev, apiKey: event.target.value }))
                }
              />
            </label>
            <label className="bh-label">
              协议
              <select
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm"
                value={modelForm.protocol}
                onChange={(event) =>
                  setModelForm((prev) => ({ ...prev, protocol: event.target.value }))
                }
              >
                {(config?.protocols ?? ["openai", "openai-responses", "anthropic", "google"]).map(
                  (protocol) => (
                    <option key={protocol} value={protocol}>
                      {protocol}
                    </option>
                  ),
                )}
              </select>
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void saveModel()}
              disabled={serviceBusy}
              className="bh-btn disabled:opacity-50"
            >
              保存模型配置
            </button>
            <button
              type="button"
              onClick={() => void probeModel()}
              disabled={probeBusy}
              className="bh-btn disabled:opacity-50"
            >
              {probeBusy ? busyLabel("测试中…（真实调用一次模型）", probeSeconds) : "测试连接"}
            </button>
            {config !== null && (
              <span className="text-[11px] text-slate-500">
                {config.configured
                  ? `已配置：${config.model} @ ${config.baseUrl}${
                      config.protocol === undefined ? "" : `（${config.protocol}）`
                    }`
                  : "尚未配置模型"}{" "}
                · {config.routesFile}
              </span>
            )}
          </div>
          {probe !== null && (
            <p
              className={
                probe.ok
                  ? "text-[11px] leading-relaxed text-emerald-700"
                  : "text-[11px] leading-relaxed text-rose-700"
              }
            >
              {probe.ok ? "连接通过" : "连接失败"}（{probe.elapsedMs} ms）：{probe.detail}
              {probe.fix === undefined || probe.fix === null || probe.fix === ""
                ? ""
                : ` · 建议：${probe.fix}`}
              {probe.otherProblems !== undefined && probe.otherProblems.length > 0
                ? ` · 另有 ${probe.otherProblems.length} 项与模型无关的检查未通过`
                : ""}
            </p>
          )}
          <div className="flex flex-wrap items-end gap-3">
            <label className="min-w-64 text-xs text-slate-500">
              工作区（owner 根目录，脚本会在此建 .bioharness/）
              <input
                className="mt-1 w-full bh-input"
                placeholder="/home/user/research"
                value={workspace}
                onChange={(event) => {
                  setWorkspaceDirty(true);
                  setWorkspace(event.target.value);
                }}
              />
            </label>
            <button
              type="button"
              onClick={() => void startService()}
              disabled={serviceBusy || workspace.trim() === ""}
              className="bh-btn bh-btn--primary disabled:opacity-50"
            >
              {serviceBusy ? busyLabel("处理中…", serviceSeconds) : "启动本机 Receptor"}
            </button>
            <button
              type="button"
              onClick={() => void stopService()}
              disabled={serviceBusy || service?.running !== true}
              className="bh-btn disabled:opacity-50"
            >
              停止
            </button>
            {service?.running === true && (
              <span className="text-[11px] text-emerald-700">
                {service.url} · token 文件已填好（{service.tokenFile}）
              </span>
            )}
            {serviceError !== null && (
              <span className="text-xs text-amber-700">{serviceError}</span>
            )}
          </div>
        </div>
      )}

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
          onClick={() => void load()}
          disabled={busy}
          className="bh-btn bh-btn--primary disabled:opacity-50"
        >
          {busy ? busyLabel("读取中…", readSeconds) : "读取执行轨迹"}
        </button>
        <button
          type="button"
          onClick={() => void push()}
          disabled={busy}
          className="bh-btn disabled:opacity-50"
        >
          逐帧推流（最长 120s）
        </button>
        {error !== null && <span className="text-xs text-amber-700">{error}</span>}
      </div>

      <div className="mt-4">
        <ExecutionTracePanel
          loaded={stream !== null}
          frames={stream?.frames ?? []}
          cleanEnd={stream?.cleanEnd ?? false}
          verdict={stream?.verdict ?? "尚未读取"}
          runEnd={runEnd}
          gaps={["CLIENT_SOURCE_CLI"]}
          {...(live === null ? {} : { live })}
        />
      </div>
    </Panel>
  );
}

export function CapabilitiesArea({ rawProfile, selection }: AreaProps): ReactElement {
  const { detail, error, loading, reload } = useCellDetail(rawProfile, selection);

  if (selection === null) {
    return <NoSelection />;
  }

  return (
    <div className="space-y-4">
      <Panel
        title={`能力目录 · ${selection.name}`}
        state={detail === null ? "idle" : "ready"}
      >
        {loading && <p className="bh-label">读取 cell show…</p>}
        {error !== null && (
          <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <p>{error}</p>
            <button
              type="button"
              onClick={reload}
              className="mt-2 rounded-md border border-amber-400 px-2 py-0.5 text-[11px]"
            >
              重试
            </button>
          </div>
        )}
        {detail !== null && (
          <>
            <p className="mb-3 text-[11px] text-slate-400">
              这里只显示 Cell 声明的 `capability_refs`（状态：declared）。声明不等于已安装、
              更不等于可调用，所以不显示任何「可用」标记。
            </p>
            <CapabilityPanel
              capabilityRefs={detail.capabilityRefs}
              requestIds={detail.requestIds}
              sessionRefs={detail.sessionRefs}
            />
          </>
        )}
      </Panel>

      <Panel title="实时探活" state="pending">
        <p className="text-xs text-slate-600">
          向 Hub / Manager 探活（declared → installed → callable）要等 Track C 的 `bh-hub`
          热插拔与三层工具过滤落地后才接；在此之前不做乐观标注。
        </p>
      </Panel>
    </div>
  );
}
