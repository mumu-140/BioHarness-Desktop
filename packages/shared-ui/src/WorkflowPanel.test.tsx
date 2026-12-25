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
});
