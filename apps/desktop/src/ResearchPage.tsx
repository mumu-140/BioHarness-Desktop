//! One research page, rendered from answers alone.
//!
//! The page reads Core's `now`, the branch's manifest and — on demand — one registered T3, and
//! shows each in the section it belongs to: 原问题 / 阶段与下一步 / 计划与评审 / 证据与交付.
//! When an answer is missing the section says so; nothing is back-filled from chat history.

import { useEffect, useState, type ReactElement } from "react";
import {
  parseCellDetail,
  parseCoreNow,
  parseRecordDocument,
  shortDigest,
  type CellDetailView,
  type CoreNowView,
  type CoreRequestView,
  type RecordDocumentView,
} from "@bioharness/owner-contracts";
import { cellDetail, coreNow, readRecord, toBridgeError } from "./ipc.js";
import { ResearchRunPanel } from "./ResearchRunPanel.js";
import {
  actionLabel,
  deliveryLine,
  evidenceRows,
  evidenceScope,
  gapsOf,
  guidanceOf,
  nextStepText,
  phaseLabel,
  refusalOf,
  researchTitle,
  reviewLine,
  statusLabel,
} from "./researchDetail.js";

export interface ResearchDetailProps {
  readonly rawProfile: string;
  readonly root: string;
  readonly request: CoreRequestView;
  /** The branch the request is registered into; `null` when the read did not attribute it. */
  readonly cellId: string | null;
  readonly cellName: string | null;
  readonly onBack: () => void;
  readonly onOpenWorkflow: () => void;
}

/** Where the page's own reads stand, so a refusal never looks like a blank. */
interface Reads {
  readonly now: CoreNowView | null;
  readonly nowError: string | null;
  readonly cell: CellDetailView | null;
  readonly cellError: string | null;
}

function Section({
  title,
  hint,
  children,
}: {
  readonly title: string;
  readonly hint?: string;
  readonly children: ReactElement | ReactElement[] | string;
}): ReactElement {
  return (
    <section className="rounded-xl border border-[var(--bh-line)] bg-[var(--bh-surface)] px-3.5 py-3">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-[11px] font-semibold text-[var(--bh-ink-mute)]">{title}</p>
        {hint !== undefined && <p className="text-[10px] text-[var(--bh-ink-faint)]">{hint}</p>}
      </div>
      <div className="mt-1.5 space-y-1.5 text-[12px] leading-6 text-[var(--bh-ink)]">{children}</div>
    </section>
  );
}

/**
 * The research page.
 *
 * Both reads are keyed to the request id and the branch the caller handed in, and a late
 * answer for a previous request is dropped — the page never mixes two studies.
 */
export function ResearchPage({
  rawProfile,
  root,
  request,
  cellId,
  cellName,
  onBack,
  onOpenWorkflow,
}: ResearchDetailProps): ReactElement {
  const [reads, setReads] = useState<Reads>({
    now: null,
    nowError: null,
    cell: null,
    cellError: null,
  });
  const [loading, setLoading] = useState(false);
  const [documents, setDocuments] = useState<
    readonly (readonly [string, RecordDocumentView | null, string | null])[]
  >([]);
  const [documentBusy, setDocumentBusy] = useState<string | null>(null);
  // Bumped when a turn reaches run.ended so the two reads below re-ask the owner instead of
  // showing the state the page happened to load with.
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setReads({ now: null, nowError: null, cell: null, cellError: null });
    setDocuments([]);
    setLoading(true);
    const nowRead = coreNow(rawProfile, root, request.requestId)
      .then((raw) => ({ ok: true as const, value: parseCoreNow(raw) }))
      .catch((caught: unknown) => ({ ok: false as const, error: toBridgeError(caught).message }));
    const cellRead =
      cellId === null
        ? Promise.resolve({ ok: false as const, error: "这条研究没有登记到分支，读不到分支声明" })
        : cellDetail(rawProfile, root, cellId)
            .then((raw) => ({ ok: true as const, value: parseCellDetail(raw) }))
            .catch((caught: unknown) => ({
              ok: false as const,
              error: toBridgeError(caught).message,
            }));
    void Promise.all([nowRead, cellRead]).then(([now, cell]) => {
      if (cancelled) {
        return;
      }
      setReads({
        now: now.ok ? now.value : null,
        nowError: now.ok ? null : now.error,
        cell: cell.ok ? cell.value : null,
        cellError: cell.ok ? null : cell.error,
      });
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [rawProfile, root, request.requestId, cellId, reloadNonce]);

  const openDocument = (recordId: string, sha256: string): void => {
    if (cellId === null) {
      return;
    }
    setDocumentBusy(recordId);
    void readRecord(rawProfile, root, cellId, recordId, sha256)
      .then((raw) => {
        const document = parseRecordDocument(raw);
        setDocuments((previous) => [...previous, [recordId, document, null]]);
      })
      .catch((caught: unknown) => {
        const message = toBridgeError(caught).message;
        setDocuments((previous) => [...previous, [recordId, null, message]]);
      })
      .finally(() => setDocumentBusy(null));
  };

  const guidance = guidanceOf(reads.now);
  const refusal = refusalOf(reads.now);
  const gaps = gapsOf(reads.now, reads.cell, request);

  return (
    <div className="space-y-3" data-testid="research-detail">
      <header className="rounded-xl border border-[var(--bh-line)] bg-[var(--bh-surface)] px-3.5 py-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[15px] font-semibold leading-6 text-[var(--bh-ink-strong)]">
              {researchTitle(request)}
            </p>
            <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-[var(--bh-ink-mute)]">
              <code className="font-mono">{request.requestId}</code>
              <span className="rounded-full bg-[var(--bh-surface-tint)] px-1.5 py-0.5">
                {statusLabel(request)}
              </span>
              <span className={cellId === null ? "text-[var(--bh-warn)]" : "text-[var(--bh-brand-ink)]"}>
                {cellId === null
                  ? "未登记到分支"
                  : `分支：${cellName ?? cellId}`}
              </span>
              {request.updatedAt !== null && (
                <span className="text-[var(--bh-ink-faint)]">更新于 {request.updatedAt}</span>
              )}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={onBack}
              className="rounded-lg border border-[var(--bh-line)] px-2.5 py-1 text-[11px] text-[var(--bh-ink-soft)] transition hover:border-[var(--bh-line-strong)]"
            >
              返回研究列表
            </button>
            <button
              type="button"
              disabled={cellId === null}
              onClick={onOpenWorkflow}
              className="rounded-lg bg-[var(--bh-brand)] px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-[var(--bh-brand-bright)] disabled:cursor-not-allowed disabled:bg-[var(--bh-surface-tint)]"
            >
              进入科学工作流
            </button>
          </div>
        </div>
        {gaps.length > 0 && (
          <p className="mt-2 text-[10px] leading-5 text-[var(--bh-ink-faint)]">
            这一页还没读到：{gaps.join("、")}。空着就是没读到，不代表没有。
          </p>
        )}
      </header>

      {loading && <p className="text-xs text-[var(--bh-ink-mute)]">读取 Core 与分支声明…</p>}

      {refusal !== null && (
        <section className="rounded-xl border border-amber-200 bg-[var(--bh-warn-soft)] px-3.5 py-3">
          <p className="text-[11px] font-semibold text-amber-900">
            Core 拒答：{refusal.code}
          </p>
          <p className="mt-1 text-[12px] leading-6 text-amber-900">{refusal.message}</p>
          {refusal.problems.length > 0 && (
            <ul className="mt-1.5 space-y-1 text-[11px] leading-5 text-amber-900">
              {refusal.problems.map((problem) => (
                <li key={`${problem.field}-${problem.problem}`}>
                  <code className="font-mono">{problem.field}</code>：{problem.problem} ——{" "}
                  {problem.fix}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-1.5 text-[10px] leading-5 text-amber-800">
            Core 认可的请求：
            {refusal.knownRequestIds.length === 0
              ? "一个都没有"
              : refusal.knownRequestIds.join("、")}
          </p>
        </section>
      )}

      <ResearchRunPanel
        rawProfile={rawProfile}
        root={root}
        cellId={cellId}
        question={request.question ?? ""}
        action={actionLabel(reads.now)}
        onTurnEnd={() => setReloadNonce((current) => current + 1)}
      />

      <Section
        title="阶段与下一步"
        hint={reads.nowError === null ? "Core 的原话" : "读取失败"}
      >
        {reads.nowError !== null ? (
          <p className="text-[11px] leading-5 text-[var(--bh-warn)]">
            读不到 Core 状态：{reads.nowError}
          </p>
        ) : (
          <>
            <p className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="rounded-full bg-[var(--bh-surface-tint)] px-2 py-0.5 text-[var(--bh-ink-soft)]">
                阶段 {phaseLabel(reads.now)}
              </span>
              {actionLabel(reads.now) !== null && (
                <span className="rounded-full bg-[var(--bh-brand-soft)] px-2 py-0.5 text-[var(--bh-brand-ink)]">
                  下一步 {actionLabel(reads.now)}
                </span>
              )}
              {guidance !== null && guidance.mustNotStop && (
                <span className="rounded-full bg-[var(--bh-warn-soft)] px-2 py-0.5 text-amber-800">
                  不许停：还要继续推进
                </span>
              )}
            </p>
            <p className="whitespace-pre-wrap text-[12px] leading-6 text-[var(--bh-ink)]">
              {nextStepText(reads.now)}
            </p>
            {guidance !== null && guidance.concerns.length > 0 && (
              <ul className="space-y-1 text-[11px] leading-5 text-amber-800">
                {guidance.concerns.map((concern) => (
                  <li key={`${concern.about}-${concern.concern}`}>
                    {concern.about}：{concern.concern}
                  </li>
                ))}
              </ul>
            )}
            {guidance !== null && guidance.disclosure !== null && (
              <p className="text-[10px] leading-5 text-[var(--bh-ink-faint)]">{guidance.disclosure}</p>
            )}
          </>
        )}
      </Section>

      <Section title="计划与评审" hint="Core 自己的统计">
        {reads.nowError !== null ? (
          <p className="text-[11px] text-[var(--bh-ink-faint)]">Core 没读到，评审摘要也就无从显示。</p>
        ) : (
          <>
            <p className="text-[12px] text-[var(--bh-ink)]">{reviewLine(guidance?.review ?? null)}</p>
            {guidance !== null && guidance.review !== null && (
              <p className="break-all text-[10px] leading-5 text-[var(--bh-ink-faint)]">
                计划 {guidance.review.plan ?? "未记录计划名"} · 交付物{" "}
                {guidance.review.delivery ?? "未声明"}
              </p>
            )}
          </>
        )}
      </Section>

      <Section
        title="证据与交付"
        hint={evidenceScope(reads.cell, request.requestId)}
      >
        {reads.cellError !== null ? (
          <p className="text-[11px] leading-5 text-[var(--bh-warn)]">{reads.cellError}</p>
        ) : (
          <>
            <p className="text-[12px] text-[var(--bh-ink)]">
              交付物：{deliveryLine(reads.cell)}
            </p>
            <p className="text-[11px] text-[var(--bh-ink-mute)]">
              交接文档：{reads.cell !== null && reads.cell.hasHandoff ? "已有" : "还没有写"}
            </p>
            {evidenceRows(reads.cell).length === 0 ? (
              <p className="rounded-lg border border-dashed border-[var(--bh-line-strong)] px-3 py-2 text-[11px] leading-5 text-[var(--bh-ink-mute)]">
                分支没有登记任何 T3 证据。空就是空 —— 这里不会拿执行日志冒充交付。
              </p>
            ) : (
              <ul className="space-y-1">
                {evidenceRows(reads.cell).map((record) => {
                  const opened = documents.find(([recordId]) => recordId === record.recordId);
                  return (
                    <li key={record.recordId} className="rounded-lg border border-[var(--bh-line)] px-2.5 py-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="flex items-center gap-1.5 text-[11px] text-[var(--bh-ink)]">
                          <code className="font-mono">{record.recordId}</code>
                          <span className="text-[var(--bh-ink-faint)]">sha256 {shortDigest(record.sha256)}</span>
                        </span>
                        <button
                          type="button"
                          disabled={cellId === null || documentBusy === record.recordId}
                          onClick={() => openDocument(record.recordId, record.sha256)}
                          className="rounded-lg border border-[var(--bh-line)] px-2 py-0.5 text-[10px] text-[var(--bh-ink-soft)] transition hover:border-[var(--bh-brand-ring)] disabled:cursor-not-allowed disabled:text-[var(--bh-ink-hint)]"
                        >
                          {documentBusy === record.recordId ? "校验中…" : "读取并校验"}
                        </button>
                      </div>
                      {opened !== undefined && (
                        <div className="mt-1">
                          {opened[1] !== null ? (
                            <>
                              <p className="text-[10px] text-[var(--bh-ok-ink)]">
                                摘要一致（owner 已按登记值重算）
                              </p>
                              <pre className="mt-1 max-h-56 overflow-auto whitespace-pre-wrap rounded-lg bg-[var(--bh-surface-soft)] p-2 text-[10px] leading-5 text-[var(--bh-ink)]">
                                {opened[1].text}
                              </pre>
                            </>
                          ) : (
                            <p className="text-[10px] leading-5 text-[var(--bh-warn)]">
                              校验没通过：{opened[2]}
                            </p>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </Section>

      <Section title="分支上下文" hint="Cell 只是这个项目里的小单元">
        {reads.cell === null ? (
          <p className="text-[11px] leading-5 text-[var(--bh-ink-mute)]">
            {reads.cellError ?? "还没读到分支声明。"}
          </p>
        ) : (
          <>
            <p className="text-[12px] text-[var(--bh-ink)]">{reads.cell.name}</p>
            {[
              ["研究问题", reads.cell.question],
              ["目的", reads.cell.purpose],
              ["范围", reads.cell.scope],
            ].map(([label, value]) => (
              <p key={label} className="text-[11px] leading-5 text-[var(--bh-ink-mute)]">
                {label}：{value === null ? "未声明" : value}
              </p>
            ))}
            <p className="text-[10px] leading-5 text-[var(--bh-ink-faint)]">
              分支名下 {reads.cell.requestIds.length} 个请求 · 能力引用{" "}
              {reads.cell.capabilityRefs.length} 项
            </p>
          </>
        )}
      </Section>
    </div>
  );
}
