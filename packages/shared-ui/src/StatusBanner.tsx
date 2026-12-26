import type { ReactElement } from "react";

import { describeLayers, type LayerReading, type Tone } from "./layers.js";

const TONE_STYLE: Record<Tone, { mark: string; label: string }> = {
  neutral: { mark: "bg-slate-100 text-slate-600", label: "text-slate-700" },
  positive: { mark: "bg-emerald-100 text-emerald-700", label: "text-emerald-800" },
  warning: { mark: "bg-amber-100 text-amber-800", label: "text-amber-900" },
  danger: { mark: "bg-rose-100 text-rose-700", label: "text-rose-800" },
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
