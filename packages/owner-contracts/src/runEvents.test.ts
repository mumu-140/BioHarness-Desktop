import { describe, expect, it } from "vitest";

import { parseRunStream } from "./runEvents.js";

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
