//! `bioharness-host now` — what Core says should happen next for one Cell.
//!
//! Core is the only scientific authority, so nothing here is inferred: the phase, the action,
//! the instruction and the refusal codes are passed through verbatim. A refusal
//! (`ok=false`) is not an error in the transport sense — it is Core's own verdict and must be
//! shown as such, with its `known_request_ids` intact.

use serde::{Deserialize, Serialize};

use crate::owner::{validate_root, OwnerError};

/// The host CLI that owns Core state.
pub const BH_HOST: &str = "bioharness-host";

/// One Core guidance field problem, as Core reports it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CoreProblem {
    pub field: String,
    pub problem: String,
    pub fix: String,
}

/// Core's refusal payload (`ok=false`), preserved verbatim.
///
/// The wire shape towards the renderer is camelCase; the owner's own `known_request_ids` is
/// re-keyed here rather than leaked, so the renderer never has to know both spellings.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CoreRefusal {
    pub code: String,
    pub message: String,
    pub problems: Vec<CoreProblem>,
    pub known_request_ids: Vec<String>,
}

/// What Core says should happen now.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CoreNowSnapshot {
    pub phase: String,
    pub action: String,
    pub must_not_stop: bool,
    pub instruction: String,
    pub tool: Option<String>,
}

/// Either Core's guidance or Core's refusal — never a silent default.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CoreNowOutcome {
    Guidance(CoreNowSnapshot),
    Refused(CoreRefusal),
}

#[derive(Deserialize)]
struct RawCoreNow {
    ok: bool,
    #[serde(default)]
    phase: Option<String>,
    #[serde(default)]
    action: Option<String>,
    #[serde(default)]
    must_not_stop: Option<bool>,
    #[serde(default)]
    instruction: Option<String>,
    #[serde(default)]
    call: Option<RawCoreCall>,
    #[serde(default)]
    error: Option<RawCoreRefusal>,
}

#[derive(Deserialize)]
struct RawCoreRefusal {
    code: String,
    message: String,
    #[serde(default)]
    problems: Vec<CoreProblem>,
    #[serde(default)]
    known_request_ids: Vec<String>,
}

#[derive(Deserialize)]
struct RawCoreCall {
    #[serde(default)]
    tool: Option<String>,
}

/// argv for `bioharness-host now --workspace <workspace> [request_id]` (read-only).
///
/// The workspace is the Cell workdir when the Cell has one, otherwise the Project root; it must
/// be an absolute path without `..`, exactly like an owner root.
///
/// # Errors
/// Propagates [`validate_root`] and [`validate_request_id`].
pub fn core_now_argv(workspace: &str, request_id: Option<&str>) -> Result<Vec<String>, OwnerError> {
    let workspace = validate_root(workspace)?;
    let mut argv = vec!["now".to_owned(), "--workspace".to_owned(), workspace];
    if let Some(request_id) = request_id {
        argv.push(validate_request_id(request_id)?);
    }
    Ok(argv)
}

fn validate_request_id(value: &str) -> Result<String, OwnerError> {
    let trimmed = value.trim();
    if trimmed.is_empty() || trimmed.len() > 128 {
        return Err(OwnerError::InvalidIdentifier {
            field: "request_id".to_owned(),
            detail: "长度需在 1–128 之间".to_owned(),
        });
    }
    if !trimmed
        .chars()
        .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.'))
    {
        return Err(OwnerError::InvalidIdentifier {
            field: "request_id".to_owned(),
            detail: "只允许字母、数字、- _ .".to_owned(),
        });
    }
    Ok(trimmed.to_owned())
}

/// Parse `bioharness-host now` output.
///
/// # Errors
/// Malformed JSON, or `ok=true` without the four guidance fields. An `ok=false` payload is a
/// valid [`CoreNowOutcome::Refused`], not an error.
pub fn parse_core_now(stdout: &str) -> Result<CoreNowOutcome, OwnerError> {
    let raw: RawCoreNow = serde_json::from_str(stdout.trim())
        .map_err(|error| OwnerError::MalformedJson(error.to_string()))?;
    if !raw.ok {
        let refusal = raw
            .error
            .ok_or_else(|| OwnerError::Shape("Core 返回 ok=false 但没有 error 体".to_owned()))?;
        return Ok(CoreNowOutcome::Refused(CoreRefusal {
            code: refusal.code,
            message: refusal.message,
            problems: refusal.problems,
            known_request_ids: refusal.known_request_ids,
        }));
    }
    let phase = raw
        .phase
        .ok_or_else(|| OwnerError::Shape("Core now 缺少 phase".to_owned()))?;
    let action = raw
        .action
        .ok_or_else(|| OwnerError::Shape("Core now 缺少 action".to_owned()))?;
    let instruction = raw
        .instruction
        .ok_or_else(|| OwnerError::Shape("Core now 缺少 instruction".to_owned()))?;
    let must_not_stop = raw
        .must_not_stop
        .ok_or_else(|| OwnerError::Shape("Core now 缺少 must_not_stop".to_owned()))?;
    Ok(CoreNowOutcome::Guidance(CoreNowSnapshot {
        phase,
        action,
        must_not_stop,
        instruction,
        tool: raw.call.and_then(|call| call.tool),
    }))
}

#[cfg(test)]
mod tests {
    use super::{core_now_argv, parse_core_now, CoreNowOutcome, BH_HOST};
    use crate::owner::OwnerError;

    const IDLE: &str = r#"{"ok": true, "phase": "IDLE", "action": "BEGIN",
        "must_not_stop": false,
        "instruction": "No scientific request is open.",
        "call": {"tool": "science_begin", "arguments": {"question": "<q>"}}}"#;

    const REFUSED: &str = r#"{"ok": false, "error": {"code": "REQUEST_NOT_FOUND",
        "message": "no scientific request with id 'r1'",
        "problems": [{"field": "request_id", "problem": "unknown id", "fix": "omit it"}],
        "known_request_ids": []}}"#;

    #[test]
    fn core_now_is_the_host_cli() {
        assert_eq!(BH_HOST, "bioharness-host");
    }

    #[test]
    fn builds_now_argv_without_and_with_a_request_id() {
        assert_eq!(
            core_now_argv("/srv/owner/workspace/PPGR", None).expect("argv"),
            vec!["now", "--workspace", "/srv/owner/workspace/PPGR"]
        );
        assert_eq!(
            core_now_argv("/srv/owner/workspace/PPGR", Some("req-1")).expect("argv"),
            vec!["now", "--workspace", "/srv/owner/workspace/PPGR", "req-1"]
        );
    }

    #[test]
    fn refuses_a_workspace_or_request_id_that_could_escape_the_command_line() {
        assert!(matches!(
            core_now_argv("relative/path", None),
            Err(OwnerError::InvalidRoot(_))
        ));
        assert!(matches!(
            core_now_argv("/srv/owner", Some("req 1; rm -rf /")),
            Err(OwnerError::InvalidIdentifier { .. })
        ));
    }

    #[test]
    fn parses_core_guidance_verbatim() {
        match parse_core_now(IDLE).expect("parse") {
            CoreNowOutcome::Guidance(snapshot) => {
                assert_eq!(snapshot.phase, "IDLE");
                assert_eq!(snapshot.action, "BEGIN");
                assert!(!snapshot.must_not_stop);
                assert_eq!(snapshot.tool.as_deref(), Some("science_begin"));
            }
            CoreNowOutcome::Refused(refusal) => panic!("expected guidance, got {refusal:?}"),
        }
    }

    #[test]
    fn keeps_core_refusals_as_refusals_with_their_codes() {
        match parse_core_now(REFUSED).expect("parse") {
            CoreNowOutcome::Refused(refusal) => {
                assert_eq!(refusal.code, "REQUEST_NOT_FOUND");
                assert_eq!(refusal.problems.len(), 1);
                assert_eq!(refusal.problems[0].field, "request_id");
                let wire = serde_json::to_string(&refusal).expect("serialize");
                assert!(wire.contains("\"knownRequestIds\":[]"), "{wire}");
                assert!(!wire.contains("known_request_ids"), "{wire}");
            }
            CoreNowOutcome::Guidance(snapshot) => panic!("expected refusal, got {snapshot:?}"),
        }
    }

    #[test]
    fn refuses_ok_true_without_guidance_fields() {
        assert!(matches!(
            parse_core_now(r#"{"ok": true, "phase": "IDLE"}"#),
            Err(OwnerError::Shape(_))
        ));
    }

    #[test]
    fn refuses_ok_false_without_an_error_body() {
        assert!(matches!(
            parse_core_now(r#"{"ok": false}"#),
            Err(OwnerError::Shape(_))
        ));
    }
}
