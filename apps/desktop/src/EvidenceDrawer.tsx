//! 右侧滑出的证据抽屉：从工作台任意位置看一眼这条分支的证据，不打断对话。
//!
//! 两种模式：
//! - 分支证据（`selection` 非空）：复用 owner 只读的 `EvidenceArea`；
//! - 工作区文件（`file` 非空）：走 `bh-project file read`，抽屉顶部固定一条 SHA-256 核验条，
//!   明说是「整文件摘要 + 是否截断」，不拿片段摘要冒充整文件。
//!
//! 宽度可切换 680px / 960px，`Esc` 关闭。

import { useEffect, useState, type ReactElement } from "react";

import { EvidenceArea, type CellSelection } from "./CellAreas.js";
import { busyLabel, useElapsed } from "./elapsed.js";
import { projectFileRead, toBridgeError, type ProjectFileRead } from "./ipc.js";

export interface EvidenceDrawerProps {
  readonly open: boolean;
  readonly rawProfile: string;
  readonly transport: "local" | "ssh";
  readonly selection: CellSelection | null;
  readonly root: string | null;
  /** Project-relative file path chosen in the rail's file tree. */
  readonly file: string | null;
  readonly onClose: () => void;
}

export function EvidenceDrawer({
  open,
  rawProfile,
  transport,
  selection,
  root,
  file,
  onClose,
}: EvidenceDrawerProps): ReactElement | null {
  const [wide, setWide] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, open]);

  if (!open) return null;

  const showingFile = file !== null && root !== null;
  const title = showingFile ? `文件 · ${file}` : selection === null ? "证据 · 未选分支" : `证据 · ${selection.name}`;
  const sub = showingFile ? `${root}/${file}` : selection === null ? "先在工作台选一个研究分支" : selection.root;

  return (
    <div className="bh-drawer-scrim" onClick={onClose} role="presentation">
      <section
        className="bh-drawer"
        data-testid="evidence-drawer"
        data-wide={wide ? "true" : "false"}
        onClick={(event) => event.stopPropagation()}
        aria-label="证据抽屉"
      >
        <header className="bh-drawer-head">
          <div className="min-w-0">
            <p className="bh-drawer-title">{title}</p>
            <p className="bh-drawer-sub">{sub}</p>
          </div>
          <div className="bh-drawer-actions">
            <button type="button" className="bh-btn bh-btn--ghost" onClick={() => setWide((value) => !value)}>
              {wide ? "窄屏" : "宽屏"}
            </button>
            <button type="button" className="bh-btn bh-btn--ghost" onClick={onClose} data-testid="evidence-drawer-close">
              关闭（Esc）
            </button>
          </div>
        </header>
        <div className="bh-drawer-body">
          {showingFile ? (
            <FilePreview rawProfile={rawProfile} root={root} path={file} />
          ) : selection === null ? (
            <p className="bh-workspace-empty">证据挂在分支上：先选一个分支再打开抽屉。</p>
          ) : (
            <EvidenceArea rawProfile={rawProfile} transport={transport} selection={selection} />
          )}
        </div>
      </section>
    </div>
  );
}

function FilePreview({
  rawProfile,
  root,
  path,
}: {
  readonly rawProfile: string;
  readonly root: string;
  readonly path: string;
}): ReactElement {
  const [read, setRead] = useState<ProjectFileRead | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const seconds = useElapsed(loading);

  useEffect(() => {
    let live = true;
    setRead(null);
    setError(null);
    setLoading(true);
    void (async () => {
      try {
        const body = await projectFileRead(rawProfile, root, path);
        if (live) setRead(body);
      } catch (caught: unknown) {
        if (live) setError(toBridgeError(caught).message);
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [path, rawProfile, root]);

  if (loading) {
    return <p className="bh-rail-empty">{busyLabel("读取文件…", seconds)}</p>;
  }
  if (error !== null) {
    return <p className="bh-chat-error">{error}</p>;
  }
  if (read === null) {
    return <p className="bh-rail-empty">没有读到文件内容。</p>;
  }

  return (
    <div className="bh-file">
      <div className="bh-file-digest" data-testid="file-digest">
        <span className="bh-file-digest-label">SHA-256（整文件）</span>
        <code className="bh-mono bh-file-digest-value">{read.sha256}</code>
      </div>
      <p className="bh-rail-meta">
        {read.bytes} B · {read.truncated ? "只返回了前一段（摘要仍覆盖整文件）" : "完整返回"}
        {read.encoding === null ? "" : ` · ${read.encoding}`}
      </p>
      <pre className="bh-file-body">{read.text}</pre>
    </div>
  );
}
