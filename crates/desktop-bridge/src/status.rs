//! Three-layer status honesty.
//!
//! The desktop must never collapse transport, execution and scientific status into one
//! badge (AGENTS.md §3). A technical `FINISHED` is **not** a scientific delivery, and an
//! unparseable owner value becomes `Unknown` instead of being guessed.

use std::fmt;

use serde::{Deserialize, Serialize};

/// What the transport layer observed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum TransportStatus {
    Ok,
    Timeout,
    Disconnected,
    /// Receipt lost: the call may or may not have been applied remotely.
    NativeOutcomeUnknown,
    DirectOutcomeUnknown,
}

impl TransportStatus {
    /// Map an owner / bridge code; anything unrecognised stays `NativeOutcomeUnknown`.
    #[must_use]
    pub fn from_code(code: &str) -> Self {
        match code {
            "OK" => Self::Ok,
            "TIMEOUT" => Self::Timeout,
            "DISCONNECTED" => Self::Disconnected,
            "DIRECT_OUTCOME_UNKNOWN" => Self::DirectOutcomeUnknown,
            _ => Self::NativeOutcomeUnknown,
        }
    }

    #[must_use]
    pub fn is_indeterminate(self) -> bool {
        matches!(
            self,
            Self::NativeOutcomeUnknown | Self::DirectOutcomeUnknown
        )
    }
}

/// What the execution layer recorded.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ExecutionStatus {
    Succeeded,
    Failed,
    Interrupted,
    /// No trustworthy outcome was received; writes stay locked until reconciled.
    Unknown,
    NativeOutcomeUnknown,
}

impl ExecutionStatus {
    #[must_use]
    pub fn from_receptor(state: &str) -> Self {
        match state {
            "FINISHED" => Self::Succeeded,
            "FAILED" => Self::Failed,
            "INTERRUPTED" => Self::Interrupted,
            "NATIVE_OUTCOME_UNKNOWN" => Self::NativeOutcomeUnknown,
            _ => Self::Unknown,
        }
    }

    #[must_use]
    pub fn blocks_writes(self) -> bool {
        matches!(self, Self::Unknown | Self::NativeOutcomeUnknown)
    }
}

/// What the scientific authority (Core) recorded.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ScientificStatus {
    Open,
    Delivered,
    Partial,
    Unknown,
}

impl ScientificStatus {
    #[must_use]
    pub fn from_core(value: &str) -> Self {
        match value {
            "OPEN" => Self::Open,
            "DELIVERED" => Self::Delivered,
            "PARTIAL" => Self::Partial,
            _ => Self::Unknown,
        }
    }

    /// Only the scientific authority can claim delivery.
    #[must_use]
    pub fn is_delivered(self) -> bool {
        matches!(self, Self::Delivered)
    }
}

/// One coherent slice of the three layers.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct LayerStatus {
    pub transport: TransportStatus,
    pub execution: ExecutionStatus,
    pub scientific: ScientificStatus,
}

impl LayerStatus {
    #[must_use]
    pub const fn new(
        transport: TransportStatus,
        execution: ExecutionStatus,
        scientific: ScientificStatus,
    ) -> Self {
        Self {
            transport,
            execution,
            scientific,
        }
    }

    /// Verbatim label for the UI badge; deliberately never says "已交付" on technical
    /// success alone.
    #[must_use]
    pub fn badge_label(self) -> &'static str {
        if self.transport.is_indeterminate() || self.execution.blocks_writes() {
            return "结果未知（待对账）";
        }
        match (self.execution, self.scientific) {
            (ExecutionStatus::Succeeded, ScientificStatus::Delivered) => "已交付",
            (ExecutionStatus::Succeeded, _) => "执行完成（未交付）",
            (ExecutionStatus::Failed, _) => "执行失败",
            (ExecutionStatus::Interrupted, _) => "已中断",
            (ExecutionStatus::Unknown | ExecutionStatus::NativeOutcomeUnknown, _) => {
                "结果未知（待对账）"
            }
        }
    }

    /// True only when every layer agrees the science was delivered.
    #[must_use]
    pub fn is_scientifically_delivered(self) -> bool {
        self.transport == TransportStatus::Ok
            && self.execution == ExecutionStatus::Succeeded
            && self.scientific.is_delivered()
    }
}

impl fmt::Display for LayerStatus {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "transport={:?} execution={:?} scientific={:?}",
            self.transport, self.execution, self.scientific
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn technical_finished_is_not_a_scientific_delivery() {
        let status = LayerStatus::new(
            TransportStatus::Ok,
            ExecutionStatus::from_receptor("FINISHED"),
            ScientificStatus::from_core("OPEN"),
        );
        assert_eq!(status.badge_label(), "执行完成（未交付）");
        assert!(!status.is_scientifically_delivered());
    }

    #[test]
    fn delivery_requires_all_three_layers() {
        let delivered = LayerStatus::new(
            TransportStatus::Ok,
            ExecutionStatus::Succeeded,
            ScientificStatus::Delivered,
        );
        assert_eq!(delivered.badge_label(), "已交付");
        assert!(delivered.is_scientifically_delivered());
    }

    #[test]
    fn unknown_outcome_wins_over_everything_and_locks_writes() {
        let status = LayerStatus::new(
            TransportStatus::Ok,
            ExecutionStatus::NativeOutcomeUnknown,
            ScientificStatus::Delivered,
        );
        assert_eq!(status.badge_label(), "结果未知（待对账）");
        assert!(status.execution.blocks_writes());
        assert!(!status.is_scientifically_delivered());
    }

    #[test]
    fn unrecognised_owner_values_degrade_to_unknown() {
        assert_eq!(
            ExecutionStatus::from_receptor("WHATEVER"),
            ExecutionStatus::Unknown
        );
        assert_eq!(
            ScientificStatus::from_core("weird"),
            ScientificStatus::Unknown
        );
        assert_eq!(
            TransportStatus::from_code("weird"),
            TransportStatus::NativeOutcomeUnknown
        );
    }
}
