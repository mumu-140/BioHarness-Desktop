//! Three-layer status presentation.
//!
//! The renderer is allowed to be pretty; it is not allowed to be optimistic. A technical
//! success is never rendered as a scientific delivery — the label comes straight from the
//! bridge (`layer_badge`) and is displayed verbatim.

export type TransportStatus =
  | "OK"
  | "TIMEOUT"
  | "DISCONNECTED"
  | "NATIVE_OUTCOME_UNKNOWN"
  | "DIRECT_OUTCOME_UNKNOWN";

export type ExecutionStatus =
  | "SUCCEEDED"
  | "FAILED"
  | "INTERRUPTED"
  | "UNKNOWN"
  | "NATIVE_OUTCOME_UNKNOWN";

export type ScientificStatus = "OPEN" | "DELIVERED" | "PARTIAL" | "UNKNOWN";

export interface LayerReading {
  readonly transport: TransportStatus;
  readonly execution: ExecutionStatus;
  readonly scientific: ScientificStatus;
}

export type Tone = "neutral" | "positive" | "warning" | "danger";

export interface BadgeView {
  readonly label: string;
  readonly tone: Tone;
  readonly hint: string;
}

/** Local, defensive copy of the rule — kept in sync with `desktop_bridge::status`. */
export function describeLayers(reading: LayerReading): BadgeView {
  const indeterminate =
    reading.transport === "NATIVE_OUTCOME_UNKNOWN" ||
    reading.transport === "DIRECT_OUTCOME_UNKNOWN" ||
    reading.execution === "UNKNOWN" ||
    reading.execution === "NATIVE_OUTCOME_UNKNOWN";

  if (indeterminate) {
    return {
      label: "结果未知（待对账）",
      tone: "warning",
      hint: "没有拿到可信回执。对账完成前不锁死判定，也不再发起新写入。",
    };
  }
  if (reading.execution === "FAILED") {
    return { label: "执行失败", tone: "danger", hint: "执行层报告失败，可查看诊断后重试。" };
  }
  if (reading.execution === "INTERRUPTED") {
    return { label: "已中断", tone: "warning", hint: "执行被中断，结论不能当作完成。" };
  }
  if (reading.scientific === "DELIVERED") {
    return { label: "已交付", tone: "positive", hint: "科学权威层确认交付。" };
  }
  return {
    label: "执行完成（未交付）",
    tone: "neutral",
    hint: "技术流程跑完了，但科学权威层尚未确认交付。",
  };
}
