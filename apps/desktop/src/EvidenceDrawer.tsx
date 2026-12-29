//! 右侧滑出的证据抽屉：从工作台任意位置看一眼这条分支的证据，不打断对话。
//!
//! v0.3.0 的证据挤在窄卡片 `<pre>` 里。这里先做成 680px 宽的滑出层（960px 切换与 SHA-256
//! 三元核验条在 Wave 2 接 `bh-project record-read` / `file read` 时补齐），内容仍是原来那套
//! owner 只读面，所以抽屉里看到的每个数字都能回到原处。

import { useEffect, type ReactElement } from "react";

import { EvidenceArea, type CellSelection } from "./CellAreas.js";

export interface EvidenceDrawerProps {
  readonly open: boolean;
  readonly rawProfile: string;
  readonly transport: "local" | "ssh";
  readonly selection: CellSelection | null;
  readonly onClose: () => void;
}

export function EvidenceDrawer({
  open,
  rawProfile,
  transport,
  selection,
  onClose,
}: EvidenceDrawerProps): ReactElement | null {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, open]);

  if (!open) return null;

  return (
    <div className="bh-drawer-scrim" onClick={onClose} role="presentation">
      <section
        className="bh-drawer"
        data-testid="evidence-drawer"
        onClick={(event) => event.stopPropagation()}
        aria-label="证据抽屉"
      >
        <header className="bh-drawer-head">
          <div className="min-w-0">
            <p className="bh-drawer-title">{selection === null ? "证据 · 未选分支" : `证据 · ${selection.name}`}</p>
            <p className="bh-drawer-sub">{selection === null ? "先在工作台选一个研究分支" : selection.root}</p>
          </div>
          <button type="button" className="bh-btn bh-btn--ghost" onClick={onClose} data-testid="evidence-drawer-close">
            关闭（Esc）
          </button>
        </header>
        <div className="bh-drawer-body">
          {selection === null ? (
            <p className="bh-workspace-empty">证据挂在分支上：先选一个分支再打开抽屉。</p>
          ) : (
            <EvidenceArea rawProfile={rawProfile} transport={transport} selection={selection} />
          )}
        </div>
      </section>
    </div>
  );
}
