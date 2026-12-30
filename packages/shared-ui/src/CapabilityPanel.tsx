import type { ReactElement } from "react";

export interface CapabilityPanelProps {
  readonly capabilityRefs: readonly string[];
  readonly requestIds: readonly string[];
  readonly sessionRefs: readonly string[];
}

/**
 * Capabilities this Cell declares. The list is read from `cell show` only: writing
 * capabilities (`cell capabilities --ref/--clear`) is a mutation and is out of scope here.
 */
export function CapabilityPanel({
  capabilityRefs,
  requestIds,
  sessionRefs,
}: CapabilityPanelProps): ReactElement {
  return (
    <div className="space-y-3 text-xs">
      <div>
        <p className="text-[11px] text-[var(--bh-ink-faint)]">能力引用（capability_refs）</p>
        {capabilityRefs.length === 0 ? (
          <p data-testid="capability-none" className="mt-0.5 italic text-[var(--bh-ink-mute)]">
            未声明能力引用：owner 的 capability_refs 为空，这里不推断任何工具箱。
          </p>
        ) : (
          <ul className="mt-1 flex flex-wrap gap-1.5">
            {capabilityRefs.map((ref) => (
              <li
                key={ref}
                className="rounded-full bg-[var(--bh-surface-tint)] px-2 py-0.5 font-mono text-[11px] text-[var(--bh-ink)]"
              >
                {ref}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <p className="text-[11px] text-[var(--bh-ink-faint)]">Request（只读计数）</p>
          <p data-testid="request-count" className="text-[var(--bh-ink)]">
            {requestIds.length} 条
          </p>
        </div>
        <div>
          <p className="text-[11px] text-[var(--bh-ink-faint)]">会话引用</p>
          <p data-testid="session-count" className="text-[var(--bh-ink)]">
            {sessionRefs.length} 条
          </p>
        </div>
      </div>
    </div>
  );
}
