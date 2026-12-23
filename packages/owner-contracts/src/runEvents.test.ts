import { describe, expect, it } from "vitest";

import { parseRunStream, parseRunStreamEnd, summariseRunEnd } from "./runEvents.js";

const PAYLOAD = {
  frames: [
    { id: 1, event: "run.started", data: "{}" },
    { id: 2, event: "model.response", data: "{}" },
  ],
  cleanEnd: false,
  lastEventId: 2,
  verdict: "事件流提前断开，可续传（未收到 run.ended，不得视为成功）",
  timedOut: true,
};

describe("parseRunStream", () => {
  it("keeps the frames and the resume cursor", () => {
    const view = parseRunStream(JSON.stringify(PAYLOAD));
    expect(view.frames).toHaveLength(2);
    expect(view.lastEventId).toBe(2);
    expect(view.cleanEnd).toBe(false);
    expect(view.timedOut).toBe(true);
  });

  it("accepts a frame without an id but never invents one", () => {
    const view = parseRunStream(JSON.stringify({ ...PAYLOAD, frames: [{ id: null, event: "x", data: "" }] }));
    expect(view.frames[0]?.id).toBeNull();
  });

  it("rejects a frame without an event name", () => {
    expect(() =>
      parseRunStream(JSON.stringify({ ...PAYLOAD, frames: [{ id: 1, data: "{}" }] })),
    ).toThrow(/frames\[0\]\.event/);
  });

  it("rejects a negative or fractional id", () => {
    expect(() =>
      parseRunStream(JSON.stringify({ ...PAYLOAD, frames: [{ id: -1, event: "x", data: "" }] })),
    ).toThrow(/id 不是非负整数/);
    expect(() =>
      parseRunStream(JSON.stringify({ ...PAYLOAD, frames: [{ id: 1.5, event: "x", data: "" }] })),
    ).toThrow(/id 不是非负整数/);
  });

  it("rejects a payload without the honest verdict fields", () => {
    expect(() => parseRunStream(JSON.stringify({ frames: [] }))).toThrow(/cleanEnd \/ verdict/);
  });
});

describe("summariseRunEnd", () => {
  const started = { id: 21, event: "run.started", data: "{}" };
  const ended = (data: unknown) => ({
    id: 30,
    event: "run.ended",
    data: JSON.stringify({ seq: 30, type: "run.ended", data }),
  });

  it("keeps request_open null as null so the UI renders UNKNOWN", () => {
    const summary = summariseRunEnd([
      started,
      ended({ reason: "FINISHED", detail: "", request_open: null, request_authority: "Core" }),
    ]);
    expect(summary).toEqual({ reason: "FINISHED", detail: "", requestOpen: null });
  });

  it("passes a real request id through verbatim", () => {
    const summary = summariseRunEnd([ended({ reason: "FINISHED", request_open: "req-7" })]);
    expect(summary?.requestOpen).toBe("req-7");
    expect(summary?.detail).toBe("");
  });

  it("returns null when the stream never ended", () => {
    expect(summariseRunEnd([started])).toBeNull();
  });

  it("uses the last run.ended when a resumed stream repeats it", () => {
    const summary = summariseRunEnd([
      ended({ reason: "INTERRUPTED", request_open: null }),
      ended({ reason: "FINISHED", request_open: "req-9" }),
    ]);
    expect(summary?.reason).toBe("FINISHED");
    expect(summary?.requestOpen).toBe("req-9");
  });

  it("throws on a run.ended whose payload drifted", () => {
    expect(() => summariseRunEnd([{ id: 30, event: "run.ended", data: "<html>" }])).toThrow(/JSON/);
    expect(() =>
      summariseRunEnd([ended({ request_open: null })]),
    ).toThrow(/reason/);
  });
});

describe("parseRunStreamEnd", () => {
  it("carries the bridge verdict without inventing a success", () => {
    const end = parseRunStreamEnd(
      JSON.stringify({
        frames: 4,
        cleanEnd: false,
        lastEventId: 27,
        verdict: "事件流提前断开，可续传（未收到 run.ended，不得视为成功）",
        timedOut: true,
      }),
    );
    expect(end.frames).toBe(4);
    expect(end.cleanEnd).toBe(false);
    expect(end.lastEventId).toBe(27);
    expect(end.verdict).toContain("不得视为成功");
    expect(end.timedOut).toBe(true);
  });

  it("refuses a payload that dropped the verdict fields", () => {
    expect(() => parseRunStreamEnd(JSON.stringify({ frames: 4 }))).toThrow(/cleanEnd/);
    expect(() => parseRunStreamEnd(JSON.stringify({ cleanEnd: true, verdict: "x" }))).toThrow(
      /frames/,
    );
    expect(() => parseRunStreamEnd("<html>")).toThrow(/JSON/);
  });

  it("keeps a null cursor as null, never as zero", () => {
    const end = parseRunStreamEnd(
      JSON.stringify({ frames: 0, cleanEnd: false, lastEventId: null, verdict: "v" }),
    );
    expect(end.lastEventId).toBeNull();
    expect(end.timedOut).toBe(false);
  });
});
