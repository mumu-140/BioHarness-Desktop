//! One live connectivity probe, delegated to the bundled engine.
//!
//! The shell does **not** implement its own HTTP client for this. `bioharness-host doctor
//! --ask-advisor` already makes exactly one real advisor call through `shared/model-api`, so
//! it speaks every protocol, honours `api_key_file`, applies the route's retry policy and
//! reports the model's own answer or the model's own error. Re-implementing that in Rust was
//! the alternative, and it would have drifted from the path the product actually uses.
//!
//! What lives here is the part that can be tested without a model and without a network: the
//! argv, and the parser that turns the engine's JSON into one verdict the form can show.

use std::path::Path;

use serde_json::Value;

/// `doctor` subcommand flags for one live advisor call against `workspace`.
///
/// `--workspace` is always explicit: `doctor` otherwise falls back to the process working
/// directory, which for a GUI app is `/`, and the check would then fail on the wrong workspace.
#[must_use]
pub fn probe_argv(workspace: &Path) -> Vec<String> {
    vec![
        "doctor".to_owned(),
        "--ask-advisor".to_owned(),
        "--workspace".to_owned(),
        workspace.to_string_lossy().into_owned(),
    ]
}

/// The advisor check as the engine reported it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProbeReport {
    /// True only when the advisor check came back `OK`, i.e. the model really answered.
    pub ok: bool,
    /// `OK` / `INFO` / `PROBLEM`, verbatim from the engine.
    pub status: String,
    /// The engine's own sentence, including the live answer when there is one.
    pub detail: String,
    /// The engine's suggested fix, when it offered one.
    pub fix: Option<String>,
    /// Other `PROBLEM` checks, so a failure in the probe is not misreported as a model fault.
    pub others: Vec<String>,
}

/// Parse the JSON `doctor` writes on stdout into one verdict.
///
/// `doctor` exits non-zero when any check is a `PROBLEM`, so the caller must parse stdout
/// regardless of the exit code — the verdict is in the document, not in the status.
///
/// # Errors
/// Returns a readable message when there is no JSON, no `checks` array, or no `advisor` check
/// (a payload built without the scientific-review module has none, and saying "failed" there
/// would blame the user's key for a packaging mistake).
pub fn parse_doctor(stdout: &str) -> Result<ProbeReport, String> {
    let trimmed = stdout.trim();
    let start = trimmed
        .find('{')
        .ok_or_else(|| format!("doctor 没有输出 JSON：{}", head(trimmed)))?;
    let end = trimmed
        .rfind('}')
        .filter(|end| *end > start)
        .ok_or_else(|| format!("doctor 输出里没有完整的 JSON 对象：{}", head(trimmed)))?;
    let value: Value = serde_json::from_str(&trimmed[start..=end])
        .map_err(|error| format!("doctor 输出不是合法 JSON：{error}"))?;
    let checks = value
        .get("checks")
        .and_then(Value::as_array)
        .ok_or_else(|| "doctor 输出缺少 checks 数组".to_owned())?;

    let mut advisor: Option<(String, String, Option<String>)> = None;
    let mut others = Vec::new();
    for check in checks {
        let name = check
            .get("check")
            .and_then(Value::as_str)
            .unwrap_or_default();
        let status = check
            .get("status")
            .and_then(Value::as_str)
            .unwrap_or_default();
        let detail = check
            .get("detail")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned();
        if name == "advisor" {
            advisor = Some((
                status.to_owned(),
                detail,
                check.get("fix").and_then(Value::as_str).map(str::to_owned),
            ));
        } else if status == "PROBLEM" {
            others.push(format!("{name}: {detail}"));
        }
    }

    let (status, detail, fix) = advisor.ok_or_else(|| {
        "doctor 输出里没有 advisor 检查项：这个引擎载荷没有带科学评审模块，连不通不等于 key 错了"
            .to_owned()
    })?;
    Ok(ProbeReport {
        ok: status == "OK",
        status,
        detail,
        fix,
        others,
    })
}

/// First line of a payload, short enough to sit inside an error message.
fn head(text: &str) -> String {
    text.chars().take(200).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    const LIVE_OK: &str = r#"{"ok": true, "checks": [
        {"check": "workspace", "status": "OK", "detail": "/tmp/ws"},
        {"check": "advisor", "status": "OK",
         "detail": "bioharness_modules.scientific_review:build_advisor loads; live answer: {\"state\": \"REVIEWED\"}"}
    ]}"#;

    const BAD_KEY: &str = r#"{"ok": false, "checks": [
        {"check": "workspace", "status": "OK", "detail": "/tmp/ws"},
        {"check": "advisor", "status": "PROBLEM", "detail": "AuthenticationError: 401",
         "fix": "check the api key"}
    ]}"#;

    #[test]
    fn probe_argv_pins_the_workspace_and_asks_for_a_live_call() {
        let argv = probe_argv(Path::new("/tmp/bh-probe"));
        assert_eq!(argv[0], "doctor");
        assert!(argv.iter().any(|arg| arg == "--ask-advisor"));
        let index = argv.iter().position(|arg| arg == "--workspace").unwrap();
        assert_eq!(argv[index + 1], "/tmp/bh-probe");
    }

    #[test]
    fn a_live_answer_is_a_pass() {
        let report = parse_doctor(LIVE_OK).unwrap();
        assert!(report.ok);
        assert_eq!(report.status, "OK");
        assert!(report.detail.contains("REVIEWED"));
        assert_eq!(report.others.len(), 0);
    }

    #[test]
    fn a_model_refusal_is_a_failure_with_the_engine_own_words() {
        let report = parse_doctor(BAD_KEY).unwrap();
        assert!(!report.ok);
        assert_eq!(report.status, "PROBLEM");
        assert!(report.detail.contains("401"));
        assert_eq!(report.fix.as_deref(), Some("check the api key"));
    }

    #[test]
    fn unrelated_problems_are_reported_apart_from_the_model_verdict() {
        let payload = r#"{"ok": false, "checks": [
            {"check": "mcp-package", "status": "PROBLEM", "detail": "not installed"},
            {"check": "advisor", "status": "OK", "detail": "loads; live answer: {}"}
        ]}"#;
        let report = parse_doctor(payload).unwrap();
        assert!(report.ok, "the model answered, so the probe passes");
        assert_eq!(report.others.len(), 1);
        assert!(report.others[0].starts_with("mcp-package:"));
    }

    #[test]
    fn a_payload_without_the_review_module_is_not_blamed_on_the_key() {
        let payload =
            r#"{"ok": true, "checks": [{"check": "workspace", "status": "OK", "detail": "/"}]}"#;
        let error = parse_doctor(payload).unwrap_err();
        assert!(error.contains("advisor"), "{error}");
    }

    #[test]
    fn noise_before_and_after_the_json_is_tolerated() {
        let noisy = format!("warning: something\n{LIVE_OK}\ntrailing\n");
        assert!(parse_doctor(&noisy).unwrap().ok);
    }

    #[test]
    fn a_non_json_answer_is_an_error_not_a_silent_pass() {
        assert!(parse_doctor("Traceback (most recent call last): ...").is_err());
        assert!(parse_doctor("").is_err());
    }
}
