//! Manual end-to-end probe for the *live* event stream: ssh → `bh-receptor client … events`.
//!
//! Usage: `cargo run -p bioharness-desktop --example stream_run_events -- '<profile json>' <url> <token file> <run id> [last-event-id]`
//!
//! Same transport as `run_events`, but decoded frame by frame: every line is printed the
//! moment its frame completes, with the elapsed milliseconds since the probe started. That is
//! how we prove the push is incremental instead of a buffered read dressed up as streaming.

use std::io::BufReader;
use std::time::Instant;

use bioharness_desktop_lib::runner::spawn_stream;
use desktop_bridge::{
    build_ssh_argv, events_argv, pump_stream, ConnectionProfile, Transport, BH_RECEPTOR,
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

    let started = Instant::now();
    let mut child = spawn_stream(&ssh_line).expect("spawn");
    let stdout = child.stdout.take().expect("piped stdout");
    let mut reader = BufReader::new(stdout);
    let pumped = pump_stream(&mut reader, |frame| {
        println!(
            "+{:>5}ms  #{} {}  {}",
            started.elapsed().as_millis(),
            frame.id.map_or("-".to_owned(), |id| id.to_string()),
            frame.event,
            frame.data.chars().take(80).collect::<String>()
        );
    })
    .expect("pump");
    let _ = child.wait();

    println!(
        "frames={} clean_end={} last_event_id={:?}",
        pumped.frames, pumped.end.clean_end, pumped.end.last_event_id
    );
    println!("verdict: {}", pumped.end.label());
}
