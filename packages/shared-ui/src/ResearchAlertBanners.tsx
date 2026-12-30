import type { ReactElement } from "react";

import type { Tone } from "./layers.js";

/** The four honest banners from `tasks/todo.md` Task A4. */
export type AlertKind = "LINK_PENDING" | "NO_PROGRESS" | "HOOK_FAILED" | "WAIT_FOR_USER";

export interface AlertSignals {
  /** 宿主级写安全锁未解除：原因由调用方原样传入。 */
  readonly linkPending?: string | null;
  /** R5-H：Core 判定本轮没有科学进展。 */
  readonly noProgress?: string | null;
  /** Core 五个生命周期钩子失败，已 fail-closed。 */
  readonly hookFailed?: string | null;
  /** Core 明确在等人（例如等用户原话 science_begin）。 */
  readonly waitForUser?: string | null;
}

export interface ResearchAlertBannersProps {
  readonly signals: AlertSignals;
}

interface Copy {
  readonly kind: AlertKind;
  readonly title: string;
  readonly tone: Tone;
  readonly fallback: string;
}

/** Fixed copy per kind: the banner text never changes with the mood of the renderer. */
const COPY: readonly Copy[] = [
  {
    kind: "LINK_PENDING",
    title: "写入待对账",
    tone: "warning",
    fallback: "宿主级写安全锁未解除，新的科学写入会被拒绝。",
  },
  {
    kind: "NO_PROGRESS",
    title: "本轮无进展（R5-H）",
    tone: "warning",
    fallback: "Core 判定本轮没有科学进展，Request 不会因此关闭。",
  },
  {
    kind: "HOOK_FAILED",
    title: "钩子失败，已 fail-closed",
    tone: "danger",
    fallback: "Core 生命周期钩子失败，本轮结果不得当作交付。",
  },
  {
    kind: "WAIT_FOR_USER",
    title: "等待用户",
    tone: "neutral",
    fallback: "Core 在等用户的一句话，不会自行替代用户的科学问题。",
  },
];

const TONE_STYLE: Record<Tone, string> = {
  neutral: "border-[var(--bh-line-strong)] bg-[var(--bh-surface-soft)] text-[var(--bh-ink)]",
  positive: "border-[var(--bh-ok)] bg-[var(--bh-ok-soft)] text-[var(--bh-ok-ink)]",
  warning: "border-amber-300 bg-[var(--bh-warn-soft)] text-amber-900",
  danger: "border-[var(--bh-danger)] bg-[var(--bh-danger-soft)] text-[var(--bh-danger)]",
};

/**
 * Sticky honesty banners. A kind is shown only when its signal is a non-empty string — an
 * empty or whitespace signal is "not triggered", never "triggered with no reason". When none
 * is active the bar states that explicitly instead of disappearing, so a reader can tell
 * "all four checked" from "banner area not wired".
 */
export function ResearchAlertBanners({ signals }: ResearchAlertBannersProps): ReactElement {
  const active = COPY.flatMap((copy) => {
    const raw = signals[signalKey(copy.kind)];
    const detail = typeof raw === "string" ? raw.trim() : "";
    return detail.length === 0 ? [] : [{ copy, detail }];
  });

  if (active.length === 0) {
    return (
      <p
        data-testid="alert-banners"
        data-empty="true"
        className="bh-alert-empty rounded-lg border border-dashed border-[var(--bh-line)] px-4 py-2 text-[11px] text-[var(--bh-ink-faint)]"
      >
        四条诚实横幅均未触发（LINK_PENDING / NO_PROGRESS / HOOK_FAILED / WAIT_FOR_USER）
      </p>
    );
  }

  return (
    <div data-testid="alert-banners" data-empty="false" className="space-y-2">
      {active.map(({ copy, detail }) => (
        <section
          key={copy.kind}
          data-testid="alert-banner"
          data-kind={copy.kind}
          data-tone={copy.tone}
          title={copy.fallback}
          className={`flex items-start gap-3 rounded-lg border px-4 py-2 text-sm ${TONE_STYLE[copy.tone]}`}
        >
          <span className="font-medium">{copy.title}</span>
          <span className="text-xs leading-6 opacity-80">{detail}</span>
          <span className="ml-auto shrink-0 rounded bg-[var(--bh-surface)]/60 px-1.5 py-0.5 text-[10px]">
            {copy.kind}
          </span>
        </section>
      ))}
    </div>
  );
}

function signalKey(kind: AlertKind): keyof AlertSignals {
  switch (kind) {
    case "LINK_PENDING":
      return "linkPending";
    case "NO_PROGRESS":
      return "noProgress";
    case "HOOK_FAILED":
      return "hookFailed";
    case "WAIT_FOR_USER":
      return "waitForUser";
  }
}
