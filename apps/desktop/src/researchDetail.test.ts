import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ResearchPage } from "./ResearchPage.js";
import { describe, expect, it } from "vitest";
import type {
  CellDetailView,
  CoreNowGuidance,
  CoreNowRefusal,
  CoreRequestView,
} from "@bioharness/owner-contracts";
import {
  actionLabel,
  deliveryLine,
  evidenceRows,
  evidenceScope,
  gapsOf,
  guidanceOf,
  nextStepText,
  phaseLabel,
  refusalOf,
  researchTitle,
  reviewLine,
  statusLabel,
} from "./researchDetail.js";

const request: CoreRequestView = {
  requestId: "sci-20261227-aaaaaa",
  status: "OPEN",
  updatedAt: "2026-12-27T10:00:00+08:00",
  question: "这批 18S 序列里能否稳定区分两个属？",
};

const guidance: CoreNowGuidance = {
  ok: true,
  phase: "evidence",
  action: "core.deliver",
  mustNotStop: false,
  instruction: "证据已齐，交给 Core 交付。",
  tool: "core_deliver",
  review: {
    plan: "p1",
    stepsWithWork: 3,
    stepsReviewed: 2,
    stepsUnreviewed: ["s3"],
    delivery: "deliverable.md",
  },
  disclosure: null,
  concerns: [],
};

const refusal: CoreNowRefusal = {
  ok: false,
  code: "UNKNOWN_REQUEST",
  message: "Core 不认识这个 request_id",
  problems: [{ field: "request_id", problem: "未登记", fix: "先 request link" }],
  knownRequestIds: ["sci-20261227-bbbbbb"],
};

function cell(overrides: Partial<CellDetailView> = {}): CellDetailView {
  return {
    cellId: "cell-1",
    projectId: "proj-1",
    name: "G18 登记演示",
    question: "两个属能否分开",
    purpose: null,
    scope: null,
    expectedDelivery: null,
    parentCellId: null,
    workdir: null,
    capabilityRefs: [],
    requestIds: [request.requestId],
    sessionRefs: [],
    recordRefs: [],
    hasHandoff: false,
    ...overrides,
  };
}

describe("研究详情的措辞", () => {
  it("原问题缺失时明说，不用 id 冒充问题", () => {
    expect(researchTitle(request)).toBe("这批 18S 序列里能否稳定区分两个属？");
    expect(researchTitle({ ...request, question: null })).toBe("Core 未记录原问题");
    expect(researchTitle(null)).toBe("Core 未记录原问题");
  });

  it("状态缺省写「未记录」而不是猜 OPEN", () => {
    expect(statusLabel(request)).toBe("请求开放（OPEN）");
    expect(statusLabel({ ...request, status: "DELIVERED" })).toBe("已交付（DELIVERED）");
    expect(statusLabel({ ...request, status: "ABANDONED" })).toBe("已放弃（ABANDONED）");
    expect(statusLabel({ ...request, status: null })).toBe("状态未记录");
  });

  it("阶段只搬 Core 的话，拒答要带上 code", () => {
    expect(phaseLabel(guidance)).toBe("evidence");
    expect(phaseLabel(refusal)).toBe("Core 拒答（UNKNOWN_REQUEST）");
    expect(phaseLabel(null)).toBe("Core 状态未读取");
    expect(actionLabel(guidance)).toBe("core.deliver");
    expect(actionLabel(refusal)).toBeNull();
  });

  it("下一步用 Core 的 instruction；拒答时用它的 message", () => {
    expect(nextStepText(guidance)).toBe("证据已齐，交给 Core 交付。");
    expect(nextStepText(refusal)).toBe("Core 不认识这个 request_id");
    expect(nextStepText(null)).toContain("不代表可以继续");
    expect(guidanceOf(guidance)).toBe(guidance);
    expect(guidanceOf(refusal)).toBeNull();
    expect(refusalOf(refusal)).toBe(refusal);
    expect(refusalOf(guidance)).toBeNull();
  });

  it("评审摘要把待评审步骤列出来，不四舍五入", () => {
    expect(reviewLine(guidance.review)).toBe(
      "3 个步骤有产出 · 2 个已评审 · 1 个待评审（s3）",
    );
    expect(reviewLine({ ...guidance.review!, stepsUnreviewed: [] })).toContain("没有待评审步骤");
    expect(reviewLine(null)).toBe("Core 未发布评审摘要。");
  });

  it("交付与证据只搬分支声明，空就写未声明", () => {
    expect(deliveryLine(cell())).toBe("未声明交付物");
    expect(deliveryLine(cell({ expectedDelivery: "deliverable.md" }))).toBe("deliverable.md");
    expect(deliveryLine(null)).toBe("还没读到分支声明。");
    const refs = [{ recordId: "r1", sha256: "a".repeat(64) }];
    expect(evidenceRows(cell({ recordRefs: refs }))).toEqual(refs);
    expect(evidenceRows(null)).toEqual([]);
  });

  it("证据归属只在分支真的登记了本研究时才说「本研究」", () => {
    expect(evidenceScope(cell(), request.requestId)).toBe("本研究的证据（分支登记）");
    expect(evidenceScope(cell(), "sci-20261227-cccccc")).toBe("分支证据");
    expect(evidenceScope(null, request.requestId)).toBe("分支证据");
  });

  it("缺口清单把没读到的东西一次说清", () => {
    expect(gapsOf(guidance, cell(), request)).toEqual([
      "交付物声明",
      "证据",
      "交接文档",
    ]);
    expect(gapsOf(null, null, null)).toEqual([
      "原问题",
      "Core 阶段",
      "分支声明",
      "证据",
    ]);
    expect(
      gapsOf(null, cell({ expectedDelivery: "x.md", hasHandoff: true }), {
        ...request,
        question: null,
      }),
    ).toEqual(["原问题", "Core 阶段", "证据"]);
  });
});

it("keeps research detail read-only and routes execution to the single workbench", () => {
  const html = renderToStaticMarkup(createElement(ResearchPage, {
    rawProfile: '{"id":"remote","transport":"ssh","display_name":"Remote","host":"example.invalid"}',
    root: "/owner/project", request, cellId: "cell-a", cellName: "A",
    onBack: () => undefined, onOpenWorkflow: () => undefined,
  }));
  expect(html).not.toContain("<textarea");
  expect(html).toContain("进入分支工作台");
});
