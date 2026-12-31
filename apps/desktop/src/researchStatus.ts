//! Project navigation displays the Core Request lifecycle, not the Receptor run lifecycle.
//! DELIVERED includes FINAL and PARTIAL delivery; OPEN includes waiting for the user.
//! Neither state proves execution, evidence verification or scientific correctness.

export type RequestStatusKind = "delivered" | "open" | "abandoned" | "unknown";

export function requestStatusKind(status: string | null): RequestStatusKind {
  switch (status) {
    case "DELIVERED": return "delivered";
    case "OPEN": return "open";
    case "ABANDONED": return "abandoned";
    default: return "unknown";
  }
}

export const REQUEST_STATUS_TEXT: Readonly<Record<RequestStatusKind, string>> = {
  delivered: "已交付",
  open: "请求开放",
  abandoned: "已放弃",
  unknown: "状态未知",
};

/** Keep the exact owner value, including unfamiliar or misplaced technical states. */
export function requestStatusLabel(status: string | null): string {
  return status === null ? "状态未记录" : `${REQUEST_STATUS_TEXT[requestStatusKind(status)]}（${status}）`;
}
