import { describe, expect, it } from "vitest";

import { bindingDelete, bindingSave, isTauriRuntime, toBridgeError } from "./ipc.js";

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

describe("binding IPC outside the desktop shell", () => {
  it("refuses to fake a save instead of calling into nothing", async () => {
    await expect(bindingSave("{}")).rejects.toBe("当前在浏览器里预览：混合绑定必须由桌面壳校验");
  });

  it("refuses a delete for the same reason", async () => {
    await expect(bindingDelete("any")).rejects.toBe(
      "当前在浏览器里预览：混合绑定必须由桌面壳校验",
    );
  });
});
