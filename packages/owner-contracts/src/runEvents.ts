//! Decoded Receptor event stream, as handed over by the Rust bridge.
//!
//! The bridge already parsed the SSE framing; here we only refuse anything that does not
//! match, so the renderer never renders a half-decoded frame as if it were complete.

export interface RunFrame {
  readonly id: number | null;
  readonly event: string;
  readonly data: string;
}

export interface RunStreamView {
  readonly frames: readonly RunFrame[];
  readonly cleanEnd: boolean;
  readonly lastEventId: number | null;
  readonly verdict: string;
  readonly timedOut: boolean;
}

function asRecord(value: unknown, where: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${where} 不是对象`);
  }
  return value as Record<string, unknown>;
}

/** Parse the bridge's event-stream payload. */
export function parseRunStream(raw: string): RunStreamView {
  let body: unknown;
  try {
    body = JSON.parse(raw) as unknown;
  } catch {
    throw new Error("事件流输出不是合法 JSON");
  }
  const record = asRecord(body, "事件流输出");
  const frames = record["frames"];
  if (!Array.isArray(frames)) {
    throw new Error("事件流输出缺少 frames 数组");
  }
  const parsed = frames.map((item, index) => {
    const frame = asRecord(item, `frames[${index}]`);
    const id = frame["id"];
    const event = frame["event"];
    const data = frame["data"];
    if (typeof event !== "string" || event.length === 0) {
      throw new Error(`frames[${index}].event 缺失`);
    }
    if (typeof data !== "string") {
      throw new Error(`frames[${index}].data 缺失`);
    }
    if (id !== null && (typeof id !== "number" || !Number.isInteger(id) || id < 0)) {
      throw new Error(`frames[${index}].id 不是非负整数`);
    }
    return { id: id as number | null, event, data };
  });

  const cleanEnd = record["cleanEnd"];
  const verdict = record["verdict"];
  if (typeof cleanEnd !== "boolean" || typeof verdict !== "string") {
    throw new Error("事件流输出缺少 cleanEnd / verdict");
  }
  const cursor = record["lastEventId"];
  if (cursor !== null && (typeof cursor !== "number" || !Number.isInteger(cursor))) {
    throw new Error("lastEventId 不是整数");
  }
  return {
    frames: parsed,
    cleanEnd,
    lastEventId: cursor as number | null,
    verdict,
    timedOut: record["timedOut"] === true,
  };
}

/**
 * Parse one frame pushed over the IPC channel while the stream is still open.
 *
 * Fail-closed: a frame the bridge could not express as `{id, event, data}` is a protocol
 * error, never a frame the UI should half-render.
 */
export function parseRunFrame(raw: string): RunFrame {
  let body: unknown;
  try {
    body = JSON.parse(raw) as unknown;
  } catch {
    throw new Error("推流帧不是合法 JSON");
  }
  const frame = asRecord(body, "推流帧");
  const id = frame["id"];
  const event = frame["event"];
  const data = frame["data"];
  if (typeof event !== "string" || event.length === 0) {
    throw new Error("推流帧缺少 event");
  }
  if (typeof data !== "string") {
    throw new Error("推流帧缺少 data");
  }
  if (id !== null && (typeof id !== "number" || !Number.isInteger(id) || id < 0)) {
    throw new Error("推流帧的 id 不是非负整数");
  }
  return { id: id as number | null, event, data };
}

/** End-of-stream verdict for a live push, where the frames arrived one by one. */
export interface RunStreamEnd {
  /** How many frames the bridge forwarded before the stream closed. */
  readonly frames: number;
  readonly cleanEnd: boolean;
  readonly lastEventId: number | null;
  readonly verdict: string;
  readonly timedOut: boolean;
}

/**
 * Parse the bridge's end-of-stream payload for a live push.
 *
 * The frames are not repeated here — they were already delivered as they arrived — so a
 * payload without the verdict fields is a protocol error, never "nothing happened".
 */
export function parseRunStreamEnd(raw: string): RunStreamEnd {
  let body: unknown;
  try {
    body = JSON.parse(raw) as unknown;
  } catch {
    throw new Error("推流结束输出不是合法 JSON");
  }
  const record = asRecord(body, "推流结束输出");
  const frames = record["frames"];
  const cleanEnd = record["cleanEnd"];
  const verdict = record["verdict"];
  if (typeof frames !== "number" || !Number.isInteger(frames) || frames < 0) {
    throw new Error("推流结束输出缺少 frames 计数");
  }
  if (typeof cleanEnd !== "boolean" || typeof verdict !== "string") {
    throw new Error("推流结束输出缺少 cleanEnd / verdict");
  }
  const cursor = record["lastEventId"];
  if (cursor !== null && (typeof cursor !== "number" || !Number.isInteger(cursor))) {
    throw new Error("推流结束输出的 lastEventId 不是整数");
  }
  return {
    frames,
    cleanEnd,
    lastEventId: cursor as number | null,
    verdict,
    timedOut: record["timedOut"] === true,
  };
}

/** The scientific answer Core attached to `run.ended`, if it sent one. */
export interface RunEndSummary {
  readonly reason: string;
  readonly detail: string;
  /** `null` when Core sent `request_open: null` — the UI must render `UNKNOWN`. */
  readonly requestOpen: string | null;
}

/**
 * Read the **last** `run.ended` frame.
 *
 * Returns `null` when the stream never ended cleanly, so the caller cannot accidentally treat
 * a truncated stream (`cleanEnd === false`) as a finished run. A `run.ended` whose payload is
 * malformed is thrown on: that is contract drift, not a missing answer.
 */
export function summariseRunEnd(frames: readonly RunFrame[]): RunEndSummary | null {
  const ended = frames.filter((frame) => frame.event === "run.ended");
  const last = ended.at(-1);
  if (last === undefined) {
    return null;
  }
  let body: unknown;
  try {
    body = JSON.parse(last.data) as unknown;
  } catch {
    throw new Error("run.ended 的 data 不是合法 JSON");
  }
  const record = asRecord(body, "run.ended.data");
  const data = asRecord(record["data"] ?? {}, "run.ended.data.data");
  const reason = data["reason"];
  if (typeof reason !== "string" || reason.length === 0) {
    throw new Error("run.ended 缺少 reason");
  }
  const detail = data["detail"];
  if (detail !== undefined && typeof detail !== "string") {
    throw new Error("run.ended.detail 不是字符串");
  }
  const requestOpen = data["request_open"];
  if (requestOpen !== null && requestOpen !== undefined && typeof requestOpen !== "string") {
    throw new Error("run.ended.request_open 既不是字符串也不是 null");
  }
  return {
    reason,
    detail: typeof detail === "string" ? detail : "",
    requestOpen: typeof requestOpen === "string" ? requestOpen : null,
  };
}
