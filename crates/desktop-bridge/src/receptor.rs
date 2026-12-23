//! Receptor loopback client argv: the read-only event path.
//!
//! The desktop never talks HTTP to the owner itself. It runs `bh-receptor client …` on the
//! host — over the same allowlisted SSH channel as everything else — and parses the
//! `text/event-stream` that command prints. That keeps the owner's own token handling and
//! loopback-only rule in the owner, and keeps a single auditable transport in the bridge.

use std::fmt;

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
}

impl fmt::Display for ReceptorError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidUrl(detail) => {
                write!(f, "Receptor 地址不合法（只允许 loopback http）：{detail}")
            }
            Self::InvalidTokenFile(detail) => write!(f, "token 文件路径不合法：{detail}"),
            Self::InvalidRunId(detail) => write!(f, "run id 不合法：{detail}"),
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
    if !trimmed.starts_with('/') {
        return Err(ReceptorError::InvalidTokenFile("必须是绝对路径".to_owned()));
    }
    if trimmed.split('/').any(|segment| segment == "..") {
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

#[cfg(test)]
mod tests {
    use super::{events_argv, validate_loopback_url, ReceptorError};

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
