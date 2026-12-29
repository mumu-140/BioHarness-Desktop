import { describe, expect, it } from "vitest";

import {
  EMPTY_CONVERSATION,
  applyFrame,
  endingLine,
  layersOfConversation,
  replayLedger,
  stalledReason,
  type ConversationState,
} from "./conversationView.js";

const RUN = "run-1";
const CONV = "conv-1";

function frame(seq: number, type: string, data: Record<string, unknown> = {}, runId: string = RUN) {
  return {
    event: type,
    data: JSON.stringify({ seq, ts: "2026-12-29T00:00:00Z", conversation_id: CONV, run_id: runId, type, data }),
  };
}

function seed(...frames: ReturnType<typeof frame>[]): ConversationState {
  return frames.reduce<ConversationState>((state, item) => applyFrame(state, item), EMPTY_CONVERSATION);
}

describe("applyFrame", () => {
  it("binds the run and the conversation from the first envelope", () => {
    const state = seed(frame(1, "run.started"));
    expect(state.runId).toBe(RUN);
    expect(state.conversationId).toBe(CONV);
    expect(state.lastSeq).toBe(1);
  });

  it("drops a repeated seq instead of duplicating the user's words", () => {
    const once = seed(frame(1, "run.started"), frame(2, "user.message", { text: "先问一句" }));
    const twice = applyFrame(once, frame(2, "user.message", { text: "先问一句" }));
    expect(twice.messages).toHaveLength(1);
    expect(twice.messages[0]?.text).toBe("先问一句");
  });

  it("drops a late frame from the previous run so two turns never mix", () => {
    const state = seed(frame(1, "run.started"));
    const foreign = applyFrame(state, frame(2, "model.delta", { text: "旧回合的字" }, "run-0"));
    expect(foreign.messages).toHaveLength(0);
    expect(foreign.refusedFrames).toBe(1);
  });

  it("appends model deltas into one streaming bubble", () => {
    const state = seed(
      frame(1, "run.started"),
      frame(2, "model.request", { route: "doubao" }),
      frame(3, "model.delta", { text: "先做" }),
      frame(4, "model.delta", { text: "质控。" }),
    );
    expect(state.messages).toHaveLength(1);
    expect(state.messages[0]?.text).toBe("先做质控。");
    expect(state.messages[0]?.streaming).toBe(true);
    expect(state.route).toBe("doubao");
    expect(state.modelPending).toBe(false);
  });

  it("lets the authoritative assistant.message overwrite the streamed text", () => {
    const state = seed(
      frame(1, "run.started"),
      frame(2, "model.delta", { text: "先做" }),
      frame(3, "assistant.message", { text: "先做质控，再上样。" }),
    );
    expect(state.messages).toHaveLength(1);
    expect(state.messages[0]?.text).toBe("先做质控，再上样。");
    expect(state.messages[0]?.streaming).toBe(false);
  });

  it("keeps a failed tool call expanded and a successful one quiet", () => {
    const state = seed(
      frame(1, "run.started"),
      frame(2, "tool.result", {
        call_id: "c1",
        tool: "science_plan",
        server: "core",
        is_error: false,
        result_ref: { operation_id: "op-1", media_type: "application/json" },
      }),
      frame(3, "tool.result", {
        call_id: "c2",
        tool: "run_script",
        server: "direct",
        is_error: true,
        state: "FAILED",
      }),
    );
    expect(state.tools).toHaveLength(2);
    expect(state.tools[0]).toMatchObject({ callId: "c1", ok: true, error: false });
    expect(state.tools[0]?.resultRef).toContain("op-1");
    expect(state.tools[1]).toMatchObject({ callId: "c2", ok: false, error: true, state: "FAILED" });
  });

  it("records request.bound as the only scientific receipt", () => {
    const state = seed(frame(1, "run.started"), frame(2, "request.bound", { request_id: "sci-20261229-abcd" }));
    expect(state.requestId).toBe("sci-20261229-abcd");
    expect(layersOfConversation(state).science).toContain("sci-20261229-abcd");
  });

  it("keeps request_open null as UNKNOWN and never claims closed", () => {
    const state = seed(frame(1, "run.started"), frame(2, "run.ended", { reason: "DELIVERED", request_open: null }));
    expect(state.ending).toEqual({ reason: "DELIVERED", requestOpen: null });
    expect(endingLine(state.ending!)).toContain("UNKNOWN");
    expect(endingLine(state.ending!)).not.toContain("已关闭");
  });

  it("never renders a technical FINISHED as a finished science", () => {
    const state = seed(frame(1, "run.started"), frame(2, "run.ended", { reason: "FINISHED", request_open: "true" }));
    expect(endingLine(state.ending!)).toContain("不等于科研已完成");
  });

  it("counts a malformed frame instead of rendering half a row", () => {
    const state = applyFrame({ ...EMPTY_CONVERSATION, runId: RUN }, { event: "model.delta", data: "not json" });
    expect(state.refusedFrames).toBe(1);
    expect(state.messages).toHaveLength(0);
  });

  it("surfaces the owner's error text verbatim", () => {
    const state = seed(frame(1, "run.started"), frame(2, "error", { message: "模型路由 401" }));
    expect(state.error).toBe("模型路由 401");
    expect(state.modelPending).toBe(false);
  });

  it("raises LINK_PENDING and NO_PROGRESS banners from their own frames", () => {
    const state = seed(
      frame(1, "run.started"),
      frame(2, "link.pending", { request_id: "sci-1", link_op_id: "op-9" }),
      frame(3, "stop.no_progress", {}),
    );
    expect(state.alerts.linkPending).toContain("op-9");
    expect(state.alerts.noProgress).not.toBeNull();
  });

  it("treats a stream without run.ended as stalled, never as success", () => {
    const state = seed(frame(1, "run.started"), frame(2, "model.delta", { text: "半个回答" }));
    expect(stalledReason(state, true)).toContain("读到时限即停");
    expect(stalledReason(state, false)).toContain("可续传");
    expect(stalledReason(seed(frame(1, "run.started"), frame(2, "run.ended", { reason: "FINISHED", request_open: "true" })), true)).toBeNull();
  });
});

function event(seq: number, type: string, data: Record<string, unknown> = {}, runId = RUN) {
  return { seq, ts: "2026-12-29T00:00:00Z", conversation_id: CONV, run_id: runId, type, data };
}

function ledgerDoc(events: unknown[], runs: unknown[] = [{ id: RUN, state: "FINISHED" }]) {
  return JSON.stringify({
    conversation: {
      id: CONV,
      mode: "chat",
      project_root: null,
      cell_id: null,
      native_session: "s-1",
    },
    runs,
    operations: [],
    events,
  });
}

describe("replayLedger", () => {
  it("rebuilds two runs into one transcript and keeps the last ending", () => {
    const replayed = replayLedger(
      ledgerDoc([
        event(1, "run.started"),
        event(2, "user.message", { text: "第一问" }),
        event(3, "run.ended", { reason: "FINISHED", request_open: "true" }),
        event(1, "run.started", {}, "run-2"),
        event(2, "user.message", { text: "第二问" }, "run-2"),
        event(3, "assistant.message", { text: "第二答" }, "run-2"),
        event(4, "run.ended", { reason: "INTERRUPTED", request_open: null }, "run-2"),
      ]),
    );
    expect(replayed).not.toBeNull();
    const state = replayed!.state;
    expect(state.messages.map((item) => item.text)).toEqual(["第一问", "第二问", "第二答"]);
    // `seq` restarts per run: the second run's `seq 1` must not be dropped as a duplicate.
    expect(state.runId).toBe("run-2");
    expect(state.ending?.reason).toBe("INTERRUPTED");
    expect(state.ending?.requestOpen).toBeNull();
    expect(replayed!.summary.runCount).toBe(1);
    expect(replayed!.summary.eventCount).toBe(7);
  });

  it("refuses a document that is not a Ledger at all", () => {
    expect(replayLedger("not json")).toBeNull();
    expect(replayLedger(JSON.stringify({ runs: [] }))).toBeNull();
  });
});
