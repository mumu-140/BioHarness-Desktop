import { describe, expect, it } from "vitest";

import { CAPABILITY_AREAS, checkProfile, readOwnerValue, toBridgeJson } from "./index.js";

describe("checkProfile", () => {
  it("accepts a minimal local profile", () => {
    const result = checkProfile({ id: "local-1", displayName: "  本机 ", transport: "local" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.profile.displayName).toBe("本机");
    }
  });

  it("rejects an id with uppercase letters", () => {
    const result = checkProfile({ id: "Local", displayName: "x", transport: "local" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.field).toBe("id");
      expect(result.message).toContain("小写字母");
    }
  });

  it("ignores ssh-only fields for local profiles", () => {
    const result = checkProfile({ id: "a", displayName: "x", transport: "local", sshPort: 2222 });
    expect(result.ok).toBe(true);
    expect(JSON.parse(toBridgeJson({ id: "a", displayName: "x", transport: "local" }))).toEqual({
      id: "a",
      display_name: "x",
      transport: "local",
    });
  });

  it("rejects a relative identity path", () => {
    const result = checkProfile({
      id: "a",
      displayName: "x",
      transport: "ssh",
      host: "h.example.org",
      identityFile: "keys/id",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.field).toBe("identityFile");
    }
  });

  it("rejects an out-of-range port", () => {
    const result = checkProfile({
      id: "a",
      displayName: "x",
      transport: "ssh",
      host: "h",
      sshPort: 70000,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.field).toBe("sshPort");
    }
  });
});

describe("toBridgeJson", () => {
  it("emits snake_case keys and omits empty optional fields", () => {
    const json = toBridgeJson({
      id: "srv",
      displayName: "服务器",
      transport: "ssh",
      host: "bh.example.org",
      sshPort: 2222,
      user: "   ",
    });
    expect(JSON.parse(json)).toEqual({
      id: "srv",
      display_name: "服务器",
      transport: "ssh",
      host: "bh.example.org",
      ssh_port: 2222,
    });
  });
});

describe("readOwnerValue", () => {
  it("keeps unknown when the owner value is absent", () => {
    expect(readOwnerValue(undefined, (s) => s)).toEqual({ known: false });
  });

  it("keeps unknown when parsing fails", () => {
    expect(readOwnerValue("nope", () => undefined)).toEqual({ known: false });
  });

  it("returns the parsed value when known", () => {
    expect(readOwnerValue("7", Number)).toEqual({ known: true, value: 7 });
  });
});

describe("capability areas", () => {
  it("covers the six science views plus shell surfaces, each exactly once", () => {
    const ids = CAPABILITY_AREAS.map((area) => area.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([
      "console",
      "canvas",
      "workflow",
      "dialogue",
      "trace",
      "evidence",
      "capabilities",
      "host",
      "settings",
    ]);
  });
});

describe("local transport profiles", () => {
  it("accepts a local profile with an absolute bin directory on POSIX or Windows", () => {
    for (const localBinDir of [
      "/opt/bioharness/venv/bin",
      "D:\\apps\\BioHarness\\engine\\bh-engine",
      "C:/apps/BioHarness/engine/bh-engine",
      "\\\\server\\share\\bh-engine",
      "\\\\?\\C:\\apps\\BioHarness\\engine\\bh-engine",
    ]) {
      const check = checkProfile({
        id: "here",
        displayName: "本机",
        transport: "local",
        localBinDir,
      });
      expect(check.ok, localBinDir).toBe(true);
    }
  });

  it("accepts a Windows absolute identity path for SSH profiles", () => {
    const check = checkProfile({
      id: "srv",
      displayName: "远端宿主",
      transport: "ssh",
      host: "h.example.org",
      identityFile: "C:\\Users\\user\\.ssh\\id_ed25519",
    });
    expect(check.ok).toBe(true);
  });

  it("refuses relative, bare-drive, control-char, or traversing bin directories", () => {
    for (const localBinDir of [
      "bin",
      "C:",
      "C:relative\\bin",
      "\\\\server",
      "/opt/../etc",
      "C:\\opt\\..\\etc",
      "D:\\apps\\bh\nengine",
    ]) {
      const check = checkProfile({ id: "here", displayName: "本机", transport: "local", localBinDir });
      expect(check.ok, localBinDir).toBe(false);
      if (!check.ok) {
        expect(check.field).toBe("localBinDir");
      }
    }
  });

  it("sends local_bin_dir to the bridge and never sends ssh fields for local", () => {
    const body = JSON.parse(
      toBridgeJson({
        id: "here",
        displayName: " 本机 ",
        transport: "local",
        localBinDir: " /opt/bin ",
        host: "ignored.example.org",
      }),
    ) as Record<string, unknown>;
    expect(body["local_bin_dir"]).toBe("/opt/bin");
    expect(body["host"]).toBeUndefined();
    expect(body["transport"]).toBe("local");
    expect(body["display_name"]).toBe("本机");
  });
});
