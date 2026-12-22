//! Zero-GUI bridge crate for `BioHarness` Desktop.
//!
//! This crate intentionally has **no** `tauri`, `GTK`, or `WebKit` dependency so the whole
//! module builds, lints and unit-tests on a headless Linux CI host (Task A1 / D0).
//!
//! Scope at D0: the pure-data contracts that everything else will depend on —
//! connection profiles (fail-closed parsing), allowlisted `ssh` argv construction,
//! deterministic operation identifiers, and the three-layer status honesty mapping.

pub mod argv;
pub mod opid;
pub mod profile;
pub mod status;

pub use argv::{build_ssh_argv, SshCommandError};
pub use opid::{operation_id, sha256_hex};
pub use profile::{ConnectionProfile, ProfileError, Transport};
pub use status::{ExecutionStatus, LayerStatus, ScientificStatus, TransportStatus};
