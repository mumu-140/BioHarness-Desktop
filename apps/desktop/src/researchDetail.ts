//! The one research page: what the operator asked, where Core says it stands, what still
//! needs review, and which evidence the owner registered.
//!
//! Everything here is a pure reading of answers already fetched — Core's `now`, the Cell's
//! own manifest and the request record. Nothing derives a phase from chat history, and a
//! field the owner left empty keeps its「未声明」wording instead of collapsing into a blank.

import type {
  CellDetailView,
  CoreNowGuidance,
  CoreNowRefusal,
  CoreNowView,
  CoreRequestView,
  CoreReviewView,
  RecordRefView,
} from "@bioharness/owner-contracts";
import { requestStatusLabel } from "./researchStatus.js";

/** The heading of a research page: Core's own question, or an honest gap. */
export function researchTitle(request: CoreRequestView | null): string {
  const question = request?.question ?? null;
  return question === null ? "Core 未记录原问题" : question;
}

/** A status chip never invents a state: no status means「状态未记录」. */
export function statusLabel(request: CoreRequestView | null): string {
  return requestStatusLabel(request?.status ?? null);
}

/** Where the request stands, in Core's words — `null` when Core has not answered yet. */
export function phaseLabel(now: CoreNowView | null): string {
  if (now === null) {
    return "Core 状态未读取";
  }
  return now.ok ? now.phase : `Core 拒答（${now.code}）`;
}

export function actionLabel(now: CoreNowView | null): string | null {
  return now !== null && now.ok ? now.action : null;
}

/**
 * The next step as a sentence: Core's instruction verbatim, or the reason it refused.
 *
 * A refusal is a verdict about the *request*, so it keeps its code, its field problems and
 * the ids Core would have accepted — the operator has to be able to see why.
 */
export function nextStepText(now: CoreNowView | null): string {
  if (now === null) {
    return "还没有读到 Core 的下一步；这不代表可以继续，只代表这一格没读到。";
  }
  if (now.ok) {
    return now.instruction;
  }
  return now.message;
}

export function refusalOf(now: CoreNowView | null): CoreNowRefusal | null {
  return now !== null && !now.ok ? now : null;
}

export function guidanceOf(now: CoreNowView | null): CoreNowGuidance | null {
  return now !== null && now.ok ? now : null;
}

/** Review is Core's own tally: unreviewed steps are listed, never rounded down to zero. */
export function reviewLine(review: CoreReviewView | null): string {
  if (review === null) {
    return "Core 未发布评审摘要。";
  }
  const parts = [
    `${review.stepsWithWork} 个步骤有产出`,
    `${review.stepsReviewed} 个已评审`,
    review.stepsUnreviewed.length === 0
      ? "没有待评审步骤"
      : `${review.stepsUnreviewed.length} 个待评审（${review.stepsUnreviewed.join("、")}）`,
  ];
  return parts.join(" · ");
}

/** Delivery is what the Cell declared — an empty declaration reads as `未声明`. */
export function deliveryLine(cell: CellDetailView | null): string {
  if (cell === null) {
    return "还没读到分支声明。";
  }
  return cell.expectedDelivery === null ? "未声明交付物" : cell.expectedDelivery;
}

/** Evidence rows are the owner's registered digests, in the order the owner listed them. */
export function evidenceRows(cell: CellDetailView | null): readonly RecordRefView[] {
  return cell === null ? [] : cell.recordRefs;
}

/**
 * A registered digest belongs to this request only when the Cell says so.
 *
 * Cells own their `recordRefs` as a whole; attributing one to a request we cannot prove would
 * be a guess, so the page shows them as「分支证据」and says whose they are.
 */
export function evidenceScope(cell: CellDetailView | null, requestId: string): string {
  if (cell === null) {
    return "分支证据";
  }
  return cell.requestIds.includes(requestId) ? "本研究的证据（分支登记）" : "分支证据";
}

/** Which sections still have nothing behind them, so the page can say so up front. */
export function gapsOf(
  now: CoreNowView | null,
  cell: CellDetailView | null,
  request: CoreRequestView | null,
): readonly string[] {
  const gaps: string[] = [];
  if (request === null || request.question === null) {
    gaps.push("原问题");
  }
  if (now === null) {
    gaps.push("Core 阶段");
  }
  if (now !== null && now.ok && now.review === null) {
    gaps.push("评审摘要");
  }
  if (cell === null) {
    gaps.push("分支声明");
    gaps.push("证据");
    return gaps;
  }
  if (cell.expectedDelivery === null) {
    gaps.push("交付物声明");
  }
  if (cell.recordRefs.length === 0) {
    gaps.push("证据");
  }
  if (!cell.hasHandoff) {
    gaps.push("交接文档");
  }
  return gaps;
}
