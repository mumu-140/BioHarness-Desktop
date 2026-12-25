import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { WorkflowPanel } from "./WorkflowPanel.js";

describe("WorkflowPanel", () => {
  it("shows Core's own phase and instruction", () => {
    const html = renderToStaticMarkup(
      createElement(WorkflowPanel, {
        guidance: {
          phase: "IDLE",
          action: "BEGIN",
          mustNotStop: false,
          instruction: "No scientific request is open.",
          tool: "science_begin",
        },
        refusal: null,
        gaps: ["G20"],
      }),
    );
    expect(html).toContain("IDLE");
    expect(html).toContain("science_begin");
    expect(html).toContain("No scientific request is open.");
    expect(html).toContain("UNAVAILABLE (G20)");
  });

  it("keeps a refusal as a refusal with its code and known ids", () => {
    const html = renderToStaticMarkup(
      createElement(WorkflowPanel, {
        guidance: null,
        refusal: {
          code: "REQUEST_NOT_FOUND",
          message: "no scientific request with id 'r1'",
          problems: [{ field: "request_id", problem: "unknown id", fix: "omit it" }],
          knownRequestIds: ["req-a", "req-b"],
        },
        gaps: [],
      }),
    );
    expect(html).toContain("REQUEST_NOT_FOUND");
    expect(html).toContain("req-a、req-b");
    expect(html).not.toContain('data-testid="workflow-guidance"');
  });

  it("says it has not asked Core yet instead of showing a default phase", () => {
    const html = renderToStaticMarkup(
      createElement(WorkflowPanel, { guidance: null, refusal: null, gaps: [] }),
    );
    expect(html).toContain('data-testid="workflow-idle"');
    expect(html).not.toContain("IDLE");
  });

  it("marks an undeclared tool as undeclared, not as a guessed tool", () => {
    const html = renderToStaticMarkup(
      createElement(WorkflowPanel, {
        guidance: {
          phase: "RUNNING",
          action: "CONTINUE",
          mustNotStop: true,
          instruction: "keep going",
          tool: null,
        },
        refusal: null,
        gaps: [],
      }),
    );
    expect(html).toContain("未声明");
    expect(html).toContain("keep going");
  });

  it("shows the science layer with Core's own verdicts and its disclosure", () => {
    const html = renderToStaticMarkup(
      createElement(WorkflowPanel, {
        guidance: {
          phase: "DELIVERED",
          action: "DONE",
          mustNotStop: false,
          instruction: "This request is delivered.",
          tool: null,
          review: {
            plan: "REVIEWED:CONCERNS",
            stepsWithWork: 2,
            stepsReviewed: 1,
            stepsUnreviewed: ["survey"],
            delivery: "REVIEWED:CONCERNS",
          },
          disclosure: "科学评审状态：计划 已评审（CONCERNS）；交付 已评审（CONCERNS）。",
          concerns: [{ about: "plan", concern: "KNOWLEDGE step cited no observation. Basis: none." }],
        },
        refusal: null,
        gaps: [],
      }),
    );
    expect(html).toContain('data-testid="workflow-review"');
    expect(html).toContain("REVIEWED:CONCERNS");
    expect(html).toContain("1/2 已评审");
    expect(html).toContain('data-testid="workflow-review-unreviewed"');
    expect(html).toContain("survey");
    expect(html).toContain("科学评审状态");
    expect(html).toContain('data-testid="workflow-concerns"');
    // The panel shows the claim, not the reviewer's whole basis essay.
    expect(html).toContain("KNOWLEDGE step cited no observation.");
    expect(html).not.toContain("Basis: none.");
  });

  it("does not draw a science block when Core published no review summary", () => {
    const html = renderToStaticMarkup(
      createElement(WorkflowPanel, {
        guidance: {
          phase: "WORK",
          action: "CONTINUE",
          mustNotStop: false,
          instruction: "do the step",
          tool: "science_submit",
        },
        refusal: null,
        gaps: [],
      }),
    );
    expect(html).not.toContain('data-testid="workflow-review"');
    expect(html).not.toContain("科学评审");
  });
});
