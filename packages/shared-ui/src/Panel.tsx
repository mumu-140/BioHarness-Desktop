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
    <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <header className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-slate-800">{title}</h2>
        <span
          data-testid="panel-state"
          className={`rounded-full px-2 py-0.5 text-[11px] ${
            state === "ready"
              ? "bg-emerald-100 text-emerald-700"
              : "bg-slate-100 text-slate-500"
          }`}
        >
          {state === "ready" ? "已接入" : "待接入"}
        </span>
      </header>
      <div className="text-sm text-slate-600">{children}</div>
    </article>
  );
}
