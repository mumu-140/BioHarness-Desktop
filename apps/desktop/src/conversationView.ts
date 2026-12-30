//! 对话工作台的事件投影：把 Receptor 的 SSE 帧折成一屏可读的对话。
//!
//! 这一层是纯函数，不碰 IPC、也不碰 React，好让「哪一帧算什么」这条规则能单独测：
//! - 去重只认 `seq` 与 `run_id`（信封契约），乱序、重放的帧一律丢掉，不重复出字；
//! - `assistant.message` 是权威终态，覆盖同一条流式气泡，防止模型文本被渲染两遍；
//! - 回合脚标只照抄 owner 的 `reason`，`FINISHED` 绝不翻译成「科研已完成」；
//! - `request_open: null` 渲染成 `UNKNOWN`，不替 Core 猜一个结论。

export type ToolServer = "core" | "hub" | "direct" | string;

/** One bubble in the transcript. Streaming text is replaced by the authoritative message. */
export interface ChatMessage {
  readonly id: string;
  readonly role: "user" | "assistant";
  readonly text: string;
  /** true while `model.delta` is still appending into this bubble. */
  readonly streaming: boolean;
}

/** One tool call, rendered as a collapsed card; errors open by default. */
export interface ToolCard {
  readonly callId: string;
  readonly tool: string;
  readonly server: ToolServer;
  /** `null` until the owner reports the result. */
  readonly ok: boolean | null;
  readonly state: string | null;
  readonly resultRef: string | null;
  readonly error: boolean;
}

/** The owner's own end-of-turn verdict, kept verbatim. */
export interface Ending {
  readonly reason: string;
  /** `null` means Core said nothing: rendered as `UNKNOWN`, never as "closed". */
  readonly requestOpen: string | null;
}

/** The four high-priority banners, sourced only from the frames that carry them. */
export interface ConversationAlerts {
  readonly linkPending: string | null;
  readonly noProgress: string | null;
  readonly hookFailed: string | null;
  readonly waitForUser: string | null;
}

export interface ConversationState {
  readonly runId: string | null;
  readonly conversationId: string | null;
  /** Highest `seq` consumed; the SSE cursor and the de-dup guard are the same number. */
  readonly lastSeq: number;
  readonly messages: readonly ChatMessage[];
  readonly tools: readonly ToolCard[];
  readonly modelPending: boolean;
  readonly route: string | null;
  readonly requestId: string | null;
  readonly ending: Ending | null;
  readonly error: string | null;
  readonly alerts: ConversationAlerts;
  /** Frames the projection refused (bad JSON, no `seq`, foreign `run_id`); shown, not hidden. */
  readonly refusedFrames: number;
}

export const EMPTY_CONVERSATION: ConversationState = {
  runId: null,
  conversationId: null,
  lastSeq: 0,
  messages: [],
  tools: [],
  modelPending: false,
  route: null,
  requestId: null,
  ending: null,
  error: null,
  alerts: { linkPending: null, noProgress: null, hookFailed: null, waitForUser: null },
  refusedFrames: 0,
};

interface Envelope {
  readonly seq: number;
  readonly runId: string | null;
  readonly conversationId: string | null;
  readonly type: string;
  readonly data: Record<string, unknown>;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asText(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function asId(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

/**
 * Read one frame's envelope, or `null` when the frame must not be projected.
 *
 * `null` covers three different reasons on purpose — a malformed frame, an already-consumed
 * `seq`, and a frame belonging to another run — because the caller's only correct reaction is
 * the same for all three: do not render it.
 */
function readEnvelope(frame: { readonly event: string; readonly data: string }, state: ConversationState): Envelope | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(frame.data);
  } catch {
    return null;
  }
  const body = asRecord(parsed);
  if (body === null) {
    return null;
  }
  const seq = body["seq"];
  if (typeof seq !== "number" || !Number.isInteger(seq) || seq < 0) {
    return null;
  }
  if (seq <= state.lastSeq) {
    return null;
  }
  const runId = asId(body["run_id"]);
  if (state.runId !== null && runId !== null && runId !== state.runId) {
    // A late frame from the previous turn must not land in this turn's transcript.
    return null;
  }
  const type = asText(body["type"]) ?? frame.event;
  if (type === "") {
    return null;
  }
  return {
    seq,
    runId,
    conversationId: asId(body["conversation_id"]),
    type,
    data: asRecord(body["data"]) ?? {},
  };
}

function lastAssistant(messages: readonly ChatMessage[]): ChatMessage | null {
  const last = messages.at(-1);
  return last !== undefined && last.role === "assistant" ? last : null;
}

function withMessage(
  messages: readonly ChatMessage[],
  next: ChatMessage,
): readonly ChatMessage[] {
  return [...messages, next];
}

function replaceLast(
  messages: readonly ChatMessage[],
  next: ChatMessage,
): readonly ChatMessage[] {
  return [...messages.slice(0, -1), next];
}

function upsertTool(tools: readonly ToolCard[], next: ToolCard): readonly ToolCard[] {
  const index = tools.findIndex((card) => card.callId === next.callId);
  if (index < 0) {
    return [...tools, next];
  }
  return tools.map((card, at) => (at === index ? { ...card, ...next } : card));
}

/** One human-readable line for a tool result, built only from what the owner sent. */
function describeResultRef(ref: unknown): string | null {
  const record = asRecord(ref);
  if (record === null) {
    return null;
  }
  const parts = [asText(record["operation_id"]), asText(record["media_type"]), asText(record["capture"])]
    .filter((part): part is string => part !== null && part !== "");
  const sha = asText(record["sha256"]);
  const bytes = record["bytes"];
  if (typeof bytes === "number" && Number.isFinite(bytes)) {
    parts.push(`${bytes} B`);
  }
  if (sha !== null && sha !== "") {
    parts.push(`sha256 ${sha.slice(0, 12)}…`);
  }
  return parts.length === 0 ? null : parts.join(" · ");
}

/**
 * Project one frame onto the conversation.
 *
 * Every branch returns a new state; nothing here mutates, so React can compare by identity and
 * a replay of the same frames yields the same screen.
 */
export function applyFrame(
  state: ConversationState,
  frame: { readonly event: string; readonly data: string },
): ConversationState {
  const envelope = readEnvelope(frame, state);
  if (envelope === null) {
    return { ...state, refusedFrames: state.refusedFrames + 1 };
  }
  const base: ConversationState = {
    ...state,
    lastSeq: envelope.seq,
    runId: envelope.runId ?? state.runId,
    conversationId: envelope.conversationId ?? state.conversationId,
  };

  switch (envelope.type) {
    case "run.started": {
      return { ...base, ending: null, error: null, modelPending: false };
    }
    case "request.bound": {
      const requestId = asId(envelope.data["request_id"]);
      return requestId === null ? base : { ...base, requestId };
    }
    case "user.message": {
      const text = asText(envelope.data["text"]);
      if (text === null) {
        return base;
      }
      // The echo the composer drew locally is replaced by the owner's own copy, so the same
      // sentence is never shown twice.
      const local = base.messages.at(-1);
      if (local !== undefined && local.role === "user" && local.id.startsWith("local-") && local.text === text) {
        return {
          ...base,
          messages: replaceLast(base.messages, { ...local, id: `u-${envelope.seq}` }),
        };
      }
      return {
        ...base,
        messages: withMessage(base.messages, {
          id: `u-${envelope.seq}`,
          role: "user",
          text,
          streaming: false,
        }),
      };
    }
    case "model.request": {
      return {
        ...base,
        modelPending: true,
        route: asText(envelope.data["route"]) ?? base.route,
      };
    }
    case "model.delta": {
      const text = asText(envelope.data["text"]) ?? "";
      const current = lastAssistant(base.messages);
      if (current === null) {
        return {
          ...base,
          modelPending: false,
          messages: withMessage(base.messages, {
            id: `a-${envelope.seq}`,
            role: "assistant",
            text,
            streaming: true,
          }),
        };
      }
      return {
        ...base,
        modelPending: false,
        messages: replaceLast(base.messages, { ...current, text: current.text + text, streaming: true }),
      };
    }
    case "model.response": {
      return { ...base, modelPending: false };
    }
    case "assistant.message": {
      const text = asText(envelope.data["text"]);
      if (text === null) {
        return { ...base, modelPending: false };
      }
      const current = lastAssistant(base.messages);
      if (current === null) {
        return {
          ...base,
          modelPending: false,
          messages: withMessage(base.messages, {
            id: `a-${envelope.seq}`,
            role: "assistant",
            text,
            streaming: false,
          }),
        };
      }
      // Authoritative text overwrites the streamed guess: never both, never duplicated.
      return {
        ...base,
        modelPending: false,
        messages: replaceLast(base.messages, { ...current, text, streaming: false }),
      };
    }
    case "tool.call": {
      const callId = asId(envelope.data["call_id"]);
      if (callId === null) {
        return base;
      }
      return {
        ...base,
        tools: upsertTool(base.tools, {
          callId,
          tool: asText(envelope.data["tool"]) ?? "tool",
          server: asText(envelope.data["server"]) ?? "core",
          ok: null,
          state: null,
          resultRef: null,
          error: false,
        }),
      };
    }
    case "tool.result": {
      const callId = asId(envelope.data["call_id"]);
      if (callId === null) {
        return base;
      }
      const isError = envelope.data["is_error"] === true;
      return {
        ...base,
        tools: upsertTool(base.tools, {
          callId,
          tool: asText(envelope.data["tool"]) ?? "tool",
          server: asText(envelope.data["server"]) ?? "core",
          ok: !isError,
          state: asText(envelope.data["state"]),
          resultRef: describeResultRef(envelope.data["result_ref"]),
          error: isError,
        }),
      };
    }
    case "link.pending": {
      const requestId = asId(envelope.data["request_id"]) ?? "（未给出 request_id）";
      const opId = asId(envelope.data["link_op_id"]);
      return {
        ...base,
        alerts: {
          ...base.alerts,
          linkPending: opId === null ? requestId : `${requestId}（link_op_id ${opId}）`,
        },
      };
    }
    case "stop.no_progress": {
      return {
        ...base,
        modelPending: false,
        alerts: {
          ...base.alerts,
          noProgress: asText(envelope.data["detail"]) ?? "Core 判定本轮没有科学进展，Request 仍为 OPEN。",
        },
      };
    }
    case "hook.result": {
      if (envelope.data["outcome"] !== "HOOK_FAILED") {
        return base;
      }
      return {
        ...base,
        alerts: {
          ...base.alerts,
          hookFailed: asText(envelope.data["detail"]) ?? asText(envelope.data["message"]) ?? "Core 生命周期钩子失败，已 fail-closed。",
        },
      };
    }
    case "run.ended": {
      const reason = asText(envelope.data["reason"]) ?? "UNKNOWN";
      const rawOpen = envelope.data["request_open"];
      const requestOpen = asText(rawOpen);
      return {
        ...base,
        modelPending: false,
        ending: {
          reason,
          requestOpen: requestOpen === null || requestOpen === "" ? null : requestOpen,
        },
      };
    }
    case "error": {
      return {
        ...base,
        modelPending: false,
        error: asText(envelope.data["message"]) ?? asText(envelope.data["detail"]) ?? "运行报错（owner 未给出原因）",
      };
    }
    default: {
      return base;
    }
  }
}

/** The three layers, as plain sentences: transport, execution, science. */
export interface ConversationLayers {
  readonly transport: string;
  readonly execution: string;
  readonly science: string;
}

/** The client's read lifecycle, independent of the authoritative owner's run state. */
export type ConversationPhase = "idle" | "starting" | "following" | "ended" | "stalled";

export function layersOfConversation(state: ConversationState, phase: ConversationPhase): ConversationLayers {
  // Only layer a conversation with no admission receipt; the existing admitted-run
  // lifecycle belongs to the turn/receipt projection. A submitted but unconfirmed
  // message is UNKNOWN, not proof that the owner never executed it.
  const untouched = state.runId === null && state.messages.length === 0 && phase === "idle";
  const transport =
    state.runId !== null
      ? "已受理（run.started）"
      : phase === "starting"
        ? "等待受理"
        : untouched
          ? "待发起"
          : "受理状态 UNKNOWN";

  return {
    transport,
    execution:
      state.ending !== null
        ? `技术结束：${state.ending.reason}`
        : state.error !== null
          ? "失败（见上方原文）"
          : state.runId === null
            ? (untouched ? "尚未开始" : "尚无执行回执")
            : state.modelPending
              ? "模型输出中"
              : "执行中",
    science:
      state.requestId !== null
        ? `已绑定科学请求 ${state.requestId}`
        : "未见科学回执：不拿执行日志冒充交付",
  };
}

/**
 * The end-of-turn footer, in the owner's own words.
 *
 * `FINISHED` is a technical stop, not a scientific result; `request_open: null` is `UNKNOWN`,
 * not "closed". Both sentences are fixed here so no caller can soften them.
 */
export function endingLine(ending: Ending): string {
  const open =
    ending.requestOpen === null
      ? "Core 状态 UNKNOWN，请以 Core 面板为准"
      : ending.requestOpen === "true"
        ? "科学请求仍开放"
        : "科学请求已关闭";
  const reason =
    ending.reason === "FINISHED"
      ? "技术结束 FINISHED：这不等于科研已完成"
      : ending.reason === "DELIVERED"
        ? "技术结束 DELIVERED：交付内容仍以 Core 评审为准"
        : `技术结束 ${ending.reason}`;
  return `${reason} · ${open}`;
}

/** Whether the turn never received its `run.ended` (resumable, never a success). */
export function stalledReason(
  state: ConversationState,
  phase: ConversationPhase,
  timedOut: boolean,
): string | null {
  // No run or still receiving the stream: lack of an end frame is expected, not a disconnect.
  if (phase !== "stalled" || state.runId === null || state.ending !== null) {
    return null;
  }
  return timedOut
    ? "读到时限即停：宿主上的运行不受影响，点「接着读这一轮」可以接着看"
    : "事件流未收尾（可续传）：没有收到 run.ended，就不会当作成功";
}

/** What a replayed Ledger says about the conversation itself (not about the science). */
export interface LedgerSummary {
  readonly conversationId: string;
  readonly mode: string | null;
  readonly projectRoot: string | null;
  readonly cellId: string | null;
  /** Last run's own state, verbatim (`FINISHED` / `INTERRUPTED` / …). */
  readonly lastRunState: string | null;
  readonly runCount: number;
  readonly eventCount: number;
}

/** One replayed conversation: the transcript plus the Ledger's own facts. */
export interface LedgerReplay {
  readonly state: ConversationState;
  readonly summary: LedgerSummary;
}

/**
 * Rebuild a conversation from the owner's Ledger (`bh-receptor client … ledger`).
 *
 * A conversation holds several runs, and `seq` restarts per run, so the replay resets the
 * per-run cursor whenever `run_id` changes while keeping the accumulated transcript. That is
 * the same rule the live stream uses, only with the Ledger's ordering instead of arrival.
 *
 * Returns `null` when the document is not a Ledger at all: an unreadable history is an error
 * the caller must show, never an empty transcript pretending the session was new.
 */
export function replayLedger(raw: unknown): LedgerReplay | null {
  let body = raw;
  if (typeof raw === "string") {
    try {
      body = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  const document = asRecord(body);
  if (document === null) {
    return null;
  }
  const conversation = asRecord(document["conversation"]);
  const conversationId = conversation === null ? null : asId(conversation["id"]);
  if (conversation === null || conversationId === null) {
    return null;
  }
  const events = Array.isArray(document["events"]) ? document["events"] : [];
  const runs = Array.isArray(document["runs"]) ? document["runs"] : [];

  let state: ConversationState = { ...EMPTY_CONVERSATION, conversationId };
  let currentRun: string | null = null;
  let eventCount = 0;
  for (const item of events) {
    const record = asRecord(item);
    if (record === null) {
      continue;
    }
    const runId = asId(record["run_id"]);
    if (runId !== null && runId !== currentRun) {
      currentRun = runId;
      // A new turn: its own `seq` space and its own ending, the transcript stays.
      state = { ...state, runId, lastSeq: 0, ending: null, error: null, modelPending: false };
    }
    const type = asText(record["type"]);
    if (type === null || type === "") {
      continue;
    }
    state = applyFrame(state, { event: type, data: JSON.stringify(record) });
    eventCount += 1;
  }

  const lastRun = asRecord(runs.at(-1));
  return {
    state,
    summary: {
      conversationId,
      mode: asText(conversation["mode"]),
      projectRoot: asId(conversation["project_root"]),
      cellId: asId(conversation["cell_id"]),
      lastRunState: lastRun === null ? null : asText(lastRun["state"]),
      runCount: runs.length,
      eventCount,
    },
  };
}
