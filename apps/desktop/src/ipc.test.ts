import { describe, expect, it } from "vitest";

import { isTauriRuntime, toBridgeError } from "./ipc.js";

describe("toBridgeError", () => {
  it("unwraps a plain string rejection from the bridge", () => {
    expect(toBridgeError("id 含非法字符")).toEqual({
      code: "REJECTED",
      message: "id 含非法字符",
    });
  });

  it("unwraps an Error", () => {
    expect(toBridgeError(new Error("boom"))).toEqual({ code: "REJECTED", message: "boom" });
  });

  it("never fabricates a cause for an opaque rejection", () => {
    const result = toBridgeError({ weird: true });
    expect(result.code).toBe("REJECTED");
    expect(result.message).toContain("未收到可读原因");
  });
});

describe("isTauriRuntime", () => {
  it("is false under vitest (no Tauri internals)", () => {
    expect(isTauriRuntime()).toBe(false);
  });
});
