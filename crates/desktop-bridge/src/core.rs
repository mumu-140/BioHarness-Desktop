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

/// Core's own tally of the science layer, passed through without reinterpretation.
///
/// `plan` and `delivery` are Core's strings (`REVIEWED:CONCERNS`, `UNREVIEWED`, …). The UI must
/// show them as given: a technical `FINISHED` is not a scientific verdict, and this layer is the
/// only place the difference is visible.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CoreReviewSummary {
    pub plan: Option<String>,
    pub steps_with_work: u32,
    pub steps_reviewed: u32,
    pub steps_unreviewed: Vec<String>,
    pub delivery: Option<String>,
}

/// One concern the reviewer raised, with the stage it belongs to.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CoreConcern {
    pub about: String,
    pub concern: String,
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
    /// `review_summary` as Core reports it; `None` when the payload predates the field.
    pub review: Option<CoreReviewSummary>,
    /// Core's own one-line disclosure of the review outcome.
    pub disclosure: Option<String>,
    /// The reviewer's open concerns, verbatim.
    pub concerns: Vec<CoreConcern>,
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
    review_summary: Option<RawReviewSummary>,
    #[serde(default)]
    disclosure: Option<String>,
    #[serde(default)]
    open_concerns: Vec<RawConcern>,
    #[serde(default)]
    error: Option<RawCoreRefusal>,
}

#[derive(Deserialize)]
struct RawReviewSummary {
    #[serde(default)]
    plan: Option<String>,
    #[serde(default)]
    steps_with_work: u32,
    #[serde(default)]
    steps_reviewed: u32,
    #[serde(default)]
    steps_unreviewed: Vec<String>,
    #[serde(default)]
    delivery: Option<String>,
}

#[derive(Deserialize)]
struct RawConcern {
    about: String,
    concern: String,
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
        review: raw.review_summary.map(|summary| CoreReviewSummary {
            plan: summary.plan,
            steps_with_work: summary.steps_with_work,
            steps_reviewed: summary.steps_reviewed,
            steps_unreviewed: summary.steps_unreviewed,
            delivery: summary.delivery,
        }),
        disclosure: raw.disclosure,
        concerns: raw
            .open_concerns
            .into_iter()
            .map(|concern| CoreConcern {
                about: concern.about,
                concern: concern.concern,
            })
            .collect(),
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

    const REVIEWED: &str = r#"{"ok": true, "phase": "DELIVERED", "action": "DONE",
        "must_not_stop": false,
        "instruction": "This request is delivered.",
        "review_summary": {"plan": "REVIEWED:CONCERNS", "steps_with_work": 1,
            "steps_reviewed": 1, "steps_unreviewed": [], "delivery": "REVIEWED:CONCERNS"},
        "disclosure": "科学评审状态：计划 已评审（CONCERNS）；交付 已评审（CONCERNS）。",
        "open_concerns": [{"about": "plan", "concern": "KNOWLEDGE step cited no observation."}]}"#;

    #[test]
    fn passes_the_science_layer_through_verbatim() {
        match parse_core_now(REVIEWED).expect("parse") {
            CoreNowOutcome::Guidance(snapshot) => {
                let review = snapshot.review.expect("review summary");
                assert_eq!(review.plan.as_deref(), Some("REVIEWED:CONCERNS"));
                assert_eq!(review.delivery.as_deref(), Some("REVIEWED:CONCERNS"));
                assert_eq!(review.steps_reviewed, 1);
                assert_eq!(review.steps_unreviewed.len(), 0);
                assert!(snapshot.disclosure.is_some_and(|text| !text.is_empty()));
                assert_eq!(snapshot.concerns.len(), 1);
                assert_eq!(snapshot.concerns[0].about, "plan");
            }
            CoreNowOutcome::Refused(refusal) => panic!("expected guidance, got {refusal:?}"),
        }
    }

    #[test]
    fn an_older_payload_without_the_science_layer_still_parses() {
        match parse_core_now(IDLE).expect("parse") {
            CoreNowOutcome::Guidance(snapshot) => {
                assert!(snapshot.review.is_none());
                assert!(snapshot.disclosure.is_none());
                assert_eq!(snapshot.concerns.len(), 0);
            }
            CoreNowOutcome::Refused(refusal) => panic!("expected guidance, got {refusal:?}"),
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
