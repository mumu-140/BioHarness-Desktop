//! Thin Tauri v2 shell.
//!
//! This crate owns the window, the capability ACL and the IPC surface — nothing else.
//! Every command delegates to `desktop-bridge` so the bridge stays GUI-free and unit
//! testable on headless CI (Task A1).
//!
//! Inside this crate the `tauri::command` macro deserialises owned arguments from the
//! webview payload, so borrowed parameters are not an option at this boundary.
#![allow(clippy::needless_pass_by_value)]
//!
//! Blocking commands carry `#[tauri::command(async)]`: without it Tauri runs a synchronous
//! command inline on the webview's event thread, so a 20 s Receptor start or a 180 s model
//! probe froze the whole window (no repaint, no spinner). `async` here means "on the thread
//! pool", not "awaitable business logic".

pub mod runner;

use std::io::Write;

use tauri::Manager;

use desktop_bridge::{
    authorize_remote_dispatch, build_local_argv, build_ssh_argv, cell_show_argv, cells_argv,
    continue_argv, core_now_argv, discover_argv, ensure_advisor, events_argv, file_list_argv,
    file_read_argv, init_argv, interrupt_argv, is_project_not_found, ledger_argv, locate_argv,
    model_config, parse_cell_detail, parse_cells, parse_core_now, parse_discovery, parse_doctor,
    parse_file_list, parse_file_read, parse_init, parse_locate, parse_record_document, pick_port,
    plan_sidecar_with_direct, probe_argv, pump_stream, read_core_requests, read_model_config,
    record_read_argv, request_link_argv, runs_argv, serves_same_scope, start_argv,
    wait_until_listening, write_model_config, BindingSet, ConnectionProfile, CoreNowOutcome,
    Decoder, HostPlatform, LayerStatus, RemoteExecutionBinding, ScientificStatus, SshHop,
    Transport, ALLOWED_REMOTE_PROGRAMS, BH_HOST, BH_PROJECT, BH_RECEPTOR, ROUTES_ENV,
};

use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

/// The engine payload this build shipped, resolved once at startup.
///
/// The renderer seeds the local profile from `bundled_engine` after its first paint, so a
/// command that fires during startup can arrive with no `local_bin_dir` at all — and a GUI
/// launch inherits no shell `PATH`, so that used to read as `program not found` on the very
/// first screen. Remembering the payload here answers that case with the engine this build
/// actually ships, whatever the renderer happens to know yet.
static BUNDLED_ENGINE: OnceLock<Option<String>> = OnceLock::new();

/// Fill a local profile's missing bin directory from the payload this build ships.
///
/// Only a `local` profile that states no directory is filled in: an operator who typed one
/// keeps it, an ssh profile is left alone, and a build with no payload stays honest about
/// `PATH` instead of inventing a path.
fn fill_local_bin_dir(profile: ConnectionProfile, bundled: Option<&str>) -> ConnectionProfile {
    if profile.transport != Transport::Local || profile.local_bin_dir.is_some() {
        return profile;
    }
    match bundled {
        Some(dir) => ConnectionProfile {
            local_bin_dir: Some(dir.to_owned()),
            ..profile
        },
        None => profile,
    }
}

/// Parse a profile and hand it back able to start this build's own engine.
///
/// Every command goes through here rather than `ConnectionProfile::from_json` directly, so no
/// call site can quietly reintroduce the startup race.
fn profile_from(raw: &str) -> Result<ConnectionProfile, String> {
    ConnectionProfile::from_json(raw)
        .map(|profile| fill_local_bin_dir(profile, BUNDLED_ENGINE.get().and_then(Option::as_deref)))
        .map_err(|error| error.to_string())
}

/// Validate a JSON profile and echo the normalised form.
///
/// # Errors
/// Returns the profile rejection message verbatim so the UI can render it.
#[tauri::command]
fn validate_profile(raw: String) -> Result<String, String> {
    let profile = profile_from(&raw)?;
    serde_json::to_string(&profile).map_err(|error| error.to_string())
}

/// Build the allowlisted `ssh` argv for a profile.
///
/// # Errors
/// Returns the rejection message verbatim; never falls back to a shell string.
#[tauri::command]
fn build_ssh_command(
    raw_profile: String,
    program: String,
    args: Vec<String>,
) -> Result<Vec<String>, String> {
    let profile = profile_from(&raw_profile)?;
    if profile.transport != Transport::Ssh {
        return Err("profile transport must be ssh".to_owned());
    }
    build_ssh_argv(&profile, &program, &args).map_err(|error| error.to_string())
}

/// Validate a `RemoteExecutionBinding` payload and echo the normalised form.
///
/// # Errors
/// Returns the schema or validation refusal verbatim (`HYBRID_PATH_UNBOUND`,
/// `NON_POSIX_EXECUTION_PATH`, …) so the UI renders exactly what was wrong.
#[tauri::command]
fn binding_validate(raw: String) -> Result<String, String> {
    let binding = RemoteExecutionBinding::from_json(&raw).map_err(|error| error.to_string())?;
    serde_json::to_string(&binding).map_err(|error| error.to_string())
}

/// Decide whether this host may dispatch one remote path under a binding.
///
/// `host_posix` is passed by the renderer only to exercise the Windows branch on a
/// POSIX CI host; omitted, the real host classification is used.
///
/// # Errors
/// `NON_POSIX_EXECUTION_PATH` for a Windows-style path, `HYBRID_PATH_UNBOUND` when a
/// non-POSIX host has no binding, otherwise the binding's own refusal.
#[tauri::command]
fn binding_authorize(
    raw: Option<String>,
    requested_path: String,
    host_posix: Option<bool>,
) -> Result<String, String> {
    let binding = match raw {
        Some(raw) => {
            Some(RemoteExecutionBinding::from_json(&raw).map_err(|error| error.to_string())?)
        }
        None => None,
    };
    let host = match host_posix {
        Some(true) => HostPlatform::Posix,
        Some(false) => HostPlatform::NonPosix,
        None => HostPlatform::current(),
    };
    let binding = authorize_remote_dispatch(host, binding.as_ref(), &requested_path)
        .map_err(|error| error.to_string())?;
    serde_json::to_string(&serde_json::json!({
        "binding_id": binding.binding_id,
        "remote_execution_root": binding.remote_execution_root,
        "path": requested_path,
    }))
    .map_err(|error| error.to_string())
}

/// Pull-check: hash the landed artifact and compare it with the remote digest.
///
/// The file name is resolved inside the binding's evidence directory, so a caller
/// cannot point this at an arbitrary path on the operator's disk.
///
/// # Errors
/// `EVIDENCE_CONTENT_DRIFT` naming both digests, a rejected name, or a read failure.
#[tauri::command(async)]
fn binding_verify_evidence(
    raw: String,
    file_name: String,
    remote_sha256: String,
) -> Result<String, String> {
    let binding = RemoteExecutionBinding::from_json(&raw).map_err(|error| error.to_string())?;
    let path = binding
        .evidence_path(&file_name)
        .map_err(|error| error.to_string())?;
    let landed = std::fs::read(&path)
        .map_err(|error| format!("cannot read evidence file {}: {error}", path.display()))?;
    let digest = binding
        .verify_evidence(&remote_sha256, &landed)
        .map_err(|error| error.to_string())?;
    serde_json::to_string(&serde_json::json!({
        "sha256": digest,
        "path": path.display().to_string(),
        "anchored": true,
    }))
    .map_err(|error| error.to_string())
}

/// Render the SSH Direct profile this binding dispatches through.
///
/// The profile is derived from the stored binding rather than authored separately, so the
/// remote root granted to `bh-receptor` cannot drift from the root the operator approved.
///
/// # Errors
/// Any binding refusal, or a malformed `ssh_target` / port / owner path.
#[tauri::command]
fn binding_direct_profile(
    raw: String,
    ssh_target: String,
    ssh_port: u16,
    ssh_identity_file: String,
    ssh_known_hosts: String,
) -> Result<String, String> {
    let binding = RemoteExecutionBinding::from_json(&raw).map_err(|error| error.to_string())?;
    binding
        .direct_profile(&ssh_target, ssh_port, &ssh_identity_file, &ssh_known_hosts)
        .map_err(|error| error.to_string())
}

/// Where the operator's bindings live: app config, never inside a research Project.
///
/// A binding names a local Cell directory and a remote root; keeping it beside records is how
/// it ends up in a shared bundle. Config directory, owner-private file, one document.
fn binding_store_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_config_dir()
        .map_err(|error| format!("无法定位配置目录：{error}"))?;
    std::fs::create_dir_all(&base).map_err(|error| format!("无法创建配置目录：{error}"))?;
    Ok(base.join("bindings.json"))
}

/// Read the stored set, treating "no file yet" as empty and anything else as a real answer.
///
/// # Errors
/// A read failure other than absence, or a stored document that no longer validates.
fn read_binding_set(path: &Path) -> Result<BindingSet, String> {
    match std::fs::read_to_string(path) {
        Ok(raw) => BindingSet::from_json(&raw).map_err(|error| error.to_string()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(BindingSet::empty()),
        Err(error) => Err(format!("无法读取绑定文件 {}：{error}", path.display())),
    }
}

/// Replace the stored set atomically, owner-private on POSIX hosts.
///
/// A half-written file would be worse than no file: the next start would read a document that
/// neither validates nor can be trusted, so the write goes to a temp file and is renamed.
///
/// # Errors
/// Any write, permission or rename failure.
fn write_binding_set(path: &Path, set: &BindingSet) -> Result<(), String> {
    let body = set.to_json().map_err(|error| error.to_string())?;
    let temp = path.with_extension("json.tmp");
    std::fs::write(&temp, body).map_err(|error| format!("无法写入绑定临时文件：{error}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt as _;
        std::fs::set_permissions(&temp, std::fs::Permissions::from_mode(0o600))
            .map_err(|error| format!("无法设置绑定文件权限：{error}"))?;
    }
    std::fs::rename(&temp, path).map_err(|error| format!("无法提交绑定文件：{error}"))
}

/// List stored bindings (validated on read).
///
/// # Errors
/// The store path or stored-document refusal verbatim.
#[tauri::command(async)]
fn bindings_list(app: tauri::AppHandle) -> Result<String, String> {
    let path = binding_store_path(&app)?;
    let set = read_binding_set(&path)?;
    set.to_json().map_err(|error| error.to_string())
}

/// Validate and save one binding, returning the whole updated set.
///
/// Saving an existing `binding_id` replaces it; a second id for a Cell that already has one is
/// refused, so "which root does this Cell use" keeps exactly one answer.
///
/// # Errors
/// The binding's own refusal (unknown fields, non-POSIX root, duplicate Cell, …).
#[tauri::command(async)]
fn binding_save(app: tauri::AppHandle, raw: String) -> Result<String, String> {
    let binding = RemoteExecutionBinding::from_json(&raw).map_err(|error| error.to_string())?;
    let path = binding_store_path(&app)?;
    let mut set = read_binding_set(&path)?;
    set.upsert(binding).map_err(|error| error.to_string())?;
    write_binding_set(&path, &set)?;
    set.to_json().map_err(|error| error.to_string())
}

/// Delete one binding by id, returning the whole updated set.
///
/// # Errors
/// `UnknownBinding` when the id was never stored, so the UI cannot report a delete that did
/// not happen; otherwise a write failure.
#[tauri::command(async)]
fn binding_delete(app: tauri::AppHandle, binding_id: String) -> Result<String, String> {
    let path = binding_store_path(&app)?;
    let mut set = read_binding_set(&path)?;
    set.remove(&binding_id).map_err(|error| error.to_string())?;
    write_binding_set(&path, &set)?;
    set.to_json().map_err(|error| error.to_string())
}

/// Compose the three-layer badge label from raw owner values.
///
/// # Errors
/// Never fails; kept as a command so the renderer has no honesty logic of its own.
#[tauri::command]
fn layer_badge(transport: String, execution: String, scientific: String) -> String {
    use desktop_bridge::{ExecutionStatus, TransportStatus};
    LayerStatus::new(
        TransportStatus::from_code(&transport),
        ExecutionStatus::from_receptor(&execution),
        ScientificStatus::from_core(&scientific),
    )
    .badge_label()
    .to_owned()
}

/// Build the argv for an owner program on whichever transport the profile names.
///
/// `local` is not a licence to run anything: the program still has to be on the owner
/// allowlist, and the bin directory (when given) is a path component, never a shell string.
///
/// # Errors
/// Propagates the profile/argv rejection message verbatim.
fn owner_argv(
    profile: &ConnectionProfile,
    program: &str,
    args: &[String],
) -> Result<Vec<String>, String> {
    match profile.transport {
        Transport::Ssh => build_ssh_argv(profile, program, args),
        Transport::Local => build_local_argv(profile, program, args),
    }
    .map_err(|error| error.to_string())
}

/// Run one read-only owner CLI over the profile's transport and parse its payload.
///
/// # Errors
/// Every failure mode is surfaced as a readable string: bad profile, unsafe root, refused
/// argv, transport failure, non-JSON payload, unknown schema. Nothing is guessed.
fn run_owner_read(
    raw_profile: &str,
    owner_args: Vec<String>,
    parse: fn(&str) -> Result<String, String>,
) -> Result<String, String> {
    let profile = profile_from(raw_profile)?;
    let argv = owner_argv(&profile, BH_PROJECT, &owner_args)?;
    let output = runner::run_program(&argv)?;
    parse(&output.stdout)
}

/// `bh-project --root <root> discover` — list Project roots (read-only).
///
/// # Errors
/// Propagates validation, transport and contract errors verbatim.
#[tauri::command(async)]
fn discover_projects(raw_profile: String, root: String) -> Result<String, String> {
    let args = discover_argv(&root).map_err(|error| error.to_string())?;
    run_owner_read(&raw_profile, args, |stdout| {
        let discovery = parse_discovery(stdout).map_err(|error| error.to_string())?;
        serde_json::to_string(&discovery).map_err(|error| error.to_string())
    })
}

/// Run one owner command over the profile and keep stdout even when the exit code is data.
///
/// `locate` reports "no Project here" as a JSON refusal with a non-zero exit, so the caller
/// decides what that means; a broken profile or an unreachable host stays an error.
///
/// # Errors
/// Profile validation, unsafe root and spawn failures.
fn run_owner_raw(raw_profile: &str, owner_args: Vec<String>) -> Result<runner::RawOutput, String> {
    let profile = profile_from(raw_profile)?;
    let argv = owner_argv(&profile, BH_PROJECT, &owner_args)?;
    runner::run_program_raw(&argv)
}

/// `bh-project --root <path> locate` — is this directory a Project, inside one, or plain?
///
/// Returns `{"found": true, "root": "<nearest Project root>"}` or `{"found": false}`. A plain
/// directory is an answer, not a failure: the renderer offers to initialise it.
///
/// # Errors
/// Only genuine failures: bad profile, unsafe path, or an owner refusal that is not
/// `ProjectNotFound`.
#[tauri::command(async)]
fn locate_root(raw_profile: String, root: String) -> Result<String, String> {
    let args = locate_argv(&root).map_err(|error| error.to_string())?;
    let output = run_owner_raw(&raw_profile, args)?;
    if output.succeeded {
        let located = parse_locate(&output.stdout).map_err(|error| error.to_string())?;
        return Ok(serde_json::json!({ "found": true, "root": located.root }).to_string());
    }
    let refusal = if output.stdout.trim().is_empty() {
        output.stderr.as_str()
    } else {
        output.stdout.as_str()
    };
    if is_project_not_found(refusal) {
        return Ok(serde_json::json!({ "found": false }).to_string());
    }
    Err(format!(
        "识别目录失败：{}",
        refusal.trim().chars().take(600).collect::<String>()
    ))
}

/// `bh-project --root <path> init --name .. --question .. --purpose .. --scope ..`.
///
/// The only owner write the shell performs outside request registration, and it happens only
/// after the user confirms on a directory `locate` already reported as plain. A non-zero exit
/// keeps the owner's own refusal text.
///
/// # Errors
/// Path/label validation, transport failure, or an owner refusal surfaced verbatim.
#[tauri::command(async)]
fn init_project(
    raw_profile: String,
    root: String,
    name: String,
    question: String,
    purpose: String,
    scope: String,
) -> Result<String, String> {
    let args =
        init_argv(&root, &name, &question, &purpose, &scope).map_err(|error| error.to_string())?;
    run_owner_read(&raw_profile, args, |stdout| {
        let created = parse_init(stdout).map_err(|error| error.to_string())?;
        serde_json::to_string(&created).map_err(|error| error.to_string())
    })
}

/// `bh-project --root <root> cell list` — list Cells of one Project (read-only).
///
/// # Errors
/// Propagates validation, transport and contract errors verbatim.
#[tauri::command(async)]
fn list_cells(raw_profile: String, root: String) -> Result<String, String> {
    let args = cells_argv(&root).map_err(|error| error.to_string())?;
    run_owner_read(&raw_profile, args, |stdout| {
        let cells = parse_cells(stdout).map_err(|error| error.to_string())?;
        serde_json::to_string(&cells).map_err(|error| error.to_string())
    })
}

/// `bh-project --root <root> cell show <cell_id>` — one Cell with intent, capability and
/// record references (read-only).
///
/// # Errors
/// Propagates validation, transport and contract errors verbatim.
#[tauri::command(async)]
fn cell_detail(raw_profile: String, root: String, cell_id: String) -> Result<String, String> {
    let args = cell_show_argv(&root, &cell_id).map_err(|error| error.to_string())?;
    run_owner_read(&raw_profile, args, |stdout| {
        let detail = parse_cell_detail(stdout).map_err(|error| error.to_string())?;
        serde_json::to_string(&detail).map_err(|error| error.to_string())
    })
}

/// `bh-project --root <root> record-read <cell_id> <record_id> --sha256 <digest>`.
///
/// The owner re-hashes the T3 and refuses on mismatch, so a successful read is the
/// evidence-honesty check itself (FI-04). Whatever the owner prints is returned verbatim
/// as long as it is JSON; this shell never re-derives a digest of its own.
///
/// # Errors
/// Propagates validation and transport errors verbatim; a digest mismatch surfaces as the
/// owner's own non-zero exit message.
#[tauri::command(async)]
fn read_record(
    raw_profile: String,
    root: String,
    cell_id: String,
    record_id: String,
    sha256: String,
) -> Result<String, String> {
    let args = record_read_argv(&root, &cell_id, &record_id, &sha256)
        .map_err(|error| error.to_string())?;
    run_owner_read(&raw_profile, args, |stdout| {
        let document = parse_record_document(stdout).map_err(|error| error.to_string())?;
        serde_json::to_string(&document).map_err(|error| error.to_string())
    })
}

/// `bh-project file list` — one page of real workspace entries (read-only).
///
/// The owner hides `.bioharness/` and refuses symlinks/junctions on its own; the shell never
/// walks the tree itself, so what the rail shows is exactly what the owner is willing to hand
/// out.
///
/// # Errors
/// Validation, transport and contract errors, each verbatim.
#[tauri::command(async)]
fn project_file_list(
    raw_profile: String,
    root: String,
    path: Option<String>,
    limit: Option<u32>,
    offset: Option<u32>,
) -> Result<String, String> {
    let args = file_list_argv(
        &root,
        path.as_deref(),
        limit.unwrap_or(200),
        offset.unwrap_or(0),
    )
    .map_err(|error| error.to_string())?;
    run_owner_read(&raw_profile, args, |stdout| {
        let listed = parse_file_list(stdout).map_err(|error| error.to_string())?;
        serde_json::to_string(&listed).map_err(|error| error.to_string())
    })
}

/// `bh-project file read` — one file with the whole-file digest the owner computed.
///
/// # Errors
/// Validation, transport and contract errors, each verbatim.
#[tauri::command(async)]
fn project_file_read(
    raw_profile: String,
    root: String,
    path: String,
    max_bytes: Option<u32>,
    offset: Option<u32>,
) -> Result<String, String> {
    let args = file_read_argv(
        &root,
        &path,
        max_bytes.unwrap_or(262_144),
        offset.unwrap_or(0),
    )
    .map_err(|error| error.to_string())?;
    run_owner_read(&raw_profile, args, |stdout| {
        let read = parse_file_read(stdout).map_err(|error| error.to_string())?;
        serde_json::to_string(&read).map_err(|error| error.to_string())
    })
}

/// `bh-receptor client … interrupt` — ask the owner to cancel one run.
///
/// The shell never kills a process to stop a turn: the owner decides, rewrites the run state
/// and the stream then ends with its own `run.ended` reason.
///
/// # Errors
/// Profile/argv rejection or transport failure; an owner refusal is returned verbatim.
#[tauri::command(async)]
fn receptor_interrupt(
    raw_profile: String,
    url: String,
    token_file: String,
    run_id: String,
) -> Result<String, String> {
    let profile = profile_from(&raw_profile)?;
    let owner_args =
        interrupt_argv(&url, &token_file, &run_id).map_err(|error| error.to_string())?;
    let argv = owner_argv(&profile, BH_RECEPTOR, &owner_args)?;
    let output = runner::run_program_raw(&argv)?;
    if !output.succeeded {
        let refusal = if output.stdout.trim().is_empty() {
            output.stderr.trim().to_owned()
        } else {
            output.stdout.trim().to_owned()
        };
        return Err(format!("中断被拒绝：{refusal}"));
    }
    Ok(output.stdout)
}

/// `bh-receptor client … ledger` — one conversation's durable history.
///
/// # Errors
/// Profile/argv rejection, transport failure, or a non-JSON reply.
#[tauri::command(async)]
fn conversation_ledger(
    raw_profile: String,
    url: String,
    token_file: String,
    conversation_id: String,
) -> Result<String, String> {
    let profile = profile_from(&raw_profile)?;
    let owner_args =
        ledger_argv(&url, &token_file, &conversation_id).map_err(|error| error.to_string())?;
    let argv = owner_argv(&profile, BH_RECEPTOR, &owner_args)?;
    let budget = std::time::Duration::from_secs(60);
    let output = runner::run_program_bounded(&argv, budget)?;
    let ledger: serde_json::Value = serde_json::from_str(&output.stdout)
        .map_err(|error| format!("会话历史不是 JSON：{error}"))?;
    serde_json::to_string(&ledger).map_err(|error| error.to_string())
}

/// `bh-project request link <cell_id> <request_id>` — register a Request into its Cell.
///
/// Core hands the Request ID to the consumer; Projects never calls Core, so the ID is stored
/// verbatim. Without this write a Cell owns no Request, the workflow panel can only be driven
/// by a hand-typed id, and the owner's own G18 refusal keeps firing. The reply is the Cell
/// manifest itself, so the panel refreshes from this answer instead of re-reading.
///
/// # Errors
/// Profile/argv rejection, transport failure, or a reply that is not a Cell manifest (for
/// example the owner's `RequestOwned` refusal, which comes back verbatim).
#[tauri::command(async)]
fn link_request(
    raw_profile: String,
    root: String,
    cell_id: String,
    request_id: String,
) -> Result<String, String> {
    let args =
        request_link_argv(&root, &cell_id, &request_id).map_err(|error| error.to_string())?;
    // The transport is exactly the read path's (same profile, same argv shape); only the
    // subcommand differs and the owner decides whether the write is legal.
    run_owner_read(&raw_profile, args, |stdout| {
        let detail = parse_cell_detail(stdout).map_err(|error| error.to_string())?;
        serde_json::to_string(&detail).map_err(|error| error.to_string())
    })
}

/// Message the panel shows when a remote profile cannot offer a request inventory.
const CORE_REQUESTS_REMOTE: &str =
    "远端工作区的请求存档没有只读命令面可读，这个 Cell 仍需手填 request id";

/// `<state>/requests/*.json` — the requests one workspace custody already holds (read-only).
///
/// Core records every request on disk and exposes no listing call (its own rules only allow
/// fixes and deletions), so the panel reads the custody instead of asking the Agent to retype
/// an id. Nothing here writes: registration still goes through `request link`.
///
/// # Errors
/// Profile rejection, an unusable root, or an SSH profile. A remote host keeps the custody on
/// its own disk and offers no read-only command surface for a hidden state directory, so the
/// answer there is the manual field, not a guessed list.
#[tauri::command(async)]
fn core_requests(raw_profile: String, root: String) -> Result<String, String> {
    let profile = profile_from(&raw_profile)?;
    if profile.transport == Transport::Ssh {
        return Err(CORE_REQUESTS_REMOTE.to_owned());
    }
    let requests = read_core_requests(&root).map_err(|error| error.to_string())?;
    serde_json::to_string(&requests).map_err(|error| error.to_string())
}

/// `bioharness-host now --workspace <workspace> [request_id]` — what Core says to do next.
///
/// Core's refusal (`ok=false`) is a verdict, not a transport failure, so it is returned as a
/// normal payload with `ok: false` and its own `code` / `knownRequestIds` intact.
///
/// # Errors
/// Profile/argv rejection, transport failure, or a payload that is neither guidance nor a
/// refusal.
#[tauri::command(async)]
fn core_now(
    raw_profile: String,
    workspace: String,
    request_id: Option<String>,
) -> Result<String, String> {
    let now_args =
        core_now_argv(&workspace, request_id.as_deref()).map_err(|error| error.to_string())?;
    let profile = profile_from(&raw_profile)?;
    let argv = owner_argv(&profile, BH_HOST, &now_args)?;
    // A refusal exits non-zero, so the run may come back as an error string carrying Core's
    // own JSON on stdout; re-parse whatever we got before deciding it failed.
    let payload = match runner::run_program(&argv) {
        Ok(output) => output.stdout,
        Err(message) => message,
    };
    match parse_core_now(&extract_json(&payload)) {
        Ok(CoreNowOutcome::Guidance(snapshot)) => {
            let mut value = serde_json::to_value(&snapshot).map_err(|error| error.to_string())?;
            value["ok"] = serde_json::Value::Bool(true);
            serde_json::to_string(&value).map_err(|error| error.to_string())
        }
        Ok(CoreNowOutcome::Refused(refusal)) => {
            let mut value = serde_json::to_value(&refusal).map_err(|error| error.to_string())?;
            value["ok"] = serde_json::Value::Bool(false);
            serde_json::to_string(&value).map_err(|error| error.to_string())
        }
        Err(error) => Err(error.to_string()),
    }
}

/// Pull the first JSON object out of a runner error string (`<cli> 执行失败：{...}`).
fn extract_json(payload: &str) -> String {
    let trimmed = payload.trim();
    if let Some(start) = trimmed.find('{') {
        return trimmed[start..].trim().to_owned();
    }
    trimmed.to_owned()
}

/// Continue an interrupted session with a genuinely new user message.
///
/// This is the other half of "resumable from the UI": the listing says which conversation
/// was cut off, and this sends the next turn into that same conversation. The owner refuses
/// an empty message on purpose — resuming must never replay a side-effecting prior turn, so
/// the caller has to say something new. The idempotency key is derived from
/// (conversation, message), which makes a double click a duplicate ACK instead of a second
/// turn.
///
/// # Errors
/// Returns validation, transport and owner refusals verbatim; a body that is not JSON is
/// refused rather than passed to the renderer as an accepted turn.
#[tauri::command(async)]
fn continue_turn(
    raw_profile: String,
    url: String,
    token_file: String,
    conversation_id: String,
    user_message: String,
) -> Result<String, String> {
    if user_message.trim().is_empty() {
        return Err("续跑必须附带新的用户输入，不接受空消息重放上一轮".to_owned());
    }
    if user_message.chars().count() > 20_000 {
        return Err("续跑输入超过 20000 字符".to_owned());
    }
    let key = desktop_bridge::operation_id("receptor.continue", &[&conversation_id, &user_message]);
    let owner_args = continue_argv(&url, &token_file, &conversation_id, &key)
        .map_err(|error| error.to_string())?;
    let profile = profile_from(&raw_profile)?;
    let argv = owner_argv(&profile, BH_RECEPTOR, &owner_args)?;
    let body = serde_json::json!({
        "conversation_id": conversation_id,
        "user_message": user_message,
    })
    .to_string();

    let budget = std::time::Duration::from_secs(180);
    let output = runner::run_program_with_stdin(&argv, &body, budget)?;
    if output.timed_out {
        return Err(
            "续跑请求 180 秒内没有得到 owner 的受理回执；检查 owner 状态后再决定是否重试"
                .to_owned(),
        );
    }
    let receipt: serde_json::Value =
        serde_json::from_str(&output.stdout).map_err(|_| owner_refusal(&output.stdout))?;
    serde_json::to_string(&receipt).map_err(|error| error.to_string())
}

/// One readable line for an owner call that did not answer with a receipt.
///
/// The bundled CLI reports an HTTP refusal as a Python traceback on stderr, and the runner
/// hands that text back as the "stdout" when stdout was empty. Showing the raw `serde_json`
/// offset ("expected value at line 1 column 1") told the person clicking the button nothing
/// about *why* the turn was refused — a busy conversation reads exactly like a broken engine.
fn owner_refusal(raw: &str) -> String {
    if let Some(status) = owner_http_status(raw) {
        let advice = if status.starts_with("409") {
            "这一支已有正在执行的轮次：等它收尾，或先在执行追踪里中断"
        } else if status.starts_with("400") {
            "owner 认为这一轮的请求不完整（缺 conversation_id / 消息为空）"
        } else if status.starts_with("401") || status.starts_with("403") {
            "本机 token 不被接受：重开一次 Receptor 再试"
        } else if status.starts_with("404") {
            "owner 找不到这一轮或这一支对话"
        } else {
            "owner 拒绝了这一次调用"
        };
        return format!("owner 拒绝（HTTP {status}）：{advice}");
    }
    let tail = raw
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .filter(|line| !line.starts_with("File \""))
        .rfind(|line| !line.starts_with("Traceback"))
        .unwrap_or("");
    if tail.is_empty() {
        return "owner 没有给出受理回执，也没有说明原因".to_owned();
    }
    let capped: String = tail.chars().take(200).collect();
    format!("owner 没有给出受理回执：{capped}")
}

/// The `409 Conflict` / `400 Bad Request` an HTTP-aware client prints, if this text has one.
fn owner_http_status(raw: &str) -> Option<String> {
    let marker = "Client error '";
    let at = raw.find(marker)?;
    let rest = &raw[at + marker.len()..];
    let end = rest.find('\'')?;
    let status = rest[..end].trim();
    (!status.is_empty()).then(|| status.to_owned())
}

/// Open a new Agent turn on the running Receptor (`client start`).
///
/// This is what turns the research page from a viewer into a starting point: the owner mints a
/// new conversation, records what it does in the Ledger, and stamps a scientific Request when
/// the turn runs in `research` mode. Scope is mandatory there — a research turn without an
/// absolute project root and a Cell would let Core fall back to "the newest request" (gap G18),
/// which is exactly the guess this client refuses to make.
///
/// A `chat` turn is the opposite: passing a scope with it would make a plain conversation look
/// bound to a branch, so the combination is refused instead of silently ignored.
///
/// # Errors
/// Returns validation, transport and owner refusals verbatim; a receipt that is not JSON is
/// refused rather than shown as an accepted turn.
#[tauri::command(async)]
fn start_turn(raw_profile: String, request: String) -> Result<String, String> {
    #[derive(serde::Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct StartRequest {
        url: String,
        token_file: String,
        user_message: String,
        mode: String,
        route: Option<String>,
        project_root: Option<String>,
        cell_id: Option<String>,
    }
    let request: StartRequest = serde_json::from_str(&request)
        .map_err(|error| format!("开始一轮的请求不是 JSON：{error}"))?;
    let user_message = request.user_message.clone();
    let mode = request.mode.clone();
    if user_message.trim().is_empty() {
        return Err("开始一轮必须有研究问题，不接受空消息".to_owned());
    }
    if user_message.chars().count() > 20_000 {
        return Err("研究问题超过 20000 字符".to_owned());
    }
    let route = request
        .route
        .clone()
        .unwrap_or_else(|| "default".to_owned());
    let scope = match (
        mode.as_str(),
        request.project_root.as_deref(),
        request.cell_id.as_deref(),
    ) {
        ("research", Some(root), Some(cell)) => {
            if !std::path::Path::new(root).is_absolute() {
                return Err("research 轮次的 project_root 必须是绝对路径".to_owned());
            }
            if cell.trim().is_empty() {
                return Err("research 轮次必须指定 Cell".to_owned());
            }
            Some((root.to_owned(), cell.to_owned()))
        }
        ("research", _, _) => {
            return Err("research 轮次必须同时给出 project_root 与 Cell".to_owned());
        }
        ("chat", None, None) => None,
        ("chat", _, _) => {
            return Err("chat 轮次不接受项目范围：普通对话不绑定分支".to_owned());
        }
        (other, _, _) => {
            return Err(format!(
                "未知的轮次模式：{other}（只接受 chat 或 research）"
            ));
        }
    };

    let key = desktop_bridge::operation_id(
        "receptor.start",
        &[
            &mode,
            scope.as_ref().map_or("", |(root, _)| root.as_str()),
            scope.as_ref().map_or("", |(_, cell)| cell.as_str()),
            &user_message,
        ],
    );
    let owner_args =
        start_argv(&request.url, &request.token_file, &key).map_err(|error| error.to_string())?;
    let profile = profile_from(&raw_profile)?;
    let argv = owner_argv(&profile, BH_RECEPTOR, &owner_args)?;

    let mut body = serde_json::json!({
        "user_message": user_message,
        "route": route,
        "mode": mode,
    });
    if let Some((root, cell)) = &scope {
        body["project_root"] = serde_json::Value::String(root.clone());
        body["cell_id"] = serde_json::Value::String(cell.clone());
    }

    let budget = std::time::Duration::from_secs(180);
    let output = runner::run_program_with_stdin(&argv, &body.to_string(), budget)?;
    if output.timed_out {
        return Err(
            "180 秒内没有得到 owner 的受理回执；先去「执行追踪」确认这一轮是否已经起来，再决定是否重试"
                .to_owned(),
        );
    }
    let receipt: serde_json::Value =
        serde_json::from_str(&output.stdout).map_err(|_| owner_refusal(&output.stdout))?;
    serde_json::to_string(&receipt).map_err(|error| error.to_string())
}

/// List this host's runs for one Cell — the only honest way a relaunched app finds a session.
///
/// A hard `kill` leaves the UI with no in-memory run list. The durable Ledger still knows
/// what ran, so the shell asks it rather than guessing from "the last thing in the chat".
/// The owner has already rewritten an unfinished run to `INTERRUPTED` on restart; this
/// command neither replays it nor pretends it finished.
///
/// # Errors
/// Returns the scope/transport rejection verbatim; a non-JSON reply is refused instead of
/// being passed to the renderer as if it were a listing.
#[tauri::command(async)]
fn list_runs(
    raw_profile: String,
    url: String,
    token_file: String,
    project_root: Option<String>,
    cell_id: Option<String>,
    limit: Option<u16>,
) -> Result<String, String> {
    let profile = profile_from(&raw_profile)?;
    let owner_args = runs_argv(
        &url,
        &token_file,
        project_root.as_deref(),
        cell_id.as_deref(),
        limit.unwrap_or(20),
    )
    .map_err(|error| error.to_string())?;
    let argv = owner_argv(&profile, BH_RECEPTOR, &owner_args)?;

    let budget = std::time::Duration::from_secs(30);
    let output = runner::run_program_bounded(&argv, budget)?;
    let listing: serde_json::Value = serde_json::from_str(&output.stdout)
        .map_err(|error| format!("运行列表不是 JSON：{error}"))?;
    serde_json::to_string(&listing).map_err(|error| error.to_string())
}

/// Read the Receptor event stream of one run, bounded by a deadline.
///
/// Returns the decoded frames plus the honest verdict: a stream that stops without a
/// `run.ended` frame is resumable, never successful (FI-03).
///
/// # Errors
/// Profile/argv rejection, transport failure, or a malformed frame. A deadline is not an
/// error; it comes back as `cleanEnd=false` with whatever arrived.
#[tauri::command(async)]
fn read_run_events(
    raw_profile: String,
    url: String,
    token_file: String,
    run_id: String,
    last_event_id: Option<u64>,
    wait_ms: u64,
) -> Result<String, String> {
    let profile = profile_from(&raw_profile)?;
    let owner_args = events_argv(&url, &token_file, &run_id, last_event_id)
        .map_err(|error| error.to_string())?;
    let argv = owner_argv(&profile, BH_RECEPTOR, &owner_args)?;

    let budget = std::time::Duration::from_millis(wait_ms.clamp(1_000, 120_000));
    let output = runner::run_program_bounded(&argv, budget)?;

    let mut decoder = Decoder::new();
    let frames = decoder
        .push(&output.stdout)
        .map_err(|error| error.to_string())?;
    let end = decoder.finish();
    let payload = serde_json::json!({
        "frames": frames
            .into_iter()
            .map(|frame| serde_json::json!({
                "id": frame.id,
                "event": frame.event,
                "data": frame.data,
            }))
            .collect::<Vec<_>>(),
        "cleanEnd": end.clean_end,
        "lastEventId": end.last_event_id,
        "verdict": end.label(),
        "timedOut": output.timed_out,
    });
    Ok(payload.to_string())
}

/// Stream one run's events, pushing every frame to the webview as it arrives.
///
/// Same honesty contract as `read_run_events`: a stream that stops before `run.ended` is
/// resumable, never successful (FI-03), and `request_open: null` stays `UNKNOWN` upstream.
///
/// # Errors
/// Returns the rejection message verbatim; a deadline is reported in the payload, not as an
/// error, because a resumable partial stream is a fact the UI must show.
#[tauri::command]
async fn stream_run_events(
    raw_profile: String,
    url: String,
    token_file: String,
    run_id: String,
    last_event_id: Option<u64>,
    max_ms: u64,
    on_frame: tauri::ipc::Channel<String>,
) -> Result<String, String> {
    let profile = profile_from(&raw_profile)?;
    let owner_args = events_argv(&url, &token_file, &run_id, last_event_id)
        .map_err(|error| error.to_string())?;
    let argv = owner_argv(&profile, BH_RECEPTOR, &owner_args)?;

    tauri::async_runtime::spawn_blocking(move || pump_live(&argv, max_ms, on_frame))
        .await
        .map_err(|error| format!("推流任务失败：{error}"))?
}

/// Read the child's stdout until it closes, forwarding frames and returning the verdict.
fn pump_live(
    argv: &[String],
    max_ms: u64,
    on_frame: tauri::ipc::Channel<String>,
) -> Result<String, String> {
    use std::io::BufReader;
    use std::time::{Duration, Instant};

    let mut child = runner::spawn_stream(argv)?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "推流进程没有 stdout，拒绝继续".to_owned())?;
    let pump = std::thread::spawn(move || {
        let mut reader = BufReader::new(stdout);
        pump_stream(&mut reader, |frame| {
            let payload = serde_json::json!({
                "id": frame.id,
                "event": frame.event,
                "data": frame.data,
            });
            let _ = on_frame.send(payload.to_string());
        })
    });

    let budget = Duration::from_millis(max_ms.clamp(1_000, 600_000));
    let deadline = Instant::now() + budget;
    let mut timed_out = false;
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) => {}
            Err(error) => {
                let _ = child.kill();
                return Err(format!("等待推流进程失败：{error}"));
            }
        }
        if Instant::now() >= deadline {
            timed_out = true;
            let _ = child.kill();
            break;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    let _ = child.wait();

    let pumped = match pump.join() {
        Ok(Ok(pumped)) => pumped,
        Ok(Err(error)) => return Err(error.to_string()),
        Err(_) => return Err("推流线程异常结束".to_owned()),
    };
    let end = pumped.end;
    let payload = serde_json::json!({
        "frames": pumped.frames,
        "cleanEnd": end.clean_end,
        "lastEventId": end.last_event_id,
        "verdict": end.label(),
        "timedOut": timed_out,
    });
    Ok(payload.to_string())
}

/// Probe the local owner CLIs so `local` mode can say what is actually installed.
///
/// Each program is asked for `--help`; the answer is reported as it came back. A missing
/// binary is reported as missing — never as "ready", because a profile that names a
/// directory does not prove the directory holds a working CLI.
///
/// # Errors
/// Returns a rejection only when the profile is not a valid `local` profile; per-program
/// outcomes are data.
#[tauri::command(async)]
fn local_probe(raw_profile: String) -> Result<String, String> {
    let profile = profile_from(&raw_profile)?;
    if profile.transport != Transport::Local {
        return Err("本机探活只适用于 local 配置".to_owned());
    }
    let help = ["--help".to_owned()];
    let programs = ALLOWED_REMOTE_PROGRAMS
        .iter()
        .map(|program| {
            let outcome = match owner_argv(&profile, program, &help) {
                Ok(argv) => runner::run_program(&argv),
                Err(error) => Err(error),
            };
            serde_json::json!({
                "program": program,
                "ok": outcome.is_ok(),
                "detail": outcome.err().unwrap_or_default(),
            })
        })
        .collect::<Vec<_>>();
    Ok(serde_json::json!({ "programs": programs }).to_string())
}

/// Where the engine payload shipped inside this build lives, if the build has one.
///
/// A bundled payload is the difference between "install and it works" and "install, then go
/// find a Python environment": the shell can seed the local profile from this path instead of
/// asking the user to type it. `None` keeps the honest fallback (PATH lookup, then a readable
/// spawn error).
#[tauri::command]
fn bundled_engine(app: tauri::AppHandle) -> Option<String> {
    let resolved = engine_dir(&app);
    // One line on stderr so a smoke run can prove the payload was found without a screenshot.
    eprintln!("bundled_engine -> {resolved:?}");
    resolved
}

/// Path of the bundled engine payload, or `None` when this build ships none.
fn engine_dir(app: &tauri::AppHandle) -> Option<String> {
    let base = app.path().resource_dir().ok()?;
    let dir = base.join("engine").join("bh-engine");
    // `.exe` exists only on Windows, and checking both keeps this honest on every platform.
    let has_bh_project = dir.join("bh-project").is_file() || dir.join("bh-project.exe").is_file();
    // Windows reports `resource_dir()` as `\\?\C:\…`, and a verbatim path cannot carry the
    // forward slash the local argv builder used to join on: that was `os error 123`, and the
    // installed app could not start a single owner command. Hand out the plain form instead.
    has_bh_project.then(|| desktop_bridge::path_rules::simplify_verbatim(&dir.to_string_lossy()))
}

/// What this build actually is: version, host platform, engine payload and config directory.
///
/// The settings surface needs a way to answer "which build is installed, and where does it
/// keep its engine and its config" without the operator hunting through the filesystem. It
/// reads no secret: the route file's path, never the key. Paths that cannot be resolved come
/// back as `null` rather than failing the whole card.
#[tauri::command]
fn app_info(app: tauri::AppHandle) -> String {
    let engine = engine_dir(&app);
    let config = app.path().app_config_dir().ok();
    let local_model = model_config_dir(&app)
        .ok()
        .and_then(|dir| model_config(&dir).ok())
        .map(|config| config.routes.to_string_lossy().to_string());
    serde_json::json!({
        "version": app.package_info().version.to_string(),
        "tauriVersion": tauri::VERSION,
        "platform": std::env::consts::OS,
        "arch": std::env::consts::ARCH,
        "engineDir": engine,
        "configDir": config.map(|path| path.to_string_lossy().to_string()),
        "modelRoutesFile": local_model,
        "logFile": log_file(&app).map(|path| path.to_string_lossy().to_string()),
    })
    .to_string()
}

/// Where this install keeps its own diagnostics log.
///
/// Inside the app config directory, next to the model route: a support question ("it did
/// nothing") needs a file the operator can open without a terminal.
fn log_file(app: &tauri::AppHandle) -> Option<PathBuf> {
    let base = app.path().app_config_dir().ok()?;
    Some(base.join("logs").join("desktop.log"))
}

/// Append one line, best effort: diagnostics must never be the reason a command fails.
fn append_line(app: &tauri::AppHandle, level: &str, message: &str) {
    let Some(path) = log_file(app) else {
        return;
    };
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_secs());
    if let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
    {
        let _ = file.write_all(format!("[{secs}] {level} {message}\n").as_bytes());
    }
}

/// Record one renderer-side failure in this install's log, so the settings page can offer it.
#[tauri::command]
fn append_log(app: tauri::AppHandle, level: String, message: String) {
    append_line(&app, &level, &message);
}

/// Open the log directory in the platform file manager and hand its path back to the UI.
#[tauri::command]
fn open_log_dir(app: tauri::AppHandle) -> Result<String, String> {
    let path = log_file(&app).ok_or("无法定位日志目录")?;
    let dir = path.parent().ok_or("日志目录不可用")?.to_path_buf();
    std::fs::create_dir_all(&dir).map_err(|error| format!("无法创建日志目录：{error}"))?;
    #[cfg(target_os = "macos")]
    let opener = "open";
    #[cfg(target_os = "windows")]
    let opener = "explorer";
    #[cfg(all(unix, not(target_os = "macos")))]
    let opener = "xdg-open";
    std::process::Command::new(opener)
        .arg(&dir)
        .spawn()
        .map_err(|error| format!("无法打开日志目录：{error}"))?;
    Ok(dir.to_string_lossy().to_string())
}

/// A running local Receptor, owned by the shell so nothing is left behind.
struct Sidecar {
    /// `Some` when this shell spawned it; `None` when it was adopted from a previous session
    /// (a Receptor that outlived the window still holds the ledger, so starting a second one
    /// for the same workspace can only fail).
    child: Option<std::process::Child>,
    url: String,
    token_file: String,
    port: u16,
    workspace: String,
    /// `Some` only in mixed mode: the derived Direct profile this service dispatches through.
    direct: Option<PathBuf>,
}

/// Registry for the single local Receptor this shell may run.
#[derive(Default)]
struct SidecarState(Mutex<Option<Sidecar>>);

/// Where the address of the last Receptor started for a workspace is remembered.
const RECEPTOR_STATE: &str = "receptor.state.json";

/// Reuse the Receptor already serving this scope, or release the one this shell owns so the
/// requested workspace can be served instead.
///
/// Reuse is only honest for the same workspace *and* the same dispatch scope: handing out another
/// workspace's address and token would silently serve the wrong Cell root. Switching Projects is
/// a normal move, so an owned service is stopped rather than refused; a service adopted after a
/// restart cannot be stopped from here, and saying so is better than pretending the switch worked.
fn reuse_or_release(
    app: &tauri::AppHandle,
    state: &tauri::State<SidecarState>,
    workspace: &str,
    direct: Option<&std::path::Path>,
) -> Result<Option<String>, String> {
    let mut guard = state.0.lock().map_err(|_| "本机状态锁不可用".to_owned())?;
    let Some(running) = guard.as_ref() else {
        return Ok(None);
    };
    if serves_same_scope(
        std::path::Path::new(&running.workspace),
        running.direct.as_deref(),
        std::path::Path::new(workspace),
        direct,
    ) {
        return Ok(Some(
            serde_json::json!({
                "running": true,
                "url": running.url,
                "tokenFile": running.token_file,
                "port": running.port,
                "workspace": running.workspace,
                "reused": true,
            })
            .to_string(),
        ));
    }
    if running.child.is_none() {
        return Err(format!(
            "本机 Receptor 正在服务另一个项目：{}（{}）。它不是本应用这次启动的，无法自动停：先退出该进程，再切回这个项目。",
            running.workspace, running.url
        ));
    }
    if let Some(mut previous) = guard.take() {
        if let Some(child) = previous.child.as_mut() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
    if let Ok(dir) = model_config_dir(app) {
        let _ = std::fs::remove_file(dir.join(RECEPTOR_STATE));
    }
    Ok(None)
}

/// Adopt the Receptor remembered on disk when it is still listening for this same scope.
///
/// A Receptor outlives the window and keeps the ledger's single-owner lock; spawning a second
/// one for the same workspace can only fail, so the honest move is to reuse the live address.
fn adopt_running_receptor(
    dir: &std::path::Path,
    workspace: &str,
    direct: Option<&std::path::Path>,
) -> Option<Sidecar> {
    let text = std::fs::read_to_string(dir.join(RECEPTOR_STATE)).ok()?;
    let value: serde_json::Value = serde_json::from_str(&text).ok()?;
    let port = u16::try_from(value.get("port")?.as_u64()?).ok()?;
    let url = value.get("url")?.as_str()?.to_owned();
    let token_file = value.get("tokenFile")?.as_str()?.to_owned();
    let saved_workspace = value.get("workspace")?.as_str()?.to_owned();
    let saved_direct = value
        .get("direct")
        .and_then(|item| item.as_str())
        .map(PathBuf::from);
    if !serves_same_scope(
        std::path::Path::new(&saved_workspace),
        saved_direct.as_deref(),
        std::path::Path::new(workspace),
        direct,
    ) {
        return None;
    }
    if !std::path::Path::new(&token_file).is_file() {
        return None;
    }
    let address = std::net::SocketAddr::from(([127, 0, 0, 1], port));
    std::net::TcpStream::connect_timeout(&address, std::time::Duration::from_millis(400)).ok()?;
    Some(Sidecar {
        child: None,
        url,
        token_file,
        port,
        workspace: saved_workspace,
        direct: saved_direct,
    })
}

/// Where the model route file and API key live for this install.
///
/// The app config directory, not the research workspace: `bioharness_model_api` refuses a route
/// file inside the workspace, and it is right to — writing a key next to a Project's records is
/// how it ends up in a bundle someone shares.
fn model_config_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_config_dir()
        .map_err(|error| format!("无法定位配置目录：{error}"))?;
    model_config(&base.join("model")).map(|config| config.dir)
}

/// Report whether a local model route is configured (never the key itself).
///
/// # Errors
/// Returns the config-directory error verbatim.
#[tauri::command]
fn local_model_config(app: tauri::AppHandle) -> Result<String, String> {
    let dir = model_config_dir(&app)?;
    let config = model_config(&dir)?;
    let configured = config.routes.is_file() && config.key.is_file();
    let route = configured.then(|| read_model_config(&config)).flatten();
    let (model, base_url, protocol) = match route {
        Some(route) => (route.model, route.base_url, route.protocol),
        None => (
            String::new(),
            String::new(),
            desktop_bridge::DEFAULT_MODEL_PROTOCOL.to_owned(),
        ),
    };
    Ok(serde_json::json!({
        "configured": configured,
        "dir": dir.to_string_lossy(),
        "routesFile": config.routes.to_string_lossy(),
        "model": model,
        "baseUrl": base_url,
        "protocol": protocol,
        "protocols": desktop_bridge::MODEL_PROTOCOLS,
    })
    .to_string())
}

/// Persist one OpenAI-compatible chat route, owner-private.
///
/// # Errors
/// Rejects an unsafe base URL, an empty model or key, and any I/O failure.
#[tauri::command]
fn save_local_model_config(
    app: tauri::AppHandle,
    base_url: String,
    model: String,
    api_key: String,
    protocol: String,
) -> Result<String, String> {
    let dir = model_config_dir(&app)?;
    let config = model_config(&dir)?;
    write_model_config(&config, &base_url, &model, &protocol, &api_key, 3)?;
    Ok(serde_json::json!({
        "configured": true,
        "dir": dir.to_string_lossy(),
        "routesFile": config.routes.to_string_lossy(),
        "model": model.trim(),
        "baseUrl": base_url.trim(),
        "protocol": protocol.trim(),
        "protocols": desktop_bridge::MODEL_PROTOCOLS,
    })
    .to_string())
}

/// Try one live model call with the settings the form is holding, without saving them.
///
/// This is deliberately not an HTTP client of our own: it runs the bundled
/// `bioharness-host doctor --ask-advisor`, which makes exactly one real advisor call through
/// `shared/model-api`. That means the probe speaks all four protocols, honours `api_key_file`,
/// applies the route's retry policy, and reports the model's own error text — so "测试通过"
/// really does mean the route the product will use works, not that a URL looked plausible.
///
/// Nothing the user typed is persisted: the probe writes a throwaway route and key under the
/// app cache directory, then deletes the whole directory. A failed probe therefore leaves the
/// saved configuration exactly as it was.
///
/// # Errors
/// Returns only when the profile is not `local`; every probe outcome is data, including a
/// refusal from the model.
#[tauri::command(async)]
fn test_local_model_config(
    app: tauri::AppHandle,
    raw_profile: String,
    base_url: String,
    model: String,
    api_key: String,
    protocol: String,
) -> Result<String, String> {
    let profile = profile_from(&raw_profile)?;
    if profile.transport != Transport::Local {
        return Err("测试连接只适用于本机模式：远端宿主上的模型要单独配".to_owned());
    }
    let cache = app
        .path()
        .app_cache_dir()
        .map_err(|error| format!("无法定位缓存目录：{error}"))?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|elapsed| elapsed.as_millis())
        .unwrap_or_default();
    let root = cache.join(format!("model-probe-{stamp}"));
    let workspace = root.join("ws");
    std::fs::create_dir_all(&workspace).map_err(|error| format!("无法创建探针目录：{error}"))?;

    let started = std::time::Instant::now();
    let outcome = (|| -> Result<desktop_bridge::ProbeReport, String> {
        // The route file lives beside the workspace, never inside it: `bioharness_model_api`
        // refuses a route file inside a workspace, and it is right to.
        let config = model_config(&root.join("model"))?;
        write_model_config(&config, &base_url, &model, &protocol, &api_key, 1)?;
        ensure_advisor(&workspace, &config.routes)?;
        let argv = build_local_argv(&profile, BH_HOST, &probe_argv(&workspace))
            .map_err(|error| error.to_string())?;
        let output = runner::run_program_bounded(&argv, std::time::Duration::from_secs(180))?;
        if output.timed_out && output.stdout.trim().is_empty() {
            return Err("测试超时：180 秒内模型没有回应".to_owned());
        }
        parse_doctor(&output.stdout)
    })();
    let elapsed = started.elapsed().as_millis();
    let _ = std::fs::remove_dir_all(&root);

    let payload = match outcome {
        Ok(report) => serde_json::json!({
            "ok": report.ok,
            "status": report.status,
            "detail": report.detail,
            "fix": report.fix,
            "otherProblems": report.others,
            "elapsedMs": elapsed,
        }),
        Err(error) => serde_json::json!({
            "ok": false,
            "status": "PROBLEM",
            "detail": error,
            "elapsedMs": elapsed,
        }),
    };
    Ok(payload.to_string())
}

/// Start the local Receptor for one workspace and hand the UI its address and token file.
///
/// # Errors
/// Refuses without a model route (a service that cannot call a model is not a service), refuses
/// a non-`local` profile, and surfaces spawn/timeout failures verbatim.
#[tauri::command(async)]
fn local_receptor_start(
    app: tauri::AppHandle,
    state: tauri::State<SidecarState>,
    raw_profile: String,
    workspace: String,
) -> Result<String, String> {
    start_receptor(app, &state, &raw_profile, &workspace, None)
}

/// Write an owner-private file (0600 on POSIX) through a temp file + rename.
fn write_private_file(path: &std::path::Path, bytes: &[u8]) -> Result<(), String> {
    let temp = path.with_extension("tmp");
    {
        use std::io::Write;
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create(true).truncate(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options
            .open(&temp)
            .map_err(|error| format!("无法写入 {}：{error}", temp.display()))?;
        file.write_all(bytes)
            .map_err(|error| format!("无法写入 {}：{error}", temp.display()))?;
    }
    std::fs::rename(&temp, path).map_err(|error| format!("无法提交 {}：{error}", path.display()))
}

/// Start the Receptor in mixed mode: local Cells keep their authority, execution runs on the
/// bound remote root through the derived SSH Direct profile.
///
/// The grant is the binding's grant: the profile is derived (never hand-written), the workspace
/// must be the binding's authoritative Cell root, and the file is owner-private before the
/// Receptor is allowed to read it.
///
/// # Errors
/// Any binding refusal, a workspace that is not the binding's Cell root, or a start failure.
#[tauri::command(async)]
fn local_receptor_mixed_start(
    app: tauri::AppHandle,
    state: tauri::State<SidecarState>,
    raw_profile: String,
    workspace: String,
    raw_binding: String,
    raw_hop: String,
) -> Result<String, String> {
    let binding =
        RemoteExecutionBinding::from_json(&raw_binding).map_err(|error| error.to_string())?;
    let granted = std::path::Path::new(&binding.local_cell_workdir);
    let served = std::path::Path::new(&workspace);
    let same = match (granted.canonicalize(), served.canonicalize()) {
        (Ok(left), Ok(right)) => left == right,
        _ => granted == served,
    };
    if !same {
        return Err(format!(
            "绑定授权的本机根 {} 与本次要服务的 Cell 目录 {} 不一致：请先保存与该 Cell 相符的绑定",
            binding.local_cell_workdir, workspace
        ));
    }
    let hop = SshHop::from_json(&raw_hop).map_err(|error| error.to_string())?;
    let profile = binding
        .direct_profile_for(&hop)
        .map_err(|error| error.to_string())?;
    let dir = model_config_dir(&app)?;
    let path = dir.join(format!("direct-{}.json", binding.binding_id));
    write_private_file(&path, profile.as_bytes())?;
    let started = start_receptor(app, &state, &raw_profile, &workspace, Some(path.clone()))?;
    let mut payload: serde_json::Value = serde_json::from_str(&started)
        .map_err(|error| format!("无法解析 Receptor 启动结果：{error}"))?;
    payload["directProfile"] = serde_json::json!(path.to_string_lossy());
    Ok(payload.to_string())
}

fn start_receptor(
    app: tauri::AppHandle,
    state: &tauri::State<SidecarState>,
    raw_profile: &str,
    workspace: &str,
    direct: Option<std::path::PathBuf>,
) -> Result<String, String> {
    let workspace = workspace.to_owned();
    let profile = profile_from(raw_profile)?;
    if profile.transport != Transport::Local {
        return Err("本机 Receptor 只适用于 local 配置".to_owned());
    }
    let dir = model_config_dir(&app)?;
    let config = model_config(&dir)?;
    if !config.routes.is_file() || !config.key.is_file() {
        return Err("尚未配置模型：请先填写模型地址、模型名和 API key".to_owned());
    }

    if let Some(payload) = reuse_or_release(&app, state, &workspace, direct.as_deref())? {
        return Ok(payload);
    }
    let mut guard = state.0.lock().map_err(|_| "本机状态锁不可用".to_owned())?;

    // A Receptor this window did not spawn may still be serving this workspace: it outlives the
    // window and keeps the ledger lock, so a second `serve` can only fail. Adopt its address.
    if let Some(adopted) = adopt_running_receptor(&dir, &workspace, direct.as_deref()) {
        let payload = serde_json::json!({
            "running": true,
            "url": adopted.url,
            "tokenFile": adopted.token_file,
            "port": adopted.port,
            "workspace": adopted.workspace,
            "reused": true,
            "adopted": true,
        })
        .to_string();
        *guard = Some(adopted);
        return Ok(payload);
    }

    let workspace_path = std::path::Path::new(&workspace);
    // Point the workspace's Host config at the bundled scientific reviewer before the Receptor
    // reads it; without `[advisor]` every stage records UNREVIEWED and delivery is unreachable.
    // An owner-written `[advisor]` wins, and a failure here must not stop the service.
    let advisor = match ensure_advisor(workspace_path, &config.routes) {
        Ok(done) => Some(done),
        Err(error) => {
            eprintln!("advisor config not written: {error}");
            None
        }
    };
    let port = pick_port()?;
    let bin_dir = profile.local_bin_dir.as_deref().map(std::path::Path::new);
    let plan = plan_sidecar_with_direct(bin_dir, workspace_path, &config, port, direct.as_deref())?;

    let log_path = dir.join("receptor.log");
    let log = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log_path)
        .map_err(|error| format!("无法打开 Receptor 日志：{error}"))?;
    let err_log = log
        .try_clone()
        .map_err(|error| format!("无法复用 Receptor 日志句柄：{error}"))?;

    let mut command = std::process::Command::new(&plan.argv[0]);
    command
        .args(&plan.argv[1..])
        .env(ROUTES_ENV, &plan.routes)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::from(err_log));
    let child = command
        .spawn()
        .map_err(|error| format!("无法启动 Receptor（{}）：{error}", plan.argv[0]))?;

    if let Err(error) = wait_until_listening(plan.port, std::time::Duration::from_secs(20)) {
        let mut child = child;
        let _ = child.kill();
        return Err(format!("{error}（日志：{}）", log_path.display()));
    }

    let token_file = plan.token_file.to_string_lossy().to_string();
    // Remember the address so a window that restarts can adopt this service instead of
    // starting a second one against a ledger that already has an owner.
    let remembered = serde_json::json!({
        "url": plan.url,
        "port": plan.port,
        "tokenFile": token_file,
        "workspace": workspace,
        "direct": direct.as_ref().map(|path| path.to_string_lossy()),
    })
    .to_string();
    let _ = std::fs::write(dir.join(RECEPTOR_STATE), remembered);

    let payload = serde_json::json!({
        "running": true,
        "url": plan.url,
        "tokenFile": plan.token_file.to_string_lossy(),
        "port": plan.port,
        "workspace": workspace,
        "reused": false,
        "advisor": advisor.as_ref().map(|done| serde_json::json!({
            "config": done.path.to_string_lossy(),
            "state": done.state,
        })),
    })
    .to_string();
    *guard = Some(Sidecar {
        child: Some(child),
        url: plan.url,
        token_file,
        port: plan.port,
        workspace,
        direct,
    });
    Ok(payload)
}

/// Stop the local Receptor this shell started, if any.
///
/// # Errors
/// Returns the state-lock error; a child that already exited is not an error.
#[tauri::command(async)]
fn local_receptor_stop(
    app: tauri::AppHandle,
    state: tauri::State<SidecarState>,
) -> Result<String, String> {
    let mut guard = state.0.lock().map_err(|_| "本机状态锁不可用".to_owned())?;
    let mut owned = true;
    if let Some(mut running) = guard.take() {
        match running.child.as_mut() {
            Some(child) => {
                let _ = child.kill();
                let _ = child.wait();
            }
            // Adopted after a restart: this window may hand it back but cannot kill it.
            None => owned = false,
        }
    }
    if let Ok(dir) = model_config_dir(&app) {
        let _ = std::fs::remove_file(dir.join(RECEPTOR_STATE));
    }
    Ok(serde_json::json!({ "running": false, "stopped": owned }).to_string())
}

/// Report the local Receptor state without starting anything.
///
/// # Errors
/// Returns the state-lock error only.
#[tauri::command(async)]
fn local_receptor_status(state: tauri::State<SidecarState>) -> Result<String, String> {
    let guard = state.0.lock().map_err(|_| "本机状态锁不可用".to_owned())?;
    let payload = match guard.as_ref() {
        Some(running) => serde_json::json!({
            "running": true,
            "url": running.url,
            "tokenFile": running.token_file,
            "port": running.port,
            "workspace": running.workspace,
        }),
        None => serde_json::json!({ "running": false }),
    };
    Ok(payload.to_string())
}

/// Run the desktop shell.
///
/// # Panics
/// Panics only when the webview or IPC handler cannot be constructed at startup.
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(SidecarState::default())
        .setup(|app| {
            // Resolve the payload before the window can ask for anything: a bundled engine
            // must be usable on the first screen, not only after the renderer seeds the form.
            let _ = BUNDLED_ENGINE.set(engine_dir(app.handle()));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            validate_profile,
            build_ssh_command,
            binding_validate,
            binding_authorize,
            binding_verify_evidence,
            binding_direct_profile,
            bindings_list,
            binding_save,
            binding_delete,
            layer_badge,
            discover_projects,
            locate_root,
            init_project,
            list_cells,
            cell_detail,
            read_record,
            link_request,
            core_requests,
            core_now,
            project_file_list,
            project_file_read,
            receptor_interrupt,
            conversation_ledger,
            read_run_events,
            stream_run_events,
            list_runs,
            continue_turn,
            start_turn,
            local_probe,
            bundled_engine,
            app_info,
            append_log,
            open_log_dir,
            local_model_config,
            save_local_model_config,
            test_local_model_config,
            local_receptor_start,
            local_receptor_mixed_start,
            local_receptor_stop,
            local_receptor_status
        ])
        .build(tauri::generate_context!())
        .expect("failed to start the BioHarness desktop shell");

    // A Receptor left running would keep a Ledger open and a port busy after the window closes.
    app.run(|handle, event| {
        if matches!(event, tauri::RunEvent::Exit) {
            if let Ok(mut guard) = handle.state::<SidecarState>().0.lock() {
                if let Some(mut running) = guard.take() {
                    if let Some(child) = running.child.as_mut() {
                        let _ = child.kill();
                        let _ = child.wait();
                    }
                }
            }
        }
    });
}

#[cfg(test)]
mod owner_refusal_tests {
    use super::{owner_http_status, owner_refusal};

    #[test]
    fn names_the_http_status_and_the_busy_conversation_advice() {
        let raw = "Traceback (most recent call last):\n  File \"bh-receptor.py\", line 11\n\
                   httpx.HTTPStatusError: Client error '409 Conflict' for url \
                   'http://127.0.0.1:4882/v1/runs/continue'\n[PYI-1:ERROR] Failed to execute script";
        let message = owner_refusal(raw);
        assert!(message.contains("HTTP 409 Conflict"), "{message}");
        assert!(message.contains("正在执行的轮次"), "{message}");
        assert!(!message.contains("Traceback"), "{message}");
    }

    #[test]
    fn keeps_the_last_real_stderr_line_when_there_is_no_status() {
        let raw = "Traceback (most recent call last):\n  File \"x.py\", line 1\n\
                   ValueError: conversation has no headless route identity";
        let message = owner_refusal(raw);
        assert!(
            message.ends_with("ValueError: conversation has no headless route identity"),
            "{message}"
        );
    }

    #[test]
    fn refuses_to_invent_a_reason_from_empty_output() {
        assert_eq!(
            owner_refusal("   \n\t\n"),
            "owner 没有给出受理回执，也没有说明原因"
        );
        assert_eq!(owner_http_status("no status here"), None);
    }
}

#[cfg(test)]
mod engine_fallback_tests {
    use super::{fill_local_bin_dir, ConnectionProfile};

    fn local() -> ConnectionProfile {
        ConnectionProfile::from_json(r#"{"id":"local","display_name":"本机","transport":"local"}"#)
            .expect("local profile")
    }

    #[test]
    fn a_local_profile_without_a_directory_takes_the_shipped_engine() {
        let filled = fill_local_bin_dir(local(), Some("/opt/bh/engine/bh-engine"));
        assert_eq!(
            filled.local_bin_dir.as_deref(),
            Some("/opt/bh/engine/bh-engine"),
            "a first-screen command must reach the payload this build ships"
        );
    }

    #[test]
    fn a_stated_directory_wins_over_the_shipped_engine() {
        let stated = ConnectionProfile::from_json(
            r#"{"id":"local","display_name":"本机","transport":"local","local_bin_dir":"/opt/venv/bin"}"#,
        )
        .expect("profile");
        let kept = fill_local_bin_dir(stated, Some("/opt/bh/engine/bh-engine"));
        assert_eq!(
            kept.local_bin_dir.as_deref(),
            Some("/opt/venv/bin"),
            "the directory the operator typed is not overridden"
        );
    }

    #[test]
    fn an_ssh_profile_is_not_given_a_local_directory() {
        let ssh = ConnectionProfile::from_json(
            r#"{"id":"lab","display_name":"Lab","transport":"ssh","host":"h.example.org"}"#,
        )
        .expect("profile");
        let untouched = fill_local_bin_dir(ssh, Some("/opt/bh/engine/bh-engine"));
        assert!(
            untouched.local_bin_dir.is_none(),
            "an ssh profile has no local bin dir to fill"
        );
    }

    #[test]
    fn a_build_without_a_payload_leaves_the_profile_alone() {
        assert!(
            fill_local_bin_dir(local(), None).local_bin_dir.is_none(),
            "no payload means no invented path: PATH stays the honest fallback"
        );
    }
}
