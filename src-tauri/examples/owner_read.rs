//! Manual end-to-end probe: run the real read-only owner path once.
//!
//! Usage: `cargo run -p bioharness-desktop --example owner_read -- '<profile json>' <workspace root>`
//!
//! This exists because the spawn layer cannot be unit-tested in CI (no host), while the
//! policy layer is fully covered by `desktop-bridge` tests. Run it against a real server to
//! prove the argv, the transport flags and the parsers line up with an actual owner.

use bioharness_desktop_lib::runner::run_program;
use desktop_bridge::{
    build_ssh_argv, cells_argv, discover_argv, parse_cells, parse_discovery, ConnectionProfile,
    Transport, BH_PROJECT,
};

fn main() {
    let mut args = std::env::args().skip(1);
    let raw_profile = args.next().expect("profile json");
    let workspace_root = args.next().expect("workspace root");

    let profile = ConnectionProfile::from_json(&raw_profile).expect("profile");
    assert_eq!(profile.transport, Transport::Ssh, "probe needs ssh");

    let discover = discover_argv(&workspace_root).expect("discover argv");
    let ssh_line = build_ssh_argv(&profile, BH_PROJECT, &discover).expect("ssh argv");
    let discovery =
        parse_discovery(&run_program(&ssh_line).expect("discover").stdout).expect("parse");
    println!("discover: projects={}", discovery.projects.len());
    for project in &discovery.projects {
        println!("  - {} ({})", project.root, project.store);
    }

    let Some(project) = discovery.projects.first() else {
        println!("no project under {workspace_root}");
        return;
    };

    // `cell list` takes one Project root, not the workspace root — same split the UI follows.
    let cells = cells_argv(&project.root).expect("cells argv");
    let ssh_line = build_ssh_argv(&profile, BH_PROJECT, &cells).expect("ssh argv");
    let parsed = parse_cells(&run_program(&ssh_line).expect("cells").stdout).expect("parse");
    println!("cells: count={}", parsed.len());
    for cell in &parsed {
        println!("  - {} records={}", cell.name, cell.record_count);
    }
}
