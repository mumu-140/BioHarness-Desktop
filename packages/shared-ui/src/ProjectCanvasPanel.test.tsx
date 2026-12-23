import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ProjectCanvasPanel } from "./ProjectCanvasPanel.js";

const NODES = [
  { cellId: "root", name: "PPGR 肽段筛选", parentCellId: null },
  { cellId: "child", name: "子分支", parentCellId: "root" },
  { cellId: "orphan", name: "父节点丢失的分支", parentCellId: "missing" },
];

describe("ProjectCanvasPanel", () => {
  it("nests a child under its parent by depth", () => {
    const html = renderToStaticMarkup(
      createElement(ProjectCanvasPanel, {
        nodes: NODES.slice(0, 2),
        selectedCellId: "child",
        gaps: ["G42"],
        onSelect: () => undefined,
      }),
    );
    expect(html).toContain('data-depth="0"');
    expect(html).toContain('data-depth="1"');
    expect(html).toContain('data-selected="true"');
  });

  it("declares G42 instead of inventing cross-cell edges", () => {
    const html = renderToStaticMarkup(
      createElement(ProjectCanvasPanel, {
        nodes: NODES.slice(0, 2),
        selectedCellId: null,
        gaps: ["G42"],
        onSelect: () => undefined,
      }),
    );
    expect(html).toContain("UNAVAILABLE (G42)");
  });

  it("keeps a cell whose parent is missing visible, and flags it", () => {
    const html = renderToStaticMarkup(
      createElement(ProjectCanvasPanel, {
        nodes: NODES,
        selectedCellId: null,
        gaps: [],
        onSelect: () => undefined,
      }),
    );
    expect(html.match(/data-testid="canvas-node"/g)?.length).toBe(3);
    expect(html).toContain('data-testid="canvas-orphans"');
  });

  it("says the project has no cells instead of drawing an empty graph", () => {
    const html = renderToStaticMarkup(
      createElement(ProjectCanvasPanel, {
        nodes: [],
        selectedCellId: null,
        gaps: [],
        onSelect: () => undefined,
      }),
    );
    expect(html).toContain('data-testid="canvas-empty"');
  });
});
