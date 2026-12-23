import { describe, expect, it } from "vitest";

import { parseCoreNow } from "./coreNow";

const GUIDANCE = JSON.stringify({
  ok: true,
  phase: "IDLE",
  action: "BEGIN",
  mustNotStop: false,
  instruction: "No scientific request is open.",
  tool: "science_begin",
});

const REFUSAL = JSON.stringify({
  ok: false,
  code: "REQUEST_NOT_FOUND",
  message: "no scientific request with id 'r1'",
  problems: [{ field: "request_id", problem: "unknown id", fix: "omit request_id" }],
  knownRequestIds: ["req-real"],
});

describe("parseCoreNow", () => {
  it("keeps Core's own phase, action and instruction verbatim", () => {
    const view = parseCoreNow(GUIDANCE);
    expect(view).toEqual({
      ok: true,
      phase: "IDLE",
      action: "BEGIN",
      mustNotStop: false,
      instruction: "No scientific request is open.",
      tool: "science_begin",
    });
  });

  it("renders Core's refusal as a refusal, with the ids Core would have accepted", () => {
    const view = parseCoreNow(REFUSAL);
    expect(view.ok).toBe(false);
    if (view.ok) {
      throw new Error("unreachable");
    }
    expect(view.code).toBe("REQUEST_NOT_FOUND");
    expect(view.knownRequestIds).toEqual(["req-real"]);
    expect(view.problems[0]?.field).toBe("request_id");
  });

  it("accepts a refusal that names no known request ids", () => {
    const view = parseCoreNow(JSON.stringify({ ...JSON.parse(REFUSAL), knownRequestIds: [] }));
    expect(view.ok).toBe(false);
  });

  it("refuses guidance with no instruction instead of inventing one", () => {
    expect(() =>
      parseCoreNow(JSON.stringify({ ...JSON.parse(GUIDANCE), instruction: undefined })),
    ).toThrow(/instruction/);
  });

  it("refuses a payload without a boolean ok", () => {
    expect(() => parseCoreNow("{}")).toThrow(/ok/);
  });

  it("refuses non-JSON input", () => {
    expect(() => parseCoreNow("<html>")).toThrow(/JSON/);
  });
});
