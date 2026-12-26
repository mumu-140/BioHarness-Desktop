//! Allowlisted command construction for both transports.
//!
//! The bridge never builds a shell string: it produces an `argv` vector that the Tauri
//! layer spawns directly (AGENTS.md §2). Programs are restricted to the Owner public CLIs
//! on either transport, so a mis-typed profile cannot turn into an arbitrary command — not
//! remotely, and not on the user's own machine.

use crate::profile::{ConnectionProfile, ProfileError, Transport};

/// Remote programs the bridge is allowed to execute (Owner public contracts only).
pub const ALLOWED_REMOTE_PROGRAMS: &[&str] =
    &["bh-project", "bioharness-host", "bh-receptor", "bh-mod"];

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SshCommandError {
    /// The profile is not an `ssh` profile.
    WrongTransport { transport: Transport },
    /// Profile validation failed.
    InvalidProfile(ProfileError),
    /// No remote program was supplied.
    EmptyRemoteCommand,
    /// Remote program is outside the allowlist.
    ProgramNotAllowed { program: String },
    /// A remote argument is empty or contains control characters.
    InvalidArgument { index: usize },
}

impl std::fmt::Display for SshCommandError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::WrongTransport { transport } => write!(
                f,
                "cannot build ssh argv for {} transport",
                transport.as_str()
            ),
            Self::InvalidProfile(error) => write!(f, "{error}"),
            Self::EmptyRemoteCommand => write!(f, "remote command must not be empty"),
            Self::ProgramNotAllowed { program } => {
                write!(f, "remote program {program} is not on the allowlist")
            }
            Self::InvalidArgument { index } => {
                write!(
                    f,
                    "remote argument {index} is empty or contains control characters"
                )
            }
        }
    }
}

impl std::error::Error for SshCommandError {}

impl From<ProfileError> for SshCommandError {
    fn from(error: ProfileError) -> Self {
        Self::InvalidProfile(error)
    }
}

fn validate_remote(program: &str, args: &[String]) -> Result<(), SshCommandError> {
    if program.is_empty() {
        return Err(SshCommandError::EmptyRemoteCommand);
    }
    if !ALLOWED_REMOTE_PROGRAMS.contains(&program) {
        return Err(SshCommandError::ProgramNotAllowed {
            program: program.to_owned(),
        });
    }
    for (index, arg) in args.iter().enumerate() {
        if arg.is_empty() || arg.chars().any(char::is_control) {
            return Err(SshCommandError::InvalidArgument { index });
        }
    }
    Ok(())
}

/// Characters that reach the remote program untouched, so they need no quoting.
fn needs_quoting(token: &str) -> bool {
    token.is_empty()
        || !token.chars().all(|c| {
            c.is_ascii_alphanumeric()
                || matches!(c, '.' | '_' | '-' | '/' | ':' | '@' | '+' | ',' | '=' | '%')
        })
}

/// Quote one remote token for the POSIX shell that re-parses the command.
///
/// OpenSSH does not preserve an argument vector: it joins the arguments with single spaces and
/// the login shell splits them again. A path with a space, a quote or a `$` therefore arrives
/// mangled unless it is quoted here — which is how a project root under a directory whose name
/// contains a space used to turn into two arguments. Single-quoting makes the shell reproduce
/// the exact bytes, and the `'\''` splice is what lets a literal apostrophe through.
fn quote_for_remote_shell(token: &str) -> String {
    if !needs_quoting(token) {
        return token.to_owned();
    }
    let mut quoted = String::with_capacity(token.len() + 2);
    quoted.push('\'');
    for c in token.chars() {
        if c == '\'' {
            quoted.push_str("'\\''");
        } else {
            quoted.push(c);
        }
    }
    quoted.push('\'');
    quoted
}

/// Build the OpenSSH `argv` for `program` executed on the profile's host.
///
/// Interactive prompts and password auth are disabled so an unreachable or unknown
/// host fails fast instead of hanging the UI (fail-closed).
///
/// # Errors
/// Returns [`SshCommandError::WrongTransport`] for a non-SSH profile, the profile's own
/// [`ProfileError`] when it is invalid, or [`SshCommandError::InvalidArgument`] when the
/// remote program is not allowlisted or any argument is unsafe to forward.
pub fn build_ssh_argv(
    profile: &ConnectionProfile,
    program: &str,
    args: &[String],
) -> Result<Vec<String>, SshCommandError> {
    if profile.transport != Transport::Ssh {
        return Err(SshCommandError::WrongTransport {
            transport: profile.transport,
        });
    }
    profile.validate()?;
    validate_remote(program, args)?;

    let destination = profile
        .ssh_destination()
        .ok_or(SshCommandError::InvalidProfile(ProfileError::Missing {
            field: "host",
        }))?;

    let mut cmd: Vec<String> = vec![
        "ssh".to_owned(),
        "-p".to_owned(),
        profile.ssh_port.to_string(),
        "-o".to_owned(),
        "BatchMode=yes".to_owned(),
        "-o".to_owned(),
        "PasswordAuthentication=no".to_owned(),
        "-o".to_owned(),
        "StrictHostKeyChecking=accept-new".to_owned(),
        "-o".to_owned(),
        "ConnectTimeout=15".to_owned(),
    ];
    if let Some(identity) = profile.identity_file.as_deref() {
        cmd.push("-i".to_owned());
        cmd.push(identity.to_owned());
        cmd.push("-o".to_owned());
        cmd.push("IdentitiesOnly=yes".to_owned());
    }
    // A stated store replaces ssh's default `~/.ssh/known_hosts`; leaving it unset keeps the
    // user's own file, which is what an unmanaged laptop expects.
    if let Some(known_hosts) = profile.known_hosts_file.as_deref() {
        cmd.push("-o".to_owned());
        cmd.push(format!("UserKnownHostsFile={known_hosts}"));
    }
    cmd.push("--".to_owned());
    cmd.push(destination);
    // The remote side is a shell, not an exec: quote every token so the program sees the argv
    // that was built rather than whatever a re-split happens to produce.
    cmd.push(quote_for_remote_shell(program));
    cmd.extend(args.iter().map(|argument| quote_for_remote_shell(argument)));
    Ok(cmd)
}

/// Build the `argv` for `program` executed **on this machine** (Task A5, `local` transport).
///
/// The program name still has to be on the owner allowlist: `local` means "same machine",
/// not "any binary". When the profile names a bin directory it is prepended as a path
/// component (never joined through a shell), because a GUI app does not inherit the shell
/// `PATH`; without it the program is left bare and resolved by the OS.
///
/// # Errors
/// Returns [`SshCommandError::WrongTransport`] for a non-local profile, the profile's own
/// error when it is invalid, or the allowlist/argument errors shared with the SSH builder.
/// Resolve the executable inside a local bin directory.
///
/// A bundled payload on Windows ships `bh-project.exe`, while the allowlist and the remote
/// argv speak the bare program name, so joining blindly would point at a file that does not
/// exist. Prefer the bare name, fall back to the platform suffix, and otherwise return the
/// plain join so the spawn error still names the path the user gave us.
fn local_executable(dir: &str, program: &str) -> String {
    // `Path::join` picks the separator this platform actually accepts, and the verbatim prefix
    // is dropped first: on Windows `\\?\C:\…\bh-engine` + `/bh-project` is `os error 123`, not
    // a missing file, and that is what made every installed Windows build refuse to start an
    // owner command at all.
    let simplified = crate::path_rules::simplify_verbatim(dir);
    let directory = std::path::Path::new(&simplified);
    let bare = directory.join(program);
    if bare.is_file() {
        return bare.to_string_lossy().into_owned();
    }
    let suffixed = std::path::PathBuf::from(format!("{}.exe", bare.to_string_lossy()));
    if suffixed.is_file() {
        return suffixed.to_string_lossy().into_owned();
    }
    bare.to_string_lossy().into_owned()
}

/// Build the argv for a local spawn, resolving the program against the profile's bin directory.
///
/// # Errors
/// Returns [`SshCommandError::WrongTransport`] for a non-`local` profile.
pub fn build_local_argv(
    profile: &ConnectionProfile,
    program: &str,
    arguments: &[String],
) -> Result<Vec<String>, SshCommandError> {
    if profile.transport != Transport::Local {
        return Err(SshCommandError::WrongTransport {
            transport: profile.transport,
        });
    }
    profile.validate()?;
    validate_remote(program, arguments)?;

    let executable = match profile.local_bin_dir.as_deref() {
        Some(dir) => local_executable(dir, program),
        None => program.to_owned(),
    };
    let mut command = Vec::with_capacity(arguments.len() + 1);
    command.push(executable);
    command.extend(arguments.iter().cloned());
    Ok(command)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ssh_profile() -> ConnectionProfile {
        ConnectionProfile::from_json(
            r#"{
                "id": "lab-a", "display_name": "Lab A", "transport": "ssh",
                "host": "hpc.example.org", "ssh_port": 2222, "user": "user",
                "identity_file": "/home/sandbox/.ssh/id_ed25519"
            }"#,
        )
        .expect("valid profile")
    }

    #[test]
    fn builds_allowlisted_argv() {
        let argv =
            build_ssh_argv(&ssh_profile(), "bh-project", &["tree".to_owned()]).expect("argv");
        assert_eq!(argv[0], "ssh");
        assert!(argv.windows(2).any(|w| w[0] == "-p" && w[1] == "2222"));
        assert!(argv.iter().any(|a| a == "BatchMode=yes"));
        assert!(argv.iter().any(|a| a == "/home/sandbox/.ssh/id_ed25519"));
        let separator = argv.iter().position(|a| a == "--").expect("-- separator");
        assert_eq!(
            &argv[separator + 1..],
            &["user@hpc.example.org", "bh-project", "tree"]
        );
    }

    #[test]
    fn pins_the_host_key_store_only_when_the_profile_states_one() {
        assert!(
            !build_ssh_argv(&ssh_profile(), "bh-project", &[])
                .expect("argv")
                .iter()
                .any(|a| a.starts_with("UserKnownHostsFile=")),
            "an unset profile must keep ssh's own known_hosts"
        );
        let pinned = ConnectionProfile::from_json(
            r#"{
                "id": "lab-a", "display_name": "Lab A", "transport": "ssh",
                "host": "hpc.example.org", "user": "user",
                "known_hosts_file": "/etc/bioharness/known_hosts"
            }"#,
        )
        .expect("valid profile");
        let argv = build_ssh_argv(&pinned, "bh-project", &[]).expect("argv");
        assert!(
            argv.iter()
                .any(|a| a == "UserKnownHostsFile=/etc/bioharness/known_hosts"),
            "a stated store must reach ssh: {argv:?}"
        );
    }

    #[test]
    fn rejects_a_known_hosts_path_that_is_not_an_absolute_clean_path() {
        for bad in [
            "relative/known_hosts",
            "/etc/../known_hosts",
            "/etc/known hosts",
            "",
        ] {
            let json = format!(
                r#"{{"id":"a","display_name":"A","transport":"ssh","host":"h","known_hosts_file":"{bad}"}}"#
            );
            assert!(
                ConnectionProfile::from_json(&json)
                    .map(|profile| profile.validate())
                    .is_err(),
                "{bad:?} should not validate as a known_hosts path"
            );
        }
        let local = ConnectionProfile::from_json(
            r#"{"id":"l","display_name":"L","transport":"local","known_hosts_file":"/etc/known_hosts"}"#,
        );
        assert!(
            local.map(|p| p.validate()).is_err(),
            "a local profile has no host key to pin"
        );
    }

    #[test]
    fn quotes_only_the_remote_tokens_the_shell_would_otherwise_rewrite() {
        let argv = build_ssh_argv(
            &ssh_profile(),
            "bh-project",
            &[
                "--root".to_owned(),
                "/tmp/a b".to_owned(),
                "it's".to_owned(),
                "--flag=$HOME".to_owned(),
                "科研".to_owned(),
            ],
        )
        .expect("argv");
        let separator = argv.iter().position(|a| a == "--").expect("-- separator");
        assert_eq!(
            &argv[separator + 1..],
            &[
                "user@hpc.example.org",
                "bh-project",
                "--root",
                "'/tmp/a b'",
                "'it'\\''s'",
                "'--flag=$HOME'",
                "'科研'",
            ],
            "the remote shell must be handed tokens it cannot re-split"
        );
    }

    #[test]
    fn rejects_local_transport() {
        let local =
            ConnectionProfile::from_json(r#"{"id":"l","display_name":"L","transport":"local"}"#)
                .expect("valid profile");
        assert_eq!(
            build_ssh_argv(&local, "bh-project", &[]),
            Err(SshCommandError::WrongTransport {
                transport: Transport::Local
            })
        );
    }

    #[test]
    fn rejects_programs_outside_the_allowlist() {
        assert_eq!(
            build_ssh_argv(&ssh_profile(), "bash", &[]),
            Err(SshCommandError::ProgramNotAllowed {
                program: "bash".to_owned()
            })
        );
    }

    #[test]
    fn rejects_control_characters_in_remote_arguments() {
        assert_eq!(
            build_ssh_argv(&ssh_profile(), "bh-project", &["a\nb".to_owned()]),
            Err(SshCommandError::InvalidArgument { index: 0 })
        );
        assert_eq!(
            build_ssh_argv(&ssh_profile(), "bh-project", &[String::new()]),
            Err(SshCommandError::InvalidArgument { index: 0 })
        );
    }

    const LOCAL: &str = r#"{"id":"here","display_name":"本机","transport":"local"}"#;
    const LOCAL_BIN: &str = r#"{
        "id":"here","display_name":"本机","transport":"local",
        "local_bin_dir":"/opt/bioharness/venv/bin/"
    }"#;

    #[test]
    fn local_argv_uses_a_bare_program_when_no_bin_dir_is_given() {
        let profile = ConnectionProfile::from_json(LOCAL).expect("profile");
        let argv = build_local_argv(
            &profile,
            "bh-project",
            &["cell".to_owned(), "list".to_owned()],
        )
        .expect("argv");
        assert_eq!(argv, vec!["bh-project", "cell", "list"]);
    }

    #[test]
    fn local_argv_prefixes_the_stated_bin_directory_without_a_double_slash() {
        let profile = ConnectionProfile::from_json(LOCAL_BIN).expect("profile");
        let argv =
            build_local_argv(&profile, "bioharness-host", &["now".to_owned()]).expect("argv");
        assert_eq!(argv[0], "/opt/bioharness/venv/bin/bioharness-host");
        assert_eq!(argv.len(), 2);
    }

    #[test]
    fn local_argv_still_refuses_a_program_off_the_allowlist() {
        let profile = ConnectionProfile::from_json(LOCAL).expect("profile");
        let error = build_local_argv(&profile, "sh", &["-c".to_owned(), "id".to_owned()])
            .expect_err("must refuse");
        assert_eq!(
            error,
            super::SshCommandError::ProgramNotAllowed {
                program: "sh".to_owned()
            }
        );
    }

    #[test]
    fn local_argv_refuses_an_ssh_profile() {
        let profile = ConnectionProfile::from_json(
            r#"{"id":"lab","display_name":"Lab","transport":"ssh","host":"h.example.org"}"#,
        )
        .expect("profile");
        let error = build_local_argv(&profile, "bh-project", &[]).expect_err("must refuse");
        assert_eq!(
            error,
            super::SshCommandError::WrongTransport {
                transport: Transport::Ssh
            }
        );
    }

    #[test]
    fn local_argv_refuses_an_argument_with_a_control_character() {
        let profile = ConnectionProfile::from_json(LOCAL).expect("profile");
        let error = build_local_argv(&profile, "bh-project", &["a\u{7}b".to_owned()])
            .expect_err("must refuse");
        assert_eq!(error, super::SshCommandError::InvalidArgument { index: 0 });
    }
    #[test]
    fn local_executable_prefers_the_bare_name_then_the_exe_suffix() {
        let dir = std::env::temp_dir().join(format!("bh-argv-{}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("temp dir");
        let dir_str = dir.to_string_lossy().to_string();

        // Nothing on disk: the joined path is returned so the error message stays truthful.
        // Compared as a path, because the separator is the platform's, not a hard-coded `/`.
        let missing = local_executable(&dir_str, "bh-project");
        let missing_path = std::path::Path::new(&missing);
        assert_eq!(
            missing_path.file_name().and_then(|n| n.to_str()),
            Some("bh-project")
        );
        assert_eq!(missing_path.parent(), Some(dir.as_path()));

        // A Windows-shaped payload: only the .exe exists, and that is what must be spawned.
        let exe = dir.join("bh-mod.exe");
        std::fs::write(&exe, b"").expect("write exe");
        let resolved = local_executable(&dir_str, "bh-mod");
        assert!(resolved.ends_with("bh-mod.exe"), "got {resolved}");

        // A POSIX-shaped payload keeps the bare name even though .exe also exists.
        std::fs::write(dir.join("bh-mod"), b"").expect("write bare");
        let resolved = local_executable(&dir_str, "bh-mod");
        assert_eq!(
            std::path::Path::new(&resolved)
                .file_name()
                .and_then(|n| n.to_str()),
            Some("bh-mod"),
            "got {resolved}"
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn local_executable_survives_a_windows_verbatim_engine_dir() {
        // The installed Windows app reports `resource_dir()` as `\\?\C:\…`; the join must
        // not produce `…\bh-engine/bh-project` (os error 123 on Windows).
        let dir = std::env::temp_dir().join(format!("bh-argv-verbatim-{}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("temp dir");
        std::fs::write(dir.join("bh-project.exe"), b"").expect("write exe");
        let plain = dir.to_string_lossy().to_string();
        let verbatim = if cfg!(windows) {
            format!("\\\\?\\{plain}")
        } else {
            plain.clone()
        };

        let resolved = local_executable(&verbatim, "bh-project");
        assert!(
            !resolved.contains(r"\\?\"),
            "prefix must be dropped: {resolved}"
        );
        assert!(resolved.ends_with("bh-project.exe"), "got {resolved}");
        if cfg!(windows) {
            assert!(
                !resolved.contains('/'),
                "no forward slash on Windows: {resolved}"
            );
        }
        let _ = std::fs::remove_dir_all(&dir);
    }
}
