//! Allowlisted `ssh` command construction.
//!
//! The bridge never builds a shell string: it produces an `argv` vector that the Tauri
//! layer spawns directly (AGENTS.md §2). Remote programs are restricted to the Owner
//! public CLIs, so a mis-typed profile cannot turn into an arbitrary remote command.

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
    cmd.push("--".to_owned());
    cmd.push(destination);
    cmd.push(program.to_owned());
    cmd.extend(args.iter().cloned());
    Ok(cmd)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ssh_profile() -> ConnectionProfile {
        ConnectionProfile::from_json(
            r#"{
                "id": "lab-a", "display_name": "Lab A", "transport": "ssh",
                "host": "hpc.example.org", "ssh_port": 2222, "user": "bhdev",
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
            &["bhdev@hpc.example.org", "bh-project", "tree"]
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
}
