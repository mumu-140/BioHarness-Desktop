import { describe, expect, it } from "vitest";

import { followWorkspace, freshId, keepPortText, parsePort } from "./inputs.js";

describe("parsePort", () => {
  it("accepts the whole legal range", () => {
    expect(parsePort("22")).toBe(22);
    expect(parsePort("1")).toBe(1);
    expect(parsePort(" 65535 ")).toBe(65535);
  });

  it("refuses what the profile check would refuse, instead of sending 0 or NaN", () => {
    for (const text of ["", "  ", "0", "65536", "1e3", "-1", "abc", "22a", "000000"]) {
      expect(parsePort(text), text).toBeNull();
    }
  });
});

describe("keepPortText", () => {
  it("drops letters and keeps at most five digits so the field stays typeable", () => {
    expect(keepPortText("")).toBe("");
    expect(keepPortText("2")).toBe("2");
    expect(keepPortText("2a")).toBe("2");
    expect(keepPortText("22 22")).toBe("2222");
    expect(keepPortText("123456")).toBe("12345");
    expect(keepPortText("e")).toBe("");
  });
});

describe("freshId", () => {
  it("produces a v4-shaped id even where randomUUID is missing", () => {
    const id = freshId();
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("does not collide across a small batch", () => {
    const ids = new Set(Array.from({ length: 200 }, () => freshId()));
    expect(ids.size).toBe(200);
  });
});

describe("followWorkspace", () => {
  it("tracks the selected Cell until the operator edits the field", () => {
    expect(followWorkspace(false, "/home/user/cells/a", "")).toBe("/home/user/cells/a");
    expect(followWorkspace(false, "/home/user/cells/b", "/home/user/cells/a")).toBe(
      "/home/user/cells/b",
    );
  });

  it("leaves a hand-typed path alone across Cell switches", () => {
    expect(followWorkspace(true, "/home/user/cells/b", "/home/user/custom")).toBe(
      "/home/user/custom",
    );
  });

  it("keeps the current value when nothing is selected", () => {
    expect(followWorkspace(false, null, "/home/user/custom")).toBe("/home/user/custom");
  });
});
