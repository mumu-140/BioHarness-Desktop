import { describe, expect, it } from "vitest";

import { parseCellDetail, parseRecordDocument, shortDigest } from "./cellDetail.js";

const DETAIL = JSON.stringify({
  cellId: "cell-1",
  projectId: "proj-1",
  name: "示例 Cell",
  question: "问题",
  purpose: null,
  scope: "   ",
  expectedDelivery: null,
  parentCellId: null,
  workdir: "/srv/owner/workspace/PPGR",
  capabilityRefs: ["bh-mod-demo"],
  requestIds: [],
  sessionRefs: [],
  recordRefs: [
    { recordId: "rec-1", sha256: "a".repeat(64) },
    { recordId: "rec-2", sha256: "b".repeat(64) },
  ],
  hasHandoff: false,
});

describe("parseCellDetail", () => {
  it("keeps every unset intent field null instead of inventing a value", () => {
    const view = parseCellDetail(DETAIL);
    expect(view.name).toBe("示例 Cell");
    expect(view.question).toBe("问题");
    expect(view.purpose).toBeNull();
    // 空白 scope 必须归一成 null，不能渲染成已声明
    expect(view.scope).toBeNull();
    expect(view.expectedDelivery).toBeNull();
    expect(view.capabilityRefs).toEqual(["bh-mod-demo"]);
    expect(view.recordRefs).toHaveLength(2);
    expect(view.recordRefs[1]?.recordId).toBe("rec-2");
    expect(view.hasHandoff).toBe(false);
  });

  it("refuses a detail without record refs instead of inventing zero", () => {
    expect(() => parseCellDetail(JSON.stringify({ cellId: "c" }))).toThrow(/recordRefs/);
  });

  it("refuses a digest that is not a string", () => {
    const broken = JSON.parse(DETAIL) as { recordRefs: { sha256: unknown }[] };
    broken.recordRefs[0]!.sha256 = 42;
    expect(() => parseCellDetail(JSON.stringify(broken))).toThrow(/sha256/);
  });
});

describe("parseRecordDocument", () => {
  it("parses the bridge's normalised record", () => {
    const raw = JSON.stringify({ recordId: "rec-1", sha256: "c".repeat(64), text: "记录正文" });
    const view = parseRecordDocument(raw);
    expect(view.recordId).toBe("rec-1");
    expect(view.text).toBe("记录正文");
  });

  it("refuses the owner's raw shape so the two sides cannot drift silently", () => {
    const raw = JSON.stringify({
      ref: { cell_id: "c", record_id: "rec-1", sha256: "c" },
      text: "记录正文",
    });
    expect(() => parseRecordDocument(raw)).toThrow(/规范化/);
  });

  it("refuses a record document with empty text", () => {
    const raw = JSON.stringify({ recordId: "rec-1", sha256: "c", text: "" });
    expect(() => parseRecordDocument(raw)).toThrow(/text/);
  });
});

describe("shortDigest", () => {
  it("shortens for display without changing the value it was given", () => {
    const digest = "546acfc3bc692b88b7cfe7cc1f66defa038a45b6eab1fab86cfb50dc4808e60b";
    expect(shortDigest(digest)).toBe("546acfc3bc69…");
    expect(shortDigest("abc")).toBe("abc");
  });
});
