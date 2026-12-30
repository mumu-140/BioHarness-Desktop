import type { ReactElement } from "react";

export interface CanvasNodeView {
  readonly cellId: string;
  readonly name: string;
  readonly parentCellId: string | null;
}

export interface ProjectCanvasPanelProps {
  readonly nodes: readonly CanvasNodeView[];
  readonly selectedCellId: string | null;
  readonly gaps: readonly string[];
  readonly onSelect: (cellId: string) => void;
}

/**
 * Project Canvas: the Cell tree exactly as the owner reported it.
 *
 * Only `parent` edges exist in the owner contract, so that is all the graph draws. Cross-Cell
 * dependency edges are an unclosed upstream gap (`G42`) and are declared as such rather than
 * inferred from names or ordering.
 */
export function ProjectCanvasPanel({
  nodes,
  selectedCellId,
  gaps,
  onSelect,
}: ProjectCanvasPanelProps): ReactElement {
  const ids = new Set(nodes.map((node) => node.cellId));
  const orphans = nodes.filter(
    (node) => node.parentCellId !== null && !ids.has(node.parentCellId),
  );
  const ordered = flatten(nodes);

  return (
    <div data-testid="canvas-panel">
      {gaps.length === 0 ? null : (
        <p
          data-testid="canvas-gaps"
          className="mb-3 rounded-lg border border-dashed border-amber-300 bg-[var(--bh-warn-soft)] px-3 py-2 text-[11px] text-amber-900"
        >
          画布只画 owner 给出的 `parent` 边；跨 Cell 依存边
          {gaps.map((gap) => (
            <span key={gap} className="ml-1 rounded bg-[var(--bh-surface)]/70 px-1.5 py-0.5 font-mono">
              UNAVAILABLE ({gap})
            </span>
          ))}
        </p>
      )}

      {ordered.length === 0 ? (
        <p data-testid="canvas-empty" className="text-xs text-[var(--bh-ink-mute)]">
          这个 Project 还没有 Cell。
        </p>
      ) : (
        <ul data-testid="canvas-nodes" className="space-y-1">
          {ordered.map(({ node, depth }) => (
            <li key={node.cellId} style={{ paddingLeft: `${String(depth * 14)}px` }}>
              <button
                type="button"
                data-testid="canvas-node"
                data-cell-id={node.cellId}
                data-selected={node.cellId === selectedCellId ? "true" : "false"}
                data-depth={depth}
                onClick={() => {
                  onSelect(node.cellId);
                }}
                className={`w-full rounded border px-2 py-1 text-left text-xs ${
                  node.cellId === selectedCellId
                    ? "border-[var(--bh-line-stronger)] bg-[var(--bh-surface-tint)] text-[var(--bh-ink-strong)]"
                    : "border-[var(--bh-line)] bg-[var(--bh-surface)] text-[var(--bh-ink)] hover:bg-[var(--bh-surface-soft)]"
                }`}
              >
                <span className="font-mono text-[10px] text-[var(--bh-ink-faint)]">
                  {node.parentCellId === null ? "root" : "└"}
                </span>{" "}
                {node.name}
              </button>
            </li>
          ))}
        </ul>
      )}

      {orphans.length === 0 ? null : (
        <p data-testid="canvas-orphans" className="mt-3 text-[11px] text-amber-800">
          父节点不在本 Project 的 Cell 列表里：
          {orphans.map((node) => node.cellId).join("、")}（UNAVAILABLE (G42)）
        </p>
      )}
    </div>
  );
}

interface Placed {
  readonly node: CanvasNodeView;
  readonly depth: number;
}

/** Depth-first over `parent` edges; a cycle or a missing parent degrades to depth 0. */
function flatten(nodes: readonly CanvasNodeView[]): readonly Placed[] {
  const children = new Map<string | null, CanvasNodeView[]>();
  for (const node of nodes) {
    const key = node.parentCellId;
    const bucket = children.get(key);
    if (bucket === undefined) {
      children.set(key, [node]);
    } else {
      bucket.push(node);
    }
  }
  const ids = new Set(nodes.map((node) => node.cellId));
  const out: Placed[] = [];
  const seen = new Set<string>();
  const walk = (parent: string | null, depth: number): void => {
    for (const node of children.get(parent) ?? []) {
      if (seen.has(node.cellId)) {
        continue;
      }
      seen.add(node.cellId);
      out.push({ node, depth });
      walk(node.cellId, depth + 1);
    }
  };
  walk(null, 0);
  // Orphans (parent not present) and any cycle leftovers are appended flat, never dropped.
  for (const node of nodes) {
    if (!seen.has(node.cellId) && (node.parentCellId === null || !ids.has(node.parentCellId))) {
      seen.add(node.cellId);
      out.push({ node, depth: 0 });
    }
  }
  for (const node of nodes) {
    if (!seen.has(node.cellId)) {
      out.push({ node, depth: 0 });
    }
  }
  return out;
}
