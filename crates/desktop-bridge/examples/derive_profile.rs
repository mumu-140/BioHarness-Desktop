//! Derive an SSH Direct profile from a saved binding, for an operator about to run
//! `bh-receptor` by hand (acceptance runs, on-site debugging).
//!
//! ```text
//! cargo run -p desktop-bridge --example derive_profile -- \
//!   --binding /path/bindings.json --binding-id <uuid> \
//!   --target user@192.0.2.10 --port 2222 \
//!   --identity ~/.ssh/deploy --known-hosts /path/known_hosts --out /path/direct.json
//! ```
//!
//! Nothing is guessed: the grant is copied from the binding, so a profile emitted here
//! grants exactly the root the operator approved.

use std::path::Path;
use std::process::ExitCode;

use desktop_bridge::binding::BindingSet;

fn main() -> ExitCode {
    match run() {
        Ok(message) => {
            println!("{message}");
            ExitCode::SUCCESS
        }
        Err(message) => {
            eprintln!("{message}");
            ExitCode::FAILURE
        }
    }
}

fn run() -> Result<String, String> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let flag = |name: &str| -> Result<String, String> {
        args.iter()
            .position(|argument| argument == name)
            .and_then(|index| args.get(index + 1))
            .cloned()
            .ok_or_else(|| format!("missing {name}"))
    };
    let set = BindingSet::from_json(
        &std::fs::read_to_string(flag("--binding")?).map_err(|error| error.to_string())?,
    )
    .map_err(|error| error.to_string())?;
    let binding_id = flag("--binding-id")?;
    let binding = set
        .get(&binding_id)
        .ok_or_else(|| format!("no binding with id {binding_id}"))?;
    let port: u16 = flag("--port")?
        .parse()
        .map_err(|_| "--port must be 1..=65535".to_owned())?;
    let profile = binding
        .direct_profile(
            &flag("--target")?,
            port,
            &flag("--identity")?,
            &flag("--known-hosts")?,
        )
        .map_err(|error| error.to_string())?;
    let out = flag("--out")?;
    std::fs::write(Path::new(&out), &profile).map_err(|error| error.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(Path::new(&out), std::fs::Permissions::from_mode(0o600))
            .map_err(|error| error.to_string())?;
    }
    Ok(format!("wrote {out} for binding {binding_id}"))
}
