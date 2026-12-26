//! Read-only inventory of the Core requests one workspace custody holds.
//!
//! Core keeps every request as a single JSON record under `<state>/requests/` and exposes no
//! listing call: its own rules only permit fixes and deletions, never a new command or field.
//! The desktop therefore reads the custody it already trusts, exactly as `science doctor`
//! counts it, and never invents an identifier — the record's own `id` field is the id, and
//! registration still happens through `bh-project request link`, which stays the write
//! authority together with Core.
//!
//! The one thing this module must not do is trust the file name: Core escapes over-long or
//! unsafe ids into `~<prefix><sha256>` stems, so the stem can differ from the id inside.

use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::owner::{validate_root, OwnerError};
use crate::path_rules;

/// Workspace custody directory, the same name Core's settings resolve to.
pub const STATE_DIR: &str = ".bioharness";

/// Environment override Core honours for the custody root.
pub const STATE_ENV: &str = "BIOHARNESS_STATE";

/// Requests subdirectory inside the custody root.
pub const REQUESTS_DIR: &str = "requests";

/// One request record, reduced to what a registration panel needs.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CoreRequest {
    /// The id the record itself carries, never the file stem.
    pub request_id: String,
    /// Core's status verbatim (`OPEN`, `DELIVERED`, …) when the record has one.
    pub status: Option<String>,
    /// Last update stamp, used only for ordering.
    pub updated_at: Option<String>,
    /// The original question, so two ids are tellable apart in a list.
    pub question: Option<String>,
}

/// Largest single request record this reader will load.
const MAX_RECORD_BYTES: u64 = 4 * 1024 * 1024;

/// Cap on how many requests one workspace may contribute to the panel.
const MAX_REQUESTS: usize = 200;

/// Longest id the panel will offer (matches the owner CLI's own limit).
const MAX_ID_CHARS: usize = 128;

/// The custody root for one workspace: `BIOHARNESS_STATE` when set, otherwise `<root>/.bioharness`.
///
/// # Errors
/// Propagates [`validate_root`] for the workspace and for an override that is not absolute.
pub fn state_root(workspace: &str) -> Result<PathBuf, OwnerError> {
    let workspace = validate_root(workspace)?;
    match std::env::var_os(STATE_ENV) {
        Some(value) => {
            let raw = value.to_string_lossy().into_owned();
            if path_rules::is_absolute(raw.trim()) && !path_rules::has_parent_segment(raw.trim()) {
                Ok(PathBuf::from(raw.trim()))
            } else {
                // An override we cannot vet is not silently ignored: guessing a different
                // custody would show the panel requests from the wrong workspace.
                Err(OwnerError::InvalidRoot(format!(
                    "{STATE_ENV} 必须是绝对路径且不含 .."
                )))
            }
        }
        None => Ok(PathBuf::from(workspace).join(STATE_DIR)),
    }
}

/// Every request the custody at `root` holds, newest update first.
///
/// A workspace without a `requests` directory (nothing recorded yet) yields an empty list.
///
/// # Errors
/// Propagates [`validate_root`] and reports an unreadable custody directory. Individual
/// records that are symlinks, oversized, unparseable or id-less are skipped: one damaged
/// record must not blind the panel to the rest.
pub fn read_core_requests(root: &str) -> Result<Vec<CoreRequest>, OwnerError> {
    read_requests_dir(&state_root(root)?.join(REQUESTS_DIR))
}

/// Read one custody `requests` directory.
///
/// # Errors
/// Only the directory listing failure is an error; record-level problems are skipped.
pub fn read_requests_dir(dir: &Path) -> Result<Vec<CoreRequest>, OwnerError> {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => {
            return Err(OwnerError::Shape(format!(
                "读不到请求存档 {}：{error}",
                dir.display()
            )))
        }
    };

    let mut requests: Vec<CoreRequest> = Vec::new();
    for entry in entries.flatten() {
        if requests.len() >= MAX_REQUESTS {
            break;
        }
        let path = entry.path();
        if path.extension() != Some(std::ffi::OsStr::new("json")) {
            continue;
        }
        // A symlink is not custody: Core never writes one, so following it would read a file
        // from wherever it points.
        match entry.file_type() {
            Ok(kind) if kind.is_file() => {}
            _ => continue,
        }
        match fs::metadata(&path) {
            Ok(meta) if meta.len() <= MAX_RECORD_BYTES => {}
            _ => continue,
        }
        let Ok(text) = fs::read_to_string(&path) else {
            continue;
        };
        let Ok(value) = serde_json::from_str::<serde_json::Value>(&text) else {
            continue;
        };
        if let Some(request) = request_from(&value) {
            if !requests
                .iter()
                .any(|kept| kept.request_id == request.request_id)
            {
                requests.push(request);
            }
        }
    }

    requests.sort_by(|left, right| {
        right
            .updated_at
            .as_deref()
            .unwrap_or("")
            .cmp(left.updated_at.as_deref().unwrap_or(""))
            .then_with(|| left.request_id.cmp(&right.request_id))
    });
    Ok(requests)
}

fn request_from(value: &serde_json::Value) -> Option<CoreRequest> {
    let request_id = value.get("id")?.as_str()?.trim().to_owned();
    if request_id.is_empty() || request_id.chars().count() > MAX_ID_CHARS {
        return None;
    }
    let field = |name: &str| {
        value
            .get(name)
            .and_then(serde_json::Value::as_str)
            .map(str::trim)
            .filter(|text| !text.is_empty())
            .map(str::to_owned)
    };
    Some(CoreRequest {
        request_id,
        status: field("status"),
        updated_at: field("updated_at"),
        question: field("question"),
    })
}

#[cfg(test)]
mod tests {
    use super::{read_core_requests, read_requests_dir, state_root, CoreRequest};
    use std::fs;
    use std::path::PathBuf;

    struct TempRoot(PathBuf);

    impl TempRoot {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!(
                "bh-custody-{name}-{}-{}",
                std::process::id(),
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .map(|elapsed| elapsed.as_nanos())
                    .unwrap_or_default()
            ));
            fs::create_dir_all(&dir).expect("temp root");
            Self(dir)
        }

        fn path(&self) -> &std::path::Path {
            &self.0
        }
    }

    impl Drop for TempRoot {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn write_record(dir: &std::path::Path, file: &str, body: &str) {
        fs::create_dir_all(dir).expect("requests dir");
        fs::write(dir.join(file), body).expect("record");
    }

    #[test]
    fn reads_the_id_inside_the_record_not_the_stem() {
        let root = TempRoot::new("escaped-stem");
        let dir = root.path().join(".bioharness").join("requests");
        // Core escapes an over-long id into a `~<prefix><sha256>` stem; the real id only
        // exists inside the record.
        write_record(
            &dir,
            "~sci-LONGBODY03f2a1.json",
            r#"{"id":"sci-entry-LONGBODY","status":"OPEN","updated_at":"2026-12-25T01:02:03Z","question":"评估这个想法"}"#,
        );
        let requests = read_core_requests(root.path().to_str().expect("utf8")).expect("read");
        assert_eq!(
            requests,
            vec![CoreRequest {
                request_id: "sci-entry-LONGBODY".to_owned(),
                status: Some("OPEN".to_owned()),
                updated_at: Some("2026-12-25T01:02:03Z".to_owned()),
                question: Some("评估这个想法".to_owned()),
            }]
        );
    }

    #[test]
    fn missing_custody_is_an_empty_list() {
        let root = TempRoot::new("no-custody");
        let requests = read_core_requests(root.path().to_str().expect("utf8")).expect("read");
        assert_eq!(requests.len(), 0);
    }

    #[test]
    fn skips_damaged_records_but_keeps_the_rest() {
        let root = TempRoot::new("damaged");
        let dir = root.path().join(".bioharness").join("requests");
        write_record(&dir, "not-json.json", "{oops");
        write_record(&dir, "no-id.json", r#"{"status":"OPEN"}"#);
        write_record(
            &dir,
            "notes.txt",
            r#"{"id":"sci-entry-TXT","status":"OPEN"}"#,
        );
        write_record(
            &dir,
            "good.json",
            r#"{"id":"sci-entry-GOOD","status":"DELIVERED","updated_at":"2026-12-24T00:00:00Z"}"#,
        );
        let requests = read_core_requests(root.path().to_str().expect("utf8")).expect("read");
        assert_eq!(requests.len(), 1);
        assert_eq!(requests[0].request_id, "sci-entry-GOOD");
        assert_eq!(requests[0].question, None);
    }

    #[test]
    fn newest_update_comes_first() {
        let root = TempRoot::new("ordering");
        let dir = root.path().join(".bioharness").join("requests");
        write_record(
            &dir,
            "old.json",
            r#"{"id":"sci-entry-OLD","status":"DELIVERED","updated_at":"2026-12-20T00:00:00Z"}"#,
        );
        write_record(
            &dir,
            "new.json",
            r#"{"id":"sci-entry-NEW","status":"OPEN","updated_at":"2026-12-25T00:00:00Z"}"#,
        );
        let requests = read_requests_dir(&dir).expect("read");
        let ids: Vec<&str> = requests
            .iter()
            .map(|request| request.request_id.as_str())
            .collect();
        assert_eq!(ids, vec!["sci-entry-NEW", "sci-entry-OLD"]);
    }

    #[test]
    fn relative_root_is_refused_before_any_read() {
        assert!(state_root("workspace/PPGR").is_err());
        assert!(state_root("C:").is_err());
    }
}
