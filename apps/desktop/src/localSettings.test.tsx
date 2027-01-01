import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toBridgeJson } from "@bioharness/owner-contracts";

import { HostSettings, INITIAL_HOST_FORM, profileOf, validateHostConfiguration, type HostFormState } from "./HostSettings.js";
import { ModelSettings } from "./ModelSettings.js";
import { ReceptorSettings } from "./ReceptorSettings.js";
import { TraceArea } from "./ScienceAreas.js";
import { SettingsArea } from "./SettingsArea.js";
import * as runtime from "./localRuntime.js";
import { isLocalRuntimeProfile } from "./localRuntime.js";
import * as ipc from "./ipc.js";
import * as bindings from "./BindingsPanel.js";

const sshForm = { ...INITIAL_HOST_FORM, id: "remote", transport: "ssh" as const, host: "example.invalid" };
const sshProfile = toBridgeJson(sshForm);
const localProfile = toBridgeJson(INITIAL_HOST_FORM);
const noChange = (): void => { return; };

function coreSettings(rawProfile: string, form: HostFormState = sshForm): string {
  return renderToStaticMarkup(<SettingsArea info={null} tauri rawProfile={rawProfile} form={form} onFormChange={noChange} selection={null} openTab="core" />);
}

describe("local-only runtime surfaces", () => {
  it.each([sshProfile, "malformed", "{}"])("does not mount local receptor controls for %s", (rawProfile) => {
    const html = renderToStaticMarkup(<ReceptorSettings rawProfile={rawProfile} tauri workspaceHint="/example/project" selection={null} />);
    expect(html).not.toContain('data-testid="receptor-start"');
    expect(html).not.toContain('data-testid="receptor-stop"');
    expect(html).not.toContain('data-testid="receptor-restart"');
    expect(html).not.toContain("本机 Receptor 未运行");
    expect(html).toContain("远端 attach");
  });

  it("does not render local model writes/tests for an SSH profile", () => {
    const html = renderToStaticMarkup(<ModelSettings rawProfile={sshProfile} tauri />);
    expect(html).not.toContain('data-testid="model-save"');
    expect(html).not.toContain('data-testid="model-test"');
    expect(html).not.toContain('data-testid="model-api-key"');
    expect(html).toContain("远端 attach");
  });

  it("does not mount loopback Receptor token and read controls for SSH", () => {
    const html = renderToStaticMarkup(<TraceArea rawProfile={sshProfile} selection={null} />);
    expect(html).not.toContain("token 文件绝对路径");
    expect(html).not.toContain("读取执行轨迹");
    expect(html).not.toContain("127.0.0.1");
    expect(html).toContain("远端 attach");
  });

  it("does not present local probe results or hybrid local-start UI as remote capability", () => {
    const html = renderToStaticMarkup(<HostSettings form={sshForm} onChange={noChange} />);
    expect(html).not.toContain("本机 CLI 探活");
    expect(html).not.toContain("混合执行绑定（本机 Cell ⇄ 远端 Linux 根）");
    expect(html).not.toContain('data-state="ready"');
    expect(html).toContain("远端 attach");
  });

  it("does not mount any local self-check/receptor/trace in the SSH Core tab", () => {
    const html = coreSettings(sshProfile);
    expect(html).not.toContain('data-testid="self-check"');
    expect(html).not.toContain("重新自检");
    expect(html).not.toContain('data-testid="receptor-stop"');
    expect(html).not.toContain('data-testid="advanced-raw-events"');
    expect(html).toContain("远端 attach");
  });

  it("does not invent a remote CLI inventory in the SSH modules tab", () => {
    const html = renderToStaticMarkup(<SettingsArea info={null} tauri rawProfile={sshProfile} form={sshForm} onFormChange={noChange} selection={null} openTab="modules" />);
    expect(html).not.toContain('data-testid="module-clis"');
    expect(html).toContain("远端 attach");
  });

  it("preserves the explicitly local management surfaces", () => {
    const form = INITIAL_HOST_FORM;
    const html = coreSettings(localProfile, form);
    expect(html).toContain('data-testid="self-check"');
    expect(html).toContain('data-testid="receptor-start"');
    expect(html).toContain('data-testid="advanced-raw-events"');
    expect(renderToStaticMarkup(<ModelSettings rawProfile={localProfile} tauri />)).toContain('data-testid="model-save"');
    expect(renderToStaticMarkup(<HostSettings form={form} onChange={noChange} />)).toContain("本机 CLI 探活");
  });
});


describe("local profile guard and host validation", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([sshProfile, "malformed", "{}", '{"transport":"local"}', '{"id":"local","display_name":"test","transport":"local","local_bin_dir":1}'])("fails closed for %s", (rawProfile) => {
    expect(isLocalRuntimeProfile(rawProfile)).toBe(false);
  });

  it("recognises a valid local profile", () => {
    expect(isLocalRuntimeProfile(localProfile)).toBe(true);
  });

  it("accepts only configuration validation, never inventing any execution or scientific status", async () => {
    const validate = vi.spyOn(ipc, "validateProfile").mockResolvedValue('{"id":"remote"}');
    const badge = vi.spyOn(ipc, "layerBadge").mockResolvedValue("incorrect scientific status");
    const local = vi.spyOn(ipc, "localProbe").mockResolvedValue("{}");
    const message = await validateHostConfiguration(sshForm);
    expect(validate).toHaveBeenCalledExactlyOnceWith(sshProfile);
    expect(badge).not.toHaveBeenCalled();
    expect(local).not.toHaveBeenCalled();
    expect(message).toContain("仅配置校验");
    expect(message).toContain("未探活或连接宿主");
    expect(message).not.toContain("SUCCEEDED");
    expect(message).not.toContain("OPEN");
    expect(message).not.toContain("incorrect scientific status");
  });

  it("rejects invalid SSH ports without silently validating a different port", async () => {
    const validate = vi.spyOn(ipc, "validateProfile").mockResolvedValue("{}");
    expect(await validateHostConfiguration({ ...sshForm, sshPortText: "0" })).toContain("端口需在");
    expect(validate).not.toHaveBeenCalled();
  });

  it("does not mount local controls even if stale local raw JSON accompanies an SSH form", () => {
    const html = coreSettings(localProfile);
    expect(html).not.toContain('data-testid="receptor-start"');
    expect(html).not.toContain('data-testid="self-check"');
    expect(html).toContain("远端 attach");
  });
});

describe("local Receptor action safety", () => {
  const running = { running: true, workspace: "/study", url: "loopback", tokenFile: "/private/token", reused: false };
  const idle = { running: false };
  const stopped = { running: false, stopped: true };
  function shell(status: ipc.LocalReceptorStatus = running) {
    return { read: vi.fn<() => Promise<ipc.LocalReceptorStatus>>().mockResolvedValue(status),
      stop: vi.fn<() => Promise<ipc.LocalReceptorStatus>>().mockResolvedValue(stopped),
      start: vi.fn<() => Promise<ipc.LocalReceptorStatus>>().mockResolvedValue(running) };
  }

  it("does not fall back to port 22 for an invalid SSH draft used by other surfaces", () => {
    expect(JSON.parse(toBridgeJson(profileOf({ ...sshForm, sshPortText: "0" })))).toMatchObject({ ssh_port: 0 });
  });

  it("does not present local recents as remote projects", () => {
    const html = renderToStaticMarkup(<SettingsArea info={null} tauri rawProfile={sshProfile} form={sshForm} onFormChange={noChange} selection={null} openTab="projects" />);
    expect(html).not.toContain("最近项目");
    expect(html).not.toContain('data-testid="settings-recents"');
    expect(html).toContain("远端 attach");
  });

  it.each(["start", "restart", "stop"] as const)("rejects %s for another workspace before any mutation", async (action) => {
    const ops = shell();
    await expect(runtime.runLocalReceptorAction(action, "/other", () => false, () => true, ops)).rejects.toThrow("其他工作区");
    expect(ops.stop).not.toHaveBeenCalled();
    expect(ops.start).not.toHaveBeenCalled();
  });

  it("refuses malformed fresh status rather than interpreting the absence of running as idle", async () => {
    const ops = shell({} as ipc.LocalReceptorStatus);
    await expect(runtime.runLocalReceptorAction("start", "/study", () => false, () => true, ops)).rejects.toThrow("状态回执不完整");
    expect(ops.start).not.toHaveBeenCalled();
    expect(ops.stop).not.toHaveBeenCalled();
  });

  it("reuses only the read receipt rather than invoking an implicit release for a running workspace", async () => {
    const ops = shell();
    expect(await runtime.runLocalReceptorAction("start", "/study", () => false, () => true, ops)).toEqual(running);
    expect(ops.start).not.toHaveBeenCalled();
    expect(ops.stop).not.toHaveBeenCalled();
  });

  it("refuses restart when the mode/owner of the existing service is not proven", async () => {
    const ops = shell();
    await expect(runtime.runLocalReceptorAction("restart", "/study", () => false, () => true, ops)).rejects.toThrow("无法确认");
    expect(ops.stop).not.toHaveBeenCalled();
    expect(ops.start).not.toHaveBeenCalled();
  });

  it("cancels any mutation when scope expires during the initial status read", async () => {
    const ops = shell();
    let active = true;
    ops.read.mockImplementationOnce(async () => { active = false; return running; });
    expect(await runtime.runLocalReceptorAction("restart", "/study", () => true, () => active, ops)).toBeNull();
    expect(ops.stop).not.toHaveBeenCalled();
    expect(ops.start).not.toHaveBeenCalled();
  });

  it("does not launch the old local service after the user leaves during stop", async () => {
    const ops = shell();
    let active = true;
    ops.stop.mockImplementationOnce(async () => { active = false; return stopped; });
    expect(await runtime.runLocalReceptorAction("restart", "/study", () => true, () => active, ops)).toBeNull();
    expect(ops.stop).toHaveBeenCalledOnce();
    expect(ops.start).not.toHaveBeenCalled();
  });

  it("refuses to relaunch after an adopted service was handed back, not stopped", async () => {
    const ops = shell();
    ops.stop.mockResolvedValueOnce({ ...idle, stopped: false } as ipc.LocalReceptorStatus);
    await expect(runtime.runLocalReceptorAction("restart", "/study", () => true, () => true, ops)).rejects.toThrow("未确认服务停止");
    expect(ops.start).not.toHaveBeenCalled();
  });

  it("rechecks fresh state after stop; never releases a newly started competing service", async () => {
    const ops = shell();
    ops.read.mockResolvedValueOnce(running).mockResolvedValueOnce({ ...running, workspace: "/other" });
    await expect(runtime.runLocalReceptorAction("restart", "/study", () => true, () => true, ops)).rejects.toThrow("已出现运行中的");
    expect(ops.stop).toHaveBeenCalledOnce();
    expect(ops.start).not.toHaveBeenCalled();
  });

  it("restarts a proven local same-workspace service only after a fresh idle receipt", async () => {
    const ops = shell();
    ops.read.mockResolvedValueOnce(running).mockResolvedValueOnce(idle);
    expect(await runtime.runLocalReceptorAction("restart", "/study", () => true, () => true, ops)).toEqual(running);
    expect(ops.read).toHaveBeenCalledTimes(2);
    expect(ops.stop).toHaveBeenCalledOnce();
    expect(ops.start).toHaveBeenCalledOnce();
  });
});

describe("mixed bindings are configuration only until atomic owner scope", () => {
  const binding = {
    binding_id: "binding", project_id: "project", cell_id: "cell", remote_device_id: "remote-device",
    remote_execution_root: "/srv/study", local_cell_workdir: "/local/study", local_evidence_subdir: "evidence/remote",
  };
  const hop = { target: "user@example.invalid", portText: "22", identity: "/key", knownHosts: "/known" };
  afterEach(() => vi.restoreAllMocks());

  it("keeps binding configuration visible while explicitly withholding mixed launch", () => {
    const html = renderToStaticMarkup(<bindings.BindingsPanel rawProfile={localProfile} />);
    expect(html).toContain("校验并保存");
    expect(html).toContain("原子");
    expect(html).toContain("混合启动暂未开放");
    expect(html).not.toContain("本机 Cell 目录（必须等于绑定授权的本机根");
    expect(html).not.toContain("令牌文件");
  });

  it.each(["0", "65536", ""])("rejects invalid hop port %s without deriving or starting anything", async (portText) => {
    const derive = vi.spyOn(ipc, "bindingDirectProfile");
    const launch = vi.spyOn(ipc, "startMixedReceptor");
    await expect(bindings.deriveBindingProfile(binding, { ...hop, portText })).rejects.toThrow("端口需在");
    expect(derive).not.toHaveBeenCalled();
    expect(launch).not.toHaveBeenCalled();
  });

  it("derives a valid explicit hop configuration without claiming connection or invoking mixed start", async () => {
    const derive = vi.spyOn(ipc, "bindingDirectProfile").mockResolvedValue('{"mode":"derived"}');
    const launch = vi.spyOn(ipc, "startMixedReceptor");
    expect(await bindings.deriveBindingProfile(binding, { ...hop, portText: "2202" })).toBe('{"mode":"derived"}');
    expect(derive).toHaveBeenCalledExactlyOnceWith(JSON.stringify(binding), hop.target, 2202, hop.identity, hop.knownHosts);
    expect(launch).not.toHaveBeenCalled();
  });
});
