import type { ReactElement, ReactNode } from "react";

export interface PanelProps {
  readonly title: string;
  readonly state: "ready" | "pending";
  readonly children?: ReactNode;
}

/**
 * A capability surface. `pending` is honest: it says the area is not wired yet instead of
 * showing fake data.
 */
export function Panel({ title, state, children }: PanelProps): ReactElement {
  return (
    <article className="bh-card">
      <header className="bh-card-head">
        <h2 className="bh-card-title">{title}</h2>
        <span
          data-testid="panel-state"
          className={`bh-chip ${state === "ready" ? "bh-chip--ok" : ""}`}
        >
          <span
            aria-hidden="true"
            className={`bh-dot ${state === "ready" ? "" : "bh-dot--idle"}`}
          />
          {state === "ready" ? "已接入" : "待接入"}
        </span>
      </header>
      <div className="bh-card-body">{children}</div>
    </article>
  );
}
