import { useEffect, useState } from "react";

/**
 * Seconds elapsed since `active` turned true, and 0 while it is false.
 *
 * A disabled button with no clock reads as "frozen". These calls are real CLI and network
 * round-trips that can take tens of seconds, so the panel shows the wait moving instead of
 * asking the operator to guess whether the click landed.
 */
export function useElapsed(active: boolean): number {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (!active) {
      setSeconds(0);
      return;
    }
    const startedAt = Date.now();
    setSeconds(0);
    const timer = setInterval(() => {
      setSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [active]);

  return seconds;
}

/** `处理中…` plus a live second counter; the bare label when nothing has been running yet. */
export function busyLabel(label: string, seconds: number): string {
  return seconds < 1 ? label : `${label} · ${seconds}s`;
}
