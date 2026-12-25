//! Connection profiles.
//!
//! Profiles are parsed **fail-closed**: unknown fields are rejected by serde
//! (`deny_unknown_fields`) and every field is validated before the profile can be
//! used to build a command line. A profile never stores credentials — only the path
//! of an identity file (AGENTS.md §3: never persist plaintext keys or tokens).

use std::fmt;

use serde::{Deserialize, Serialize};

/// How the desktop reaches the execution host.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Transport {
    /// Owner stack runs on this machine (D3, gated on Track C).
    Local,
    /// Zero-install remote execution over OpenSSH (Tier 0).
    Ssh,
}

impl Transport {
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Local => "local",
            Self::Ssh => "ssh",
        }
    }
}

/// A named way to reach an execution host.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ConnectionProfile {
    pub id: String,
    pub display_name: String,
    pub transport: Transport,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub host: Option<String>,
    #[serde(default = "default_ssh_port")]
    pub ssh_port: u16,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub user: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub identity_file: Option<String>,
    /// Path of the `known_hosts` file that pins the host key.
    ///
    /// `None` leaves ssh's own default (`~/.ssh/known_hosts`) in place. A stated file keeps host
    /// verification inside a store the app controls — needed on a machine with a shared home
    /// directory, and needed by the loopback sandbox so a test never edits the real host keys.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub known_hosts_file: Option<String>,
    /// Directory holding the local owner CLIs (`bh-project`, `bioharness-host`, `bh-receptor`).
    ///
    /// Only meaningful for `local`: a GUI app does not inherit the shell `PATH`, so the exact
    /// directory has to be stated instead of guessed. `None` means "resolve on PATH".
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub local_bin_dir: Option<String>,
}

const fn default_ssh_port() -> u16 {
    22
}

/// Every rejection carries the offending field so the UI can render it verbatim.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ProfileError {
    /// Field is empty or whitespace-only.
    Empty { field: &'static str },
    /// Field contains whitespace, control characters, or a character outside the allowlist.
    InvalidChars { field: &'static str },
    /// Field exceeds its allowed length.
    TooLong { field: &'static str, max: usize },
    /// A field that must not be set for this transport was set.
    Unexpected {
        field: &'static str,
        transport: Transport,
    },
    /// A required field is missing.
    Missing { field: &'static str },
    /// Port outside `1..=65535`.
    InvalidPort { port: u16 },
    /// Identity file must be an absolute path without `..` segments.
    InvalidIdentityPath { value: String },
    /// Known-hosts file must be an absolute path without `..` segments.
    InvalidKnownHostsPath { value: String },
    /// Local bin directory must be an absolute path without `..` segments.
    InvalidLocalBinDir { value: String },
    /// JSON payload did not match the schema (including unknown fields).
    MalformedJson { message: String },
}

impl fmt::Display for ProfileError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Empty { field } => write!(f, "profile.{field} must not be empty"),
            Self::InvalidChars { field } => write!(
                f,
                "profile.{field} contains a character outside the allowlist"
            ),
            Self::TooLong { field, max } => {
                write!(f, "profile.{field} exceeds {max} characters")
            }
            Self::Unexpected { field, transport } => write!(
                f,
                "profile.{field} must not be set when transport is {}",
                transport.as_str()
            ),
            Self::Missing { field } => {
                write!(f, "profile.{field} is required for ssh transport")
            }
            Self::InvalidPort { port } => write!(f, "profile.ssh_port {port} is out of range"),
            Self::InvalidKnownHostsPath { value } => {
                write!(
                    f,
                    "known_hosts file must be an absolute path without `..` segments: {value}"
                )
            }
            Self::InvalidIdentityPath { value } => {
                write!(
                    f,
                    "profile.identity_file {value} must be absolute without '..'"
                )
            }
            Self::InvalidLocalBinDir { value } => {
                write!(
                    f,
                    "profile.local_bin_dir {value} must be absolute without '..'"
                )
            }
            Self::MalformedJson { message } => write!(f, "profile payload rejected: {message}"),
        }
    }
}

impl std::error::Error for ProfileError {}

fn has_control_or_space(value: &str) -> bool {
    value.chars().any(|c| c.is_control() || c.is_whitespace())
}

fn is_host_allowed(value: &str) -> bool {
    value
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | ':' | '[' | ']'))
}

fn is_user_allowed(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 32
        && value
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'))
}

fn is_id_allowed(value: &str) -> bool {
    !value.is_empty()
        && value
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, '-' | '_' | '.'))
}

/// Whether `value` is an absolute path on the platform the shell runs on.
///
/// A Windows GUI gets Windows paths from its file dialogs (`C:\Users\me\.ssh\id_ed25519`), so
/// accepting only POSIX paths would reject every path a Windows user can actually pick.
fn is_absolute_path(value: &str) -> bool {
    if cfg!(windows) {
        let bytes = value.as_bytes();
        let drive_absolute = bytes.len() >= 3
            && bytes[0].is_ascii_alphabetic()
            && bytes[1] == b':'
            && (bytes[2] == b'\\' || bytes[2] == b'/');
        // UNC share: \\server\share. POSIX-rooted paths stay valid because a Windows shell may
        // legitimately carry one (e.g. a remote workspace path) and the remote side is POSIX.
        drive_absolute || value.starts_with("\\\\") || value.starts_with('/')
    } else {
        value.starts_with('/')
    }
}

/// Whether any path segment is the parent directory `..`, on either separator.
fn has_parent_segment(value: &str) -> bool {
    value
        .split(['/', '\\'])
        .any(|segment| segment == "..")
}

fn validate_identity_path(value: &str) -> Result<(), ProfileError> {
    if value.is_empty() {
        return Err(ProfileError::Empty {
            field: "identity_file",
        });
    }
    if value.starts_with('-') || has_control_or_space(value) {
        return Err(ProfileError::InvalidChars {
            field: "identity_file",
        });
    }
    if !is_absolute_path(value) || has_parent_segment(value) {
        return Err(ProfileError::InvalidIdentityPath {
            value: value.to_owned(),
        });
    }
    Ok(())
}

fn validate_known_hosts_path(value: &str) -> Result<(), ProfileError> {
    if value.is_empty() {
        return Err(ProfileError::Empty {
            field: "known_hosts_file",
        });
    }
    // ssh parses `-o UserKnownHostsFile=<path>` as one config line, so a space or a control
    // character would silently become a second option rather than part of the path.
    if value.starts_with('-') || has_control_or_space(value) {
        return Err(ProfileError::InvalidChars {
            field: "known_hosts_file",
        });
    }
    if !is_absolute_path(value) || has_parent_segment(value) {
        return Err(ProfileError::InvalidKnownHostsPath {
            value: value.to_owned(),
        });
    }
    Ok(())
}

fn validate_local_bin_dir(value: &str) -> Result<(), ProfileError> {
    if value.is_empty() {
        return Err(ProfileError::Empty {
            field: "local_bin_dir",
        });
    }
    if value.starts_with('-') || has_control_or_space(value) {
        return Err(ProfileError::InvalidChars {
            field: "local_bin_dir",
        });
    }
    if !is_absolute_path(value) || has_parent_segment(value) {
        return Err(ProfileError::InvalidLocalBinDir {
            value: value.to_owned(),
        });
    }
    Ok(())
}

impl ConnectionProfile {
    /// Parse a profile from a JSON document, rejecting unknown fields.
    ///
    /// # Errors
    /// Returns [`ProfileError::MalformedJson`] for bad JSON/unknown fields, or the first
    /// validation error found by [`Self::validate`].
    pub fn from_json(raw: &str) -> Result<Self, ProfileError> {
        let profile: Self =
            serde_json::from_str(raw).map_err(|error| ProfileError::MalformedJson {
                message: error.to_string(),
            })?;
        profile.validate()?;
        Ok(profile)
    }

    /// Validate every field; nothing downstream may run on an unvalidated profile.
    ///
    /// # Errors
    /// Returns the first violated rule, naming the offending field.
    pub fn validate(&self) -> Result<(), ProfileError> {
        if self.id.is_empty() {
            return Err(ProfileError::Empty { field: "id" });
        }
        if self.id.len() > 64 {
            return Err(ProfileError::TooLong {
                field: "id",
                max: 64,
            });
        }
        if !is_id_allowed(&self.id) {
            return Err(ProfileError::InvalidChars { field: "id" });
        }

        let name = self.display_name.trim();
        if name.is_empty() {
            return Err(ProfileError::Empty {
                field: "display_name",
            });
        }
        if name.chars().any(char::is_control) {
            return Err(ProfileError::InvalidChars {
                field: "display_name",
            });
        }
        if name.chars().count() > 120 {
            return Err(ProfileError::TooLong {
                field: "display_name",
                max: 120,
            });
        }

        match self.transport {
            Transport::Local => {
                if self.host.is_some() {
                    return Err(ProfileError::Unexpected {
                        field: "host",
                        transport: self.transport,
                    });
                }
                if self.user.is_some() {
                    return Err(ProfileError::Unexpected {
                        field: "user",
                        transport: self.transport,
                    });
                }
                if self.identity_file.is_some() {
                    return Err(ProfileError::Unexpected {
                        field: "identity_file",
                        transport: self.transport,
                    });
                }
                if self.known_hosts_file.is_some() {
                    return Err(ProfileError::Unexpected {
                        field: "known_hosts_file",
                        transport: self.transport,
                    });
                }
                if let Some(bin_dir) = self.local_bin_dir.as_deref() {
                    validate_local_bin_dir(bin_dir)?;
                }
                Ok(())
            }
            Transport::Ssh => {
                let host = self
                    .host
                    .as_deref()
                    .ok_or(ProfileError::Missing { field: "host" })?;
                if host.is_empty() {
                    return Err(ProfileError::Empty { field: "host" });
                }
                if host.starts_with('-') || !is_host_allowed(host) {
                    return Err(ProfileError::InvalidChars { field: "host" });
                }
                if self.ssh_port == 0 {
                    return Err(ProfileError::InvalidPort { port: 0 });
                }
                if let Some(user) = self.user.as_deref() {
                    if !is_user_allowed(user) {
                        return Err(ProfileError::InvalidChars { field: "user" });
                    }
                }
                if let Some(identity) = self.identity_file.as_deref() {
                    validate_identity_path(identity)?;
                }
                if let Some(known) = self.known_hosts_file.as_deref() {
                    validate_known_hosts_path(known)?;
                }
                if self.local_bin_dir.is_some() {
                    return Err(ProfileError::Unexpected {
                        field: "local_bin_dir",
                        transport: self.transport,
                    });
                }
                Ok(())
            }
        }
    }

    /// Target used to build `ssh` argv, e.g. `user@host` or plain `host`.
    #[must_use]
    pub fn ssh_destination(&self) -> Option<String> {
        let host = self.host.as_deref()?;
        Some(match self.user.as_deref() {
            Some(user) => format!("{user}@{host}"),
            None => host.to_owned(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const VALID_SSH: &str = r#"{
        "id": "lab-a",
        "display_name": "Lab A",
        "transport": "ssh",
        "host": "hpc.example.org",
        "ssh_port": 2222,
        "user": "user",
        "identity_file": "/home/sandbox/.ssh/id_ed25519"
    }"#;

    #[test]
    fn accepts_a_complete_ssh_profile() {
        let profile = ConnectionProfile::from_json(VALID_SSH).expect("valid profile");
        assert_eq!(profile.transport, Transport::Ssh);
        assert_eq!(
            profile.ssh_destination().as_deref(),
            Some("user@hpc.example.org")
        );
    }

    #[test]
    fn defaults_ssh_port_to_22() {
        let profile = ConnectionProfile::from_json(
            r#"{"id":"a","display_name":"A","transport":"ssh","host":"h.example.org"}"#,
        )
        .expect("valid profile");
        assert_eq!(profile.ssh_port, 22);
    }

    // A Windows GUI only ever gets Windows paths from its file pickers, so the fail-closed
    // validators must accept drive-absolute paths there while still refusing `..`.
    #[cfg(windows)]
    #[test]
    fn accepts_windows_absolute_paths_on_windows() {
        let identity = ConnectionProfile::from_json(
            r#"{"id":"w","display_name":"W","transport":"ssh","host":"h.example.org",
                "user":"u","identity_file":"C:\\Users\\me\\.ssh\\id_ed25519"}"#,
        )
        .expect("drive-absolute identity file");
        assert_eq!(
            identity.identity_file.as_deref(),
            Some("C:\\Users\\me\\.ssh\\id_ed25519")
        );

        let bin_dir = ConnectionProfile::from_json(
            r#"{"id":"w","display_name":"W","transport":"local","local_bin_dir":"C:\\Python312\\Scripts"}"#,
        )
        .expect("drive-absolute bin dir");
        assert_eq!(
            bin_dir.local_bin_dir.as_deref(),
            Some("C:\\Python312\\Scripts")
        );
    }

    #[cfg(windows)]
    #[test]
    fn still_rejects_parent_segments_in_windows_paths() {
        match ConnectionProfile::from_json(
            r#"{"id":"w","display_name":"W","transport":"ssh","host":"h.example.org",
                "user":"u","identity_file":"C:\\Users\\..\\id_ed25519"}"#,
        ) {
            Err(ProfileError::InvalidIdentityPath { .. }) => {}
            other => panic!("expected InvalidIdentityPath, got {other:?}"),
        }
    }

    #[test]
    fn rejects_unknown_fields() {
        let raw = r#"{
            "id": "a", "display_name": "A", "transport": "ssh", "host": "h.example.org",
            "password": "hunter2"
        }"#;
        match ConnectionProfile::from_json(raw) {
            Err(ProfileError::MalformedJson { message }) => {
                assert!(
                    message.contains("password"),
                    "unexpected message: {message}"
                );
            }
            other => panic!("expected MalformedJson rejection, got {other:?}"),
        }
    }

    #[test]
    fn rejects_local_profile_that_carries_remote_fields() {
        let raw = r#"{"id":"a","display_name":"A","transport":"local","host":"h.example.org"}"#;
        assert_eq!(
            ConnectionProfile::from_json(raw),
            Err(ProfileError::Unexpected {
                field: "host",
                transport: Transport::Local
            })
        );
    }

    #[test]
    fn rejects_zero_port_and_bad_identity_path() {
        let zero = ConnectionProfile::from_json(
            r#"{"id":"a","display_name":"A","transport":"ssh","host":"h.example.org","ssh_port":0}"#,
        );
        assert_eq!(zero, Err(ProfileError::InvalidPort { port: 0 }));

        let relative = ConnectionProfile::from_json(
            r#"{"id":"a","display_name":"A","transport":"ssh","host":"h.example.org","identity_file":"keys/id"}"#,
        );
        assert!(matches!(
            relative,
            Err(ProfileError::InvalidIdentityPath { .. })
        ));

        let traversal = ConnectionProfile::from_json(
            r#"{"id":"a","display_name":"A","transport":"ssh","host":"h.example.org","identity_file":"/opt/keys/../secret"}"#,
        );
        assert!(matches!(
            traversal,
            Err(ProfileError::InvalidIdentityPath { .. })
        ));
    }

    #[test]
    fn rejects_option_injection_in_host() {
        let raw = r#"{"id":"a","display_name":"A","transport":"ssh","host":"-oProxyCommand=sh"}"#;
        assert_eq!(
            ConnectionProfile::from_json(raw),
            Err(ProfileError::InvalidChars { field: "host" })
        );
    }

    #[test]
    fn rejects_control_characters_in_display_name() {
        let raw = r#"{"id":"a","display_name":"A\u0007B","transport":"local"}"#;
        assert_eq!(
            ConnectionProfile::from_json(raw),
            Err(ProfileError::InvalidChars {
                field: "display_name"
            })
        );
    }

    #[test]
    fn rejects_overlong_identifier() {
        let long_id = "a".repeat(65);
        let raw = format!(r#"{{"id":"{long_id}","display_name":"A","transport":"local"}}"#);
        assert_eq!(
            ConnectionProfile::from_json(&raw),
            Err(ProfileError::TooLong {
                field: "id",
                max: 64
            })
        );
    }

    #[test]
    fn accepts_a_local_profile_with_a_bin_directory() {
        let raw = r#"{
            "id": "here", "display_name": "本机", "transport": "local",
            "local_bin_dir": "/opt/bioharness/venv/bin"
        }"#;
        let profile = ConnectionProfile::from_json(raw).expect("valid local profile");
        assert_eq!(profile.transport, Transport::Local);
        assert_eq!(
            profile.local_bin_dir.as_deref(),
            Some("/opt/bioharness/venv/bin")
        );
    }

    #[test]
    fn accepts_a_local_profile_without_a_bin_directory() {
        let profile = ConnectionProfile::from_json(
            r#"{"id":"here","display_name":"本机","transport":"local"}"#,
        )
        .expect("valid local profile");
        assert!(profile.local_bin_dir.is_none());
    }

    #[test]
    fn refuses_a_relative_local_bin_dir() {
        for bad in [
            "bin",
            "bin/tools",
            "/opt/../etc",
            "/opt/bin
",
        ] {
            let raw = serde_json::json!({
                "id": "here",
                "display_name": "本机",
                "transport": "local",
                "local_bin_dir": bad,
            })
            .to_string();
            assert!(
                ConnectionProfile::from_json(&raw).is_err(),
                "{bad:?} must be refused"
            );
        }
    }

    #[test]
    fn refuses_a_bin_directory_on_an_ssh_profile() {
        let raw = r#"{
            "id": "lab", "display_name": "Lab", "transport": "ssh", "host": "h.example.org",
            "local_bin_dir": "/opt/bin"
        }"#;
        assert_eq!(
            ConnectionProfile::from_json(raw),
            Err(ProfileError::Unexpected {
                field: "local_bin_dir",
                transport: Transport::Ssh,
            })
        );
    }
}
