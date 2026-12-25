//! Manual end-to-end probe for the event stream: ssh → `bh-receptor client … events`.
//!
//! Usage: `cargo run -p bioharness-desktop --example run_events -- '<profile json>' <url> <token file> <run id> [last-event-id]`
//!
//! The spawn layer cannot be unit-tested in CI (no host); this proves the argv, the resume
//! header path and the decoder against a real Receptor.

use bioharness_desktop_lib::runner::run_program_bounded;
use desktop_bridge::{
    build_ssh_argv, events_argv, ConnectionProfile, Decoder, Transport, BH_RECEPTOR,
};

fn main() {
    let mut args = std::env::args().skip(1);
    let raw_profile = args.next().expect("profile json");
    let url = args.next().expect("url");
    let token_file = args.next().expect("token file");
    let run_id = args.next().expect("run id");
    let cursor = args
        .next()
        .map(|value| value.parse::<u64>().expect("cursor"));

    let profile = ConnectionProfile::from_json(&raw_profile).expect("profile");
    assert_eq!(profile.transport, Transport::Ssh, "probe needs ssh");

    let owner_args = events_argv(&url, &token_file, &run_id, cursor).expect("owner argv");
    let ssh_line = build_ssh_argv(&profile, BH_RECEPTOR, &owner_args).expect("ssh argv");
    let output = run_program_bounded(&ssh_line, std::time::Duration::from_secs(15)).expect("run");

    let mut decoder = Decoder::new();
    let frames = decoder.push(&output.stdout).expect("decode");
    let end = decoder.finish();
    println!(
        "frames={} timed_out={} clean_end={} last_event_id={:?}",
        frames.len(),
        output.timed_out,
        end.clean_end,
        end.last_event_id
    );
    println!("verdict: {}", end.label());
    for frame in frames.iter().take(3) {
        println!(
            "  #{} {}",
            frame.id.map_or("-".to_owned(), |id| id.to_string()),
            frame.event
        );
    }
}
