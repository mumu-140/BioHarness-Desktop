import { describe, expect, it } from "vitest";

import type { CellView, CoreRequestView } from "@bioharness/owner-contracts";

import { mergeProjects, newestRow, researchRows, verifiedResearchRows, selectEntryCell, projectDataForRefresh, workbenchScopeKey, sessionsForProject, type BranchRef } from "./projects.js";

function request(
  requestId: string,
  updatedAt: string | null,
  status: string | null = "OPEN",
): CoreRequestView {
  return { requestId, status, updatedAt, question: `${requestId} 的问题` };
}

describe("mergeProjects", () => {
  it("puts recent roots first and de-duplicates against the scan", () => {
    const merged = mergeProjects(
      ["/ws/B", "/ws/A"],
      [
        { root: "/ws/A", store: "sqlite" },
        { root: "/ws/C", store: "sqlite" },
      ],
    );
    expect(merged.map((item) => item.root)).toEqual(["/ws/B", "/ws/A", "/ws/C"]);
    expect(merged[1]).toEqual({ root: "/ws/A", store: "sqlite", origin: "recent" });
    expect(merged[0]?.store).toBe("unknown");
    expect(merged[2]?.origin).toBe("scan");
  });

  it("keeps discovery order for scanned roots and scans nothing twice", () => {
    const merged = mergeProjects(
      [],
      [
        { root: "/ws/Z", store: "sqlite" },
        { root: "/ws/Z", store: "sqlite" },
      ],
    );
    expect(merged).toHaveLength(1);
    expect(merged[0]?.origin).toBe("scan");
  });
});

describe("researchRows", () => {
  const branches: readonly BranchRef[] = [
    { cellId: "c1", name: "主分支", requestIds: ["sci-1"] },
    { cellId: "c2", name: "肽段筛选", requestIds: ["sci-2"] },
  ];

  it("attributes a request to the branch that lists it and leaves the rest unattributed", () => {
    const rows = researchRows([request("sci-1", "2026-12-26T09:00:00Z"), request("sci-9", null)], branches);
    expect(rows.map((row) => [row.requestId, row.cellId])).toEqual([
      ["sci-1", "c1"],
      ["sci-9", null],
    ]);
    expect(rows[1]?.cellName).toBeNull();
  });

  it("orders newest first with unknown timestamps last and ids for ties", () => {
    const rows = researchRows(
      [
        request("sci-old", "2026-12-20T00:00:00Z"),
        request("sci-none", null),
        request("sci-new", "2026-12-27T00:00:00Z"),
        request("sci-tie-a", "2026-12-25T00:00:00Z"),
        request("sci-tie-b", "2026-12-25T00:00:00Z"),
      ],
      branches,
    );
    expect(rows.map((row) => row.requestId)).toEqual([
      "sci-new",
      "sci-tie-a",
      "sci-tie-b",
      "sci-old",
      "sci-none",
    ]);
  });

  it("treats an unparsable timestamp as unknown instead of dropping the row", () => {
    const rows = researchRows([request("sci-x", "not-a-date"), request("sci-y", "2026-12-27T00:00:00Z")], []);
    expect(rows.map((row) => row.requestId)).toEqual(["sci-y", "sci-x"]);
  });

  it("returns null when a Project has no registered research", () => {
    expect(newestRow([])).toBeNull();
  });
});


describe("workbench owner scope", () => {
  const cell = (id: string, parentCellId: string | null, projectId = "p"): CellView => ({
    cellId: id, projectId, name: id, question: null, parentCellId, recordCount: 0,
  });

  it("never treats an unread or multiply owned Request as unbound", () => {
    const cells = [cell("entry", null), cell("child", "entry")];
    const entry = { cellId: "entry", name: "entry", requestIds: ["r1"] };
    const child = { cellId: "child", name: "child", requestIds: [] };
    const requests = [request("r1", null), request("r2", null)];
    expect(verifiedResearchRows(cells, [entry], requests)).toBeNull();
    expect(verifiedResearchRows(cells, [entry, { ...child, requestIds: ["r1"] }], requests)).toBeNull();
    expect(verifiedResearchRows(cells, [entry, child], null)).toBeNull();
    expect(verifiedResearchRows(cells, [entry, child], requests)?.map((row) => row.cellId)).toEqual(["entry", null]);
  });

  it("uses the owner's unique tree root, never the first row", () => {
    expect(selectEntryCell([cell("child", "entry"), cell("entry", null)])?.cellId).toBe("entry");
  });

  it("does not infer an entry from incomplete, cyclic, ambiguous or mixed-project Cells", () => {
    expect(selectEntryCell([cell("a", null), cell("b", null)])).toBeNull();
    expect(selectEntryCell([cell("a", null), cell("b", "missing")])).toBeNull();
    expect(selectEntryCell([cell("a", null), cell("b", "c"), cell("c", "b")])).toBeNull();
    expect(selectEntryCell([cell("a", null), cell("b", "a", "other")])).toBeNull();
    expect(selectEntryCell([])).toBeNull();
  });

  it("retains the same project's last good snapshot during refresh, never another project", () => {
    const snapshot = { root: "/ws/A", cells: [cell("entry", null)] };
    expect(projectDataForRefresh(snapshot, "/ws/A")).toBe(snapshot);
    expect(projectDataForRefresh(snapshot, "/ws/B")).toBeNull();
  });

  it("separates explicit chat intents and research branches without depending on view selection", () => {
    expect(workbenchScopeKey("/ws/A", "chat", null, 1)).not.toBe(workbenchScopeKey("/ws/A", "chat", null, 2));
    expect(workbenchScopeKey("/ws/A", "research", "c1", 1)).toBe(workbenchScopeKey("/ws/A", "research", "c1", 2));
    expect(workbenchScopeKey("/ws/A", "research", "c1", 1)).not.toBe(workbenchScopeKey("/ws/A", "research", "c2", 1));
    expect(workbenchScopeKey("/ws/A", "chat", null, 1)).not.toBe(workbenchScopeKey("/ws/B", "chat", null, 1));
  });

  it("only displays or opens sessions for the selected workspace", () => {
    const sessions = [{ id: "a", root: "/ws/A" }, { id: "b", root: "/ws/B" }];
    expect(sessionsForProject(sessions, "/ws/A")).toEqual([sessions[0]]);
    expect(sessionsForProject(sessions, null)).toEqual([]);
  });
});
