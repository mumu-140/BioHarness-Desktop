//! Thin Tauri v2 shell.
//!
//! This crate owns the window, the capability ACL and the IPC surface — nothing else.
//! Every command delegates to `desktop-bridge` so the bridge stays GUI-free and unit
//! testable on headless CI (Task A1).
//!
//! Inside this crate the `tauri::command` macro deserialises owned arguments from the
//! webview payload, so borrowed parameters are not an option at this boundary.
#![allow(clippy::needless_pass_by_value)]

use desktop_bridge::{build_ssh_argv, ConnectionProfile, LayerStatus, ScientificStatus, Transport};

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

/// Run the desktop shell.
///
/// # Panics
/// Panics only when the webview or IPC handler cannot be constructed at startup.
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            validate_profile,
            build_ssh_command,
            layer_badge
        ])
        .run(tauri::generate_context!())
        .expect("failed to start the BioHarness desktop shell");
}
