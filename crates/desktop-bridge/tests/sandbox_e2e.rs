//! The SSH half of the bridge, run against a real OpenSSH server.
//!
//! Compiled only under `--features sandbox-e2e` and driven by
//! `scripts/sandbox-e2e.sh`, which owns the container, the key and the pinned
//! host key. Missing environment is a loud failure, never a silent skip: a
//! suite that quietly passes without a server would certify nothing.
#![cfg(feature = "sandbox-e2e")]

use std::path::{Path, PathBuf};
use std::process::Command;

use desktop_bridge::argv::build_ssh_argv;
use desktop_bridge::profile::{ConnectionProfile, Transport};

struct Sandbox {
    port: u16,
    user: String,
    key: PathBuf,
    known_hosts: PathBuf,
    wrong_known_hosts: PathBuf,
}

fn env(name: &str) -> String {
    std::env::var(name).unwrap_or_else(|_| {
        panic!("{name} is unset; run scripts/sandbox-e2e.sh instead of cargo test directly")
    })
}

fn sandbox() -> Sandbox {
    Sandbox {
        port: env("BH_SANDBOX_PORT").parse().expect("BH_SANDBOX_PORT"),
        user: env("BH_SANDBOX_USER"),
        key: PathBuf::from(env("BH_SANDBOX_KEY")),
        known_hosts: PathBuf::from(env("BH_SANDBOX_KNOWN_HOSTS")),
        wrong_known_hosts: PathBuf::from(env("BH_SANDBOX_WRONG_KNOWN_HOSTS")),
    }
}

impl Sandbox {
    /// The same profile the app would hold, with the host key store swapped for the test's own.
    fn profile(&self, known_hosts: &Path) -> ConnectionProfile {
        ConnectionProfile {
            id: "sandbox".to_owned(),
            display_name: "Loopback sandbox".to_owned(),
            transport: Transport::Ssh,
            host: Some("127.0.0.1".to_owned()),
            ssh_port: self.port,
            user: Some(self.user.clone()),
            identity_file: Some(self.key.display().to_string()),
            known_hosts_file: Some(known_hosts.display().to_string()),
            local_bin_dir: None,
        }
    }

    fn run(profile: &ConnectionProfile, program: &str, args: &[&str]) -> std::process::Output {
        let args: Vec<String> = args.iter().map(|a| (*a).to_owned()).collect();
        let command = build_ssh_argv(profile, program, &args).expect("argv");
        Command::new(&command[0])
            .args(&command[1..])
            .output()
            .expect("spawn ssh")
    }
}

fn split_nul(bytes: &[u8]) -> Vec<String> {
    bytes
        .split(|b| *b == 0)
        .filter(|part| !part.is_empty())
        .map(|part| String::from_utf8(part.to_vec()).expect("utf-8 argv"))
        .collect()
}

#[test]
fn the_remote_program_receives_exactly_the_arguments_that_were_built() {
    let sandbox = sandbox();
    let profile = sandbox.profile(&sandbox.known_hosts);

    // Every shape that survives a naive join but dies on the remote re-split: a space, an
    // apostrophe, a dollar sign, a glob, a semicolon, an equals sign and non-ASCII.
    let arguments = [
        "--root",
        "/tmp/a b",
        "it's",
        "--flag=$HOME",
        "*.json",
        "x;y",
        "科研",
    ];
    let output = Sandbox::run(&profile, "bh-project", &arguments);

    assert!(
        output.status.success(),
        "ssh failed: {:?} {:?}",
        output.status,
        String::from_utf8_lossy(&output.stderr)
    );
    let mut received = split_nul(&output.stdout);
    // `$0` is whatever path the shell resolved, so compare the program by its last component
    // and every argument byte for byte.
    let program = received.remove(0);
    assert_eq!(
        program.rsplit('/').next(),
        Some("bh-project"),
        "unexpected program: {program}"
    );
    let expected: Vec<String> = arguments.iter().map(|a| (*a).to_owned()).collect();
    assert_eq!(
        received, expected,
        "the remote program did not receive the argv that was built"
    );
}

#[test]
fn a_nonzero_remote_exit_reaches_the_caller_verbatim() {
    let sandbox = sandbox();
    let profile = sandbox.profile(&sandbox.known_hosts);

    let output = Sandbox::run(&profile, "bh-mod", &["fail"]);

    assert_eq!(
        output.status.code(),
        Some(7),
        "remote exit code was rewritten"
    );
    assert!(output.stdout.is_empty(), "stdout should carry nothing here");
}

#[test]
fn a_mismatched_host_key_is_refused_before_anything_runs() {
    let sandbox = sandbox();
    let profile = sandbox.profile(&sandbox.wrong_known_hosts);

    let output = Sandbox::run(&profile, "bh-project", &["--root", "/tmp"]);

    assert!(
        !output.status.success(),
        "a wrong host key must not connect"
    );
    let stderr = String::from_utf8_lossy(&output.stderr);
    assert!(
        stderr.contains("Host key verification failed"),
        "unexpected refusal: {stderr}"
    );
    assert!(
        split_nul(&output.stdout).is_empty(),
        "the remote program ran despite the host key mismatch"
    );
}
