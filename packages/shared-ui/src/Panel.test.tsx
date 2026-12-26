import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Panel } from "./Panel.js";
import { StatusBanner } from "./StatusBanner.js";

describe("Panel", () => {
  it("labels a pending surface honestly", () => {
    const html = renderToStaticMarkup(createElement(Panel, { title: "对话", state: "pending" }));
    expect(html).toContain("待接入");
    expect(html).toContain("对话");
  });

  it("labels a wired surface", () => {
    const html = renderToStaticMarkup(createElement(Panel, { title: "设置", state: "ready" }));
    expect(html).toContain("已接入");
  });

  it("separates an unread surface from an unwired one", () => {
    const html = renderToStaticMarkup(
      createElement(Panel, { title: "证据与交付", state: "idle" }),
    );
    expect(html).toContain("未读取");
    expect(html).not.toContain("待接入");
  });

  it("lets a caller explain why a surface is idle", () => {
    const html = renderToStaticMarkup(
      createElement(Panel, { title: "对话", state: "idle", statusLabel: "需切到 SSH" }),
    );
    expect(html).toContain("需切到 SSH");
  });
});

describe("StatusBanner", () => {
  it("shows the three-layer label from props", () => {
    const html = renderToStaticMarkup(
      createElement(StatusBanner, {
        reading: { transport: "OK", execution: "SUCCEEDED", scientific: "OPEN" },
      }),
    );
    expect(html).toContain("执行完成（未交付）");
    expect(html).toContain('data-tone="neutral"');
  });
});
