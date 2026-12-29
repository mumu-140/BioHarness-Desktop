//! Read-only owner contracts (Task A2, first increment).
//!
//! Two owner payloads are parsed here: `bh-project discover` and `bh-project cell list`.
//! Parsing is *conservative*: an unrecognised `schema_version` is an error, unknown extra
//! fields are ignored (owners may add fields), and a missing optional value stays `None`
//! — it is never invented.

use serde::{Deserialize, Serialize};

use crate::path_rules;

/// Owner payload problems, each carrying enough context for the UI to say what broke.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OwnerError {
    /// Payload was not valid JSON.
    MalformedJson(String),
    /// `schema_version` was not the one this build understands.
    UnsupportedSchema { found: i64, supported: i64 },
    /// The owner replied but the payload shape was not what the contract says.
    Shape(String),
    /// A project root from the UI is not something we are willing to pass to the owner.
    InvalidRoot(String),
    /// An owner identifier (cell / record / digest) that we will not place on a command line.
    InvalidIdentifier { field: String, detail: String },
    /// The owner refused a read on its own terms (for example a digest mismatch).
    OwnerRefused(String),
}

impl std::fmt::Display for OwnerError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::MalformedJson(message) => write!(f, "owner 返回的不是 JSON：{message}"),
            Self::UnsupportedSchema { found, supported } => {
                write!(f, "owner schema_version={found}，本版本只认 {supported}")
            }
            Self::Shape(detail) => write!(f, "owner 返回结构不符合契约：{detail}"),
            Self::InvalidRoot(detail) => write!(f, "项目根目录不合法：{detail}"),
            Self::InvalidIdentifier { field, detail } => write!(f, "{field} 不合法：{detail}"),
            Self::OwnerRefused(detail) => write!(f, "owner 拒绝读取：{detail}"),
        }
    }
}

impl std::error::Error for OwnerError {}

/// One Project root found by `discover`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectRef {
    pub root: String,
    pub store: String,
}

/// Result of `bh-project discover`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Discovery {
    pub projects: Vec<ProjectRef>,
    /// `scan_errors` as `(path, message)` pairs, kept verbatim for the UI.
    pub scan_errors: Vec<(String, String)>,
}

#[derive(Deserialize)]
struct RawDiscovery {
    projects: Vec<RawProject>,
    #[serde(default)]
    scan_errors: std::collections::BTreeMap<String, String>,
}

#[derive(Deserialize)]
struct RawProject {
    root: String,
    #[serde(default)]
    store: Option<String>,
}

/// One Cell as listed by `bh-project cell list`.
///
/// Serialised in camelCase because the renderer is the only consumer: the wire shape and
/// the TypeScript contract in `@bioharness/owner-contracts` must stay identical.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CellSummary {
    pub cell_id: String,
    pub project_id: String,
    pub name: String,
    pub question: Option<String>,
    pub purpose: Option<String>,
    pub scope: Option<String>,
    pub expected_delivery: Option<String>,
    /// The owner's own `parent_cell_id`: the only edge the Canvas is allowed to draw.
    pub parent_cell_id: Option<String>,
    pub record_count: usize,
    pub has_handoff: bool,
}

impl CellSummary {
    /// Admission for later write paths: a Cell without a question is not a research unit.
    #[must_use]
    pub fn is_addressable(&self) -> bool {
        !self.cell_id.is_empty() && self.question.is_some()
    }
}

#[derive(Deserialize)]
struct RawCell {
    schema_version: i64,
    cell_id: String,
    project_id: String,
    name: String,
    #[serde(default)]
    intent: Option<RawIntent>,
    #[serde(default)]
    parent_cell_id: Option<String>,
    #[serde(default)]
    record_refs: Vec<serde_json::Value>,
    #[serde(default)]
    last_handoff: Option<serde_json::Value>,
}

#[derive(Deserialize)]
struct RawIntent {
    #[serde(default)]
    question: Option<String>,
    #[serde(default)]
    purpose: Option<String>,
    #[serde(default)]
    scope: Option<String>,
    #[serde(default)]
    expected_delivery: Option<String>,
}

/// The owner CLI that owns project structure.
pub const BH_PROJECT: &str = "bh-project";

/// Validate a project root before it is ever placed on a remote command line.
///
/// # Errors
/// Rejects empty input, relative paths, `..` segments, and control characters.
pub fn validate_root(root: &str) -> Result<String, OwnerError> {
    let trimmed = root.trim();
    if trimmed.is_empty() {
        return Err(OwnerError::InvalidRoot("不能为空".to_owned()));
    }
    if trimmed.chars().any(char::is_control) {
        return Err(OwnerError::InvalidRoot("不得包含控制字符".to_owned()));
    }
    if !path_rules::is_absolute(trimmed) {
        return Err(OwnerError::InvalidRoot("必须是绝对路径".to_owned()));
    }
    if path_rules::has_parent_segment(trimmed) {
        return Err(OwnerError::InvalidRoot("不得包含 ..".to_owned()));
    }
    Ok(trimmed.to_owned())
}

/// argv for `bh-project --root <root> discover` (read-only).
///
/// # Errors
/// Propagates [`validate_root`].
pub fn discover_argv(root: &str) -> Result<Vec<String>, OwnerError> {
    let root = validate_root(root)?;
    Ok(vec!["--root".to_owned(), root, "discover".to_owned()])
}

/// argv for `bh-project --root <root> cell list` (read-only).
///
/// # Errors
/// Propagates [`validate_root`].
pub fn cells_argv(root: &str) -> Result<Vec<String>, OwnerError> {
    let root = validate_root(root)?;
    Ok(vec![
        "--root".to_owned(),
        root,
        "cell".to_owned(),
        "list".to_owned(),
    ])
}

/// Result of `bh-project locate`: the nearest Project root at or above the chosen directory.
///
/// The renderer needs this to tell "already a Project", "inside a Project" and "plain folder"
/// apart before it offers to create anything.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectLocate {
    pub root: String,
}

/// Result of `bh-project init`.
///
/// `entry_cell_id` is the branch the owner created with the Project; the shell selects it so
/// the first screen after initialisation is not an empty one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectInit {
    pub project_id: String,
    pub name: String,
    pub workspace_root: String,
    pub entry_cell_id: String,
}

/// argv for `bh-project --root <root> locate` (read-only).
///
/// # Errors
/// Propagates [`validate_root`].
pub fn locate_argv(root: &str) -> Result<Vec<String>, OwnerError> {
    let root = validate_root(root)?;
    Ok(vec!["--root".to_owned(), root, "locate".to_owned()])
}

/// argv for `bh-project --root <root> init --name .. --question .. --purpose .. --scope ..`.
///
/// This is the only owner command that creates a Project. It only ever runs because the user
/// pressed「初始化 Project」on a directory `locate` already reported as plain, so every free-text
/// field is validated here instead of being handed to the owner verbatim. The owner refuses a
/// half-filled intent (`ResearchIntent requires --question, --purpose and --scope together`),
/// so all three travel together or not at all.
///
/// # Errors
/// Propagates [`validate_root`] and [`validate_label`].
pub fn init_argv(
    root: &str,
    name: &str,
    question: &str,
    purpose: &str,
    scope: &str,
) -> Result<Vec<String>, OwnerError> {
    let root = validate_root(root)?;
    let name = validate_label("Project 名称", name, 120)?;
    let question = validate_label("研究问题", question, 2000)?;
    let purpose = validate_label("研究目的", purpose, 1000)?;
    let scope = validate_label("研究范围", scope, 1000)?;
    Ok(vec![
        "--root".to_owned(),
        root,
        "init".to_owned(),
        "--name".to_owned(),
        name,
        "--question".to_owned(),
        question,
        "--purpose".to_owned(),
        purpose,
        "--scope".to_owned(),
        scope,
    ])
}

/// Reject empty or control-character free text that would otherwise reach an argv.
///
/// # Errors
/// [`OwnerError::InvalidIdentifier`] naming the field the user has to fix.
pub fn validate_label(field: &str, value: &str, max_len: usize) -> Result<String, OwnerError> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err(OwnerError::InvalidIdentifier {
            field: field.to_owned(),
            detail: "不能为空".to_owned(),
        });
    }
    if trimmed.chars().any(char::is_control) {
        return Err(OwnerError::InvalidIdentifier {
            field: field.to_owned(),
            detail: "不得包含控制字符".to_owned(),
        });
    }
    if trimmed.chars().count() > max_len {
        return Err(OwnerError::InvalidIdentifier {
            field: field.to_owned(),
            detail: format!("不得超过 {max_len} 个字符"),
        });
    }
    Ok(trimmed.to_owned())
}

/// One record reference carried by a Cell, with the owner's digest.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordRef {
    pub record_id: String,
    /// The digest the owner recorded when the T3 was registered; never recomputed here.
    pub sha256: String,
}

/// Full Cell as returned by `bh-project cell show`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CellDetail {
    pub cell_id: String,
    pub project_id: String,
    pub name: String,
    pub question: Option<String>,
    pub purpose: Option<String>,
    pub scope: Option<String>,
    pub expected_delivery: Option<String>,
    pub parent_cell_id: Option<String>,
    pub workdir: Option<String>,
    pub capability_refs: Vec<String>,
    pub request_ids: Vec<String>,
    pub session_refs: Vec<String>,
    pub record_refs: Vec<RecordRef>,
    pub has_handoff: bool,
}

#[derive(Deserialize)]
struct RawCellDetail {
    schema_version: i64,
    cell_id: String,
    project_id: String,
    name: String,
    #[serde(default)]
    intent: Option<RawIntent>,
    #[serde(default)]
    parent_cell_id: Option<String>,
    #[serde(default)]
    workdir: Option<String>,
    #[serde(default)]
    capability_refs: Vec<String>,
    #[serde(default)]
    request_ids: Vec<String>,
    #[serde(default)]
    session_refs: Vec<String>,
    #[serde(default)]
    record_refs: Vec<RawRecordRef>,
    #[serde(default)]
    last_handoff: Option<serde_json::Value>,
}

#[derive(Deserialize)]
struct RawRecordRef {
    record_id: String,
    sha256: String,
}

/// argv for `bh-project --root <root> cell show <cell_id>` (read-only).
///
/// # Errors
/// Propagates [`validate_root`] and [`validate_identifier`].
pub fn cell_show_argv(root: &str, cell_id: &str) -> Result<Vec<String>, OwnerError> {
    let root = validate_root(root)?;
    let cell_id = validate_identifier(cell_id, "cell id")?;
    Ok(vec![
        "--root".to_owned(),
        root,
        "cell".to_owned(),
        "show".to_owned(),
        cell_id,
    ])
}

/// argv for `bh-project --root <root> record-read <cell_id> <record_id> --sha256 <digest>`
/// (read-only; the owner verifies the digest itself).
///
/// # Errors
/// Propagates [`validate_root`] and [`validate_identifier`], and rejects a digest that is
/// not 64 lowercase hex characters.
pub fn record_read_argv(
    root: &str,
    cell_id: &str,
    record_id: &str,
    sha256: &str,
) -> Result<Vec<String>, OwnerError> {
    let root = validate_root(root)?;
    let cell_id = validate_identifier(cell_id, "cell id")?;
    let record_id = validate_identifier(record_id, "record id")?;
    let digest = sha256.trim().to_ascii_lowercase();
    if digest.len() != 64 || !digest.chars().all(|ch| ch.is_ascii_hexdigit()) {
        return Err(OwnerError::InvalidIdentifier {
            field: "sha256".to_owned(),
            detail: "必须是 64 位十六进制摘要".to_owned(),
        });
    }
    Ok(vec![
        "--root".to_owned(),
        root,
        "record-read".to_owned(),
        cell_id,
        record_id,
        "--sha256".to_owned(),
        digest,
    ])
}

/// argv for `bh-project --root <root> request link <cell_id> <request_id>`.
///
/// This is the one write the shell performs on the owner's ledger, and it only records an ID
/// Core already returned: Projects never calls Core, so the ID is stored verbatim. Without it
/// a Cell has no `request_ids`, the workflow panel cannot offer a request to read, and the user
/// has to paste an id by hand every time (gap `G18`).
///
/// # Errors
/// Propagates [`validate_root`] and [`validate_identifier`] for both ids.
pub fn request_link_argv(
    root: &str,
    cell_id: &str,
    request_id: &str,
) -> Result<Vec<String>, OwnerError> {
    let root = validate_root(root)?;
    let cell_id = validate_identifier(cell_id, "cell id")?;
    let request_id = validate_identifier(request_id, "request id")?;
    Ok(vec![
        "--root".to_owned(),
        root,
        "request".to_owned(),
        "link".to_owned(),
        cell_id,
        request_id,
    ])
}

/// Parse `bh-project cell show` output.
///
/// # Errors
/// Malformed JSON, an unsupported `schema_version`, or a missing required field.
pub fn parse_cell_detail(stdout: &str) -> Result<CellDetail, OwnerError> {
    let raw: RawCellDetail = serde_json::from_str(stdout.trim())
        .map_err(|error| OwnerError::MalformedJson(error.to_string()))?;
    if raw.schema_version != SUPPORTED_CELL_SCHEMA {
        return Err(OwnerError::UnsupportedSchema {
            found: raw.schema_version,
            supported: SUPPORTED_CELL_SCHEMA,
        });
    }
    let intent = raw.intent;
    Ok(CellDetail {
        cell_id: raw.cell_id,
        project_id: raw.project_id,
        name: raw.name,
        question: intent.as_ref().and_then(|item| item.question.clone()),
        purpose: intent.as_ref().and_then(|item| item.purpose.clone()),
        scope: intent.as_ref().and_then(|item| item.scope.clone()),
        expected_delivery: intent
            .as_ref()
            .and_then(|item| item.expected_delivery.clone()),
        parent_cell_id: raw.parent_cell_id,
        workdir: raw.workdir,
        capability_refs: raw.capability_refs,
        request_ids: raw.request_ids,
        session_refs: raw.session_refs,
        record_refs: raw
            .record_refs
            .into_iter()
            .map(|item| RecordRef {
                record_id: item.record_id,
                sha256: item.sha256,
            })
            .collect(),
        has_handoff: raw.last_handoff.is_some(),
    })
}

/// One T3 exactly as `bh-project record-read` returns it after its own digest check.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordDocument {
    pub record_id: String,
    /// The digest the owner re-derived and accepted; not recomputed by this bridge.
    pub sha256: String,
    pub text: String,
}

#[derive(Deserialize)]
struct RawRecordDocument {
    #[serde(default)]
    error: Option<String>,
    #[serde(default)]
    r#ref: Option<RawRecordRef>,
    #[serde(default)]
    text: Option<String>,
}

/// Parse `bh-project record-read` output.
///
/// The owner prints `snake_case` (`ref.record_id`) and, on drift, a bare `{"error": …}` object.
/// Both are handled here so the renderer only ever sees one camelCase contract.
///
/// # Errors
/// A refusal payload, malformed JSON, or an empty body.
pub fn parse_record_document(stdout: &str) -> Result<RecordDocument, OwnerError> {
    let raw: RawRecordDocument = serde_json::from_str(stdout.trim())
        .map_err(|error| OwnerError::MalformedJson(error.to_string()))?;
    if let Some(error) = raw.error {
        return Err(OwnerError::OwnerRefused(error));
    }
    let reference = raw
        .r#ref
        .ok_or_else(|| OwnerError::Shape("record-read 输出缺少 ref".to_owned()))?;
    let text = raw
        .text
        .filter(|value| !value.trim().is_empty())
        .ok_or_else(|| OwnerError::Shape("record-read 输出的 text 为空".to_owned()))?;
    Ok(RecordDocument {
        record_id: reference.record_id,
        sha256: reference.sha256,
        text,
    })
}

/// [[`validate_identifier`]] keeps owner ids off the command line unless they look like ids.
fn validate_identifier(value: &str, field: &str) -> Result<String, OwnerError> {
    let trimmed = value.trim();
    if trimmed.is_empty() || trimmed.len() > 128 {
        return Err(OwnerError::InvalidIdentifier {
            field: field.to_owned(),
            detail: "长度需在 1–128 之间".to_owned(),
        });
    }
    if !trimmed
        .chars()
        .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.'))
    {
        return Err(OwnerError::InvalidIdentifier {
            field: field.to_owned(),
            detail: "只允许字母、数字、- _ .".to_owned(),
        });
    }
    Ok(trimmed.to_owned())
}

/// The `schema_version` this build understands for Cell payloads.
pub const SUPPORTED_CELL_SCHEMA: i64 = 1;

/// Parse `bh-project discover` output.
///
/// # Errors
/// Returns [`OwnerError::MalformedJson`] when the payload is not JSON, or
/// [`OwnerError::Shape`] when a required field is missing.
pub fn parse_discovery(raw: &str) -> Result<Discovery, OwnerError> {
    let parsed: RawDiscovery =
        serde_json::from_str(raw).map_err(|error| OwnerError::MalformedJson(error.to_string()))?;
    let projects = parsed
        .projects
        .into_iter()
        .map(|project| {
            if project.root.trim().is_empty() {
                return Err(OwnerError::Shape("project.root 为空".to_owned()));
            }
            Ok(ProjectRef {
                root: project.root,
                store: project.store.unwrap_or_else(|| "unknown".to_owned()),
            })
        })
        .collect::<Result<Vec<_>, _>>()?;
    Ok(Discovery {
        projects,
        scan_errors: parsed.scan_errors.into_iter().collect(),
    })
}

/// Parse `bh-project locate` output (`{"root": "/abs/path"}`).
///
/// The owner folds symlinked prefixes on macOS (`/tmp` → `/private/tmp`), so the returned root
/// is the one the shell has to use for every later call; it is never re-derived from the path
/// the user picked.
///
/// # Errors
/// [`OwnerError::MalformedJson`] for non-JSON, [`OwnerError::Shape`] for an empty or relative
/// root.
pub fn parse_locate(raw: &str) -> Result<ProjectLocate, OwnerError> {
    #[derive(Deserialize)]
    struct RawLocate {
        root: String,
    }
    let parsed: RawLocate =
        serde_json::from_str(raw).map_err(|error| OwnerError::MalformedJson(error.to_string()))?;
    let root = parsed.root.trim();
    if root.is_empty() {
        return Err(OwnerError::Shape("locate.root 为空".to_owned()));
    }
    if !path_rules::is_absolute(root) {
        return Err(OwnerError::Shape("locate.root 不是绝对路径".to_owned()));
    }
    Ok(ProjectLocate {
        root: root.to_owned(),
    })
}

/// Whether an owner refusal is the *expected* answer "no Project here".
///
/// `bh-project locate` reports a missing Project as `{"error": "ProjectNotFound", ...}` with a
/// non-zero exit. That is data, not a failure: the UI has to distinguish it from a broken
/// profile or an unreachable host, which stay errors.
#[must_use]
pub fn is_project_not_found(raw: &str) -> bool {
    serde_json::from_str::<serde_json::Value>(raw)
        .ok()
        .and_then(|value| {
            value
                .get("error")
                .and_then(serde_json::Value::as_str)
                .map(str::to_owned)
        })
        .is_some_and(|code| code == "ProjectNotFound")
}

/// Parse `bh-project init` output.
///
/// # Errors
/// [`OwnerError::MalformedJson`] for non-JSON, [`OwnerError::Shape`] when a field the shell
/// needs to continue is empty.
pub fn parse_init(raw: &str) -> Result<ProjectInit, OwnerError> {
    // The owner speaks snake_case on the wire; the renderer reads camelCase, so the two shapes
    // are kept apart on purpose instead of bending one alias onto the other.
    #[derive(Deserialize)]
    struct RawInit {
        project_id: String,
        name: String,
        workspace_root: String,
        entry_cell_id: String,
    }
    let parsed: RawInit =
        serde_json::from_str(raw).map_err(|error| OwnerError::MalformedJson(error.to_string()))?;
    let parsed = ProjectInit {
        project_id: parsed.project_id,
        name: parsed.name,
        workspace_root: parsed.workspace_root,
        entry_cell_id: parsed.entry_cell_id,
    };
    let required = [
        ("project_id", parsed.project_id.as_str()),
        ("name", parsed.name.as_str()),
        ("workspace_root", parsed.workspace_root.as_str()),
        ("entry_cell_id", parsed.entry_cell_id.as_str()),
    ];
    for (field, value) in required {
        if value.trim().is_empty() {
            return Err(OwnerError::Shape(format!("init.{field} 为空")));
        }
    }
    if !path_rules::is_absolute(parsed.workspace_root.trim()) {
        return Err(OwnerError::Shape(
            "init.workspace_root 不是绝对路径".to_owned(),
        ));
    }
    Ok(parsed)
}

/// Parse `bh-project cell list` output.
///
/// # Errors
/// Returns [`OwnerError::MalformedJson`] for invalid JSON and
/// [`OwnerError::UnsupportedSchema`] when any Cell reports an unknown `schema_version`.
pub fn parse_cells(raw: &str) -> Result<Vec<CellSummary>, OwnerError> {
    let raw_cells: Vec<RawCell> =
        serde_json::from_str(raw).map_err(|error| OwnerError::MalformedJson(error.to_string()))?;
    let mut cells = Vec::with_capacity(raw_cells.len());
    for raw_cell in raw_cells {
        if raw_cell.schema_version != SUPPORTED_CELL_SCHEMA {
            return Err(OwnerError::UnsupportedSchema {
                found: raw_cell.schema_version,
                supported: SUPPORTED_CELL_SCHEMA,
            });
        }
        if raw_cell.cell_id.trim().is_empty() {
            return Err(OwnerError::Shape("cell_id 为空".to_owned()));
        }
        let intent = raw_cell.intent;
        cells.push(CellSummary {
            cell_id: raw_cell.cell_id,
            project_id: raw_cell.project_id,
            name: raw_cell.name,
            question: intent.as_ref().and_then(|value| value.question.clone()),
            purpose: intent.as_ref().and_then(|value| value.purpose.clone()),
            scope: intent.as_ref().and_then(|value| value.scope.clone()),
            expected_delivery: intent
                .as_ref()
                .and_then(|value| value.expected_delivery.clone()),
            parent_cell_id: raw_cell.parent_cell_id,
            record_count: raw_cell.record_refs.len(),
            has_handoff: raw_cell.last_handoff.is_some(),
        });
    }
    Ok(cells)
}

#[cfg(test)]
mod tests {
    use super::*;

    const DISCOVERY: &str = r#"{"projects": [{"root": "/srv/owner/workspace/PPGR", "store": "sqlite"}], "scan_errors": {}}"#;

    const CELLS: &str = r#"[{"schema_version": 1, "cell_id": "8463ab34-977d-4404-bad5-69b5d6186de4", "project_id": "cc60a550-b673-482e-9fa3-73a9ff3c924b", "name": "PPGR 肽段筛选", "intent": {"question": "找出与 PPGR 结合亲和力最高的肽段", "purpose": "优先合成候选肽段", "scope": "仅本项目工作区", "expected_delivery": null}, "parent_cell_id": null, "record_refs": [{"cell_id": "a", "record_id": "b", "sha256": "c"}, {"cell_id": "a", "record_id": "d", "sha256": "e"}], "last_handoff": null}]"#;

    #[test]
    fn parses_discovery_with_store() {
        let discovery = parse_discovery(DISCOVERY).expect("valid payload");
        assert_eq!(discovery.projects.len(), 1);
        assert_eq!(discovery.projects[0].store, "sqlite");
        assert_eq!(discovery.scan_errors.len(), 0);
    }

    #[test]
    fn parses_discovery_without_store_as_unknown_not_empty() {
        let raw = r#"{"projects": [{"root": "/srv/owner/workspace/X"}]}"#;
        let discovery = parse_discovery(raw).expect("valid payload");
        assert_eq!(discovery.projects[0].store, "unknown");
    }

    #[test]
    fn keeps_scan_errors_verbatim() {
        let raw = r#"{"projects": [], "scan_errors": {"/srv/owner/bad": "permission denied"}}"#;
        let discovery = parse_discovery(raw).expect("valid payload");
        assert_eq!(
            discovery.scan_errors,
            vec![("/srv/owner/bad".to_owned(), "permission denied".to_owned())]
        );
    }

    #[test]
    fn rejects_non_json_payload() {
        assert!(matches!(
            parse_discovery("Traceback (most recent call last)"),
            Err(OwnerError::MalformedJson(_))
        ));
    }

    #[test]
    fn rejects_project_with_empty_root() {
        let raw = r#"{"projects": [{"root": "  ", "store": "sqlite"}]}"#;
        assert!(matches!(parse_discovery(raw), Err(OwnerError::Shape(_))));
    }

    #[test]
    fn parses_cells_and_counts_records() {
        let cells = parse_cells(CELLS).expect("valid payload");
        assert_eq!(cells.len(), 1);
        assert_eq!(cells[0].record_count, 2);
        assert_eq!(
            cells[0].question.as_deref(),
            Some("找出与 PPGR 结合亲和力最高的肽段")
        );
        assert_eq!(cells[0].expected_delivery, None);
        assert!(!cells[0].has_handoff);
        assert!(cells[0].is_addressable());
    }

    #[test]
    fn keeps_the_owner_parent_edge_for_the_canvas() {
        let cells = parse_cells(CELLS).expect("valid payload");
        assert_eq!(cells[0].parent_cell_id, None);
        let child = r#"[{"schema_version": 1, "cell_id": "c2", "project_id": "p1", "name": "子分支", "parent_cell_id": "8463ab34-977d-4404-bad5-69b5d6186de4"}]"#;
        let cells = parse_cells(child).expect("valid payload");
        assert_eq!(
            cells[0].parent_cell_id.as_deref(),
            Some("8463ab34-977d-4404-bad5-69b5d6186de4")
        );
    }

    #[test]
    fn cell_without_question_is_not_addressable() {
        let raw = r#"[{"schema_version": 1, "cell_id": "c1", "project_id": "p1", "name": "空壳"}]"#;
        let cells = parse_cells(raw).expect("valid payload");
        assert!(!cells[0].is_addressable());
        assert_eq!(cells[0].record_count, 0);
    }

    #[test]
    fn unknown_cell_schema_is_an_error_not_a_guess() {
        let raw = r#"[{"schema_version": 99, "cell_id": "c1", "project_id": "p1", "name": "n"}]"#;
        assert_eq!(
            parse_cells(raw),
            Err(OwnerError::UnsupportedSchema {
                found: 99,
                supported: SUPPORTED_CELL_SCHEMA
            })
        );
    }

    #[test]
    fn wire_shape_is_camel_case_for_the_renderer() {
        let cell = CellSummary {
            cell_id: "c1".to_owned(),
            project_id: "p1".to_owned(),
            name: "名字".to_owned(),
            question: Some("问题".to_owned()),
            purpose: None,
            scope: None,
            expected_delivery: None,
            parent_cell_id: Some("root".to_owned()),
            record_count: 2,
            has_handoff: false,
        };
        let wire = serde_json::to_string(&cell).expect("serialize");
        assert!(wire.contains("\"parentCellId\":\"root\""), "{wire}");
        assert!(wire.contains("\"recordCount\":2"), "{wire}");
        assert!(wire.contains("\"cellId\":\"c1\""), "{wire}");
        assert!(!wire.contains("record_count"), "{wire}");

        let discovery = Discovery {
            projects: vec![ProjectRef {
                root: "/srv/owner/workspace/PPGR".to_owned(),
                store: "sqlite".to_owned(),
            }],
            scan_errors: vec![("/srv/x".to_owned(), "denied".to_owned())],
        };
        let wire = serde_json::to_string(&discovery).expect("serialize");
        assert!(wire.contains("\"scanErrors\":[["), "{wire}");
    }

    #[test]
    fn rejects_unsafe_roots_before_they_reach_the_command_line() {
        assert!(matches!(
            validate_root("workspace/PPGR"),
            Err(OwnerError::InvalidRoot(_))
        ));
        assert!(matches!(
            validate_root("/srv/owner/../etc"),
            Err(OwnerError::InvalidRoot(_))
        ));
        assert!(matches!(
            validate_root("   "),
            Err(OwnerError::InvalidRoot(_))
        ));
        assert!(matches!(
            validate_root("/srv/own\u{7}er"),
            Err(OwnerError::InvalidRoot(_))
        ));
        assert_eq!(validate_root(" /srv/owner ").unwrap(), "/srv/owner");
    }

    #[test]
    fn accepts_windows_roots_so_the_owner_surface_is_not_posix_only() {
        // A Windows machine hands the same argv shape with a drive root; refusing it here
        // made every owner call fail on Windows while Core and Modules already ran there.
        assert_eq!(validate_root(r"C:\build\bhws4").unwrap(), r"C:\build\bhws4");
        assert_eq!(validate_root("C:/build/bhws4").unwrap(), "C:/build/bhws4");
        assert_eq!(
            validate_root(r"\\server\share\owner").unwrap(),
            r"\\server\share\owner"
        );
        assert_eq!(
            validate_root(r"\\?\C:\build\bhws4").unwrap(),
            r"\\?\C:\build\bhws4"
        );
        assert!(matches!(
            validate_root(r"C:\build\..\secrets"),
            Err(OwnerError::InvalidRoot(_))
        ));
        assert!(matches!(
            validate_root("C:build"),
            Err(OwnerError::InvalidRoot(_))
        ));
    }

    #[test]
    fn builds_read_only_owner_argv() {
        assert_eq!(
            discover_argv("/srv/owner/workspace").unwrap(),
            vec!["--root", "/srv/owner/workspace", "discover"]
        );
        assert_eq!(
            cells_argv("/srv/owner/workspace").unwrap(),
            vec!["--root", "/srv/owner/workspace", "cell", "list"]
        );
    }

    #[test]
    fn ignores_extra_owner_fields() {
        let raw = r#"[{"schema_version": 1, "cell_id": "c1", "project_id": "p1", "name": "n", "future_field": {"x": 1}}]"#;
        assert!(parse_cells(raw).is_ok());
    }
}

#[cfg(test)]
mod detail_tests {
    use super::{
        cell_show_argv, parse_cell_detail, record_read_argv, request_link_argv, OwnerError,
        SUPPORTED_CELL_SCHEMA,
    };

    const CELL_SHOW: &str = r#"{
      "schema_version": 1,
      "cell_id": "8463ab34-977d-4404-bad5-69b5d6186de4",
      "project_id": "cc60a550-b673-482e-9fa3-73a9ff3c924b",
      "name": "示例 Cell",
      "intent": {
        "question": "问题",
        "purpose": "目的",
        "scope": "范围",
        "expected_delivery": null
      },
      "parent_cell_id": null,
      "workdir": null,
      "capability_refs": ["bh-mod-demo"],
      "request_ids": ["req-1"],
      "session_refs": [],
      "record_refs": [
        {"cell_id": "c", "record_id": "rec-1", "sha256": "aa" },
        {"cell_id": "c", "record_id": "rec-2", "sha256": "bb" }
      ],
      "last_handoff": null
    }"#;

    #[test]
    fn parses_cell_detail_and_keeps_digests_verbatim() {
        let detail = parse_cell_detail(CELL_SHOW).expect("parse");
        assert_eq!(detail.name, "示例 Cell");
        assert_eq!(detail.question.as_deref(), Some("问题"));
        assert_eq!(detail.expected_delivery, None);
        assert_eq!(detail.capability_refs, vec!["bh-mod-demo".to_owned()]);
        assert_eq!(detail.request_ids, vec!["req-1".to_owned()]);
        assert_eq!(detail.record_refs.len(), 2);
        assert_eq!(detail.record_refs[1].record_id, "rec-2");
        assert_eq!(detail.record_refs[1].sha256, "bb");
        assert!(!detail.has_handoff);
    }

    #[test]
    fn refuses_an_unknown_cell_schema() {
        let raw = CELL_SHOW.replace("\"schema_version\": 1", "\"schema_version\": 2");
        match parse_cell_detail(&raw) {
            Err(OwnerError::UnsupportedSchema { found, supported }) => {
                assert_eq!(found, 2);
                assert_eq!(supported, SUPPORTED_CELL_SCHEMA);
            }
            other => panic!("expected UnsupportedSchema, got {other:?}"),
        }
    }

    #[test]
    fn builds_cell_show_argv() {
        assert_eq!(
            cell_show_argv("/srv/owner/workspace/PPGR", "cell-1").expect("argv"),
            vec![
                "--root",
                "/srv/owner/workspace/PPGR",
                "cell",
                "show",
                "cell-1"
            ]
        );
        assert!(matches!(
            cell_show_argv("/srv/owner/workspace/PPGR", "cell 1; rm -rf /"),
            Err(OwnerError::InvalidIdentifier { .. })
        ));
    }

    #[test]
    fn builds_request_link_argv_and_refuses_shell_shaped_ids() {
        assert_eq!(
            request_link_argv("/srv/owner/workspace/PPGR", "cell-1", "sci-20261224-5352d1")
                .expect("argv"),
            vec![
                "--root",
                "/srv/owner/workspace/PPGR",
                "request",
                "link",
                "cell-1",
                "sci-20261224-5352d1"
            ]
        );
        assert!(matches!(
            request_link_argv("/srv/owner/workspace/PPGR", "cell-1", "req 1; rm -rf /"),
            Err(OwnerError::InvalidIdentifier { .. })
        ));
        assert!(matches!(
            request_link_argv("/srv/owner/workspace/PPGR", "cell; whoami", "req-1"),
            Err(OwnerError::InvalidIdentifier { .. })
        ));
    }

    #[test]
    fn a_link_reply_carries_the_registered_request_id() {
        // `request link` emits the same Cell manifest as `cell show`; parsing it here is what
        // lets the shell refresh the panel from the write's own reply instead of re-reading.
        let raw = CELL_SHOW.replace("\"req-1\"", "\"req-1\", \"sci-20261224-5352d1\"");
        let detail = parse_cell_detail(&raw).expect("parse");
        assert_eq!(
            detail.request_ids,
            vec!["req-1".to_owned(), "sci-20261224-5352d1".to_owned()]
        );
    }

    #[test]
    fn builds_record_read_argv_and_lowercases_the_digest() {
        let digest = "A".repeat(64);
        let argv = record_read_argv("/srv/owner/workspace/PPGR", "cell-1", "rec-1", &digest)
            .expect("argv");
        assert_eq!(&argv[3..], ["cell-1", "rec-1", "--sha256", &"a".repeat(64)]);
    }

    #[test]
    fn rejects_a_digest_that_is_not_64_hex() {
        for bad in ["", "abc", &"z".repeat(64)] {
            assert!(matches!(
                record_read_argv("/srv/owner/workspace/PPGR", "cell-1", "rec-1", bad),
                Err(OwnerError::InvalidIdentifier { .. })
            ));
        }
    }
}

#[cfg(test)]
mod record_document_tests {
    use super::{parse_record_document, OwnerError};

    #[test]
    fn parses_the_owner_snake_case_record_into_a_camel_case_contract() {
        let raw = r#"{"ref": {"cell_id": "c-1", "record_id": "rec-1",
            "sha256": "abc"}, "text": "记录正文"}"#;
        let document = parse_record_document(raw).expect("parse");
        assert_eq!(document.record_id, "rec-1");
        assert_eq!(document.sha256, "abc");
        assert_eq!(document.text, "记录正文");
    }

    #[test]
    fn turns_a_owner_refusal_into_a_refusal_not_a_success() {
        let raw = r#"{"error": "RecordRefDigestMismatch",
            "message": "supplied SHA256 differs from registered RecordRef"}"#;
        match parse_record_document(raw) {
            Err(OwnerError::OwnerRefused(code)) => assert_eq!(code, "RecordRefDigestMismatch"),
            other => panic!("expected OwnerRefused, got {other:?}"),
        }
    }

    #[test]
    fn refuses_a_document_without_text() {
        let raw = r#"{"ref": {"record_id": "rec-1", "sha256": "abc"}, "text": "   "}"#;
        assert!(matches!(
            parse_record_document(raw),
            Err(OwnerError::Shape(_))
        ));
    }
}

#[cfg(test)]
mod project_open_tests {
    use super::{
        init_argv, is_project_not_found, locate_argv, parse_init, parse_locate, OwnerError,
    };

    const LOCATE: &str = r#"{"root": "/private/tmp/p38ws/demo"}"#;
    const NOT_FOUND: &str =
        r#"{"error": "ProjectNotFound", "message": "no Project at or above /tmp/x"}"#;
    const INIT: &str = r#"{"schema_version": 1, "project_id": "6786b7f2", "name": "Demo", "workspace_root": "/private/tmp/p38ws/demo", "entry_cell_id": "d017ed02"}"#;

    #[test]
    fn locate_argv_is_root_then_locate() {
        assert_eq!(
            locate_argv("/srv/owner/workspace/PPGR").expect("valid"),
            vec!["--root", "/srv/owner/workspace/PPGR", "locate"]
        );
    }

    #[test]
    fn parses_locate_root_verbatim() {
        let located = parse_locate(LOCATE).expect("valid payload");
        assert_eq!(located.root, "/private/tmp/p38ws/demo");
    }

    #[test]
    fn refuses_a_relative_or_empty_locate_root() {
        assert!(matches!(
            parse_locate(r#"{"root": "relative/path"}"#),
            Err(OwnerError::Shape(_))
        ));
        assert!(matches!(
            parse_locate(r#"{"root": "  "}"#),
            Err(OwnerError::Shape(_))
        ));
    }

    #[test]
    fn recognises_project_not_found_as_an_answer_not_a_failure() {
        assert!(is_project_not_found(NOT_FOUND));
        assert!(!is_project_not_found(r#"{"error": "PermissionDenied"}"#));
        assert!(!is_project_not_found("not json"));
    }

    #[test]
    fn init_argv_carries_the_whole_intent() {
        assert_eq!(
            init_argv(
                "/tmp/plain",
                "  肽段筛选  ",
                "找出高亲和力肽段",
                "优先合成候选",
                "仅本项目"
            )
            .expect("valid"),
            vec![
                "--root",
                "/tmp/plain",
                "init",
                "--name",
                "肽段筛选",
                "--question",
                "找出高亲和力肽段",
                "--purpose",
                "优先合成候选",
                "--scope",
                "仅本项目",
            ]
        );
    }

    #[test]
    fn init_argv_refuses_a_half_filled_intent() {
        // The owner refuses this too; refusing it here keeps the failure readable and local.
        assert!(matches!(
            init_argv("/tmp/plain", "   ", "问题", "目的", "范围"),
            Err(OwnerError::InvalidIdentifier { .. })
        ));
        assert!(matches!(
            init_argv("/tmp/plain", "名称", "问题", "  ", "范围"),
            Err(OwnerError::InvalidIdentifier { .. })
        ));
        assert!(matches!(
            init_argv("/tmp/plain", "名称", "问题\u{0}", "目的", "范围"),
            Err(OwnerError::InvalidIdentifier { .. })
        ));
        assert!(matches!(
            init_argv("relative", "名称", "问题", "目的", "范围"),
            Err(OwnerError::InvalidRoot(_))
        ));
    }

    #[test]
    fn parses_init_and_keeps_the_entry_cell() {
        let created = parse_init(INIT).expect("valid payload");
        assert_eq!(created.entry_cell_id, "d017ed02");
        assert_eq!(created.workspace_root, "/private/tmp/p38ws/demo");
    }

    #[test]
    fn refuses_an_init_without_entry_cell() {
        let raw =
            r#"{"project_id": "p", "name": "n", "workspace_root": "/abs", "entry_cell_id": ""}"#;
        assert!(matches!(parse_init(raw), Err(OwnerError::Shape(_))));
    }
}

// ---------------------------------------------------------------------------
// Task 2.1 — `bh-project file list` / `file read` (Wave 2 read-only bridge).
//
// The shell never walks a workspace itself: the owner already refuses `.bioharness/`,
// symlinks and junctions in its own `file list`, and it is the one that computes the
// whole-file digest. Everything here is argv construction plus a conservative parser.
// ---------------------------------------------------------------------------

/// Upper bound for one `file list` page. Larger pages are clamped, never silently accepted.
pub const MAX_FILE_LIST_LIMIT: u32 = 500;

/// Upper bound for one `file read` payload (1 MiB). Larger requests are clamped.
pub const MAX_FILE_READ_BYTES: u32 = 1_048_576;

/// One entry of a `bh-project file list` page.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFileEntry {
    pub name: String,
    /// `dir` or `file` — the owner's own vocabulary, never re-derived here.
    pub kind: String,
    /// `None` when the owner did not report a size (directories).
    pub bytes: Option<u64>,
}

/// One `bh-project file list` page.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFileList {
    /// The directory that was listed, relative to the Project root (`.` for the root itself).
    pub path: String,
    pub entries: Vec<ProjectFileEntry>,
    pub truncated: bool,
}

/// One `bh-project file read` payload.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFileRead {
    pub path: String,
    /// Whole-file SHA-256 as the owner computed it (not the digest of the returned slice).
    pub sha256: String,
    pub bytes: u64,
    /// True when `--max-bytes` cut the body: the digest still covers the whole file.
    pub truncated: bool,
    pub encoding: Option<String>,
    pub text: String,
}

#[derive(Deserialize)]
struct RawFileList {
    path: String,
    #[serde(default)]
    entries: Vec<RawFileEntry>,
    #[serde(default)]
    truncated: bool,
}

#[derive(Deserialize)]
struct RawFileEntry {
    name: String,
    kind: String,
    #[serde(default)]
    bytes: Option<u64>,
}

#[derive(Deserialize)]
struct RawFileRead {
    path: String,
    sha256: String,
    bytes: u64,
    #[serde(default)]
    truncated: bool,
    #[serde(default)]
    encoding: Option<String>,
    #[serde(default)]
    text: String,
}

/// Validate a Project-relative path before it reaches an argv.
///
/// Absolute paths, `~`, drive letters and any `..` segment are refused: the owner would
/// happily resolve them, and a path that escapes the root is not a file browser entry.
///
/// # Errors
/// [`OwnerError::InvalidIdentifier`] when the path is empty, absolute or escaping.
pub fn validate_file_path(path: &str) -> Result<String, OwnerError> {
    let raw = path.trim();
    if raw.is_empty() {
        return Err(OwnerError::InvalidIdentifier {
            field: "文件路径".to_owned(),
            detail: "不能为空（项目根写 \".\"）".to_owned(),
        });
    }
    if raw.chars().any(char::is_control) {
        return Err(OwnerError::InvalidIdentifier {
            field: "文件路径".to_owned(),
            detail: "不能包含控制字符".to_owned(),
        });
    }
    if raw.starts_with('/') || raw.starts_with('~') || raw.starts_with('\\') {
        return Err(OwnerError::InvalidIdentifier {
            field: "文件路径".to_owned(),
            detail: "必须是项目内相对路径".to_owned(),
        });
    }
    let drive =
        raw.len() > 1 && raw.as_bytes()[0].is_ascii_alphabetic() && raw.as_bytes()[1] == b':';
    if drive {
        return Err(OwnerError::InvalidIdentifier {
            field: "文件路径".to_owned(),
            detail: "不能是盘符绝对路径".to_owned(),
        });
    }
    if raw.split(['/', '\\']).any(|segment| segment == "..") {
        return Err(OwnerError::InvalidIdentifier {
            field: "文件路径".to_owned(),
            detail: "不能包含 .. 段".to_owned(),
        });
    }
    Ok(raw.to_owned())
}

/// argv for `bh-project --root <root> file list [--path <P>] [--limit N] [--offset N]`.
///
/// # Errors
/// Propagates [`validate_root`] and [`validate_file_path`].
pub fn file_list_argv(
    root: &str,
    path: Option<&str>,
    limit: u32,
    offset: u32,
) -> Result<Vec<String>, OwnerError> {
    let root = validate_root(root)?;
    let limit = limit.clamp(1, MAX_FILE_LIST_LIMIT);
    let mut argv = vec![
        "--root".to_owned(),
        root,
        "file".to_owned(),
        "list".to_owned(),
        "--limit".to_owned(),
        limit.to_string(),
        "--offset".to_owned(),
        offset.to_string(),
    ];
    if let Some(path) = path {
        let path = validate_file_path(path)?;
        argv.push("--path".to_owned());
        argv.push(path);
    }
    Ok(argv)
}

/// argv for `bh-project --root <root> file read --path <P> [--max-bytes N] [--offset N]`.
///
/// # Errors
/// Propagates [`validate_root`] and [`validate_file_path`].
pub fn file_read_argv(
    root: &str,
    path: &str,
    max_bytes: u32,
    offset: u32,
) -> Result<Vec<String>, OwnerError> {
    let root = validate_root(root)?;
    let path = validate_file_path(path)?;
    Ok(vec![
        "--root".to_owned(),
        root,
        "file".to_owned(),
        "read".to_owned(),
        "--path".to_owned(),
        path,
        "--max-bytes".to_owned(),
        max_bytes.clamp(1, MAX_FILE_READ_BYTES).to_string(),
        "--offset".to_owned(),
        offset.to_string(),
    ])
}

/// Parse `bh-project file list` output.
///
/// # Errors
/// Malformed JSON, an entry without a name, or a `kind` outside the owner's vocabulary.
pub fn parse_file_list(stdout: &str) -> Result<ProjectFileList, OwnerError> {
    let raw: RawFileList = serde_json::from_str(stdout.trim())
        .map_err(|error| OwnerError::MalformedJson(error.to_string()))?;
    let mut entries = Vec::with_capacity(raw.entries.len());
    for item in raw.entries {
        if item.name.trim().is_empty() {
            return Err(OwnerError::Shape("文件条目缺少 name".to_owned()));
        }
        if item.kind != "dir" && item.kind != "file" {
            return Err(OwnerError::Shape(format!(
                "未知的文件类型 {}（只认 dir / file）",
                item.kind
            )));
        }
        entries.push(ProjectFileEntry {
            name: item.name,
            kind: item.kind,
            bytes: item.bytes,
        });
    }
    Ok(ProjectFileList {
        path: raw.path,
        entries,
        truncated: raw.truncated,
    })
}

/// Parse `bh-project file read` output.
///
/// # Errors
/// Malformed JSON or a digest that is not 64 hex characters (the owner computes it, so a
/// short digest means the payload is broken, not that the file changed).
pub fn parse_file_read(stdout: &str) -> Result<ProjectFileRead, OwnerError> {
    let raw: RawFileRead = serde_json::from_str(stdout.trim())
        .map_err(|error| OwnerError::MalformedJson(error.to_string()))?;
    let digest = raw.sha256.trim().to_ascii_lowercase();
    if digest.len() != 64 || !digest.chars().all(|ch| ch.is_ascii_hexdigit()) {
        return Err(OwnerError::Shape(
            "file read 的 sha256 不是 64 位十六进制".to_owned(),
        ));
    }
    Ok(ProjectFileRead {
        path: raw.path,
        sha256: digest,
        bytes: raw.bytes,
        truncated: raw.truncated,
        encoding: raw.encoding,
        text: raw.text,
    })
}

#[cfg(test)]
mod file_bridge_tests {
    use super::*;

    #[test]
    fn file_list_argv_clamps_and_keeps_the_relative_path() {
        let argv = file_list_argv("/abs/root", Some("data"), 9_999, 20).expect("valid");
        assert_eq!(
            argv,
            vec![
                "--root",
                "/abs/root",
                "file",
                "list",
                "--limit",
                "500",
                "--offset",
                "20",
                "--path",
                "data"
            ]
        );
    }

    #[test]
    fn file_path_refuses_escapes_and_absolute_forms() {
        for bad in [
            "../etc/passwd",
            "/etc/passwd",
            "~/secret",
            "C:\\win",
            "a/../../b",
        ] {
            assert!(
                matches!(
                    validate_file_path(bad),
                    Err(OwnerError::InvalidIdentifier { .. })
                ),
                "{bad} 应被拒绝"
            );
        }
        assert_eq!(validate_file_path(".").expect("root"), ".");
        assert_eq!(
            validate_file_path("data/blob.bin").expect("nested"),
            "data/blob.bin"
        );
    }

    #[test]
    fn file_read_argv_caps_max_bytes() {
        let argv = file_read_argv("/abs/root", "note.txt", 9_999_999, 0).expect("valid");
        assert!(argv.contains(&"1048576".to_owned()));
        assert!(argv.contains(&"note.txt".to_owned()));
    }

    #[test]
    fn parses_a_file_listing_and_refuses_unknown_kinds() {
        let listed = parse_file_list(
            r#"{"path": ".", "entries": [{"name": "data", "kind": "dir", "bytes": null},
                {"name": "note.txt", "kind": "file", "bytes": 6}], "truncated": false}"#,
        )
        .expect("valid");
        assert_eq!(listed.entries.len(), 2);
        assert_eq!(listed.entries[0].bytes, None);
        assert!(
            parse_file_list(r#"{"path": ".", "entries": [{"name": "x", "kind": "link"}]}"#)
                .is_err()
        );
    }

    #[test]
    fn parses_a_file_read_and_refuses_a_short_digest() {
        let read = parse_file_read(
            r#"{"path": "note.txt", "sha256": "5891b5b522d5df086d0ff0b110fbd9d21bb4fc7163af34d08286a2e846f6be03",
                "bytes": 6, "truncated": false, "text": "hello\n"}"#,
        )
        .expect("valid");
        assert_eq!(read.bytes, 6);
        assert!(read.encoding.is_none());
        assert!(parse_file_read(
            r#"{"path": "x", "sha256": "abc", "bytes": 1, "truncated": false, "text": ""}"#
        )
        .is_err());
    }
}
