import type { ReactElement } from "react";

export interface CoreGuidanceView {
  readonly phase: string;
  readonly action: string;
  readonly mustNotStop: boolean;
  readonly instruction: string;
  readonly tool: string | null;
}

export interface CoreRefusalView {
  readonly code: string;
  readonly message: string;
  readonly problems: readonly { readonly field: string; readonly problem: string; readonly fix: string }[];
  readonly knownRequestIds: readonly string[];
}

export interface WorkflowPanelProps {
  readonly guidance: CoreGuidanceView | null;
  readonly refusal: CoreRefusalView | null;
  /** Upstream gaps this view cannot close, e.g. `G20`. */
  readonly gaps: readonly string[];
}

/**
 * Core Workflow DAG: Core's own phase / action / instruction, or Core's own refusal.
 *
 * Nothing is synthesised. When Core has not been asked yet the panel says so; when Core
 * refuses, the refusal keeps its code and the request ids Core would have accepted.
 */
export function WorkflowPanel({ guidance, refusal, gaps }: WorkflowPanelProps): ReactElement {
  return (
    <div data-testid="workflow-panel">
      {gaps.length > 0 ? (
        <p
          data-testid="workflow-gaps"
          className="mb-3 rounded-lg border border-dashed border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-900"
        >
          未闭合的上游缺口：
          {gaps.map((gap) => (
            <span key={gap} className="ml-1 rounded bg-white/70 px-1.5 py-0.5 font-mono">
              UNAVAILABLE ({gap})
            </span>
          ))}
        </p>
      ) : null}

      {refusal !== null ? (
        <section data-testid="workflow-refusal" className="rounded-lg border border-rose-200 bg-rose-50 p-3">
          <p className="text-xs font-medium text-rose-800">
            Core 拒绝：<span className="font-mono">{refusal.code}</span>
          </p>
          <p className="mt-1 text-xs text-rose-700">{refusal.message}</p>
          <ul className="mt-2 space-y-1 text-[11px] text-rose-700">
            {refusal.problems.map((problem) => (
              <li key={`${problem.field}:${problem.problem}`}>
                <span className="font-mono">{problem.field}</span> · {problem.problem} → {problem.fix}
              </li>
            ))}
          </ul>
          <p data-testid="workflow-known-ids" className="mt-2 text-[11px] text-rose-700">
            Core 已知的 request id：
            {refusal.knownRequestIds.length === 0
              ? "（空）"
              : refusal.knownRequestIds.join("、")}
          </p>
        </section>
      ) : null}

      {guidance !== null ? (
        <section data-testid="workflow-guidance">
          <div className="flex flex-wrap items-center gap-2">
            <Chip label="phase" value={guidance.phase} />
            <Chip label="action" value={guidance.action} />
            <Chip label="must_not_stop" value={guidance.mustNotStop ? "true" : "false"} />
            <Chip label="call.tool" value={guidance.tool ?? "未声明"} />
          </div>
          <p data-testid="workflow-instruction" className="mt-3 text-sm text-slate-700">
            {guidance.instruction}
          </p>
        </section>
      ) : null}

      {guidance === null && refusal === null ? (
        <p data-testid="workflow-idle" className="text-xs text-slate-500">
          还没问过 Core：选中 Cell 后读取 `bioharness-host now`。
        </p>
      ) : null}
    </div>
  );
}

function Chip({ label, value }: { readonly label: string; readonly value: string }): ReactElement {
  return (
    <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
      <span className="text-slate-400">{label}</span>
      <span className="ml-1 font-mono text-slate-700">{value}</span>
    </span>
  );
}
