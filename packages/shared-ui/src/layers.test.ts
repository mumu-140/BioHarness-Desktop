import { describe, expect, it } from "vitest";

import { describeLayers } from "./layers.js";

describe("describeLayers", () => {
  it("never renders technical success as delivery", () => {
    const view = describeLayers({ transport: "OK", execution: "SUCCEEDED", scientific: "OPEN" });
    expect(view.label).toBe("执行完成（未交付）");
    expect(view.label).not.toContain("已交付");
    expect(view.tone).toBe("neutral");
  });

  it("renders delivery only when the authority says DELIVERED", () => {
    const view = describeLayers({
      transport: "OK",
      execution: "SUCCEEDED",
      scientific: "DELIVERED",
    });
    expect(view.label).toBe("已交付");
    expect(view.tone).toBe("positive");
  });

  it("treats unknown transport as indeterminate even with delivered science", () => {
    const view = describeLayers({
      transport: "NATIVE_OUTCOME_UNKNOWN",
      execution: "SUCCEEDED",
      scientific: "DELIVERED",
    });
    expect(view.label).toBe("结果未知（待对账）");
    expect(view.tone).toBe("warning");
  });

  it("maps failure and interruption", () => {
    expect(
      describeLayers({ transport: "OK", execution: "FAILED", scientific: "OPEN" }).label,
    ).toBe("执行失败");
    expect(
      describeLayers({ transport: "OK", execution: "INTERRUPTED", scientific: "OPEN" }).label,
    ).toBe("已中断");
  });

  it("does not upgrade PARTIAL to delivered", () => {
    const view = describeLayers({
      transport: "OK",
      execution: "SUCCEEDED",
      scientific: "PARTIAL",
    });
    expect(view.label).toBe("执行完成（未交付）");
  });
});
