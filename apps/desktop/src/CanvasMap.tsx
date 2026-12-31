import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";

import { layoutProjectGraph, NODE_H, NODE_W, type NodeBadge } from "./canvasLayout.js";
import type { ProjectTree } from "./projectTree.js";
import { REQUEST_STATUS_TEXT } from "./researchStatus.js";

interface CanvasProps {
  readonly root: string;
  readonly projectName: string;
  readonly tree: ProjectTree;
  readonly selectedCellId: string | null;
  readonly onSelectCell: (cellId: string, name: string) => void;
  /** Double-click hands the node to the conversation pane; single click only links the selection. */
  readonly onOpenCell?: (cellId: string, name: string) => void;
}

const BADGE_TEXT: Record<NodeBadge, string> = {
  ...REQUEST_STATUS_TEXT,
  idle: "未见研究",
  mixed: "状态混合",
};

const BADGE_CLASS: Record<NodeBadge, string> = {
  delivered: "bg-[var(--bh-brand-wash)] text-[var(--bh-brand-ink)] ring-[var(--bh-brand-ring)]",
  open: "bg-[var(--bh-brand-wash)] text-[var(--bh-brand-ink)] ring-[var(--bh-brand-ring)]",
  abandoned: "bg-[var(--bh-warn-soft)] text-[var(--bh-warn)] ring-[var(--bh-line-strong)]",
  unknown: "bg-[var(--bh-surface-soft)] text-[var(--bh-ink-mute)] ring-[var(--bh-line-strong)]",
  idle: "bg-[var(--bh-surface-soft)] text-[var(--bh-ink-mute)] ring-[var(--bh-line-strong)]",
  mixed: "bg-[var(--bh-surface-soft)] text-[var(--bh-ink-mute)] ring-[var(--bh-line-strong)]",
};

/**
 * The Project's structure as a node graph. Only ownership edges exist because only ownership is
 * declared; the mock-up's reference and counter-evidence edges wait for the owner to hand over
 * relations, and the legend says「未提供」instead of drawing a stand-in line.
 */
export function CanvasMap({
  root,
  projectName,
  tree,
  selectedCellId,
  onSelectCell,
  onOpenCell,
}: CanvasProps): ReactElement {
  const graph = useMemo(() => layoutProjectGraph(tree, projectName), [projectName, tree]);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const viewport = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);

  // 一屏放得下就别让人先拖：图比可视区宽时按比例缩到能看全，缩放比例照实显示。
  useEffect(() => {
    const width = viewport.current?.clientWidth ?? 0;
    if (width === 0) return;
    const usable = width - 32;
    setZoom(usable >= graph.width ? 1 : Math.max(0.5, Number((usable / graph.width).toFixed(2))));
    setPan({ x: 0, y: 0 });
  }, [graph.width]);

  const step = (delta: number): void => {
    setZoom((current) => Math.min(1.5, Math.max(0.5, Number((current + delta).toFixed(2)))));
  };

  return (
    <div
      data-testid="canvas-map"
      className="flex h-full min-h-0 flex-1 flex-col border border-[var(--bh-line)] bg-[var(--bh-surface)]"
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--bh-line)] px-3 py-2">
        <span className="flex min-w-0 items-center gap-1.5 text-[12.5px] font-medium text-[var(--bh-ink)]">
          <span className="h-2.5 w-2.5 rounded-full bg-[var(--bh-brand)]" aria-hidden="true" />
          <span className="truncate">{projectName}</span>
        </span>
        <span className="truncate text-[11px] text-[var(--bh-ink-faint)]">{root}</span>
        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1">
          <button
            type="button"
            disabled
            title="跨分支引用与阴性反证要 Core 给出关系数据，这一版只有真实归属树"
            className="min-w-0 truncate rounded-[6px] border border-[var(--bh-line)] px-2 py-1 text-[11px] whitespace-nowrap text-[var(--bh-ink-hint)]"
          >
            显示全部引用 · 未提供
          </button>
          <button
            type="button"
            onClick={() => {
              step(-0.1);
            }}
            className="shrink-0 whitespace-nowrap rounded-[6px] border border-[var(--bh-line)] px-2 py-1 text-[12px] text-[var(--bh-ink-soft)] hover:bg-[var(--bh-surface-soft)]"
          >
            －
          </button>
          <span className="w-10 shrink-0 text-center text-[11px] text-[var(--bh-ink-mute)]">
            {String(Math.round(zoom * 100))}%
          </span>
          <button
            type="button"
            onClick={() => {
              step(0.1);
            }}
            className="shrink-0 whitespace-nowrap rounded-[6px] border border-[var(--bh-line)] px-2 py-1 text-[12px] text-[var(--bh-ink-soft)] hover:bg-[var(--bh-surface-soft)]"
          >
            ＋
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            className="shrink-0 whitespace-nowrap rounded-[6px] border border-[var(--bh-line)] px-2 py-1 text-[11px] text-[var(--bh-ink-soft)] hover:bg-[var(--bh-surface-soft)]"
          >
            复位
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 border-b border-[var(--bh-line)] px-3 py-1.5 text-[11px] text-[var(--bh-ink-mute)]">
        <span className="flex items-center gap-1">
          <span className="h-px w-5 bg-[var(--bh-line-stronger)]" aria-hidden="true" />
          真实归属树
        </span>
        <span className="flex items-center gap-1 text-[var(--bh-ink-faint)]">
          <span className="h-px w-5 border-t border-dashed border-[var(--bh-line-dashed)]" aria-hidden="true" />
          跨分支引用（未提供）
        </span>
        <span className="flex items-center gap-1 text-[var(--bh-ink-faint)]">
          <span className="h-px w-5 border-t border-dashed border-[var(--bh-danger)]" aria-hidden="true" />
          阴性反证（未提供）
        </span>
        <span className="ml-auto">节点汇总分支内 Core 请求状态，不代表执行或科研结论</span>
      </div>

      <div
        ref={viewport}
        data-testid="canvas-viewport"
        onMouseDown={(event) => {
          drag.current = { x: event.clientX, y: event.clientY, panX: pan.x, panY: pan.y };
          setDragging(true);
        }}
        onMouseMove={(event) => {
          const start = drag.current;
          if (start === null) return;
          setPan({
            x: start.panX + event.clientX - start.x,
            y: start.panY + event.clientY - start.y,
          });
        }}
        onMouseUp={() => {
          drag.current = null;
          setDragging(false);
        }}
        onMouseLeave={() => {
          drag.current = null;
          setDragging(false);
        }}
        className={`relative min-h-0 flex-1 overflow-hidden bg-[radial-gradient(var(--bh-line-strong)_1.2px,transparent_1.2px)] [background-size:22px_22px] ${
          dragging ? "cursor-grabbing" : "cursor-grab"
        }`}
      >
        <div
          style={{
            width: `${String(graph.width)}px`,
            height: `${String(graph.height)}px`,
            transform: `translate(${String(pan.x)}px, ${String(pan.y)}px) scale(${String(zoom)})`,
            transformOrigin: "0 0",
          }}
          className="absolute left-0 top-0"
        >
          <svg
            width={graph.width}
            height={graph.height}
            className="absolute left-0 top-0"
            aria-hidden="true"
          >
            {graph.edges.map((edge) => (
              <path
                key={`${edge.from}-${edge.to}`}
                d={edge.path}
                fill="none"
                style={{ stroke: "var(--bh-line-stronger)" }}
                strokeWidth={1.6}
              />
            ))}
          </svg>

          {graph.nodes.map((node) => {
            const anchor = node.id === "project";
            const selected = node.id === selectedCellId;
            return (
              <div
                key={node.id}
                style={{
                  left: `${String(node.x)}px`,
                  top: `${String(node.y)}px`,
                  width: `${String(NODE_W)}px`,
                  height: `${String(NODE_H)}px`,
                }}
                className="absolute"
              >
                {anchor ? (
                  <div className="flex h-full flex-col justify-center rounded-[8px] border border-[var(--bh-line-strong)] border-l-[3px] border-l-[var(--bh-brand)] bg-[var(--bh-surface)] px-3 py-2">
                    <p className="text-[10px] text-[var(--bh-ink-mute)]">项目</p>
                    <p className="truncate text-[13px] font-semibold text-[var(--bh-ink-strong)]">{node.label}</p>
                    <p className="mt-0.5 truncate text-[11px] text-[var(--bh-ink-faint)]">{node.subtitle}</p>
                  </div>
                ) : (
                  <button
                    type="button"
                    data-testid="canvas-node"
                    data-cell-id={node.id}
                    data-badge={node.badge}
                    title={BADGE_TEXT[node.badge]}
                    onClick={(event) => {
                      event.stopPropagation();
                      onSelectCell(node.id, node.label);
                    }}
                    onDoubleClick={(event) => {
                      event.stopPropagation();
                      onOpenCell?.(node.id, node.label);
                    }}
                    className={`flex h-full w-full flex-col rounded-[8px] border bg-[var(--bh-surface)] px-2.5 py-2 text-left transition ${
                      selected
                        ? "border-[var(--bh-brand)] ring-2 ring-[var(--bh-brand-soft)]"
                        : "border-[var(--bh-line-strong)] hover:border-[var(--bh-brand-ring)]"
                    }`}
                  >
                    <span className="flex items-start justify-between gap-1">
                      <span className="line-clamp-2 text-[12px] font-medium leading-4 text-[var(--bh-ink-strong)]">
                        {node.label}
                      </span>
                      <span
                        className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] ring-1 ${BADGE_CLASS[node.badge]}`}
                      >
                        {BADGE_TEXT[node.badge]}
                      </span>
                    </span>
                    {node.subtitle !== null && node.subtitle !== "" ? (
                      <span className="mt-1 line-clamp-2 text-[10px] leading-3.5 text-[var(--bh-ink-mute)]">
                        {node.subtitle}
                      </span>
                    ) : (
                      <span className="mt-1 text-[10px] text-[var(--bh-ink-faint)]">未登记研究问题</span>
                    )}
                    <span className="mt-auto flex items-center gap-2 text-[9px] text-[var(--bh-ink-faint)]">
                      <span>{node.records} 条记录</span>
                      <span>{node.research} 条研究</span>
                    </span>
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {tree.branchCount === 0 && (
          <p className="absolute left-1/2 top-8 -translate-x-1/2 rounded-[8px] border border-dashed border-[var(--bh-line-strong)] bg-[var(--bh-surface)] px-3 py-2 text-[11px] text-[var(--bh-ink-mute)]">
            这个项目还没有研究分支：初始化项目或在该目录建分支后，归属树会出现在这里。
          </p>
        )}
      </div>
    </div>
  );
}
