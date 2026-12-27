import { describe, expect, it } from "vitest";

import {
  busyConversationMessage,
  draftContinuePrompt,
  draftStartPrompt,
  isRunActive,
  layersOf,
  parseRunPoll,
  progressOf,
  transcriptRows,
  type RunPoll,
} from "./researchRun.js";

function poll(overrides: Partial<RunPoll> = {}): RunPoll {
  return {
    frames: [],
    cleanEnd: false,
    lastEventId: null,
    verdict: "",
    timedOut: false,
    ...overrides,
  };
}

describe("parseRunPoll", () => {
  it("keeps frames, cursor and the honest verdict", () => {
    const parsed = parseRunPoll(
      JSON.stringify({
        frames: [
          { id: 1, event: "run.started", data: "{}" },
          { id: 2, event: "run.ended", data: "{}" },
        ],
        cleanEnd: true,
        lastEventId: 2,
        verdict: "已读到 run.ended",
        timedOut: false,
      }),
    );
    expect(parsed.frames).toHaveLength(2);
    expect(parsed.lastEventId).toBe(2);
    expect(parsed.cleanEnd).toBe(true);
  });

  it("refuses a frame without an event name instead of rendering a blank row", () => {
    expect(() => parseRunPoll(JSON.stringify({ frames: [{ id: 1 }] }))).toThrow(
      "第 1 帧没有事件名",
    );
  });

  it("refuses a payload without frames", () => {
    expect(() => parseRunPoll(JSON.stringify({ cleanEnd: true }))).toThrow(
      "事件流缺少 frames 数组",
    );
  });
});

describe("layersOf", () => {
  it("shows the three layers separately when the owner bound a request", () => {
    const layers = layersOf(
      poll({
        frames: [
          { id: 1, event: "run.started", data: "{}" },
          {
            id: 2,
            event: "request.bound",
            data: JSON.stringify({ data: { request_id: "sci-20261227-abc123" } }),
          },
          { id: 3, event: "run.ended", data: "{}" },
        ],
        cleanEnd: true,
      }),
    );
    expect(layers.transport).toBe("已受理（run.started）");
    expect(layers.execution).toBe("执行完成（run.ended）");
    expect(layers.science).toBe("已登记科学请求 sci-20261227-abc123");
  });

  it("never turns a tool log into a delivery claim", () => {
    const layers = layersOf(
      poll({
        frames: [
          { id: 1, event: "run.started", data: "{}" },
          { id: 2, event: "tool.result", data: '{"tool":"science_now","is_error":false}' },
        ],
      }),
    );
    expect(layers.science).toBe("未见科学回执：这一页不拿执行日志冒充交付");
    expect(layers.execution).toBe("执行中");
  });

  it("names a failed tool and a timed-out read for what they are", () => {
    const failed = layersOf(
      poll({ frames: [{ id: 1, event: "tool.result", data: '{"is_error":true}' }] }),
    );
    expect(failed.execution).toBe("工具失败（这一轮没有走完）");
    const stalled = layersOf(poll({ frames: [{ id: 1, event: "run.started", data: "{}" }], timedOut: true }));
    expect(stalled.execution).toBe("读到时限即停（可续读，未结束）");
  });
});

describe("progressOf", () => {
  it("only calls a turn ended when the owner said run.ended", () => {
    expect(progressOf(poll({ cleanEnd: true }))).toBe("ended");
    expect(progressOf(poll({ timedOut: true }))).toBe("stalled");
    expect(progressOf(poll())).toBe("running");
  });
});

describe("draft prompts", () => {
  it("reuses the original question as the opening message", () => {
    expect(draftStartPrompt("  手填的 request 能不能登记到 Cell  ")).toBe(
      "手填的 request 能不能登记到 Cell",
    );
    expect(draftStartPrompt("   ")).toBe("");
  });

  it("asks for the next honest step when continuing", () => {
    expect(draftContinuePrompt("SUBMIT_PLAN")).toContain("SUBMIT_PLAN");
    expect(draftContinuePrompt(null)).toBe("继续推进这个研究。");
  });
});

describe("transcriptRows", () => {
  it("drops streaming deltas and keeps the tail", () => {
    const rows = transcriptRows(
      poll({
        frames: [
          { id: 1, event: "model.delta", data: "OK" },
          { id: 2, event: "tool.result", data: "{}" },
        ],
      }),
    );
    expect(rows.map((row) => row.event)).toEqual(["tool.result"]);
  });
});

describe("isRunActive", () => {
  it("counts a turn the ledger did not end as still live", () => {
    expect(isRunActive("RUNNING")).toBe(true);
    expect(isRunActive("running")).toBe(true);
    expect(isRunActive("ACCEPTED")).toBe(true);
  });

  it("lets an ended turn be continued", () => {
    for (const state of ["FINISHED", "FAILED", "INTERRUPTED", "CANCELLED", "finished"]) {
      expect(isRunActive(state)).toBe(false);
    }
    expect(isRunActive(null)).toBe(false);
    expect(isRunActive("  ")).toBe(false);
  });

  it("says why nothing was sent instead of blaming the engine", () => {
    const message = busyConversationMessage("run-46b76e9d", "RUNNING");
    expect(message).toContain("run-46b76e9d");
    expect(message).toContain("RUNNING");
    expect(message).toContain("先等它收尾");
    expect(busyConversationMessage("", "")).toContain("未收尾");
  });
});
