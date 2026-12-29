//! Zero-GUI bridge crate for `BioHarness` Desktop.
//!
//! This crate intentionally has **no** `tauri`, `GTK`, or `WebKit` dependency so the whole
//! module builds, lints and unit-tests on a headless Linux CI host (Task A1 / D0).
//!
//! Scope so far: the pure-data contracts everything else depends on — connection profiles
//! (fail-closed parsing), allowlisted `ssh` argv construction, deterministic operation
//! identifiers, the three-layer status honesty mapping, read-only owner payloads
//! (`bh-project discover` / `cell list`, Task A2), the Receptor event-stream decoder, argv
//! (`client … events`) and live pump (Task A3/A4), and the reconcile state machine for
//! unknown writes. Nothing here writes to an owner.

pub mod argv;
pub mod binding;
pub mod core;
pub mod core_requests;
pub mod model_probe;
pub mod opid;
pub mod owner;
pub mod path_rules;
pub mod profile;
pub mod receptor;
pub mod reconcile;
pub mod sidecar;
pub mod sse;
pub mod status;
pub mod stream;

pub use argv::{build_local_argv, build_ssh_argv, SshCommandError, ALLOWED_REMOTE_PROGRAMS};
pub use binding::{
    authorize_remote_dispatch, BindingError, BindingSet, HostPlatform, RemoteExecutionBinding,
    SshHop, BINDING_SCHEMA_VERSION,
};
pub use core::{
    core_now_argv, parse_core_now, CoreNowOutcome, CoreNowSnapshot, CoreProblem, CoreRefusal,
    BH_HOST,
};
pub use core_requests::{
    read_core_requests, state_root, CoreRequest, REQUESTS_DIR, STATE_DIR, STATE_ENV,
};
pub use model_probe::{parse_doctor, probe_argv, ProbeReport};
pub use opid::{operation_id, sha256_hex};
pub use owner::{
    cell_show_argv, cells_argv, discover_argv, file_list_argv, file_read_argv, init_argv,
    is_project_not_found, locate_argv, parse_cell_detail, parse_cells, parse_discovery,
    parse_file_list, parse_file_read, parse_init, parse_locate, parse_record_document,
    record_read_argv, request_link_argv, validate_file_path, validate_label, validate_root,
    CellDetail, CellSummary, Discovery, OwnerError, ProjectFileEntry, ProjectFileList,
    ProjectFileRead, ProjectInit, ProjectLocate, ProjectRef, RecordDocument, RecordRef, BH_PROJECT,
    MAX_FILE_LIST_LIMIT, MAX_FILE_READ_BYTES,
};
pub use profile::{ConnectionProfile, ProfileError, Transport};
pub use receptor::{
    continue_argv, events_argv, interrupt_argv, ledger_argv, runs_argv, start_argv,
    validate_loopback_url, validate_scope, ReceptorError, BH_RECEPTOR,
};
pub use reconcile::{AckOutcome, OwnerProof, ReconcileDialog, ReconcileState};
pub use sidecar::{
    bearer_token, ensure_advisor, exe_name, model_config, normalize_protocol, pick_port,
    plan_sidecar, plan_sidecar_with_direct, read_model_config, render_advisor_block, render_routes,
    serves_same_scope, validate_base_url, wait_until_listening, write_model_config, AdvisorConfig,
    ModelConfig, ModelRoute, SidecarPlan, ADVISOR_FACTORY, ADVISOR_ROUTE, DEFAULT_MODEL_PROTOCOL,
    MODEL_PROTOCOLS, ROUTES_ENV, SIDECAR_PROGRAM,
};
pub use sse::{Decoder, Frame, SseError, StreamEnd};
pub use status::{ExecutionStatus, LayerStatus, ScientificStatus, TransportStatus};
pub use stream::{pump_stream, PumpedStream, StreamError};
