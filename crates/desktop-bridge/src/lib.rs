//! Zero-GUI bridge crate for `BioHarness` Desktop.
//!
//! This crate intentionally has **no** `tauri`, `GTK`, or `WebKit` dependency so the whole
//! module builds, lints and unit-tests on a headless Linux CI host (Task A1 / D0).
//!
//! Scope so far: the pure-data contracts everything else depends on — connection profiles
//! (fail-closed parsing), allowlisted `ssh` argv construction, deterministic operation
//! identifiers, the three-layer status honesty mapping, and read-only owner payloads
//! (`bh-project discover` / `cell list`, Task A2). Nothing here writes to an owner.

pub mod argv;
pub mod opid;
pub mod owner;
pub mod profile;
pub mod status;

pub use argv::{build_ssh_argv, SshCommandError};
pub use opid::{operation_id, sha256_hex};
pub use owner::{
    cells_argv, discover_argv, parse_cells, parse_discovery, validate_root, CellSummary, Discovery,
    OwnerError, ProjectRef, BH_PROJECT,
};
pub use profile::{ConnectionProfile, ProfileError, Transport};
pub use status::{ExecutionStatus, LayerStatus, ScientificStatus, TransportStatus};
