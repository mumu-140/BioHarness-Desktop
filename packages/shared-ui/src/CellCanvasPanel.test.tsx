import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { CellCanvasPanel } from "./CellCanvasPanel.js";
import type { CellCanvasView } from "./CellCanvasPanel.js";

const BASE: CellCanvasView = {
  cellId: "cell-1",
  name: "示例 Cell",
  question: "问题",
  purpose: null,
  scope: "范围",
  expectedDelivery: null,
  parentCellId: null,
  workdir: null,
};

describe("CellCanvasPanel", () => {
  it("marks every unset intent field as unstated", () => {
    const html = renderToStaticMarkup(createElement(CellCanvasPanel, { cell: BASE }));
    expect(html).toContain("问题");
    expect(html.match(/未声明/g)?.length).toBe(2);
    expect(html).toContain("owner intent.expected_delivery 为空");
  });

  it("labels a parentless cell as the entry branch", () => {
    const html = renderToStaticMarkup(createElement(CellCanvasPanel, { cell: BASE }));
    expect(html).toContain("入口分支");
  });

  it("does not claim a delivery when the owner declared none", () => {
    const html = renderToStaticMarkup(
      createElement(CellCanvasPanel, {
        cell: { ...BASE, expectedDelivery: "候选肽段清单" },
      }),
    );
    expect(html).toContain("候选肽段清单");
    expect(html.match(/未声明/g)?.length).toBe(1);
  });
});
