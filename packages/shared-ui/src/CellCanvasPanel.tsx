import type { ReactElement } from "react";

export interface CellCanvasView {
  readonly cellId: string;
  readonly name: string;
  readonly question: string | null;
  readonly purpose: string | null;
  readonly scope: string | null;
  readonly expectedDelivery: string | null;
  readonly parentCellId: string | null;
  readonly workdir: string | null;
}

export interface CellCanvasPanelProps {
  readonly cell: CellCanvasView;
}

const UNSTATED = "未声明";

interface FieldProps {
  readonly label: string;
  readonly value: string | null;
  readonly hint: string;
}

/**
 * One intent field. An unset value renders as「未声明」with a distinct test id, so a reader
 * can never mistake "the owner did not say" for "this is not needed".
 */
function IntentField({ label, value, hint }: FieldProps): ReactElement {
  return (
    <div className="border-t border-[var(--bh-line-soft)] py-2 first:border-t-0">
      <dt className="text-[11px] text-[var(--bh-ink-faint)]">{label}</dt>
      {value === null ? (
        <dd data-testid="intent-unstated" className="mt-0.5 text-xs italic text-[var(--bh-warn)]">
          {UNSTATED}
          <span className="ml-2 not-italic text-[var(--bh-ink-faint)]">{hint}</span>
        </dd>
      ) : (
        <dd data-testid="intent-stated" className="mt-0.5 text-xs text-[var(--bh-ink)]">
          {value}
        </dd>
      )}
    </div>
  );
}

/** Project Canvas: what this Cell was opened to ask, and nothing it never declared. */
export function CellCanvasPanel({ cell }: CellCanvasPanelProps): ReactElement {
  return (
    <div>
      <p className="text-sm font-medium text-[var(--bh-ink-strong)]">{cell.name}</p>
      <p className="mt-0.5 text-[11px] text-[var(--bh-ink-faint)]">
        cell {cell.cellId}
        {cell.parentCellId === null ? " · 入口分支" : ` · 子分支 of ${cell.parentCellId}`}
        {cell.workdir === null ? "" : ` · workdir=${cell.workdir}`}
      </p>
      <dl className="mt-3">
        <IntentField label="科学问题" value={cell.question} hint="owner intent.question 为空" />
        <IntentField label="目的" value={cell.purpose} hint="owner intent.purpose 为空" />
        <IntentField label="范围" value={cell.scope} hint="owner intent.scope 为空" />
        <IntentField
          label="预期交付"
          value={cell.expectedDelivery}
          hint="owner intent.expected_delivery 为空"
        />
      </dl>
    </div>
  );
}
