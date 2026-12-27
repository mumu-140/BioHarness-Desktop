import { describe, expect, it } from "vitest";

import { busyLabel } from "./elapsed.js";

describe("busyLabel", () => {
  it("keeps the plain label during the first second", () => {
    expect(busyLabel("读取中…", 0)).toBe("读取中…");
  });

  it("appends the elapsed seconds once the wait is visible", () => {
    expect(busyLabel("读取中…", 12)).toBe("读取中… · 12s");
  });
});
