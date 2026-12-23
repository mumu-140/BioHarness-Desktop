//! Thin Tauri v2 shell.
//!
//! This crate owns the window, the capability ACL and the IPC surface — nothing else.
//! Every command delegates to `desktop-bridge` so the bridge stays GUI-free and unit
//! testable on headless CI (Task A1).
//!
//! Inside this crate the `tauri::command` macro deserialises owned arguments from the
//! webview payload, so borrowed parameters are not an option at this boundary.
#![allow(clippy::needless_pass_by_value)]

pub mod runner;

use tauri::Manager;

use desktop_bridge::{
    build_local_argv, build_ssh_argv, cell_show_argv, cells_argv, core_now_argv, discover_argv,
    events_argv, parse_cell_detail, parse_cells, parse_core_now, parse_discovery,
    parse_record_document, pump_stream, record_read_argv, ConnectionProfile, CoreNowOutcome,
    Decoder, LayerStatus, ScientificStatus, Transport, ALLOWED_REMOTE_PROGRAMS, BH_HOST,
    BH_PROJECT, BH_RECEPTOR,
};

/// Validate a JSON profile and echo the normalised form.
///
/// # Errors
/// Returns the profile rejection message verbatim so the UI can render it.
#[tauri::command]
fn validate_profile(raw: String) -> Result<String, String> {
    let profile = ConnectionProfile::from_json(&raw).map_err(|error| error.to_string())?;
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
    let profile = ConnectionProfile::from_json(&raw_profile).map_err(|error| error.to_string())?;
    if profile.transport != Transport::Ssh {
        return Err("profile transport must be ssh".to_owned());
    }
    build_ssh_argv(&profile, &program, &args).map_err(|error| error.to_string())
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
    let profile = ConnectionProfile::from_json(raw_profile).map_err(|error| error.to_string())?;
    let argv = owner_argv(&profile, BH_PROJECT, &owner_args)?;
    let output = runner::run_program(&argv)?;
    parse(&output.stdout)
}

/// `bh-project --root <root> discover` — list Project roots (read-only).
///
/// # Errors
/// Propagates validation, transport and contract errors verbatim.
#[tauri::command]
fn discover_projects(raw_profile: String, root: String) -> Result<String, String> {
    let args = discover_argv(&root).map_err(|error| error.to_string())?;
    run_owner_read(&raw_profile, args, |stdout| {
        let discovery = parse_discovery(stdout).map_err(|error| error.to_string())?;
        serde_json::to_string(&discovery).map_err(|error| error.to_string())
    })
}

/// `bh-project --root <root> cell list` — list Cells of one Project (read-only).
///
/// # Errors
/// Propagates validation, transport and contract errors verbatim.
#[tauri::command]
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
#[tauri::command]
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
#[tauri::command]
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

/// `bioharness-host now --workspace <workspace> [request_id]` — what Core says to do next.
///
/// Core's refusal (`ok=false`) is a verdict, not a transport failure, so it is returned as a
/// normal payload with `ok: false` and its own `code` / `knownRequestIds` intact.
///
/// # Errors
/// Profile/argv rejection, transport failure, or a payload that is neither guidance nor a
/// refusal.
#[tauri::command]
fn core_now(
    raw_profile: String,
    workspace: String,
    request_id: Option<String>,
) -> Result<String, String> {
    let now_args =
        core_now_argv(&workspace, request_id.as_deref()).map_err(|error| error.to_string())?;
    let profile = ConnectionProfile::from_json(&raw_profile).map_err(|error| error.to_string())?;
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

/// Read the Receptor event stream of one run, bounded by a deadline.
///
/// Returns the decoded frames plus the honest verdict: a stream that stops without a
/// `run.ended` frame is resumable, never successful (FI-03).
///
/// # Errors
/// Profile/argv rejection, transport failure, or a malformed frame. A deadline is not an
/// error; it comes back as `cleanEnd=false` with whatever arrived.
#[tauri::command]
fn read_run_events(
    raw_profile: String,
    url: String,
    token_file: String,
    run_id: String,
    last_event_id: Option<u64>,
    wait_ms: u64,
) -> Result<String, String> {
    let profile = ConnectionProfile::from_json(&raw_profile).map_err(|error| error.to_string())?;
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
    let profile = ConnectionProfile::from_json(&raw_profile).map_err(|error| error.to_string())?;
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
#[tauri::command]
fn local_probe(raw_profile: String) -> Result<String, String> {
    let profile = ConnectionProfile::from_json(&raw_profile).map_err(|error| error.to_string())?;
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
    let base = app.path().resource_dir().ok()?;
    let dir = base.join("engine").join("bh-engine");
    // `.exe` exists only on Windows, and checking both keeps this honest on every platform.
    let has_bh_project = dir.join("bh-project").is_file() || dir.join("bh-project.exe").is_file();
    let resolved = has_bh_project.then(|| dir.to_string_lossy().to_string());
    // One line on stderr so a smoke run can prove the payload was found without a screenshot.
    eprintln!("bundled_engine -> {resolved:?}");
    resolved
}

/// Run the desktop shell.
///
/// # Panics
/// Panics only when the webview or IPC handler cannot be constructed at startup.
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            validate_profile,
            build_ssh_command,
            layer_badge,
            discover_projects,
            list_cells,
            cell_detail,
            read_record,
            core_now,
            read_run_events,
            stream_run_events,
            local_probe,
            bundled_engine
        ])
        .run(tauri::generate_context!())
        .expect("failed to start the BioHarness desktop shell");
}
