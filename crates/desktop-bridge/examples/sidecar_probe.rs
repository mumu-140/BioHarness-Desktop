//! Headless proof that the shell's own sidecar plan actually starts a working Receptor.
//!
//! Run against a real payload, e.g.
//! `cargo run -q -p desktop-bridge --example sidecar_probe -- <bin-dir> <workspace> <config-dir>`.
//!
//! It exercises exactly what `local_receptor_start` does — same route file, same argv, same
//! permission bits — then asks the service for `client info` and prints the answer.

use std::path::Path;
use std::time::Duration;

use desktop_bridge::{
    exe_name, model_config, pick_port, plan_sidecar, wait_until_listening, write_model_config,
    ROUTES_ENV,
};

fn main() -> Result<(), String> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.len() != 3 {
        return Err("usage: sidecar_probe <bin-dir> <workspace> <config-dir>".to_owned());
    }
    let bin_dir = Path::new(&args[0]);
    let workspace = Path::new(&args[1]);
    let config = model_config(Path::new(&args[2]))?;
    // Never overwrite a real route: this probe is also pointed at the installed config.
    if !config.routes.is_file() || !config.key.is_file() {
        write_model_config(
            &config,
            "https://api.example.invalid/v1",
            "gpt-4o-mini",
            "openai",
            "sk-test-not-a-real-key",
            1,
        )?;
    }

    let port = pick_port()?;
    let plan = plan_sidecar(Some(bin_dir), workspace, &config, port)?;
    println!("argv: {:?}", plan.argv);

    let mut child = std::process::Command::new(&plan.argv[0])
        .args(&plan.argv[1..])
        .env(ROUTES_ENV, &plan.routes)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::inherit())
        .spawn()
        .map_err(|error| format!("spawn failed: {error}"))?;

    let result = (|| -> Result<(), String> {
        wait_until_listening(plan.port, Duration::from_secs(25))?;
        let out = std::process::Command::new(bin_dir.join(exe_name("bh-receptor")))
            .args([
                "client",
                "info",
                "--url",
                &plan.url,
                "--token-file",
                &plan.token_file.to_string_lossy(),
            ])
            .output()
            .map_err(|error| format!("client info failed: {error}"))?;
        println!("client info exit={:?}", out.status.code());
        println!("stdout: {}", String::from_utf8_lossy(&out.stdout));
        println!("stderr: {}", String::from_utf8_lossy(&out.stderr));
        if !out.status.success() {
            return Err("client info did not succeed".to_owned());
        }
        Ok(())
    })();

    let _ = child.kill();
    let _ = child.wait();
    result
}
