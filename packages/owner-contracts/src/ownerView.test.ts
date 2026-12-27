import { describe, expect, it } from "vitest";

import {
  locationOf,
  parseCellViews,
  parseDiscoveryView,
  parseLocateAnswer,
  parseProjectInit,
} from "./ownerView.js";

describe("parseDiscoveryView", () => {
  it("keeps projects and scan errors verbatim", () => {
    const view = parseDiscoveryView(
      JSON.stringify({
        projects: [{ root: "/srv/owner/workspace/PPGR", store: "sqlite" }],
        scanErrors: [["/srv/owner/elsewhere", "permission denied"]],
      }),
    );
    expect(view.projects).toEqual([{ root: "/srv/owner/workspace/PPGR", store: "sqlite" }]);
    expect(view.scanErrors).toEqual([["/srv/owner/elsewhere", "permission denied"]]);
  });

  it("defaults missing scanErrors to empty instead of failing", () => {
    const view = parseDiscoveryView(JSON.stringify({ projects: [] }));
    expect(view.projects).toEqual([]);
    expect(view.scanErrors).toEqual([]);
  });

  it("rejects a project without a root", () => {
    expect(() => parseDiscoveryView(JSON.stringify({ projects: [{ store: "sqlite" }] }))).toThrow(
      /projects\[0\]\.root/,
    );
  });

  it("rejects non-JSON and non-object payloads", () => {
    expect(() => parseDiscoveryView("not json")).toThrow(/不是合法 JSON/);
    expect(() => parseDiscoveryView("[]")).toThrow(/不是对象/);
  });
});

describe("parseCellViews", () => {
  const CELL = {
    cellId: "8463ab34-977d-4404-bad5-69b5d6186de4",
    projectId: "cc60a550-b673-482e-9fa3-73a9ff3c924b",
    name: "PPGR 肽段筛选",
    question: "哪些肽段可被富集？",
    parentCellId: null,
    recordCount: 2,
    hasHandoff: false,
  };

  it("maps the fields the shell renders", () => {
    const [cell] = parseCellViews(JSON.stringify([CELL]));
    expect(cell?.name).toBe("PPGR 肽段筛选");
    expect(cell?.question).toBe("哪些肽段可被富集？");
    expect(cell?.recordCount).toBe(2);
  });

  it("treats a blank question as unknown, not as empty text", () => {
    const [cell] = parseCellViews(JSON.stringify([{ ...CELL, question: "" }]));
    expect(cell?.question).toBeNull();
  });

  it("keeps the owner's parent edge and defaults a missing one to null", () => {
    const [child] = parseCellViews(JSON.stringify([{ ...CELL, parentCellId: "root-cell" }]));
    expect(child?.parentCellId).toBe("root-cell");
    const [legacy] = parseCellViews(
      JSON.stringify([{ ...CELL, parentCellId: undefined }]),
    );
    expect(legacy?.parentCellId).toBeNull();
  });

  it("rejects a parent edge that is neither a string nor null", () => {
    expect(() =>
      parseCellViews(JSON.stringify([{ ...CELL, parentCellId: 7 }])),
    ).toThrow(/parentCellId/);
  });

  it("rejects a cell without a name", () => {
    expect(() => parseCellViews(JSON.stringify([{ ...CELL, name: undefined }]))).toThrow(
      /cells\[0\]\.name/,
    );
  });
});

describe("parseLocateAnswer", () => {
  it("keeps the owner's nearest Project root verbatim", () => {
    expect(parseLocateAnswer('{"found": true, "root": "/private/tmp/ws/alpha"}')).toEqual({
      found: true,
      root: "/private/tmp/ws/alpha",
    });
  });

  it("keeps an empty root when the answer says so", () => {
    expect(parseLocateAnswer('{"found": false}')).toEqual({ found: false, root: null });
  });

  it("refuses a found answer without a root", () => {
    expect(() => parseLocateAnswer('{"found": true}')).toThrow(/locate.root/);
  });
});

describe("parseProjectInit", () => {
  it("requires every field the shell continues with", () => {
    const raw =
      '{"projectId": "p1", "name": "肽段筛选", "workspaceRoot": "/w/alpha", "entryCellId": "c1"}';
    expect(parseProjectInit(raw)).toEqual({
      projectId: "p1",
      name: "肽段筛选",
      workspaceRoot: "/w/alpha",
      entryCellId: "c1",
    });
    expect(() => parseProjectInit('{"projectId": "p1", "name": "x", "workspaceRoot": "/w"}')).toThrow(
      /entryCellId/,
    );
  });
});

describe("locationOf", () => {
  it("folds 'inside a Project' into the Project", () => {
    expect(locationOf({ found: true, root: "/w/alpha" })).toEqual({
      kind: "project",
      root: "/w/alpha",
    });
    expect(locationOf({ found: false, root: null })).toEqual({ kind: "plain" });
  });
});
