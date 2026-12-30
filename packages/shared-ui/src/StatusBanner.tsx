import type { ReactElement } from "react";

import { describeLayers, type LayerReading, type Tone } from "./layers.js";

const TONE_STYLE: Record<Tone, { mark: string; label: string }> = {
  neutral: { mark: "bg-[var(--bh-surface-tint)] text-[var(--bh-ink-soft)]", label: "text-[var(--bh-ink)]" },
  positive: { mark: "bg-[var(--bh-ok-soft)] text-[var(--bh-ok-ink)]", label: "text-[var(--bh-ok-ink)]" },
  warning: { mark: "bg-amber-100 text-amber-800", label: "text-amber-900" },
  danger: { mark: "bg-[var(--bh-danger-soft)] text-[var(--bh-danger)]", label: "text-[var(--bh-danger)]" },
};

const TONE_GLYPH: Record<Tone, string> = {
  neutral: "·",
  positive: "✓",
  warning: "!",
  danger: "×",
};

export interface StatusBannerProps {
  readonly reading: LayerReading;
  readonly detail?: string;
}

export function StatusBanner({ reading, detail }: StatusBannerProps): ReactElement {
  const view = describeLayers(reading);
  const tone = TONE_STYLE[view.tone];
  return (
    <section
      data-testid="status-banner"
      data-tone={view.tone}
      className="bh-banner"
      style={{ borderColor: "var(--bh-line)" }}
    >
      <span aria-hidden="true" className={`bh-banner-mark ${tone.mark}`}>
        {TONE_GLYPH[view.tone]}
      </span>
      <div className="min-w-0">
        <div className={`bh-banner-label ${tone.label}`} data-testid="status-label">
          {view.label}
        </div>
        <div className="bh-banner-detail">{detail ?? view.hint}</div>
      </div>
    </section>
  );
}
