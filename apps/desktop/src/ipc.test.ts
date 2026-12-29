import { describe, expect, it } from "vitest";

import {
  bindingDelete,
  bindingSave,
  continueTurn,
  coreRequests,
  isTauriRuntime,
  linkRequest,
  listRuns,
  toBridgeError,
} from "./ipc.js";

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

describe("会话恢复 IPC outside the desktop shell", () => {
  it("refuses to invent a run list", async () => {
    await expect(listRuns("{}", "http://127.0.0.1:8197", "/srv/token", "/srv/p", "cell-a")).rejects.toBe(
      "当前在浏览器里预览：读取运行列表需要桌面壳",
    );
  });

  it("refuses to fake a continuation", async () => {
    await expect(
      continueTurn("{}", "http://127.0.0.1:8197", "/srv/token", "conv-1", "再来一轮", "51dd6853-5aa5-4fa8-80c6-83d4b5772dfb"),
    ).rejects.toBe("当前在浏览器里预览：续跑会话需要桌面壳");
  });
});

describe("请求存档 IPC outside the desktop shell", () => {
  it("refuses to invent an inventory of requests", async () => {
    await expect(coreRequests("{}", "/srv/owner/workspace/PPGR")).rejects.toBe(
      "当前在浏览器里预览：请求存档需要桌面壳",
    );
  });
});

describe("请求登记 IPC outside the desktop shell", () => {
  it("refuses to claim a request was registered", async () => {
    await expect(
      linkRequest("{}", "/srv/owner/workspace/PPGR", "cell-a", "sci-20261224-5352d1"),
    ).rejects.toBe("当前在浏览器里预览：登记请求需要桌面壳的 SSH 通道");
  });
});
