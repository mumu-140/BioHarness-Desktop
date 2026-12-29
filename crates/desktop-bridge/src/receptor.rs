//! Receptor loopback client argv: the read-only event path.
//!
//! The desktop never talks HTTP to the owner itself. It runs `bh-receptor client …` on the
//! host — over the same allowlisted SSH channel as everything else — and parses the
//! `text/event-stream` that command prints. That keeps the owner's own token handling and
//! loopback-only rule in the owner, and keeps a single auditable transport in the bridge.

use std::fmt;

use crate::path_rules;

/// The owner CLI that exposes the loopback Receptor client.
pub const BH_RECEPTOR: &str = "bh-receptor";

/// Rejection reasons for an event request.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ReceptorError {
    /// The URL was not a plain loopback origin.
    InvalidUrl(String),
    /// The token file path was not an absolute, clean path.
    InvalidTokenFile(String),
    /// The run id was empty or carried characters we refuse to place on a command line.
    InvalidRunId(String),
    /// The Cell scope was half-specified, relative, or outside what we put on a command line.
    InvalidScope(String),
}

impl fmt::Display for ReceptorError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidUrl(detail) => {
                write!(f, "Receptor 地址不合法（只允许 loopback http）：{detail}")
            }
            Self::InvalidTokenFile(detail) => write!(f, "token 文件路径不合法：{detail}"),
            Self::InvalidRunId(detail) => write!(f, "run id 不合法：{detail}"),
            Self::InvalidScope(detail) => write!(f, "Cell 范围不合法：{detail}"),
        }
    }
}

impl std::error::Error for ReceptorError {}

fn is_loopback_host(host: &str) -> bool {
    host == "127.0.0.1" || host == "localhost" || host == "[::1]"
}

/// Accept only a plain loopback origin: `http://127.0.0.1[:port]`, no path, query or userinfo.
///
/// # Errors
/// Returns [`ReceptorError::InvalidUrl`] for anything else, including `https` and any
/// non-loopback host — a remote owner must be reached through its own host, not this path.
pub fn validate_loopback_url(url: &str) -> Result<String, ReceptorError> {
    let trimmed = url.trim();
    let Some(rest) = trimmed.strip_prefix("http://") else {
        return Err(ReceptorError::InvalidUrl("必须以 http:// 开头".to_owned()));
    };
    if rest.contains(['/', '?', '#', '@']) {
        return Err(ReceptorError::InvalidUrl(
            "不得包含路径、查询、片段或用户信息".to_owned(),
        ));
    }
    let (host, port) = match rest.rsplit_once(':') {
        Some((host, port)) => (host, Some(port)),
        None => (rest, None),
    };
    if !is_loopback_host(host) {
        return Err(ReceptorError::InvalidUrl(
            "只允许 127.0.0.1 / localhost / [::1]".to_owned(),
        ));
    }
    if let Some(port) = port {
        if port.parse::<u16>().map_or(true, |value| value == 0) {
            return Err(ReceptorError::InvalidUrl(
                "端口需在 1–65535 之间".to_owned(),
            ));
        }
    }
    Ok(trimmed.to_owned())
}

/// Token files are paths we hand to the owner; keep them absolute and clean.
///
/// # Errors
/// Returns [`ReceptorError::InvalidTokenFile`] for relative paths, `..` segments or control
/// characters.
pub fn validate_token_file(path: &str) -> Result<String, ReceptorError> {
    let trimmed = path.trim();
    if !path_rules::is_absolute(trimmed) {
        return Err(ReceptorError::InvalidTokenFile("必须是绝对路径".to_owned()));
    }
    if path_rules::has_parent_segment(trimmed) {
        return Err(ReceptorError::InvalidTokenFile("不得包含 ..".to_owned()));
    }
    if trimmed.chars().any(char::is_control) {
        return Err(ReceptorError::InvalidTokenFile(
            "不得包含控制字符".to_owned(),
        ));
    }
    Ok(trimmed.to_owned())
}

/// Run ids are owner-generated identifiers; allow the shapes they actually use.
///
/// # Errors
/// Returns [`ReceptorError::InvalidRunId`] for empty input, over-long input or characters
/// outside `[A-Za-z0-9._:-]`.
pub fn validate_run_id(run_id: &str) -> Result<String, ReceptorError> {
    let trimmed = run_id.trim();
    if trimmed.is_empty() {
        return Err(ReceptorError::InvalidRunId("不能为空".to_owned()));
    }
    if trimmed.len() > 128 {
        return Err(ReceptorError::InvalidRunId("长度不得超过 128".to_owned()));
    }
    if !trimmed
        .chars()
        .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.' | ':'))
    {
        return Err(ReceptorError::InvalidRunId(
            "只允许字母、数字、- _ . :".to_owned(),
        ));
    }
    Ok(trimmed.to_owned())
}

/// argv for `bh-receptor client … events`, resuming after `last_event_id` when given.
///
/// # Errors
/// Propagates validation of the URL, token file and run id.
pub fn events_argv(
    url: &str,
    token_file: &str,
    run_id: &str,
    last_event_id: Option<u64>,
) -> Result<Vec<String>, ReceptorError> {
    let url = validate_loopback_url(url)?;
    let token_file = validate_token_file(token_file)?;
    let run_id = validate_run_id(run_id)?;

    let mut argv = vec![
        "client".to_owned(),
        "--url".to_owned(),
        url,
        "--token-file".to_owned(),
        token_file,
        "--run-id".to_owned(),
        run_id,
    ];
    if let Some(cursor) = last_event_id {
        argv.push("--last-event-id".to_owned());
        argv.push(cursor.to_string());
    }
    argv.push("events".to_owned());
    Ok(argv)
}

/// Validated `(project_root, cell_id)` for a runs listing: both or neither.
///
/// A half-specified scope would silently widen to "every run this host recorded", which is
/// exactly the guess the UI must never make, so it is refused here rather than upstream.
///
/// # Errors
/// Returns [`ReceptorError::InvalidScope`] for a relative root, an empty/over-long Cell id,
/// control characters, or a scope with only one side given.
pub fn validate_scope(
    project_root: Option<&str>,
    cell_id: Option<&str>,
) -> Result<Option<(String, String)>, ReceptorError> {
    match (project_root, cell_id) {
        (None, None) => Ok(None),
        (Some(root), Some(cell)) => {
            if root.is_empty() || cell.is_empty() {
                return Err(ReceptorError::InvalidScope("范围不得为空".to_owned()));
            }
            if !std::path::Path::new(root).is_absolute() {
                return Err(ReceptorError::InvalidScope(
                    "project_root 必须是绝对路径".to_owned(),
                ));
            }
            if root.chars().any(char::is_control) {
                return Err(ReceptorError::InvalidScope(
                    "project_root 不得包含控制字符".to_owned(),
                ));
            }
            // Trim would hide a stray newline or a pasted space in an identity; refuse it
            // so the caller sees the typo instead of an id that never matches the owner.
            if cell.chars().any(char::is_control) || cell.trim() != cell {
                return Err(ReceptorError::InvalidScope(
                    "cell_id 不得包含控制字符或首尾空白".to_owned(),
                ));
            }
            if cell.len() > 128
                || !cell
                    .chars()
                    .all(|ch| ch.is_alphanumeric() || matches!(ch, '-' | '_' | '.' | ':'))
            {
                return Err(ReceptorError::InvalidScope(
                    "cell_id 只允许字母、数字、- _ . : 且不超过 128 字符".to_owned(),
                ));
            }
            Ok(Some((root.to_owned(), cell.to_owned())))
        }
        _ => Err(ReceptorError::InvalidScope(
            "project_root 与 cell_id 必须同时给出".to_owned(),
        )),
    }
}

/// argv for `bh-receptor client … runs`, the listing a relaunched app uses to find its session.
///
/// # Errors
/// Propagates URL/token validation and [`validate_scope`]; a page size outside `1..=200`
/// is refused instead of clamped, because a silent clamp hides a UI bug.
pub fn runs_argv(
    url: &str,
    token_file: &str,
    project_root: Option<&str>,
    cell_id: Option<&str>,
    limit: u16,
) -> Result<Vec<String>, ReceptorError> {
    let url = validate_loopback_url(url)?;
    let token_file = validate_token_file(token_file)?;
    let scope = validate_scope(project_root, cell_id)?;
    if !(1..=200).contains(&limit) {
        return Err(ReceptorError::InvalidScope(format!(
            "limit 必须在 1..=200，收到 {limit}"
        )));
    }

    let mut argv = vec![
        "client".to_owned(),
        "--url".to_owned(),
        url,
        "--token-file".to_owned(),
        token_file,
        "--limit".to_owned(),
        limit.to_string(),
    ];
    if let Some((root, cell)) = scope {
        argv.push("--project-root".to_owned());
        argv.push(root);
        argv.push("--cell".to_owned());
        argv.push(cell);
    }
    argv.push("runs".to_owned());
    Ok(argv)
}

/// argv for `bh-receptor client … continue`: the body goes on stdin, never on the line.
///
/// # Errors
/// Propagates URL/token validation and rejects a conversation id or idempotency key that is
/// not a plain token — an id with a space or newline would be an argv injection, not a typo.
pub fn continue_argv(
    url: &str,
    token_file: &str,
    conversation_id: &str,
    idempotency_key: &str,
) -> Result<Vec<String>, ReceptorError> {
    let url = validate_loopback_url(url)?;
    let token_file = validate_token_file(token_file)?;
    let conversation = validate_tokenish(conversation_id, "conversation id")?;
    let key = validate_tokenish(idempotency_key, "idempotency key")?;
    Ok(vec![
        "client".to_owned(),
        "--url".to_owned(),
        url,
        "--token-file".to_owned(),
        token_file,
        "--idempotency-key".to_owned(),
        key,
        "continue".to_owned(),
        "--conversation-id".to_owned(),
        conversation,
    ])
}

/// argv for `bh-receptor client … start`: the body goes on stdin, never on the line.
///
/// `start` opens a *new* turn, so there is no conversation id to carry: the owner mints one and
/// returns it in the receipt. The idempotency key is what makes a double click land on the same
/// run instead of a second turn, so it is validated exactly like `continue`'s.
///
/// # Errors
/// Propagates URL/token validation and rejects an idempotency key that is not a plain token.
pub fn start_argv(
    url: &str,
    token_file: &str,
    idempotency_key: &str,
) -> Result<Vec<String>, ReceptorError> {
    let url = validate_loopback_url(url)?;
    let token_file = validate_token_file(token_file)?;
    let key = validate_tokenish(idempotency_key, "idempotency key")?;
    Ok(vec![
        "client".to_owned(),
        "--url".to_owned(),
        url,
        "--token-file".to_owned(),
        token_file,
        "--idempotency-key".to_owned(),
        key,
        "start".to_owned(),
    ])
}

/// A short opaque token that may travel on a command line.
fn validate_tokenish(value: &str, label: &str) -> Result<String, ReceptorError> {
    // Judge the value as given: trimming first would accept "conv\n" as "conv" and hide a
    // newline that only exists because something upstream is broken.
    if value.is_empty() {
        return Err(ReceptorError::InvalidRunId(format!("{label} 不能为空")));
    }
    if value.len() > 128 {
        return Err(ReceptorError::InvalidRunId(format!(
            "{label} 长度不得超过 128"
        )));
    }
    if !value
        .chars()
        .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.' | ':'))
    {
        return Err(ReceptorError::InvalidRunId(format!(
            "{label} 只允许字母、数字、- _ . :"
        )));
    }
    Ok(value.to_owned())
}

#[cfg(test)]
mod tests {
    use super::{
        continue_argv, events_argv, runs_argv, start_argv, validate_loopback_url, ReceptorError,
    };

    #[test]
    fn accepts_loopback_with_and_without_port() {
        assert_eq!(
            validate_loopback_url("http://127.0.0.1:8197").unwrap(),
            "http://127.0.0.1:8197"
        );
        assert_eq!(
            validate_loopback_url("http://localhost").unwrap(),
            "http://localhost"
        );
        assert_eq!(
            validate_loopback_url("http://[::1]:8197").unwrap(),
            "http://[::1]:8197"
        );
    }

    #[test]
    fn refuses_non_loopback_and_https_and_paths() {
        for url in [
            "https://127.0.0.1:8197",
            "http://example.invalid:8197",
            "http://127.0.0.1:8197/v1/events",
            "http://user:pw@127.0.0.1:8197",
            "http://127.0.0.1:0",
            "http://127.0.0.1:99999",
            "ftp://127.0.0.1",
        ] {
            assert!(validate_loopback_url(url).is_err(), "{url} must be refused");
        }
    }

    #[test]
    fn builds_argv_with_options_before_the_subcommand() {
        let argv =
            events_argv("http://127.0.0.1:8197", "/srv/owner/token", "run-7", None).expect("argv");
        assert_eq!(
            argv,
            vec![
                "client",
                "--url",
                "http://127.0.0.1:8197",
                "--token-file",
                "/srv/owner/token",
                "--run-id",
                "run-7",
                "events",
            ]
        );
    }

    #[test]
    fn appends_the_resume_cursor_only_when_known() {
        let argv = events_argv(
            "http://127.0.0.1:8197",
            "/srv/owner/token",
            "run-7",
            Some(42),
        )
        .expect("argv");
        assert_eq!(&argv[argv.len() - 3..], ["--last-event-id", "42", "events"]);
    }

    #[test]
    fn runs_argv_carries_the_scope_the_caller_actually_opened() {
        // `project_root` is the local workspace, so it has to be absolute on *this* machine:
        // `/srv/project` is relative on Windows and `validate_scope` refuses it there.
        let project_root = std::env::temp_dir().to_string_lossy().into_owned();
        let argv = runs_argv(
            "http://127.0.0.1:8197",
            "/srv/owner/token",
            Some(&project_root),
            Some("cell-a"),
            20,
        )
        .expect("argv");
        assert_eq!(
            &argv[argv.len() - 5..],
            [
                "--project-root",
                project_root.as_str(),
                "--cell",
                "cell-a",
                "runs"
            ]
        );
        assert!(argv.contains(&"--limit".to_owned()));

        let unscoped =
            runs_argv("http://127.0.0.1:8197", "/srv/owner/token", None, None, 5).expect("argv");
        assert_eq!(unscoped.last().map(String::as_str), Some("runs"));
        assert!(!unscoped.iter().any(|item| item == "--cell"));
    }

    #[test]
    fn runs_argv_refuses_half_a_scope_and_bad_pages() {
        for (root, cell) in [
            (Some("/srv/project"), None),
            (None, Some("cell-a")),
            (Some("relative/project"), Some("cell-a")),
            (Some("/srv/project"), Some("cell a")),
            (Some("/srv/project"), Some("cell-a\n")),
        ] {
            assert!(
                matches!(
                    runs_argv("http://127.0.0.1:8197", "/srv/owner/token", root, cell, 20),
                    Err(ReceptorError::InvalidScope(_))
                ),
                "{root:?} / {cell:?} must be refused"
            );
        }
        for limit in [0_u16, 201] {
            assert!(matches!(
                runs_argv(
                    "http://127.0.0.1:8197",
                    "/srv/owner/token",
                    None,
                    None,
                    limit
                ),
                Err(ReceptorError::InvalidScope(_))
            ));
        }
    }

    #[test]
    fn continue_argv_puts_the_subcommand_after_its_options() {
        let argv = continue_argv(
            "http://127.0.0.1:8197",
            "/srv/owner/token",
            "conv-abc",
            "0b6f5b0e-1c1a-4c6d-9d1e-3f2a5c4b7d90",
        )
        .expect("argv");
        assert_eq!(argv.last().map(String::as_str), Some("conv-abc"));
        assert_eq!(
            &argv[argv.len() - 3..],
            ["continue", "--conversation-id", "conv-abc"]
        );
        assert!(argv.contains(&"--idempotency-key".to_owned()));
    }

    #[test]
    fn continue_argv_refuses_tokens_that_could_inject_argv() {
        for (conv, key) in [
            ("conv abc", "k"),
            ("conv\n", "k"),
            ("", "k"),
            ("conv-1", ""),
            ("conv-1", "key; rm -rf /"),
        ] {
            assert!(
                matches!(
                    continue_argv("http://127.0.0.1:8197", "/srv/owner/token", conv, key),
                    Err(ReceptorError::InvalidRunId(_))
                ),
                "{conv:?} / {key:?} must be refused"
            );
        }
    }

    #[test]
    fn start_argv_carries_the_key_before_the_subcommand() {
        let argv = start_argv(
            "http://127.0.0.1:8197",
            "/srv/owner/token",
            "3f2a5c4b7d90-1c1a-4c6d",
        )
        .expect("argv");
        assert_eq!(argv.last().map(String::as_str), Some("start"));
        // `start` opens a new turn: no conversation id may be invented by the client.
        assert!(!argv.iter().any(|part| part == "--conversation-id"));
        let key_at = argv
            .iter()
            .position(|part| part == "--idempotency-key")
            .expect("key flag");
        assert_eq!(argv[key_at + 1], "3f2a5c4b7d90-1c1a-4c6d");
    }

    #[test]
    fn start_argv_refuses_a_key_that_could_inject_argv() {
        for key in ["", "k k", "key; rm -rf /", "key\n"] {
            assert!(
                matches!(
                    start_argv("http://127.0.0.1:8197", "/srv/owner/token", key),
                    Err(ReceptorError::InvalidRunId(_))
                ),
                "{key:?} must be refused"
            );
        }
    }

    #[test]
    fn rejects_unsafe_run_ids_and_token_paths() {
        assert!(matches!(
            events_argv("http://127.0.0.1:8197", "token", "run-7", None),
            Err(ReceptorError::InvalidTokenFile(_))
        ));
        assert!(matches!(
            events_argv(
                "http://127.0.0.1:8197",
                "/srv/owner/../etc/token",
                "run-7",
                None
            ),
            Err(ReceptorError::InvalidTokenFile(_))
        ));
        assert!(matches!(
            events_argv(
                "http://127.0.0.1:8197",
                "/srv/owner/token",
                "run 7; rm -rf /",
                None
            ),
            Err(ReceptorError::InvalidRunId(_))
        ));
    }
}

/// argv for `bh-receptor client … interrupt --run-id <id>`.
///
/// Interrupt is the only way the shell may stop a live turn: it asks the owner to cancel, it
/// never kills a process. The run id goes through the same validator as `events`.
///
/// # Errors
/// Propagates URL/token validation and rejects a run id that is not a plain token.
pub fn interrupt_argv(
    url: &str,
    token_file: &str,
    run_id: &str,
) -> Result<Vec<String>, ReceptorError> {
    let url = validate_loopback_url(url)?;
    let token_file = validate_token_file(token_file)?;
    let run = validate_run_id(run_id)?;
    Ok(vec![
        "client".to_owned(),
        "--url".to_owned(),
        url,
        "--token-file".to_owned(),
        token_file,
        "--run-id".to_owned(),
        run,
        "interrupt".to_owned(),
    ])
}

/// argv for `bh-receptor client … ledger --conversation-id <id>`.
///
/// The Ledger is the only durable record of a conversation: switching back to a session
/// replays it instead of trusting whatever the renderer still remembers.
///
/// # Errors
/// Propagates URL/token validation and rejects a conversation id that is not a plain token.
pub fn ledger_argv(
    url: &str,
    token_file: &str,
    conversation_id: &str,
) -> Result<Vec<String>, ReceptorError> {
    let url = validate_loopback_url(url)?;
    let token_file = validate_token_file(token_file)?;
    let conversation = validate_tokenish(conversation_id, "conversation id")?;
    Ok(vec![
        "client".to_owned(),
        "--url".to_owned(),
        url,
        "--token-file".to_owned(),
        token_file,
        "--conversation-id".to_owned(),
        conversation,
        "ledger".to_owned(),
    ])
}

#[cfg(test)]
mod interrupt_ledger_tests {
    use super::*;

    #[test]
    fn interrupt_argv_carries_the_run_and_no_shell_string() {
        let argv = interrupt_argv("http://127.0.0.1:8943", "/tmp/token", "run-1").expect("valid");
        assert_eq!(argv.last().expect("command"), "interrupt");
        assert!(argv.contains(&"run-1".to_owned()));
        assert!(interrupt_argv("http://127.0.0.1:8943", "/tmp/token", "run 1").is_err());
    }

    #[test]
    fn ledger_argv_carries_the_conversation() {
        let argv = ledger_argv("http://127.0.0.1:8943", "/tmp/token", "conv-1").expect("valid");
        assert_eq!(argv.last().expect("command"), "ledger");
        assert!(argv.contains(&"conv-1".to_owned()));
        assert!(ledger_argv("http://127.0.0.1:8943", "/tmp/token", "").is_err());
    }
}
