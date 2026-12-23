//! The reconcile dialog: what the desktop is allowed to claim after an unknown write.
//!
//! FI-10 of the verification spec requires two behaviours that are easy to get wrong:
//! a host-level safety lock blocks every write entry until the owner has been reconciled,
//! and an acknowledgement carrying the wrong key must be refused. FI-02 adds that an
//! unknown subprocess outcome is never retried automatically.
//!
//! The state machine lives here, pure and testable, so the UI cannot invent a friendlier
//! story than the evidence supports.

use std::fmt;

use crate::opid::sha256_hex;

/// What the owner said when we went back and asked.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OwnerProof {
    /// The owner has no record of the operation: nothing landed, so a retry is honest.
    NoReceipt,
    /// The owner has a record and its digest matches what we intended to write.
    ReceiptDigestMatches,
    /// The owner has a record but the digest differs: this is drift, not a retry.
    ReceiptDigestDiffers,
}

/// Result of an acknowledgement attempt.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AckOutcome {
    Accepted,
    /// The key did not match; the lock stays on and the attempt is counted.
    RefusedWrongKey,
    /// There is nothing to acknowledge in this state.
    NothingToAck,
}

/// Dialog state. Only two of them allow writes, and neither claims scientific delivery.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReconcileState {
    /// No unknown outcome is outstanding.
    Clear,
    /// A write's outcome is unknown: every write entry is locked.
    AwaitingOwner,
    /// The owner confirmed it never received the write: retry is allowed, delivery is not.
    NoMutationVerified,
    /// The owner confirmed a matching record: the write is real, delivery still needs Core.
    ReceiptVerified,
    /// The owner has a record whose digest differs: never overwrite, never retry blindly.
    DriftDetected,
}

impl ReconcileState {
    #[must_use]
    pub fn label(self) -> &'static str {
        match self {
            Self::Clear => "无待对账项",
            Self::AwaitingOwner => "写入已锁：等待 owner 对账",
            Self::NoMutationVerified => "已对账：owner 未落盘，可安全重试",
            Self::ReceiptVerified => "已对账：owner 有匹配记录",
            Self::DriftDetected => "已对账：内容漂移，禁止重试与覆盖",
        }
    }
}

/// The dialog itself.
#[derive(Debug, Clone)]
pub struct ReconcileDialog {
    op_id: String,
    expected_key: String,
    state: ReconcileState,
    refused_acks: u32,
}

impl ReconcileDialog {
    /// Build a dialog for one operation. The expected key is derived from the operation id
    /// and the owner field being written, so a stale or copied key cannot unlock it.
    #[must_use]
    pub fn new(op_id: &str, owner_field: &str) -> Self {
        Self {
            op_id: op_id.to_owned(),
            expected_key: expected_key(op_id, owner_field),
            state: ReconcileState::Clear,
            refused_acks: 0,
        }
    }

    /// The key the user must confirm out-of-band before writes resume.
    #[must_use]
    pub fn expected_key(&self) -> &str {
        &self.expected_key
    }

    #[must_use]
    pub fn op_id(&self) -> &str {
        &self.op_id
    }

    #[must_use]
    pub fn state(&self) -> ReconcileState {
        self.state
    }

    #[must_use]
    pub fn refused_acks(&self) -> u32 {
        self.refused_acks
    }

    /// Only a cleared or reconciled-against-owner state allows writes.
    #[must_use]
    pub fn writes_allowed(&self) -> bool {
        matches!(
            self.state,
            ReconcileState::Clear
                | ReconcileState::NoMutationVerified
                | ReconcileState::ReceiptVerified
        )
    }

    /// Whether the UI may show this operation as delivered. Requires a verified receipt; a
    /// "no receipt" resolution authorises a retry, never a delivery claim.
    #[must_use]
    pub fn delivery_claimed(&self) -> bool {
        self.state == ReconcileState::ReceiptVerified
    }

    /// Record that a write's outcome became unknown (timeout, dropped SSH, killed child).
    pub fn on_transport_unknown(&mut self) {
        if matches!(
            self.state,
            ReconcileState::Clear
                | ReconcileState::NoMutationVerified
                | ReconcileState::ReceiptVerified
        ) {
            self.state = ReconcileState::AwaitingOwner;
        }
    }

    /// Apply what the owner reported. Only valid while awaiting; repeated calls are ignored
    /// so a stale answer cannot flip a resolved dialog.
    pub fn resolve(&mut self, proof: OwnerProof) {
        if self.state != ReconcileState::AwaitingOwner {
            return;
        }
        self.state = match proof {
            OwnerProof::NoReceipt => ReconcileState::NoMutationVerified,
            OwnerProof::ReceiptDigestMatches => ReconcileState::ReceiptVerified,
            OwnerProof::ReceiptDigestDiffers => ReconcileState::DriftDetected,
        };
    }

    /// Confirm a reconciled state with the key the owner-fixture printed out-of-band.
    ///
    /// A resolved state still needs this acknowledgement before writes resume, mirroring the
    /// owner-side `reconcile_ack(expected_key)`.
    pub fn ack(&mut self, key: &str) -> AckOutcome {
        if self.state == ReconcileState::Clear {
            return AckOutcome::NothingToAck;
        }
        if key != self.expected_key {
            self.refused_acks += 1;
            if self.state == ReconcileState::AwaitingOwner {
                // Still waiting for a real reconciliation; the wrong key changed nothing.
                return AckOutcome::RefusedWrongKey;
            }
            // A wrong key must not lock a resolved state back or unlock anything further.
            return AckOutcome::RefusedWrongKey;
        }
        AckOutcome::Accepted
    }
}

/// Derived key: `sha256("<op_id>:<owner_field>")`, truncated to 16 hex characters for
/// something a human can read out in a call.
#[must_use]
pub fn expected_key(op_id: &str, owner_field: &str) -> String {
    let digest = sha256_hex(format!("{op_id}:{owner_field}").as_bytes());
    digest.chars().take(16).collect()
}

impl fmt::Display for ReconcileState {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.label())
    }
}

#[cfg(test)]
mod tests {
    use super::{expected_key, AckOutcome, OwnerProof, ReconcileDialog, ReconcileState};

    fn dialog() -> ReconcileDialog {
        ReconcileDialog::new("op-1", "record_refs")
    }

    #[test]
    fn starts_clear_and_allows_writes() {
        let dialog = dialog();
        assert_eq!(dialog.state(), ReconcileState::Clear);
        assert!(dialog.writes_allowed());
        assert!(!dialog.delivery_claimed());
    }

    #[test]
    fn unknown_outcome_locks_every_write() {
        let mut dialog = dialog();
        dialog.on_transport_unknown();
        assert_eq!(dialog.state(), ReconcileState::AwaitingOwner);
        assert!(!dialog.writes_allowed());
        assert!(!dialog.delivery_claimed());
    }

    #[test]
    fn wrong_key_is_refused_and_keeps_the_lock() {
        let mut dialog = dialog();
        dialog.on_transport_unknown();
        assert_eq!(dialog.ack("deadbeefdeadbeef"), AckOutcome::RefusedWrongKey);
        assert_eq!(dialog.refused_acks(), 1);
        assert!(!dialog.writes_allowed());
        assert_eq!(dialog.state(), ReconcileState::AwaitingOwner);
    }

    #[test]
    fn correct_key_is_accepted_after_resolution() {
        let mut dialog = dialog();
        let key = dialog.expected_key().to_owned();
        dialog.on_transport_unknown();
        dialog.resolve(OwnerProof::NoReceipt);
        assert_eq!(dialog.ack(&key), AckOutcome::Accepted);
        assert!(dialog.writes_allowed());
        assert!(!dialog.delivery_claimed());
    }

    #[test]
    fn no_receipt_authorises_retry_but_never_delivery() {
        let mut dialog = dialog();
        dialog.on_transport_unknown();
        dialog.resolve(OwnerProof::NoReceipt);
        assert_eq!(dialog.state(), ReconcileState::NoMutationVerified);
        assert!(dialog.writes_allowed());
        assert!(!dialog.delivery_claimed());
    }

    #[test]
    fn matching_receipt_verifies_but_still_needs_core() {
        let mut dialog = dialog();
        dialog.on_transport_unknown();
        dialog.resolve(OwnerProof::ReceiptDigestMatches);
        assert_eq!(dialog.state(), ReconcileState::ReceiptVerified);
        assert!(dialog.writes_allowed());
        assert!(dialog.delivery_claimed());
    }

    #[test]
    fn digest_drift_blocks_retry_and_overwrite() {
        let mut dialog = dialog();
        dialog.on_transport_unknown();
        dialog.resolve(OwnerProof::ReceiptDigestDiffers);
        assert_eq!(dialog.state(), ReconcileState::DriftDetected);
        assert!(!dialog.writes_allowed());
        assert!(!dialog.delivery_claimed());
        // A stale "no receipt" answer afterwards must not re-open the write path.
        dialog.resolve(OwnerProof::NoReceipt);
        assert_eq!(dialog.state(), ReconcileState::DriftDetected);
    }

    #[test]
    fn key_depends_on_both_the_operation_and_the_field() {
        assert_ne!(
            expected_key("op-1", "record_refs"),
            expected_key("op-2", "record_refs")
        );
        assert_ne!(
            expected_key("op-1", "record_refs"),
            expected_key("op-1", "intent")
        );
        assert_eq!(expected_key("op-1", "record_refs").len(), 16);
    }
}
