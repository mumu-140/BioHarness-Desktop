import { describe, expect, it } from "vitest";

import { parseLocalProbe } from "./localProbe.js";

describe("parseLocalProbe", () => {
  it("keeps a missing CLI missing instead of upgrading it to ready", () => {
    const view = parseLocalProbe(
      JSON.stringify({
        programs: [
          { program: "bh-project", ok: true, detail: "" },
          { program: "bh-receptor", ok: false, detail: "无法启动 bh-receptor：No such file" },
        ],
      }),
    );
    expect(view.programs).toHaveLength(2);
    expect(view.programs[0]?.ok).toBe(true);
    expect(view.programs[1]?.ok).toBe(false);
    expect(view.programs[1]?.detail).toContain("No such file");
  });

  it("refuses a payload with no programs array", () => {
    expect(() => parseLocalProbe(JSON.stringify({ ok: true }))).toThrow(/programs/);
    expect(() => parseLocalProbe("<html>")).toThrow(/JSON/);
  });

  it("refuses an entry whose ok flag is not a boolean", () => {
    expect(() =>
      parseLocalProbe(JSON.stringify({ programs: [{ program: "bh-mod", ok: "yes", detail: "" }] })),
    ).toThrow(/ok/);
  });
});
