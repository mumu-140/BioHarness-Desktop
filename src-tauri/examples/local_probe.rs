//! Live probe: run the local owner CLIs through the same argv builder the IPC `local_probe`
//! command uses, then optionally one allowlisted command through `TransportMode::Local`.
//! Read-only: the CLIs' own output is printed, never persisted.
//!
//! Usage: `cargo run -q -p bioharness-desktop --example local_probe -- '<profile json>' [program arg...]`

use bioharness_desktop_lib::runner::run_program;

fn main() {
    let mut positional = std::env::args().skip(1);
    let profile_json = positional.next().expect("profile json");
    let profile = desktop_bridge::ConnectionProfile::from_json(&profile_json)
        .unwrap_or_else(|error| panic!("profile: {error}"));

    let help = vec!["--help".to_owned()];
    for program in desktop_bridge::ALLOWED_REMOTE_PROGRAMS {
        let argv = desktop_bridge::build_local_argv(&profile, program, &help)
            .unwrap_or_else(|error| panic!("argv: {error}"));
        match run_program(&argv) {
            Ok(output) => println!(
                "{program} ok first_line={}",
                output.stdout.lines().next().unwrap_or("")
            ),
            Err(message) => println!("{program} fail {message}"),
        }
    }

    let extra: Vec<String> = positional.collect();
    if extra.is_empty() {
        return;
    }
    let program = extra[0].clone();
    let arguments = extra[1..].to_vec();
    let argv = desktop_bridge::build_local_argv(&profile, &program, &arguments)
        .unwrap_or_else(|error| panic!("argv: {error}"));
    println!("run {argv:?}");
    match run_program(&argv) {
        Ok(output) => {
            let head: String = output.stdout.chars().take(600).collect();
            println!("ok stdout:\n{head}");
        }
        Err(message) => println!("error={message}"),
    }
}
