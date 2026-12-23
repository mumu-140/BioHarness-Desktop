import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { EvidencePanel } from "./EvidencePanel.js";
import type { EvidencePanelProps } from "./EvidencePanel.js";

const DIGEST = "546acfc3bc692b88b7cfe7cc1f66defa038a45b6eab1fab86cfb50dc4808e60b";

function render(overrides: Partial<EvidencePanelProps> = {}): string {
  return renderToStaticMarkup(
    createElement(EvidencePanel, {
      records: [{ recordId: "rec-1", sha256: DIGEST }],
      readings: [],
      busyRecordId: null,
      onVerify: () => undefined,
      ...overrides,
    }),
  );
}

describe("EvidencePanel", () => {
  it("keeps an unread record neutral, never green", () => {
    const html = render();
    expect(html).toContain('data-tone="unverified"');
    expect(html).toContain("未校验");
    expect(html).not.toContain('data-tone="ok"');
  });

  it("shows the owner text once the digest is accepted", () => {
    const html = render({ readings: [{ recordId: "rec-1", status: "ok", detail: "记录正文" }] });
    expect(html).toContain('data-tone="ok"');
    expect(html).toContain("摘要一致");
    expect(html).toContain("记录正文");
  });

  it("keeps a refused read visible instead of hiding the failure", () => {
    const html = render({
      readings: [
        { recordId: "rec-1", status: "refused", detail: "supplied SHA256 differs" },
      ],
    });
    expect(html).toContain('data-tone="refused"');
    expect(html).toContain("读取被拒");
    expect(html).toContain("supplied SHA256 differs");
  });

  it("renders an empty record list without placeholder evidence", () => {
    const html = render({ records: [] });
    expect(html).toContain("没有登记任何记录");
  });

  it("disables the button while a read is in flight", () => {
    const html = render({ busyRecordId: "rec-1" });
    expect(html).toContain("校验中…");
    expect(html).toContain("disabled");
  });
});
