import type { ReactElement } from "react";

export interface EvidenceEntry {
  readonly recordId: string;
  readonly sha256: string;
}

export interface EvidenceReading {
  readonly recordId: string;
  /** `ok` only when the owner accepted the digest it registered; `refused` otherwise. */
  readonly status: "ok" | "refused";
  readonly detail: string;
}

export interface EvidencePanelProps {
  readonly records: readonly EvidenceEntry[];
  readonly readings: readonly EvidenceReading[];
  readonly busyRecordId: string | null;
  readonly onVerify: (recordId: string, sha256: string) => void;
}

const TONE: Record<"ok" | "refused", string> = {
  ok: "bg-[var(--bh-ok-soft)]0",
  refused: "bg-[var(--bh-warn-soft)]0",
};

const LABEL: Record<"ok" | "refused", string> = {
  ok: "摘要一致",
  refused: "读取被拒",
};

function short(sha256: string): string {
  return sha256.length <= 12 ? sha256 : `${sha256.slice(0, 12)}…`;
}

/**
 * Evidence with a digest bar. The verdict is the owner's: this panel calls `record-read` with
 * the digest the owner registered and shows either the text or the refusal verbatim. A record
 * that has not been read yet stays「未校验」— never a green bar by default (FI-04).
 */
export function EvidencePanel({
  records,
  readings,
  busyRecordId,
  onVerify,
}: EvidencePanelProps): ReactElement {
  if (records.length === 0) {
    return (
      <p data-testid="evidence-empty" className="text-xs italic text-[var(--bh-ink-mute)]">
        该 Cell 没有登记任何记录：证据面保持空白，不生成占位证据。
      </p>
    );
  }
  return (
    <ul className="space-y-3">
      {records.map((record) => {
        const reading = readings.find((item) => item.recordId === record.recordId) ?? null;
        const busy = busyRecordId === record.recordId;
        return (
          <li key={record.recordId} className="rounded-lg border border-[var(--bh-line)] px-3 py-2">
            <div className="flex items-baseline justify-between gap-3">
              <p className="font-mono text-[11px] text-[var(--bh-ink-soft)]">{record.recordId}</p>
              <button
                type="button"
                onClick={() => onVerify(record.recordId, record.sha256)}
                disabled={busy}
                className="shrink-0 rounded-md border border-[var(--bh-line-strong)] px-2 py-0.5 text-[11px] text-[var(--bh-ink)] disabled:opacity-50"
              >
                {busy ? "校验中…" : "按登记摘要校验并读取"}
              </button>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <span
                data-testid="drift-bar"
                data-tone={reading === null ? "unverified" : reading.status}
                className={`h-1.5 flex-1 rounded-full ${
                  reading === null ? "bg-[var(--bh-surface-tint)]" : TONE[reading.status]
                }`}
              />
              <span className="w-28 shrink-0 text-right text-[10px] text-[var(--bh-ink-mute)]">
                {reading === null ? "未校验" : LABEL[reading.status]}
              </span>
            </div>
            <p className="mt-1 font-mono text-[10px] text-[var(--bh-ink-faint)]">sha256 {short(record.sha256)}</p>
            {reading !== null && (
              <pre
                data-testid="evidence-detail"
                className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded bg-[var(--bh-surface-soft)] px-2 py-1.5 text-[11px] text-[var(--bh-ink)]"
              >
                {reading.detail}
              </pre>
            )}
          </li>
        );
      })}
    </ul>
  );
}
