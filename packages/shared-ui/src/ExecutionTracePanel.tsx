import type { ReactElement } from "react";

export interface TraceFrameView {
  readonly id: number | null;
  readonly event: string;
  readonly data: string;
}

export interface RunEndView {
  readonly reason: string;
  readonly detail: string;
  /** `null` means Core did not answer — render `UNKNOWN`, never `closed`. */
  readonly requestOpen: string | null;
}

/** State of a live push: frames arrive while the run is still open. */
export interface TraceLiveState {
  /** True while the bridge is still forwarding frames. */
  readonly active: boolean;
  /** True when the push stopped at its deadline, so the cursor is resumable. */
  readonly timedOut: boolean;
}

export interface ExecutionTracePanelProps {
  /** False until the bridge has actually been asked: nothing has been observed, so nothing is claimed. */
  readonly loaded?: boolean;
  readonly frames: readonly TraceFrameView[];
  readonly cleanEnd: boolean;
  readonly verdict: string;
  readonly runEnd: RunEndView | null;
  readonly gaps: readonly string[];
  /** Live push state; omitted for a bounded one-shot read. */
  readonly live?: TraceLiveState;
}

/**
 * Execution Trace: the frames the Receptor actually sent.
 *
 * A stream that stopped before `run.ended` is never "done" (FI-03), and a technical
 * `FINISHED` is not a scientific `DELIVERED` — `request_open: null` renders as `UNKNOWN`.
 */
export function ExecutionTracePanel({
  loaded = true,
  frames,
  cleanEnd,
  verdict,
  runEnd,
  gaps,
  live,
}: ExecutionTracePanelProps): ReactElement {
  if (!loaded) {
    return (
      <p data-testid="trace-not-loaded" className="rounded-lg border border-dashed border-[var(--bh-line)] px-4 py-2 text-[11px] text-[var(--bh-ink-faint)]">
        还没读过事件流：填好 Receptor 地址、token 文件与 run id 后再读取；读取之前不显示任何判定。
      </p>
    );
  }

  return (
    <div data-testid="trace-panel">
      {live !== undefined ? (
        <section
          data-testid="trace-live"
          data-active={live.active ? "true" : "false"}
          className="mb-3 rounded-lg border border-[var(--bh-line)] bg-[var(--bh-surface-soft)] px-4 py-2 text-xs text-[var(--bh-ink-soft)]"
        >
          {live.active
            ? "推流中：帧到即显示；收到 run.ended 之前，任何阶段都不判成功。"
            : live.timedOut
              ? "推流已到时限并停止：已到达的帧全部保留，可按 lastEventId 续传，未收到 run.ended 仍不判成功。"
              : "推流已结束：判定见下方桥接结论。"}
        </section>
      ) : null}

      {!cleanEnd ? (
        <section
          data-testid="trace-early-eof"
          data-tone="warning"
          className="mb-3 rounded-lg border border-amber-300 bg-[var(--bh-warn-soft)] px-4 py-2 text-xs text-amber-900"
        >
          事件流提前终止：没有收到 `run.ended`，本轮不得判成功（FI-03）。可按 `lastEventId` 续传。
        </section>
      ) : null}

      {runEnd !== null ? (
        <section data-testid="trace-run-end" className="mb-3 rounded-lg border border-[var(--bh-line)] bg-[var(--bh-surface-soft)] p-3">
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <Chip label="reason" value={runEnd.reason} />
            <Chip label="request_open" value={runEnd.requestOpen ?? "UNKNOWN"} />
          </div>
          <p className="mt-2 text-[11px] text-[var(--bh-ink-mute)]">
            {runEnd.requestOpen === null
              ? "Core 没有给出 request_open：显示 UNKNOWN，不推断为已关闭。"
              : "request_open 由 Core 给出，原样显示。"}
          </p>
          {runEnd.detail.trim().length > 0 ? (
            <p className="mt-1 text-xs text-[var(--bh-ink-soft)]">{runEnd.detail}</p>
          ) : null}
        </section>
      ) : null}

      <p data-testid="trace-verdict" className="mb-2 text-[11px] text-[var(--bh-ink-mute)]">
        桥接判定：{verdict} · 帧数 {frames.length}
        {gaps.length === 0
          ? ""
          : gaps.map((gap) => ` · UNAVAILABLE (${gap})`).join("")}
      </p>

      {frames.length === 0 ? (
        <p data-testid="trace-empty" className="text-xs text-[var(--bh-ink-mute)]">
          还没有读到事件帧。
        </p>
      ) : (
        <ol data-testid="trace-frames" className="space-y-1">
          {frames.map((frame, index) => (
            <li
              key={`${frame.id ?? "none"}:${frame.event}:${String(index)}`}
              data-testid="trace-frame"
              data-event={frame.event}
              className="rounded border border-[var(--bh-line-soft)] bg-[var(--bh-surface)] px-2 py-1"
            >
              <span className="font-mono text-[10px] text-[var(--bh-ink-faint)]">#{frame.id ?? "—"}</span>
              <span className="ml-2 font-mono text-[11px] text-[var(--bh-ink)]">{frame.event}</span>
              <span className="ml-2 break-all font-mono text-[10px] text-[var(--bh-ink-faint)]">
                {frame.data.length > 160 ? `${frame.data.slice(0, 160)}…` : frame.data}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Chip({ label, value }: { readonly label: string; readonly value: string }): ReactElement {
  return (
    <span className="rounded bg-[var(--bh-surface)] px-2 py-0.5 text-[var(--bh-ink-soft)]">
      <span className="text-[var(--bh-ink-faint)]">{label}</span>
      <span className="ml-1 font-mono text-[var(--bh-ink-strong)]">{value}</span>
    </span>
  );
}
