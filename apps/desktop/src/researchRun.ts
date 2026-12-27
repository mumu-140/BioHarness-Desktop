//! Pure rules for "研究推进"（开始 / 继续研究）on the research page.
//!
//! The page itself only renders; everything here is a pure function so the honesty rules can
//! be tested without a Receptor: a turn that stopped without `run.ended` is "读到时限即停",
//! never "完成"；科学层的结论只认 owner 自己写的 `request.bound`，不拿工具日志冒充交付。

export interface RunFrameRow {
  readonly id: number | null;
  readonly event: string;
  readonly data: string;
}

/** One bounded read of a run's event stream, as the shell returns it. */
export interface RunPoll {
  readonly frames: readonly RunFrameRow[];
  readonly cleanEnd: boolean;
  readonly lastEventId: number | null;
  readonly verdict: string;
  readonly timedOut: boolean;
}

/** Where a turn stands right now; `stalled` is resumable, not a failure. */
export type RunProgress = "running" | "ended" | "stalled";

/** The three layers the workbench shows separately, as plain sentences. */
export interface RunLayers {
  readonly transport: string;
  readonly execution: string;
  readonly science: string;
}

/**
 * Validate one shell answer. A frame without an event name is a protocol break, not a blank
 * row, so it is refused instead of rendered as an empty line.
 */
export function parseRunPoll(raw: string): RunPoll {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw "事件流不是 JSON";
  }
  if (typeof parsed !== "object" || parsed === null) {
    throw "事件流格式不可识别";
  }
  const value = parsed as Record<string, unknown>;
  const rawFrames = value["frames"];
  if (!Array.isArray(rawFrames)) {
    throw "事件流缺少 frames 数组";
  }
  const frames: RunFrameRow[] = rawFrames.map((item, index) => {
    if (typeof item !== "object" || item === null) {
      throw `第 ${index + 1} 帧不是对象`;
    }
    const frame = item as Record<string, unknown>;
    const event = frame["event"];
    if (typeof event !== "string" || event === "") {
      throw `第 ${index + 1} 帧没有事件名`;
    }
    const id = frame["id"];
    return {
      id: typeof id === "number" ? id : null,
      event,
      data: typeof frame["data"] === "string" ? frame["data"] : "",
    };
  });
  const lastEventId = value["lastEventId"];
  return {
    frames,
    cleanEnd: value["cleanEnd"] === true,
    lastEventId: typeof lastEventId === "number" ? lastEventId : null,
    verdict: typeof value["verdict"] === "string" ? value["verdict"] : "",
    timedOut: value["timedOut"] === true,
  };
}

/** What the composer offers when the user starts a new turn for this研究. */
export function draftStartPrompt(question: string): string {
  const trimmed = question.trim();
  return trimmed === "" ? "" : trimmed;
}

/** What the composer offers when the user keeps an existing conversation going. */
export function draftContinuePrompt(action: string | null): string {
  return action === null
    ? "继续推进这个研究。"
    : `继续推进这个研究，按 Core 的下一步（${action}）往下走。`;
}

/**
 * Derive the three layers from the frames alone.
 *
 * - 传输层：只认 `run.started`；没有就写"未收到受理回执"。
 * - 执行层：`run.ended` 才是结束；工具报错单独说，不混进科学结论。
 * - 科学层：只认 owner 写的 `request.bound`；没有就明说"未见科学回执"。
 */
export function layersOf(poll: RunPoll): RunLayers {
  const sawStart = poll.frames.some((frame) => frame.event === "run.started");
  const sawEnd = poll.frames.some((frame) => frame.event === "run.ended");
  const failedTool = poll.frames.find(
    (frame) => frame.event === "tool.result" && frame.data.includes('"is_error":true'),
  );
  const bound = poll.frames.find((frame) => frame.event === "request.bound");
  const requestId = bound === undefined ? null : requestIdOf(bound.data);
  return {
    transport: sawStart ? "已受理（run.started）" : "未收到受理回执",
    execution: sawEnd
      ? "执行完成（run.ended）"
      : failedTool !== undefined
        ? "工具失败（这一轮没有走完）"
        : poll.timedOut
          ? "读到时限即停（可续读，未结束）"
          : "执行中",
    science:
      requestId !== null
        ? `已登记科学请求 ${requestId}`
        : "未见科学回执：这一页不拿执行日志冒充交付",
  };
}

function requestIdOf(data: string): string | null {
  try {
    const parsed = JSON.parse(data) as { data?: { request_id?: unknown } };
    const id = parsed.data?.request_id;
    return typeof id === "string" && id !== "" ? id : null;
  } catch {
    return null;
  }
}

/** A turn is only `ended` when the owner said so; a timed-out read is `stalled`. */
export function progressOf(poll: RunPoll): RunProgress {
  if (poll.cleanEnd) {
    return "ended";
  }
  return poll.timedOut ? "stalled" : "running";
}

/** The rows worth showing, newest last, capped so a long turn stays readable. */
export function transcriptRows(poll: RunPoll, limit = 60): readonly RunFrameRow[] {
  const rows = poll.frames.filter((frame) => frame.event !== "model.delta");
  return rows.slice(-limit);
}

/** Ledger states that already mean "this turn is over"; everything else is the live turn. */
const RUN_ENDED_STATES: readonly string[] = ["FINISHED", "FAILED", "INTERRUPTED", "CANCELLED"];

/**
 * Whether a listed run is still the live turn of its conversation.
 *
 * The owner allows one active turn per conversation: `continue` while a turn is running comes
 * back as a refusal, not as a second turn. A state the ledger did not mark as ended is therefore
 * treated as still live — firing a second turn into a busy conversation is the failure this
 * check exists to prevent.
 */
export function isRunActive(state: string | null | undefined): boolean {
  const normalised = (state ?? "").trim().toUpperCase();
  return normalised !== "" && !RUN_ENDED_STATES.includes(normalised);
}

/** The sentence shown instead of firing a second turn into a conversation that is still busy. */
export function busyConversationMessage(runId: string, state: string): string {
  const label = runId.trim() === "" ? "这一支的上一轮" : `这一支的上一轮（${runId}）`;
  return `${label}还在执行（${state.trim() === "" ? "未收尾" : state.trim()}）：先等它收尾，或在「执行追踪」里中断，再继续。`;
}
