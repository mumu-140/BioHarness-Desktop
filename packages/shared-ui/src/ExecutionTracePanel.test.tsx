import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ExecutionTracePanel } from "./ExecutionTracePanel.js";

const FRAMES = [
  { id: 21, event: "run.started", data: '{"seq":21}' },
  { id: 30, event: "run.ended", data: '{"reason":"FINISHED","request_open":null}' },
];

describe("ExecutionTracePanel", () => {
  it("claims nothing before the stream has been read", () => {
    const html = renderToStaticMarkup(
      createElement(ExecutionTracePanel, {
        loaded: false,
        frames: [],
        cleanEnd: false,
        verdict: "尚未读取",
        runEnd: null,
        gaps: [],
      }),
    );
    expect(html).toContain('data-testid="trace-not-loaded"');
    expect(html).not.toContain("FI-03");
  });

  it("renders request_open null as UNKNOWN, never as closed", () => {
    const html = renderToStaticMarkup(
      createElement(ExecutionTracePanel, {
        frames: FRAMES,
        cleanEnd: true,
        verdict: "clean",
        runEnd: { reason: "FINISHED", detail: "", requestOpen: null },
        gaps: [],
      }),
    );
    expect(html).toContain("UNKNOWN");
    expect(html).toContain("不推断为已关闭");
    expect(html).not.toContain("已关闭 request");
  });

  it("warns that a stream which stopped before run.ended is not a success (FI-03)", () => {
    const html = renderToStaticMarkup(
      createElement(ExecutionTracePanel, {
        frames: [FRAMES[0]!],
        cleanEnd: false,
        verdict: "early-eof",
        runEnd: null,
        gaps: [],
      }),
    );
    expect(html).toContain('data-testid="trace-early-eof"');
    expect(html).toContain("FI-03");
  });

  it("lists the frames it actually received with their own event names", () => {
    const html = renderToStaticMarkup(
      createElement(ExecutionTracePanel, {
        frames: FRAMES,
        cleanEnd: true,
        verdict: "clean",
        runEnd: null,
        gaps: [],
      }),
    );
    expect(html.match(/data-testid="trace-frame"/g)?.length).toBe(2);
    expect(html).toContain('data-event="run.started"');
    expect(html).toContain('data-event="run.ended"');
  });

  it("says it has no frames instead of showing an empty table as success", () => {
    const html = renderToStaticMarkup(
      createElement(ExecutionTracePanel, {
        frames: [],
        cleanEnd: false,
        verdict: "no-frames",
        runEnd: null,
        gaps: ["CLIENT_SOURCE_CLI"],
      }),
    );
    expect(html).toContain('data-testid="trace-empty"');
    expect(html).toContain("UNAVAILABLE (CLIENT_SOURCE_CLI)");
  });
});
