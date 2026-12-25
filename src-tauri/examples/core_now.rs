//! Live probe: ask the real Core (`bioharness-host now`) through the same argv + parser the IPC
//! command uses. Read-only: Core's answer is printed, never persisted.
//!
//! Usage: `cargo run -q -p bioharness-desktop --example core_now -- '<profile json>' <workspace> [request_id]`

use bioharness_desktop_lib::runner::run_program;

fn main() {
    let mut positional = std::env::args().skip(1);
    let profile_json = positional.next().expect("profile json");
    let workspace = positional.next().expect("workspace");
    let request_id = positional.next();

    let profile = desktop_bridge::ConnectionProfile::from_json(&profile_json)
        .unwrap_or_else(|error| panic!("profile: {error}"));
    let now_args = desktop_bridge::core_now_argv(&workspace, request_id.as_deref())
        .unwrap_or_else(|error| panic!("argv: {error}"));
    let argv = desktop_bridge::build_ssh_argv(&profile, desktop_bridge::BH_HOST, &now_args)
        .unwrap_or_else(|error| panic!("ssh argv: {error}"));

    // Core answers refusals on stdout with a non-zero exit, so re-parse whatever came back.
    let payload = match run_program(&argv) {
        Ok(output) => output.stdout,
        Err(message) => message,
    };
    let json = match payload.find('{') {
        Some(start) => payload[start..].trim().to_owned(),
        None => payload.trim().to_owned(),
    };
    match desktop_bridge::parse_core_now(&json) {
        Ok(desktop_bridge::CoreNowOutcome::Guidance(snapshot)) => {
            println!(
                "guidance phase={} action={}",
                snapshot.phase, snapshot.action
            );
        }
        Ok(desktop_bridge::CoreNowOutcome::Refused(refusal)) => {
            println!(
                "refused code={} known_requests={}",
                refusal.code,
                refusal.known_request_ids.len()
            );
        }
        Err(error) => panic!("parse: {error}"),
    }
}
