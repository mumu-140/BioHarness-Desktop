//! Science surfaces: 科学工作流 / 执行追踪 / 能力目录.
//!
//! Three rules hold across all three areas:
//! 1. Core is asked with an **explicit** `request_id` — G18 says `now` without one would pick
//!    the newest request on our behalf, so a Cell with no `request_ids` is not asked at all.
//! 2. A technical `FINISHED` never becomes a scientific `DELIVERED`; `request_open: null`
//!    renders `UNKNOWN` (FI-06).
//! 3. Anything the upstream contracts do not publish is declared `UNAVAILABLE (Gap ID)`
//!    instead of being approximated.

import { useCallback, useState, type ReactElement } from "react";

import {
  parseCoreNow,
  parseRunStream,
  parseRunStreamEnd,
  summariseRunEnd,
  type CoreNowView,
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

import { LocalTransport, NoSelection, useCellDetail, type AreaProps } from "./CellAreas.js";
import { coreNow, readRunEvents, streamRunEvents, toBridgeError } from "./ipc.js";

/** Convert Core's answer into the four-banner signals we can actually justify. */
function bannersFor(now: CoreNowView | null): AlertSignals {
  if (now === null || !now.ok) {
    return {};
  }
  // `BEGIN` is Core asking for the user's own words; anything else is not a "waiting" verdict.
  return now.action === "BEGIN" ? { waitForUser: now.instruction } : {};
}

export function WorkflowArea({ rawProfile, transport, selection }: AreaProps): ReactElement {
  const { detail, error, loading, reload } = useCellDetail(rawProfile, selection);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [now, setNow] = useState<CoreNowView | null>(null);
  const [nowError, setNowError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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

  if (transport !== "ssh") {
    return <LocalTransport />;
  }
  if (selection === null) {
    return <NoSelection />;
  }

  const requestIds = detail?.requestIds ?? [];
  const gaps: string[] = ["G20"];
  if (requestIds.length === 0) {
    gaps.unshift("G18");
  }

  return (
    <div className="space-y-4">
      <ResearchAlertBanners signals={bannersFor(now)} />
      <Panel
        title={`科学工作流 · ${selection.name}`}
        state={detail === null ? "pending" : "ready"}
      >
        {loading && <p className="text-xs text-slate-500">读取 cell show…</p>}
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

        {detail !== null && requestIds.length === 0 && (
          <p
            data-testid="workflow-no-request"
            className="rounded-md border border-dashed border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"
          >
            这个 Cell 还没有 request：按 G18，不传 `request_id` 问 `now` 会让 Core 隐式选取最新
            Request，所以这里不调用。等 Cell 有了 Core Request 之后再读。
          </p>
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
        </div>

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

  if (transport !== "ssh") {
    return <LocalTransport />;
  }

  return (
    <Panel
      title={selection === null ? "执行追踪" : `执行追踪 · ${selection.name}`}
      state={stream === null ? "pending" : "ready"}
    >
      <div className="grid max-w-3xl gap-3 sm:grid-cols-2">
        <label className="text-xs text-slate-500">
          Receptor 地址（仅 loopback）
          <input
            className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
          />
        </label>
        <label className="text-xs text-slate-500">
          token 文件绝对路径（不读取内容）
          <input
            className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
            value={tokenFile}
            onChange={(event) => setTokenFile(event.target.value)}
          />
        </label>
        <label className="text-xs text-slate-500 sm:col-span-2">
          run id
          <input
            className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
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
          className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
        >
          {busy ? "读取中…" : "读取执行轨迹"}
        </button>
        <button
          type="button"
          onClick={() => void push()}
          disabled={busy}
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 disabled:opacity-50"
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

export function CapabilitiesArea({ rawProfile, transport, selection }: AreaProps): ReactElement {
  const { detail, error, loading, reload } = useCellDetail(rawProfile, selection);

  if (transport !== "ssh") {
    return <LocalTransport />;
  }
  if (selection === null) {
    return <NoSelection />;
  }

  return (
    <div className="space-y-4">
      <Panel
        title={`能力目录 · ${selection.name}`}
        state={detail === null ? "pending" : "ready"}
      >
        {loading && <p className="text-xs text-slate-500">读取 cell show…</p>}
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
