//! Hybrid `RemoteExecutionBinding` (ADR-002 §4.4, Task `C3`).
//!
//! A binding is the explicit, operator-authored statement that *this* local Cell may
//! drive *that* Linux device, under *this* remote root, and that anything pulled back
//! is verified before it is anchored as Cell evidence. Nothing here guesses: an
//! incomplete binding, a Windows-style path on a Linux remote, or a digest that does
//! not match all refuse with the code the UI renders verbatim.
//!
//! The binding is data only. It never carries a credential, never opens a connection
//! and never touches the Owner's storage: the desktop consumes Owner CLI payloads, so
//! the work that actually runs remotely still goes through `bh-receptor`/`Direct`.

use std::fmt;
use std::path::{Component, Path, PathBuf};

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::opid::sha256_hex;

/// The only accepted `schema_version`. Bumping it is a migration, not a tweak.
pub const BINDING_SCHEMA_VERSION: u8 = 1;

/// Device identity shape published by Workspace Hub W1 (`dev_` + 32 lowercase hex).
const DEVICE_PREFIX: &str = "dev_";
const DEVICE_HEX_LEN: usize = 32;

/// An explicit local-authority ⇄ remote-execution pairing for mixed mode.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RemoteExecutionBinding {
    /// Must equal [`BINDING_SCHEMA_VERSION`].
    pub schema_version: u8,
    /// Canonical UUID of the binding itself (stable across edits).
    pub binding_id: String,
    /// Projects `project_id` this binding belongs to.
    pub project_id: String,
    /// Cell whose authority stays local.
    pub cell_id: String,
    /// Local authoritative Cell directory. Never forwarded to the remote host.
    pub local_cell_workdir: String,
    /// Workspace Hub W1 `device_id` the execution is authorized on.
    pub remote_device_id: String,
    /// Absolute POSIX directory on the remote host.
    pub remote_execution_root: String,
    /// Where pulled artifacts land, relative to `local_cell_workdir`.
    pub local_evidence_subdir: String,
    /// Must be `true`: unverified artifacts are never anchored as evidence.
    pub require_sha256_verification: bool,
}

/// The owner's SSH hop: where the derived profile connects, and with which owner-private files.
///
/// Kept as data (not loose IPC arguments) so the hop and the grant travel as one reviewed
/// payload: unknown fields are rejected, exactly like the binding itself.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SshHop {
    /// `user@host`; option-shaped targets are refused when the profile is rendered.
    pub target: String,
    /// Explicit port; `0` is refused rather than silently read as 22.
    pub port: u16,
    /// Absolute path to the owner-private identity file.
    pub identity_file: String,
    /// Absolute path to the pinned `known_hosts` file.
    pub known_hosts: String,
}

impl SshHop {
    /// Parse a hop payload, rejecting unknown or missing fields.
    ///
    /// # Errors
    /// [`BindingError::Malformed`] when the payload is not exactly a hop.
    pub fn from_json(raw: &str) -> Result<Self, BindingError> {
        serde_json::from_str(raw).map_err(|error| BindingError::Malformed {
            reason: format!("ssh hop: {error}"),
        })
    }
}

/// Every refusal names the offending field and the exact rule it broke.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum BindingError {
    /// `schema_version` is not the version this build understands.
    UnsupportedSchema(u8),
    /// A field is empty or whitespace-only.
    Empty { field: &'static str },
    /// A field contains whitespace or a control character.
    InvalidChars { field: &'static str },
    /// An identifier is not in its canonical form (e.g. a non-lowercase UUID).
    NotCanonical { field: &'static str, value: String },
    /// The local Cell directory is not an absolute path.
    LocalWorkdirRelative { value: String },
    /// The local Cell directory climbs out of itself (`..`).
    LocalWorkdirEscapes { value: String },
    /// The device id is not a Workspace Hub W1 `dev_` identity.
    InvalidDeviceId { value: String },
    /// The remote root is not a normalised absolute POSIX path.
    NonPosixRemoteRoot { value: String },
    /// The evidence directory is absolute or empty-of-name.
    EvidenceSubdirAbsolute { value: String },
    /// The evidence directory escapes the Cell (`..`).
    EvidenceSubdirEscapes { value: String },
    /// `require_sha256_verification` was set to `false`.
    ShaVerificationRequired,
    /// A local, non-POSIX host tried to dispatch without a binding.
    HybridPathUnbound,
    /// A Windows-style path was aimed at a Linux remote.
    NonPosixExecutionPath { value: String },
    /// The requested path is not inside the binding's remote root.
    PathOutsideBinding { path: String, root: String },
    /// The remote digest and the landed bytes disagree.
    EvidenceContentDrift { remote: String, local: String },
    /// An evidence file name was absolute or tried to climb out.
    EvidenceNameRejected { value: String },
    /// A stored document could not be parsed as the expected shape.
    Malformed { reason: String },
    /// A Cell already has a different binding; delete it first, never silently replace.
    DuplicateCellBinding { cell_id: String, binding_id: String },
    /// The binding id named by a delete/edit does not exist.
    UnknownBinding { binding_id: String },
    /// The SSH hop is not `user@host`, or starts with a dash that ssh would read as a flag.
    InvalidSshTarget { value: String },
    /// The SSH port is not an explicit 1..=65535 integer.
    InvalidSshPort(u16),
    /// An `identity`/`known_hosts` path is not absolute on this host.
    SshPathRelative { field: &'static str, value: String },
}

impl fmt::Display for BindingError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::UnsupportedSchema(version) => write!(
                formatter,
                "unsupported binding schema_version {version}; this build requires {BINDING_SCHEMA_VERSION}"
            ),
            Self::Empty { field } => write!(formatter, "{field} must not be empty"),
            Self::InvalidChars { field } => {
                write!(formatter, "{field} must not contain whitespace or control characters")
            }
            Self::NotCanonical { field, value } => {
                write!(formatter, "{field} is not canonical: {value}")
            }
            Self::LocalWorkdirRelative { value } => {
                write!(formatter, "local_cell_workdir must be absolute: {value}")
            }
            Self::LocalWorkdirEscapes { value } => {
                write!(formatter, "local_cell_workdir must not contain '..': {value}")
            }
            Self::InvalidDeviceId { value } => write!(
                formatter,
                "remote_device_id must be a Workspace Hub device id (dev_ + 32 hex): {value}"
            ),
            Self::NonPosixRemoteRoot { value } => write!(
                formatter,
                "NON_POSIX_EXECUTION_PATH: remote_execution_root must be a normalised absolute Linux path: {value}"
            ),
            Self::EvidenceSubdirAbsolute { value } => write!(
                formatter,
                "local_evidence_subdir must be a relative directory name: {value}"
            ),
            Self::EvidenceSubdirEscapes { value } => {
                write!(formatter, "local_evidence_subdir must not contain '..': {value}")
            }
            Self::ShaVerificationRequired => write!(
                formatter,
                "require_sha256_verification must be true; unverified evidence is never anchored"
            ),
            Self::HybridPathUnbound => write!(
                formatter,
                "HYBRID_PATH_UNBOUND: remote execution from a non-POSIX host requires a validated RemoteExecutionBinding"
            ),
            Self::NonPosixExecutionPath { value } => write!(
                formatter,
                "NON_POSIX_EXECUTION_PATH: a Windows-style path cannot address a Linux remote: {value}"
            ),
            Self::PathOutsideBinding { path, root } => write!(
                formatter,
                "path {path} is outside the binding's remote root {root}"
            ),
            Self::EvidenceContentDrift { remote, local } => write!(
                formatter,
                "EVIDENCE_CONTENT_DRIFT: remote sha256 {remote} does not match landed bytes {local}"
            ),
            Self::EvidenceNameRejected { value } => write!(
                formatter,
                "evidence file name must be a plain relative name inside the evidence directory: {value}"
            ),
            Self::Malformed { reason } => write!(formatter, "malformed binding record: {reason}"),
            Self::DuplicateCellBinding { cell_id, binding_id } => write!(
                formatter,
                "Cell {cell_id} already has a binding ({binding_id}); delete it before adding another"
            ),
            Self::UnknownBinding { binding_id } => {
                write!(formatter, "no binding with id {binding_id}")
            }
            Self::InvalidSshTarget { value } => write!(
                formatter,
                "ssh_target must be user@host and must not start with '-': {value}"
            ),
            Self::InvalidSshPort(port) => {
                write!(formatter, "ssh port must be 1..=65535, got {port}")
            }
            Self::SshPathRelative { field, value } => {
                write!(formatter, "{field} must be an absolute path on this host: {value}")
            }
        }
    }
}

impl std::error::Error for BindingError {}

/// Whether the local host addresses POSIX paths natively.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HostPlatform {
    /// macOS / Linux: POSIX paths work locally as written.
    Posix,
    /// Windows: a POSIX path only exists on the far side of a binding.
    NonPosix,
}

impl HostPlatform {
    /// Classify the host this build is running on.
    #[must_use]
    pub const fn current() -> Self {
        if cfg!(windows) {
            Self::NonPosix
        } else {
            Self::Posix
        }
    }
}

fn has_control_or_space(value: &str) -> bool {
    value
        .chars()
        .any(|character| character.is_whitespace() || character.is_control())
}

fn require_identifier(value: &str, field: &'static str) -> Result<(), BindingError> {
    if value.trim().is_empty() {
        return Err(BindingError::Empty { field });
    }
    if has_control_or_space(value) {
        return Err(BindingError::InvalidChars { field });
    }
    Ok(())
}

fn require_canonical_uuid(value: &str, field: &'static str) -> Result<(), BindingError> {
    require_identifier(value, field)?;
    let parsed = Uuid::parse_str(value).map_err(|_| BindingError::NotCanonical {
        field,
        value: value.to_owned(),
    })?;
    if parsed.hyphenated().to_string() != value {
        return Err(BindingError::NotCanonical {
            field,
            value: value.to_owned(),
        });
    }
    Ok(())
}

/// `dev_` followed by exactly 32 lowercase hex digits.
fn is_device_id(value: &str) -> bool {
    value.strip_prefix(DEVICE_PREFIX).is_some_and(|rest| {
        rest.len() == DEVICE_HEX_LEN
            && rest
                .bytes()
                .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
    })
}

fn is_windows_path(value: &str) -> bool {
    if value.contains('\\') {
        return true;
    }
    let mut bytes = value.bytes();
    matches!(
        (bytes.next(), bytes.next()),
        (Some(first), Some(b':')) if first.is_ascii_alphabetic()
    )
}

/// Validate one normalised absolute POSIX directory the way the Receptor does.
fn require_posix_absolute(value: &str) -> Result<(), BindingError> {
    let reject = || BindingError::NonPosixRemoteRoot {
        value: value.to_owned(),
    };
    if !value.starts_with('/') || value.starts_with("//") || value == "/" {
        return Err(reject());
    }
    if has_control_or_space(value) || value.contains('\\') || value.ends_with('/') {
        return Err(reject());
    }
    if value
        .split('/')
        .any(|segment| segment == "." || segment == "..")
    {
        return Err(reject());
    }
    Ok(())
}

impl RemoteExecutionBinding {
    /// Parse and fully validate a binding payload (fail-closed, unknown fields rejected).
    ///
    /// # Errors
    /// Returns the schema or validation refusal verbatim so the UI can render it.
    pub fn from_json(raw: &str) -> Result<Self, BindingError> {
        let binding: Self = serde_json::from_str(raw).map_err(|_| BindingError::Empty {
            field: "binding payload",
        })?;
        binding.validate()?;
        Ok(binding)
    }

    /// Re-check every field. Call this after any edit before the binding is used.
    ///
    /// # Errors
    /// Returns the first violated rule, naming its field.
    pub fn validate(&self) -> Result<(), BindingError> {
        if self.schema_version != BINDING_SCHEMA_VERSION {
            return Err(BindingError::UnsupportedSchema(self.schema_version));
        }
        require_canonical_uuid(&self.binding_id, "binding_id")?;
        require_identifier(&self.project_id, "project_id")?;
        require_identifier(&self.cell_id, "cell_id")?;
        if !is_device_id(&self.remote_device_id) {
            return Err(BindingError::InvalidDeviceId {
                value: self.remote_device_id.clone(),
            });
        }
        let workdir = Path::new(&self.local_cell_workdir);
        if !workdir.is_absolute() {
            return Err(BindingError::LocalWorkdirRelative {
                value: self.local_cell_workdir.clone(),
            });
        }
        if workdir
            .components()
            .any(|component| matches!(component, Component::ParentDir))
            || has_control_or_space(&self.local_cell_workdir)
        {
            return Err(BindingError::LocalWorkdirEscapes {
                value: self.local_cell_workdir.clone(),
            });
        }
        require_posix_absolute(&self.remote_execution_root)?;
        let evidence = &self.local_evidence_subdir;
        if evidence.is_empty()
            || evidence == "."
            || evidence.starts_with('/')
            || evidence.starts_with('\\')
        {
            return Err(BindingError::EvidenceSubdirAbsolute {
                value: evidence.clone(),
            });
        }
        if evidence.contains('\\')
            || has_control_or_space(evidence)
            || evidence
                .split('/')
                .any(|segment| segment == ".." || segment == "." || segment.is_empty())
        {
            return Err(BindingError::EvidenceSubdirEscapes {
                value: evidence.clone(),
            });
        }
        if !self.require_sha256_verification {
            return Err(BindingError::ShaVerificationRequired);
        }
        Ok(())
    }

    /// Resolve a requested remote path against this binding's root.
    ///
    /// # Errors
    /// Refuses a Windows-style path (a Linux remote cannot hold one) and any path that
    /// is not inside `remote_execution_root`.
    pub fn execution_path(&self, requested: &str) -> Result<String, BindingError> {
        if is_windows_path(requested) {
            return Err(BindingError::NonPosixExecutionPath {
                value: requested.to_owned(),
            });
        }
        require_posix_absolute(requested)?;
        let root = &self.remote_execution_root;
        if requested != root && !requested.starts_with(&format!("{root}/")) {
            return Err(BindingError::PathOutsideBinding {
                path: requested.to_owned(),
                root: root.clone(),
            });
        }
        Ok(requested.to_owned())
    }

    /// Render the `bh-receptor` SSH Direct profile this binding dispatches through.
    ///
    /// The profile is *derived*, never authored separately: the granted remote root, device
    /// and local project root are copied from the binding, so a profile that drifts from the
    /// approved binding cannot be produced here at all. Credentials stay outside: only the
    /// owner-private identity path is named, exactly as `bh-receptor` expects.
    ///
    /// # Errors
    /// Refuses a mauled `ssh_target`, an out-of-range port, or a non-absolute owner path.
    pub fn direct_profile(
        &self,
        ssh_target: &str,
        ssh_port: u16,
        ssh_identity_file: &str,
        ssh_known_hosts: &str,
    ) -> Result<String, BindingError> {
        let (user, host) =
            ssh_target
                .split_once('@')
                .ok_or_else(|| BindingError::InvalidSshTarget {
                    value: ssh_target.to_owned(),
                })?;
        if ssh_target.starts_with('-')
            || user.is_empty()
            || host.is_empty()
            || has_control_or_space(ssh_target)
            || host.contains(':')
            || host.contains('/')
        {
            return Err(BindingError::InvalidSshTarget {
                value: ssh_target.to_owned(),
            });
        }
        if ssh_port == 0 {
            return Err(BindingError::InvalidSshPort(ssh_port));
        }
        for (field, value) in [
            ("ssh_identity_file", ssh_identity_file),
            ("ssh_known_hosts", ssh_known_hosts),
        ] {
            if !Path::new(value).is_absolute() || has_control_or_space(value) {
                return Err(BindingError::SshPathRelative {
                    field,
                    value: value.to_owned(),
                });
            }
        }
        let profile = serde_json::json!({
            "schema_version": 1,
            "transport": "ssh",
            "ssh_target": ssh_target,
            "ssh_port": ssh_port,
            "ssh_identity_file": ssh_identity_file,
            "ssh_known_hosts": ssh_known_hosts,
            "grants": [{
                "project_root": self.local_cell_workdir,
                "device_id": self.remote_device_id,
                "execution_root": self.remote_execution_root,
            }],
        });
        serde_json::to_string_pretty(&profile).map_err(|error| BindingError::Malformed {
            reason: error.to_string(),
        })
    }

    /// Same as [`Self::direct_profile`], with the hop supplied as one payload.
    ///
    /// # Errors
    /// Any hop or binding refusal.
    pub fn direct_profile_for(&self, hop: &SshHop) -> Result<String, BindingError> {
        self.direct_profile(&hop.target, hop.port, &hop.identity_file, &hop.known_hosts)
    }

    /// Where a pulled artifact lands, inside `local_cell_workdir`.
    ///
    /// # Errors
    /// Refuses an absolute name or one that climbs out of the evidence directory.
    pub fn evidence_path(&self, name: &str) -> Result<PathBuf, BindingError> {
        let reject = || BindingError::EvidenceNameRejected {
            value: name.to_owned(),
        };
        if name.is_empty()
            || name.starts_with('/')
            || name.contains('/')
            || name.contains('\\')
            || has_control_or_space(name)
        {
            return Err(reject());
        }
        let candidate = Path::new(name);
        if candidate
            .components()
            .any(|component| !matches!(component, Component::Normal(_)))
        {
            return Err(reject());
        }
        Ok(Path::new(&self.local_cell_workdir)
            .join(&self.local_evidence_subdir)
            .join(candidate))
    }

    /// Compare the digest the remote reported with the bytes that actually landed.
    ///
    /// # Errors
    /// `EVIDENCE_CONTENT_DRIFT` naming both digests; nothing is anchored on a mismatch.
    pub fn verify_evidence(
        &self,
        remote_sha256: &str,
        landed: &[u8],
    ) -> Result<String, BindingError> {
        let local = sha256_hex(landed);
        let remote = remote_sha256.trim().to_ascii_lowercase();
        if remote != local {
            return Err(BindingError::EvidenceContentDrift { remote, local });
        }
        Ok(local)
    }
}

/// Decide whether this host may dispatch `requested` to a remote Linux root.
///
/// A POSIX host can still land inside a binding without one when the Cell is local;
/// a non-POSIX host cannot, because its own path space cannot express the target.
///
/// # Errors
/// `NON_POSIX_EXECUTION_PATH` for a Windows-style path, `HYBRID_PATH_UNBOUND` when a
/// non-POSIX host dispatches with no binding, otherwise the binding's own refusal.
pub fn authorize_remote_dispatch<'a>(
    host: HostPlatform,
    binding: Option<&'a RemoteExecutionBinding>,
    requested: &str,
) -> Result<&'a RemoteExecutionBinding, BindingError> {
    if is_windows_path(requested) {
        return Err(BindingError::NonPosixExecutionPath {
            value: requested.to_owned(),
        });
    }
    let binding = binding.ok_or(if host == HostPlatform::NonPosix {
        BindingError::HybridPathUnbound
    } else {
        BindingError::NonPosixExecutionPath {
            value: requested.to_owned(),
        }
    })?;
    binding.validate()?;
    binding.execution_path(requested)?;
    Ok(binding)
}

/// The owner-private document that holds every binding for this install.
///
/// One Cell, one binding: a second binding for the same `(project_id, cell_id)` is refused
/// instead of silently shadowing the first, because two accepted authorities for one Cell is
/// exactly how "which root did that run use" becomes unanswerable.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BindingSet {
    /// Always [`BINDING_SCHEMA_VERSION`].
    pub schema_version: u8,
    /// Bindings in the order the operator saved them.
    pub bindings: Vec<RemoteExecutionBinding>,
}

impl Default for BindingSet {
    fn default() -> Self {
        Self {
            schema_version: BINDING_SCHEMA_VERSION,
            bindings: Vec::new(),
        }
    }
}

impl BindingSet {
    /// An empty set at the current schema version.
    #[must_use]
    pub fn empty() -> Self {
        Self::default()
    }

    /// Parse a stored document; every binding in it is re-validated.
    ///
    /// # Errors
    /// `Malformed` for a shape mismatch, otherwise the first invalid binding's refusal: a
    /// file edited by hand is not trusted just because it parses.
    pub fn from_json(raw: &str) -> Result<Self, BindingError> {
        let set: Self = serde_json::from_str(raw).map_err(|error| BindingError::Malformed {
            reason: error.to_string(),
        })?;
        if set.schema_version != BINDING_SCHEMA_VERSION {
            return Err(BindingError::UnsupportedSchema(set.schema_version));
        }
        for binding in &set.bindings {
            binding.validate()?;
        }
        Ok(set)
    }

    /// Serialise for the store. `serde_json` cannot fail on this shape, but the error is
    /// surfaced rather than unwrapped.
    ///
    /// # Errors
    /// `Malformed` if serialisation fails.
    pub fn to_json(&self) -> Result<String, BindingError> {
        serde_json::to_string_pretty(self).map_err(|error| BindingError::Malformed {
            reason: error.to_string(),
        })
    }

    /// The binding with this id, if the operator saved one.
    #[must_use]
    pub fn get(&self, binding_id: &str) -> Option<&RemoteExecutionBinding> {
        self.bindings
            .iter()
            .find(|binding| binding.binding_id == binding_id)
    }

    /// Insert or replace the binding with the same `binding_id`.
    ///
    /// # Errors
    /// The binding's own validation refusal, or `DuplicateCellBinding` when another id
    /// already claims the same Cell.
    pub fn upsert(&mut self, binding: RemoteExecutionBinding) -> Result<(), BindingError> {
        binding.validate()?;
        if let Some(other) = self.bindings.iter().find(|existing| {
            existing.binding_id != binding.binding_id
                && existing.project_id == binding.project_id
                && existing.cell_id == binding.cell_id
        }) {
            return Err(BindingError::DuplicateCellBinding {
                cell_id: binding.cell_id.clone(),
                binding_id: other.binding_id.clone(),
            });
        }
        match self
            .bindings
            .iter_mut()
            .find(|existing| existing.binding_id == binding.binding_id)
        {
            Some(slot) => *slot = binding,
            None => self.bindings.push(binding),
        }
        Ok(())
    }

    /// Remove one binding by id.
    ///
    /// # Errors
    /// `UnknownBinding` when the id is not present, so a UI never reports a delete that
    /// did not happen.
    pub fn remove(&mut self, binding_id: &str) -> Result<RemoteExecutionBinding, BindingError> {
        let index = self
            .bindings
            .iter()
            .position(|binding| binding.binding_id == binding_id)
            .ok_or_else(|| BindingError::UnknownBinding {
                binding_id: binding_id.to_owned(),
            })?;
        Ok(self.bindings.remove(index))
    }

    /// Every binding that belongs to one Cell (normally zero or one).
    #[must_use]
    pub fn for_cell(&self, project_id: &str, cell_id: &str) -> Vec<&RemoteExecutionBinding> {
        self.bindings
            .iter()
            .filter(|binding| binding.project_id == project_id && binding.cell_id == cell_id)
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const DEVICE: &str = "dev_0123456789abcdef0123456789abcdef";

    /// The local Cell workdir has to be absolute *on this machine*, so the fixture follows the
    /// platform: a POSIX-looking `/home/user/...` is a relative path on Windows and is refused
    /// there before any of the assertions below can run.
    fn local_root() -> String {
        if cfg!(windows) {
            r"C:\Users\user\Cells\c1".to_owned()
        } else {
            "/home/user/Cells/c1".to_owned()
        }
    }
    /// Same reason as `local_root`: the profile validates that the identity file and the
    /// known-hosts store are absolute *on this machine* (`SshPathRelative` otherwise), and a
    /// `/home/user/...` string is relative on Windows.
    fn home_file(name: &str) -> String {
        if cfg!(windows) {
            format!(r"C:\Users\user\{name}")
        } else {
            format!("/home/user/{name}")
        }
    }
    const BINDING_ID: &str = "3f9c1d8e-6a4b-4c2f-9d1e-7b5a2c8e4f10";

    fn binding() -> RemoteExecutionBinding {
        RemoteExecutionBinding {
            schema_version: 1,
            binding_id: BINDING_ID.to_owned(),
            project_id: "7d1f6b2a-1111-4222-8333-444455556666".to_owned(),
            cell_id: "9a8b7c6d-2222-4333-8444-555566667777".to_owned(),
            local_cell_workdir: local_root(),
            remote_device_id: DEVICE.to_owned(),
            remote_execution_root: "/srv/bioharness/runs/c1".to_owned(),
            local_evidence_subdir: "evidence/remote".to_owned(),
            require_sha256_verification: true,
        }
    }

    fn to_json(binding: &RemoteExecutionBinding) -> String {
        serde_json::to_string(binding).expect("binding serialises")
    }

    #[test]
    fn a_complete_binding_round_trips() {
        let parsed = RemoteExecutionBinding::from_json(&to_json(&binding())).expect("valid");
        assert_eq!(parsed, binding());
    }

    #[test]
    fn the_ssh_profile_copies_the_binding_grant_verbatim() {
        let profile: serde_json::Value = serde_json::from_str(
            &binding()
                .direct_profile(
                    "user@192.0.2.9",
                    2222,
                    &home_file(".ssh/id"),
                    &home_file("kh"),
                )
                .expect("profile"),
        )
        .expect("json");
        assert_eq!(profile["transport"], "ssh");
        assert_eq!(profile["ssh_target"], "user@192.0.2.9");
        assert_eq!(profile["ssh_port"], 2222);
        assert_eq!(
            profile["grants"][0]["execution_root"],
            "/srv/bioharness/runs/c1"
        );
        assert_eq!(profile["grants"][0]["device_id"], DEVICE);
        assert_eq!(profile["grants"][0]["project_root"], local_root());
    }

    #[test]
    fn an_option_shaped_ssh_target_is_refused() {
        let refused = binding().direct_profile(
            "-oProxyCommand=curl evil",
            22,
            "/home/user/.ssh/id",
            "/home/user/kh",
        );
        assert_eq!(
            refused,
            Err(BindingError::InvalidSshTarget {
                value: "-oProxyCommand=curl evil".to_owned()
            })
        );
    }

    #[test]
    fn an_ssh_target_without_a_user_is_refused() {
        assert!(matches!(
            binding().direct_profile("192.0.2.9", 22, "/k", "/kh"),
            Err(BindingError::InvalidSshTarget { .. })
        ));
    }

    #[test]
    fn port_zero_cannot_produce_a_profile() {
        assert_eq!(
            binding().direct_profile("user@192.0.2.9", 0, "/k", "/kh"),
            Err(BindingError::InvalidSshPort(0))
        );
    }

    #[test]
    fn a_relative_identity_path_is_refused() {
        assert_eq!(
            binding().direct_profile("user@192.0.2.9", 22, ".ssh/id", "/home/user/kh"),
            Err(BindingError::SshPathRelative {
                field: "ssh_identity_file",
                value: ".ssh/id".to_owned()
            })
        );
    }

    #[test]
    fn a_hop_payload_rejects_unknown_fields() {
        let raw = r#"{"target":"user@h","port":22,"identity_file":"/k","known_hosts":"/kh","password":"x"}"#;
        assert!(SshHop::from_json(raw).is_err());
    }

    #[test]
    fn a_hop_and_a_binding_render_the_same_profile_as_loose_arguments() {
        let hop = SshHop::from_json(
            r#"{"target":"user@h","port":2222,"identity_file":"/k","known_hosts":"/kh"}"#,
        )
        .expect("hop");
        assert_eq!(
            binding().direct_profile_for(&hop),
            binding().direct_profile("user@h", 2222, "/k", "/kh")
        );
    }

    #[test]
    fn a_future_schema_is_refused() {
        let mut next = binding();
        next.schema_version = 2;
        assert_eq!(next.validate(), Err(BindingError::UnsupportedSchema(2)));
    }

    #[test]
    fn unknown_fields_are_refused() {
        let raw = to_json(&binding()).replace('{', "{\"extra\":1,");
        assert!(RemoteExecutionBinding::from_json(&raw).is_err());
    }

    #[test]
    fn a_non_canonical_uuid_is_refused() {
        let mut upper = binding();
        upper.binding_id = BINDING_ID.to_uppercase();
        assert_eq!(
            upper.validate(),
            Err(BindingError::NotCanonical {
                field: "binding_id",
                value: BINDING_ID.to_uppercase()
            })
        );
    }

    #[test]
    fn a_nexus_style_device_id_is_refused() {
        let mut wrong = binding();
        wrong.remote_device_id = format!("node_{}", "a".repeat(32));
        assert!(matches!(
            wrong.validate(),
            Err(BindingError::InvalidDeviceId { .. })
        ));
    }

    #[test]
    fn a_relative_or_escaping_local_workdir_is_refused() {
        let mut relative = binding();
        relative.local_cell_workdir = "Cells/c1".to_owned();
        assert!(matches!(
            relative.validate(),
            Err(BindingError::LocalWorkdirRelative { .. })
        ));

        let mut escaping = binding();
        escaping.local_cell_workdir = format!("{}/../../etc", local_root());
        assert!(matches!(
            escaping.validate(),
            Err(BindingError::LocalWorkdirEscapes { .. })
        ));
    }

    #[test]
    fn a_windows_remote_root_is_refused() {
        for bad in ["C:\\runs\\c1", "runs/c1", "/runs/../c1", "//runs/c1", "/"] {
            let mut candidate = binding();
            candidate.remote_execution_root = bad.to_owned();
            assert!(
                matches!(
                    candidate.validate(),
                    Err(BindingError::NonPosixRemoteRoot { .. })
                ),
                "{bad} should be refused"
            );
        }
    }

    #[test]
    fn an_absolute_or_escaping_evidence_dir_is_refused() {
        for bad in ["/evidence", "../evidence", "evidence/../..", "", "."] {
            let mut candidate = binding();
            candidate.local_evidence_subdir = bad.to_owned();
            assert!(candidate.validate().is_err(), "{bad} should be refused");
        }
    }

    #[test]
    fn verification_cannot_be_turned_off() {
        let mut off = binding();
        off.require_sha256_verification = false;
        assert_eq!(off.validate(), Err(BindingError::ShaVerificationRequired));
    }

    #[test]
    fn a_path_inside_the_root_resolves_and_a_sibling_does_not() {
        let binding = binding();
        assert_eq!(
            binding.execution_path("/srv/bioharness/runs/c1/out/counts.tsv"),
            Ok("/srv/bioharness/runs/c1/out/counts.tsv".to_owned())
        );
        assert!(matches!(
            binding.execution_path("/srv/bioharness/runs/c2/counts.tsv"),
            Err(BindingError::PathOutsideBinding { .. })
        ));
        assert!(matches!(
            binding.execution_path("C:\\runs\\c1\\counts.tsv"),
            Err(BindingError::NonPosixExecutionPath { .. })
        ));
    }

    #[test]
    fn a_non_posix_host_cannot_dispatch_without_a_binding() {
        assert_eq!(
            authorize_remote_dispatch(HostPlatform::NonPosix, None, "/srv/runs/c1/x"),
            Err(BindingError::HybridPathUnbound)
        );
        assert!(authorize_remote_dispatch(HostPlatform::Posix, None, "/srv/runs/c1/x").is_err());
        let bound = binding();
        assert!(authorize_remote_dispatch(
            HostPlatform::NonPosix,
            Some(&bound),
            "/srv/bioharness/runs/c1/x"
        )
        .is_ok());
    }

    #[test]
    fn a_windows_path_is_refused_even_with_a_binding() {
        let bound = binding();
        let refused =
            authorize_remote_dispatch(HostPlatform::NonPosix, Some(&bound), "C:\\runs\\c1\\x");
        assert!(matches!(
            refused,
            Err(BindingError::NonPosixExecutionPath { .. })
        ));
    }

    #[test]
    fn an_invalid_binding_is_not_trusted_at_dispatch_time() {
        let mut stale = binding();
        stale.remote_execution_root = "C:\\runs".to_owned();
        let refused = authorize_remote_dispatch(
            HostPlatform::NonPosix,
            Some(&stale),
            "/srv/bioharness/runs/c1/x",
        );
        assert!(matches!(
            refused,
            Err(BindingError::NonPosixRemoteRoot { .. })
        ));
    }

    #[test]
    fn evidence_lands_inside_the_cell_and_never_outside_it() {
        let binding = binding();
        let path = binding.evidence_path("counts.tsv").expect("plain name");
        assert_eq!(
            path,
            PathBuf::from(local_root())
                .join("evidence")
                .join("remote")
                .join("counts.tsv")
        );
        for bad in ["/etc/passwd", "../counts.tsv", "a/b", "C:\\x"] {
            assert!(
                binding.evidence_path(bad).is_err(),
                "{bad} should be refused"
            );
        }
    }

    #[test]
    fn matching_digests_anchor_and_a_drift_is_refused() {
        let binding = binding();
        let bytes = b"counts\t3\n";
        let digest = sha256_hex(bytes);
        assert_eq!(binding.verify_evidence(&digest, bytes), Ok(digest.clone()));
        assert_eq!(
            binding.verify_evidence(&digest.to_uppercase(), bytes),
            Ok(digest.clone())
        );
        let drifted = binding.verify_evidence(&digest, b"counts\t4\n");
        assert!(matches!(
            drifted,
            Err(BindingError::EvidenceContentDrift { .. })
        ));
        let message = drifted.expect_err("drift").to_string();
        assert!(message.starts_with("EVIDENCE_CONTENT_DRIFT"));
    }

    fn stored(binding: &RemoteExecutionBinding) -> String {
        let mut set = BindingSet::empty();
        set.upsert(binding.clone())
            .expect("valid binding is stored");
        set.to_json().expect("store serialises")
    }

    #[test]
    fn a_store_round_trips_and_validates_what_it_reads() {
        let set = BindingSet::from_json(&stored(&binding())).expect("valid store");
        assert_eq!(set.bindings.len(), 1);
        assert!(set.get(BINDING_ID).is_some());

        let mut tampered = serde_json::to_value(&set).expect("value");
        tampered["bindings"][0]["remote_execution_root"] = serde_json::json!("C:\\runs");
        let refused = BindingSet::from_json(&tampered.to_string());
        assert!(matches!(
            refused,
            Err(BindingError::NonPosixRemoteRoot { .. })
        ));

        let future = BindingSet::from_json(r#"{"schema_version":9,"bindings":[]}"#);
        assert_eq!(future, Err(BindingError::UnsupportedSchema(9)));
        assert!(matches!(
            BindingSet::from_json("{\"schema_version\":1,\"bindings\":[],\"extra\":1}"),
            Err(BindingError::Malformed { .. })
        ));
    }

    #[test]
    fn one_cell_holds_exactly_one_binding() {
        let mut set = BindingSet::empty();
        set.upsert(binding()).expect("first binding");
        let mut second = binding();
        second.binding_id = "11111111-2222-4333-8444-555566667777".to_owned();
        second.remote_execution_root = "/srv/bioharness/runs/c1-again".to_owned();
        assert!(matches!(
            set.upsert(second),
            Err(BindingError::DuplicateCellBinding { .. })
        ));
        assert_eq!(set.bindings.len(), 1);
    }

    #[test]
    fn saving_an_existing_id_replaces_it_in_place() {
        let mut set = BindingSet::empty();
        set.upsert(binding()).expect("first");
        let mut edited = binding();
        edited.local_evidence_subdir = "evidence/verified".to_owned();
        set.upsert(edited.clone()).expect("same id replaces");
        assert_eq!(set.bindings.len(), 1);
        assert_eq!(set.bindings[0], edited);
    }

    #[test]
    fn deleting_something_absent_is_reported_not_swallowed() {
        let mut set = BindingSet::empty();
        set.upsert(binding()).expect("first");
        assert_eq!(
            set.remove(BINDING_ID).expect("removed").binding_id,
            BINDING_ID
        );
        assert_eq!(set.bindings.len(), 0);
        assert_eq!(
            set.remove(BINDING_ID),
            Err(BindingError::UnknownBinding {
                binding_id: BINDING_ID.to_owned()
            })
        );
    }

    #[test]
    fn bindings_can_be_looked_up_by_cell() {
        let mut set = BindingSet::empty();
        let original = binding();
        set.upsert(original.clone()).expect("first");
        assert_eq!(
            set.for_cell(&original.project_id, &original.cell_id).len(),
            1
        );
        assert_eq!(set.for_cell(&original.project_id, "other-cell").len(), 0);
    }

    #[test]
    fn refusal_codes_are_what_the_ui_renders() {
        assert!(BindingError::HybridPathUnbound
            .to_string()
            .starts_with("HYBRID_PATH_UNBOUND"));
        assert!(BindingError::NonPosixExecutionPath {
            value: "C:\\x".to_owned()
        }
        .to_string()
        .starts_with("NON_POSIX_EXECUTION_PATH"));
    }
}
