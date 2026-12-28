//! Deterministic identifiers and digests.
//!
//! Owner writes use deterministic `uuid5` operation ids so a retried request maps to the
//! same operation instead of a duplicate (AGENTS.md §3: fail-closed & reconcile).

use sha2::{Digest, Sha256};
use uuid::Uuid;

/// Namespace for every `BioHarness` desktop operation id.
///
/// Derived once from the fixed string `bioharness.desktop.operation` so ids are stable
/// across machines and processes; never change it without a migration.
pub const OPERATION_NAMESPACE: Uuid = Uuid::from_bytes([
    0x5b, 0x2f, 0x41, 0x1d, 0x8c, 0x73, 0x4a, 0x9e, 0x9a, 0x51, 0x0f, 0x2c, 0x6d, 0x1b, 0x8e, 0x77,
]);

/// Build a deterministic operation id from a scope and the caller's parts.
///
/// The parts are joined with `\u{1f}` so `["a-b", "c"]` and `["a", "b-c"]` differ.
#[must_use]
pub fn operation_id(scope: &str, parts: &[&str]) -> String {
    let mut name = String::with_capacity(scope.len() + parts.len() * 8);
    name.push_str(scope);
    for part in parts {
        name.push('\u{1f}');
        name.push_str(part);
    }
    Uuid::new_v5(&OPERATION_NAMESPACE, name.as_bytes()).to_string()
}

/// One logical submission, not its text, route or conversation. Reusing this ID
/// with a changed body must reach the same Ledger key and fail its fingerprint check.
/// # Errors
/// Rejects non-canonical UUIDv4 submission IDs.
pub fn turn_operation_id(submission_id: &str) -> Result<String, &'static str> {
    let id = Uuid::parse_str(submission_id).map_err(|_| "invalid submission UUID")?;
    if id.get_version_num() != 4 || id.get_variant() != uuid::Variant::RFC4122
        || id.to_string() != submission_id {
        return Err("submission UUID must be canonical v4");
    }
    Ok(operation_id("receptor.submission.v2", &[submission_id]))
}

/// Lowercase hex SHA-256 of a byte slice (evidence digests, drift bars).
#[must_use]
pub fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    let mut out = String::with_capacity(64);
    for byte in digest {
        use std::fmt::Write as _;
        let _ = write!(out, "{byte:02x}");
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn operation_ids_are_deterministic() {
        let first = operation_id("run", &["conv-1", "turn-3"]);
        let second = operation_id("run", &["conv-1", "turn-3"]);
        assert_eq!(first, second);
        assert_eq!(first.len(), 36);
    }

    #[test]
    fn operation_ids_differ_for_different_scopes() {
        assert_ne!(
            operation_id("run", &["conv-1"]),
            operation_id("record", &["conv-1"])
        );
        assert_ne!(
            operation_id("run", &["a-b", "c"]),
            operation_id("run", &["a", "b-c"])
        );
    }

    #[test]
    fn turn_ids_bind_intent_not_text_or_route() {
        let a = "51dd6853-5aa5-4fa8-80c6-83d4b5772dfb";
        let b = "50ef481f-0c79-4d79-a5fc-3476997a2425";
        assert_eq!(turn_operation_id(a), turn_operation_id(a));
        assert_ne!(turn_operation_id(a), turn_operation_id(b));
        assert!(turn_operation_id("check").is_err());
        assert!(turn_operation_id("51dd6853-5aa5-5fa8-80c6-83d4b5772dfb").is_err());
    }

    #[test]
    fn sha256_matches_known_vector() {
        assert_eq!(
            sha256_hex(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert_eq!(
            sha256_hex(b""),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
    }
}
