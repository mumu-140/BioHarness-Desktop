import type { ReactElement } from "react";

export interface CoreReviewView {
  readonly plan: string | null;
  readonly stepsWithWork: number;
  readonly stepsReviewed: number;
  readonly stepsUnreviewed: readonly string[];
  readonly delivery: string | null;
}

export interface CoreConcernView {
  readonly about: string;
  readonly concern: string;
}

export interface CoreGuidanceView {
  readonly phase: string;
  readonly action: string;
  readonly mustNotStop: boolean;
  readonly instruction: string;
  readonly tool: string | null;
  /** Omitted by callers that predate the science layer; `null` means "Core published none". */
  readonly review?: CoreReviewView | null;
  readonly disclosure?: string | null;
  readonly concerns?: readonly CoreConcernView[];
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
          className="mb-3 rounded-lg border border-dashed border-amber-300 bg-[var(--bh-warn-soft)] px-3 py-2 text-[11px] text-amber-900"
        >
          未闭合的上游缺口：
          {gaps.map((gap) => (
            <span key={gap} className="ml-1 rounded bg-[var(--bh-surface)]/70 px-1.5 py-0.5 font-mono">
              UNAVAILABLE ({gap})
            </span>
          ))}
        </p>
      ) : null}

      {refusal !== null ? (
        <section data-testid="workflow-refusal" className="rounded-lg border border-[var(--bh-danger)] bg-[var(--bh-danger-soft)] p-3">
          <p className="text-xs font-medium text-[var(--bh-danger)]">
            Core 拒绝：<span className="font-mono">{refusal.code}</span>
          </p>
          <p className="mt-1 text-xs text-[var(--bh-danger)]">{refusal.message}</p>
          <ul className="mt-2 space-y-1 text-[11px] text-[var(--bh-danger)]">
            {refusal.problems.map((problem) => (
              <li key={`${problem.field}:${problem.problem}`}>
                <span className="font-mono">{problem.field}</span> · {problem.problem} → {problem.fix}
              </li>
            ))}
          </ul>
          <p data-testid="workflow-known-ids" className="mt-2 text-[11px] text-[var(--bh-danger)]">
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
          <p data-testid="workflow-instruction" className="mt-3 text-sm text-[var(--bh-ink)]">
            {guidance.instruction}
          </p>
          <ScienceLayer guidance={guidance} />
        </section>
      ) : null}

      {guidance === null && refusal === null ? (
        <p data-testid="workflow-idle" className="text-xs text-[var(--bh-ink-mute)]">
          还没问过 Core：选中 Cell 后读取 `bioharness-host now`。
        </p>
      ) : null}
    </div>
  );
}

/** The third layer: what the reviewer decided, exactly as Core published it. */
function ScienceLayer({ guidance }: { readonly guidance: CoreGuidanceView }): ReactElement | null {
  const review = guidance.review ?? null;
  if (review === null) {
    return null;
  }
  const disclosure = guidance.disclosure ?? null;
  const concerns = guidance.concerns ?? [];
  return (
    <section
      data-testid="workflow-review"
      className="mt-4 rounded-md border border-[var(--bh-line)] bg-[var(--bh-surface-soft)] p-3"
    >
      <p className="text-[11px] font-medium text-[var(--bh-ink-soft)]">
        第三层 · 科学评审（Core 自己的判决，不换算成技术状态）
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Chip label="计划" value={review.plan ?? "未发布"} />
        <Chip label="步骤" value={`${review.stepsReviewed}/${review.stepsWithWork} 已评审`} />
        <Chip label="交付" value={review.delivery ?? "未发布"} />
      </div>
      {review.stepsUnreviewed.length > 0 ? (
        <p data-testid="workflow-review-unreviewed" className="mt-2 text-[11px] text-amber-800">
          未评审步骤：
          <span className="font-mono">{review.stepsUnreviewed.join("、")}</span>
        </p>
      ) : null}
      {disclosure !== null ? (
        <p data-testid="workflow-disclosure" className="mt-2 text-xs text-[var(--bh-ink)]">
          {disclosure}
        </p>
      ) : null}
      {concerns.length > 0 ? (
        <div className="mt-2" data-testid="workflow-concerns">
          <p className="text-[11px] text-[var(--bh-ink-mute)]">评审提出的关注点（{concerns.length}）</p>
          <ul className="mt-1 space-y-1 text-[11px] text-[var(--bh-ink-soft)]">
            {concerns.slice(0, 3).map((concern, index) => (
              <li key={`${concern.about}-${index}`}>
                <span className="font-mono text-[var(--bh-ink-mute)]">{concern.about}</span> ·{" "}
                {firstSentence(concern.concern)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function Chip({ label, value }: { readonly label: string; readonly value: string }): ReactElement {
  return (
    <span className="rounded bg-[var(--bh-surface-tint)] px-2 py-0.5 text-[11px] text-[var(--bh-ink-soft)]">
      <span className="text-[var(--bh-ink-faint)]">{label}</span>
      <span className="ml-1 font-mono text-[var(--bh-ink)]">{value}</span>
    </span>
  );
}

/** The reviewer writes long essays; the panel shows the claim, not the whole basis. */
function firstSentence(text: string): string {
  const cut = text.search(/[。.!?]\s/);
  const head = cut > 0 ? text.slice(0, cut + 1) : text;
  return head.length > 160 ? `${head.slice(0, 157)}…` : head;
}
