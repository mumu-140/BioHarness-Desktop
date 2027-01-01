// Project-first navigation state: which Projects the operator opened, and how a Project's
// registered research lines up with its branches.
//
// Nothing here talks to the owner. `ConsoleArea` owns the calls; this module only keeps the
// renderer honest about three things:
// 1. The recent list is a convenience, never an authority — a root is only shown as a Project
//    after the owner confirmed it, and a stale entry that no longer resolves is dropped.
// 2. A research row without a branch is shown as "未登记到分支", not guessed into one.
// 3. Request order is deterministic (newest first, unknown timestamp last), so a refresh does
//    not reshuffle the list under the operator's pointer.

import type { CellView, CoreRequestView, ProjectRef } from "@bioharness/owner-contracts";

/** One row of the project switcher: a root the operator opened, or one the scan found. */
export interface KnownProject {
  readonly root: string;
  readonly store: string;
  readonly origin: "recent" | "scan";
}

const RECENT_KEY = "bh.recentProjects";
const RECENT_LIMIT = 12;

function readRaw(): string | null {
  try {
    return window.localStorage.getItem(RECENT_KEY);
  } catch {
    // A locked-down webview without storage is not an error: the list simply stays empty.
    return null;
  }
}

/** Recently opened Project roots, most recent first. */
export function recentProjectRoots(): readonly string[] {
  const raw = readRaw();
  if (raw === null) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    const seen = new Set<string>();
    const roots: string[] = [];
    for (const item of parsed) {
      if (typeof item !== "string") continue;
      const trimmed = item.trim();
      if (trimmed.length === 0 || seen.has(trimmed)) continue;
      seen.add(trimmed);
      roots.push(trimmed);
    }
    return roots;
  } catch {
    return [];
  }
}

/** Move `root` to the front of the recent list and persist it. */
export function rememberProject(root: string): readonly string[] {
  const trimmed = root.trim();
  if (trimmed.length === 0) {
    return recentProjectRoots();
  }
  const next = [trimmed, ...recentProjectRoots().filter((item) => item !== trimmed)].slice(
    0,
    RECENT_LIMIT,
  );
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Persisting is best effort; the current session still has the list in memory.
  }
  return next;
}

/**
 * Merge what the operator opened with what the scan found.
 *
 * Recent roots come first, because a human just touched them; a recent root that the scan also
 * returned keeps `origin: "recent"` and takes the scanned store. Order inside each group is
 * preserved so the list does not jump between refreshes.
 */
export function mergeProjects(
  recent: readonly string[],
  discovered: readonly ProjectRef[],
): readonly KnownProject[] {
  const scanned = new Map(discovered.map((project) => [project.root, project.store]));
  const seen = new Set<string>();
  const merged: KnownProject[] = [];
  for (const root of recent) {
    const store = scanned.get(root);
    merged.push({ root, store: store ?? "unknown", origin: "recent" });
    seen.add(root);
  }
  for (const project of discovered) {
    if (seen.has(project.root)) continue;
    merged.push({ root: project.root, store: project.store, origin: "scan" });
    seen.add(project.root);
  }
  return merged;
}

/** A branch (Cell) reduced to what the research list needs to attribute a request. */
export interface BranchRef {
  readonly cellId: string;
  readonly name: string;
  readonly requestIds: readonly string[];
}

/** One registered research line of the current Project. */
export interface ResearchRow {
  readonly requestId: string;
  readonly status: string | null;
  readonly question: string | null;
  readonly updatedAt: string | null;
  readonly cellId: string | null;
  readonly cellName: string | null;
}

function timestampOf(value: string | null): number | null {
  if (value === null) return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

/**
 * Attribute each registered request to the branch that owns it.
 *
 * A request no branch lists stays unattributed: it is still worth showing (Core recorded it),
 * but the row must not imply a branch it does not have. Order: newest first, unknown last,
 * ties broken by id so the list is stable.
 */
export function researchRows(
  requests: readonly CoreRequestView[],
  branches: readonly BranchRef[],
): readonly ResearchRow[] {
  const owner = new Map<string, BranchRef>();
  for (const branch of branches) {
    for (const requestId of branch.requestIds) {
      owner.set(requestId, branch);
    }
  }
  const rows = requests.map((request) => {
    const branch = owner.get(request.requestId) ?? null;
    return {
      requestId: request.requestId,
      status: request.status,
      question: request.question,
      updatedAt: request.updatedAt,
      cellId: branch?.cellId ?? null,
      cellName: branch?.name ?? null,
    };
  });
  return [...rows].sort((left, right) => {
    const leftAt = timestampOf(left.updatedAt);
    const rightAt = timestampOf(right.updatedAt);
    if (leftAt !== null && rightAt !== null && leftAt !== rightAt) return rightAt - leftAt;
    if (leftAt === null && rightAt !== null) return 1;
    if (leftAt !== null && rightAt === null) return -1;
    return left.requestId.localeCompare(right.requestId);
  });
}

/** Absence of ownership is meaningful only when every Cell detail was read and
 * every Request has at most one authoritative branch. Never offer archive on incomplete data. */
export function verifiedResearchRows(
  cells: readonly CellView[],
  branches: readonly BranchRef[],
  requests: readonly CoreRequestView[] | null,
): readonly ResearchRow[] | null {
  if (requests === null || selectEntryCell(cells) === null || branches.length !== cells.length) return null;
  const remaining = new Set(cells.map((cell) => cell.cellId));
  const owned = new Set<string>();
  for (const branch of branches) {
    if (!remaining.delete(branch.cellId)) return null;
    for (const id of branch.requestIds) {
      if (owned.has(id)) return null;
      owned.add(id);
    }
  }
  if (new Set(requests.map((request) => request.requestId)).size !== requests.length) return null;
  return researchRows(requests, branches);
}

/** The row that should be open when a Project is entered: newest registered research. */
export function newestRow(rows: readonly ResearchRow[]): ResearchRow | null {
  return rows[0] ?? null;
}

/** Projects validates one complete tree rooted at the entry Cell. Do not infer it from
 * list order, ambiguous records, an orphan, or a cycle. Only use public owner Cell rows. */
export function selectEntryCell(cells: readonly CellView[]): CellView | null {
  const roots = cells.filter((cell) => cell.parentCellId === null);
  if (roots.length !== 1) return null;
  const entry = roots[0]!;
  const byId = new Map(cells.map((cell) => [cell.cellId, cell]));
  if (byId.size !== cells.length || cells.some((cell) => cell.projectId !== entry.projectId)) return null;
  const children = new Map<string, string[]>();
  for (const cell of cells) {
    if (cell.parentCellId === null) continue;
    if (!byId.has(cell.parentCellId)) return null;
    const siblings = children.get(cell.parentCellId) ?? [];
    siblings.push(cell.cellId);
    children.set(cell.parentCellId, siblings);
  }
  const seen = new Set<string>();
  const stack = [entry.cellId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (seen.has(id)) return null;
    seen.add(id);
    for (const child of children.get(id) ?? []) stack.push(child);
  }
  return seen.size === cells.length ? entry : null;
}

export function projectDataForRefresh<T extends { readonly root: string }>(
  previous: T | null, root: string,
): T | null {
  return previous?.root === root ? previous : null;
}

/** View and transient loading state are not conversation identity. */
export function workbenchScopeKey(root: string | null, mode: "chat" | "research", cellId: string | null, chatGeneration: number): string {
  return JSON.stringify([root, mode, mode === "research" ? cellId : null, mode === "chat" ? chatGeneration : 0]);
}

export function sessionsForProject<T extends { readonly root: string }>(sessions: readonly T[], root: string | null): readonly T[] {
  return root === null ? [] : sessions.filter((session) => session.root === root);
}
