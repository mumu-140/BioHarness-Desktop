import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { CapabilityPanel } from "./CapabilityPanel.js";

describe("CapabilityPanel", () => {
  it("says an empty capability list is empty instead of guessing tools", () => {
    const html = renderToStaticMarkup(
      createElement(CapabilityPanel, { capabilityRefs: [], requestIds: [], sessionRefs: [] }),
    );
    expect(html).toContain("未声明能力引用");
    expect(html).toContain("0 条");
  });

  it("lists declared capability refs verbatim", () => {
    const html = renderToStaticMarkup(
      createElement(CapabilityPanel, {
        capabilityRefs: ["bh-mod-demo"],
        requestIds: ["req-1"],
        sessionRefs: [],
      }),
    );
    expect(html).toContain("bh-mod-demo");
    expect(html).toContain("1 条");
  });
});
