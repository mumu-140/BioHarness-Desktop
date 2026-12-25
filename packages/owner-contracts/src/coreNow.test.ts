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
      review: null,
      disclosure: null,
      concerns: [],
    });
  });

  it("shows the science layer as Core reported it, concerns included", () => {
    const view = parseCoreNow(
      JSON.stringify({
        ok: true,
        phase: "DELIVERED",
        action: "DONE",
        mustNotStop: false,
        instruction: "This request is delivered.",
        tool: null,
        review: {
          plan: "REVIEWED:CONCERNS",
          stepsWithWork: 1,
          stepsReviewed: 1,
          stepsUnreviewed: ["survey"],
          delivery: "REVIEWED:CONCERNS",
        },
        disclosure: "科学评审状态：计划 已评审（CONCERNS）；交付 已评审（CONCERNS）。",
        concerns: [{ about: "plan", concern: "KNOWLEDGE step cited no observation." }],
      }),
    );
    if (!view.ok) {
      throw new Error("unreachable");
    }
    expect(view.review?.plan).toBe("REVIEWED:CONCERNS");
    expect(view.review?.delivery).toBe("REVIEWED:CONCERNS");
    expect(view.review?.stepsUnreviewed).toEqual(["survey"]);
    expect(view.disclosure).toContain("已评审");
    expect(view.concerns[0]?.about).toBe("plan");
  });

  it("refuses a review summary it cannot read rather than guessing a verdict", () => {
    expect(() =>
      parseCoreNow(
        JSON.stringify({
          ...JSON.parse(GUIDANCE),
          review: { plan: "REVIEWED", stepsWithWork: "one", stepsReviewed: 1, stepsUnreviewed: [] },
        }),
      ),
    ).toThrow(/stepsWithWork/);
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
