import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ResearchAlertBanners } from "./ResearchAlertBanners.js";

describe("ResearchAlertBanners", () => {
  it("says so explicitly when none of the four is triggered", () => {
    const html = renderToStaticMarkup(createElement(ResearchAlertBanners, { signals: {} }));
    expect(html).toContain('data-empty="true"');
    expect(html).toContain("四条诚实横幅均未触发");
  });

  it("treats a whitespace-only signal as not triggered", () => {
    const html = renderToStaticMarkup(
      createElement(ResearchAlertBanners, { signals: { linkPending: "   " } }),
    );
    expect(html).toContain('data-empty="true"');
    expect(html).not.toContain("写入待对账");
  });

  it("renders each triggered banner with its own kind and the caller's reason", () => {
    const html = renderToStaticMarkup(
      createElement(ResearchAlertBanners, {
        signals: {
          linkPending: "写安全日志中断，需先对账",
          noProgress: "R5-H 判定无进展",
          hookFailed: "HOOK_FAILED: verify",
          waitForUser: "Core 要求以用户原话 science_begin",
        },
      }),
    );
    expect(html).toContain("写安全日志中断，需先对账");
    expect(html).toContain("HOOK_FAILED: verify");
    expect(html).toContain('data-kind="LINK_PENDING"');
    expect(html).toContain('data-kind="HOOK_FAILED"');
    expect(html.match(/data-testid="alert-banner"/g)?.length).toBe(4);
  });

  it("marks hook failure as danger rather than a neutral notice", () => {
    const html = renderToStaticMarkup(
      createElement(ResearchAlertBanners, { signals: { hookFailed: "x" } }),
    );
    expect(html).toContain('data-tone="danger"');
  });
});
