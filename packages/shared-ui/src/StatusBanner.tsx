import type { ReactElement } from "react";

import { describeLayers, type LayerReading, type Tone } from "./layers.js";

const TONE_STYLE: Record<Tone, string> = {
  neutral: "border-slate-300 bg-slate-50 text-slate-700",
  positive: "border-emerald-300 bg-emerald-50 text-emerald-800",
  warning: "border-amber-300 bg-amber-50 text-amber-900",
  danger: "border-rose-300 bg-rose-50 text-rose-800",
};

export interface StatusBannerProps {
  readonly reading: LayerReading;
  readonly detail?: string;
}

export function StatusBanner({ reading, detail }: StatusBannerProps): ReactElement {
  const view = describeLayers(reading);
  return (
    <section
      data-testid="status-banner"
      data-tone={view.tone}
      className={`flex items-start gap-3 rounded-lg border px-4 py-3 text-sm ${TONE_STYLE[view.tone]}`}
    >
      <span className="font-medium" data-testid="status-label">
        {view.label}
      </span>
      <span className="text-xs leading-6 opacity-80">{detail ?? view.hint}</span>
    </section>
  );
}
