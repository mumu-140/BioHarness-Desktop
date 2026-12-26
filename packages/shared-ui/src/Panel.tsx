import type { ReactElement, ReactNode } from "react";

/**
 * `ready` = data is on screen, `pending` = the capability genuinely is not wired yet,
 * `idle` = nothing has been read yet (the empty seat before a Cell or a workspace is chosen).
 * Collapsing `idle` into `pending` used to tell the operator that shipped features were missing.
 */
export type PanelState = "ready" | "pending" | "idle";

export interface PanelProps {
  readonly title: string;
  readonly state: PanelState;
  /** Overrides the chip text without changing the state (e.g. "需切到 SSH"). */
  readonly statusLabel?: string;
  readonly children?: ReactNode;
}

const LABELS: Record<PanelState, string> = {
  ready: "已接入",
  pending: "待接入",
  idle: "未读取",
};

/**
 * A capability surface. `pending` is honest: it says the area is not wired yet instead of
 * showing fake data. `idle` says only that nothing has been read so far.
 */
export function Panel({ title, state, statusLabel, children }: PanelProps): ReactElement {
  return (
    <article className="bh-card">
      <header className="bh-card-head">
        <h2 className="bh-card-title">{title}</h2>
        <span
          data-testid="panel-state"
          data-state={state}
          className={`bh-chip ${state === "ready" ? "bh-chip--ok" : ""} ${
            state === "idle" ? "bh-chip--muted" : ""
          }`}
        >
          <span aria-hidden="true" className={`bh-dot ${state === "ready" ? "" : "bh-dot--idle"}`} />
          {statusLabel ?? LABELS[state]}
        </span>
      </header>
      <div className="bh-card-body">{children}</div>
    </article>
  );
}
