//! Local Receptor sidecar: the model-route file, the owner-private ledger, and the
//! `bh-receptor serve` plan the desktop shell spawns.
//!
//! Everything here is GUI-free so the argv, the permission bits and the URL validation can be
//! unit-tested on a headless host. The shell owns only the child process handle.
//!
//! Three boundaries matter and are enforced here rather than in the UI:
//! * the route file and the API key are **owner-private** (`0700` dir / `0600` file) and live
//!   outside the research workspace, which is what `bioharness_model_api` refuses to relax;
//! * the ledger must sit inside an owner-private directory or the Receptor refuses to start;
//! * the service stays **loopback-only** — there is no option to bind elsewhere.

use std::net::{Ipv4Addr, SocketAddrV4, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use crate::receptor::BH_RECEPTOR;

/// Where the route file and the API key live, plus the ledger's owner.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ModelConfig {
    /// Directory holding both files. Must be owner-private.
    pub dir: PathBuf,
    /// `model-routes.toml`.
    pub routes: PathBuf,
    /// The API key the route file points at.
    pub key: PathBuf,
}

/// A spawn plan for one local Receptor service.
#[derive(Debug, Clone)]
pub struct SidecarPlan {
    pub argv: Vec<String>,
    pub port: u16,
    pub url: String,
    pub token_file: PathBuf,
    pub ledger: PathBuf,
    pub routes: PathBuf,
}

/// Resolve the two config paths under `dir`, creating `dir` with `0700`.
///
/// # Errors
/// Returns the OS error as a readable string; a config directory that cannot be made
/// owner-private is a hard failure, never a silent fallback to a world-readable one.
pub fn model_config(dir: &Path) -> Result<ModelConfig, String> {
    std::fs::create_dir_all(dir).map_err(|error| format!("无法创建模型配置目录：{error}"))?;
    restrict_dir(dir)?;
    Ok(ModelConfig {
        dir: dir.to_path_buf(),
        routes: dir.join("model-routes.toml"),
        key: dir.join("api-key"),
    })
}

/// Reject a base URL that would leak the key or leave the loopback/HTTPS boundary.
///
/// # Errors
/// Returns the reason verbatim so the form can show it.
pub fn validate_base_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("模型地址不能为空".to_owned());
    }
    if trimmed.contains('@') {
        return Err("模型地址不能包含账号密码".to_owned());
    }
    let lower = trimmed.to_ascii_lowercase();
    let loopback = lower.starts_with("http://127.0.0.1")
        || lower.starts_with("http://localhost")
        || lower.starts_with("http://[::1]");
    if !(lower.starts_with("https://") || loopback) {
        return Err("模型地址必须是 https://，或本机 http://127.0.0.1".to_owned());
    }
    if trimmed.ends_with('/') && trimmed.len() > "https://".len() {
        return Ok(trimmed.trim_end_matches('/').to_owned());
    }
    Ok(trimmed.to_owned())
}

/// Escape one value so it can sit inside a TOML basic string.
///
/// A Windows owner path is backslash-heavy (`C:\Users\owner\...\api-key`) and TOML reads `\U`
/// as an escape, so the route file the shell wrote there was rejected as invalid TOML and the
/// Receptor refused to start. Doubling the separator keeps the path byte-identical once TOML
/// decodes it, without switching the file to literal-string quoting.
fn escape_toml_string(value: &str) -> String {
    let mut out = String::with_capacity(value.len() + 8);
    for ch in value.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            _ => out.push(ch),
        }
    }
    out
}

/// Render the owner route file for one OpenAI-compatible chat route.
#[must_use]
pub fn render_routes(base_url: &str, model: &str, key_path: &Path, max_retries: u32) -> String {
    format!(
        "schema_version = 1\n\n[routes.default]\nkind = \"chat\"\nprotocol = \"openai\"\n\
         model = \"{model}\"\nbase_url = \"{base_url}\"\napi_key_file = \"{key}\"\n\
         limits = {{ timeout = 120, max_retries = {max_retries} }}\n",
        model = escape_toml_string(model),
        base_url = escape_toml_string(base_url),
        key = escape_toml_string(&key_path.display().to_string()),
        max_retries = max_retries
    )
}

/// Write the key first, then the route file, both owner-private.
///
/// # Errors
/// Any I/O failure is reported verbatim; a partially written pair is worse than a refusal, so
/// the key is written before the file that references it and both are chmod-ed on creation.
pub fn write_model_config(
    config: &ModelConfig,
    base_url: &str,
    model: &str,
    api_key: &str,
    max_retries: u32,
) -> Result<(), String> {
    let base_url = validate_base_url(base_url)?;
    let model = model.trim();
    if model.is_empty() {
        return Err("模型名称不能为空".to_owned());
    }
    let api_key = api_key.trim();
    if api_key.is_empty() {
        return Err("API key 不能为空".to_owned());
    }
    write_private(&config.key, api_key.as_bytes())?;
    let routes = render_routes(&base_url, model, &config.key, max_retries);
    write_private(&config.routes, routes.as_bytes())?;
    Ok(())
}

/// Read back the model name and base URL so the form can show what is configured.
///
/// Deliberately a tiny hand parse: the route file is one table we generated, and pulling a TOML
/// parser into the shell for two fields would be the only reason to have one.
#[must_use]
pub fn read_model_config(config: &ModelConfig) -> Option<(String, String)> {
    let text = std::fs::read_to_string(&config.routes).ok()?;
    let field = |name: &str| {
        text.lines()
            .find_map(|line| line.trim().strip_prefix(name))
            .and_then(|rest| rest.trim_start().strip_prefix('='))
            .map(|value| value.trim().trim_matches('"').to_owned())
    };
    Some((field("model")?, field("base_url")?))
}

/// Ask the OS for a free loopback port.
///
/// # Errors
/// Returns the bind error; there is no fixed-port fallback because a busy default port would
/// look like a broken service.
pub fn pick_port() -> Result<u16, String> {
    let listener = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0))
        .map_err(|error| format!("无法分配本地端口：{error}"))?;
    let port = listener
        .local_addr()
        .map_err(|error| format!("无法读取本地端口：{error}"))?
        .port();
    drop(listener);
    Ok(port)
}

/// Plan `bh-receptor serve` for one workspace.
///
/// Creates the workspace ledger directory owner-private and mints the bearer token the UI will
/// also need; both are inside `.bioharness/`, next to the ledger the Core owns.
///
/// # Errors
/// Fails when the workspace is not a directory, the ledger directory cannot be made
/// owner-private, or the token cannot be written.
pub fn plan_sidecar(
    bin_dir: Option<&Path>,
    workspace: &Path,
    config: &ModelConfig,
    port: u16,
) -> Result<SidecarPlan, String> {
    plan_sidecar_with_direct(bin_dir, workspace, config, port, None)
}

/// Same plan, optionally serving a bound remote root through `--direct-profile`.
///
/// The profile path is passed as an owner-private file the caller already wrote; nothing here
/// reads or authors it, so the grant stays the binding's grant (see `binding::direct_profile`).
///
/// # Errors
/// As [`plan_sidecar`], plus a direct profile that is missing or group/world-readable.
pub fn plan_sidecar_with_direct(
    bin_dir: Option<&Path>,
    workspace: &Path,
    config: &ModelConfig,
    port: u16,
    direct: Option<&Path>,
) -> Result<SidecarPlan, String> {
    if !workspace.is_dir() {
        return Err(format!("工作区不存在：{}", workspace.display()));
    }
    let state = workspace.join(".bioharness");
    std::fs::create_dir_all(&state).map_err(|error| format!("无法创建状态目录：{error}"))?;
    restrict_dir(&state)?;

    let token_file = state.join("receptor.token");
    if !token_file.is_file() {
        write_private(&token_file, format!("{}\n", bearer_token()).as_bytes())?;
    }
    let ledger = state.join("ledger.sqlite");

    let binary = match bin_dir {
        Some(dir) => dir.join(exe_name("bh-receptor")),
        None => PathBuf::from(exe_name("bh-receptor")),
    };
    if let Some(path) = direct {
        if !path.is_file() {
            return Err(format!("Direct 配置不存在：{}", path.display()));
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(path)
                .map_err(|error| format!("无法读取 Direct 配置权限：{error}"))?
                .permissions()
                .mode();
            if mode & 0o077 != 0 {
                return Err(format!(
                    "Direct 配置必须是属主私有（0600）：{} 当前 {:o}",
                    path.display(),
                    mode & 0o777
                ));
            }
        }
    }
    let argv = vec![
        binary.to_string_lossy().to_string(),
        "serve".to_owned(),
        "--routes".to_owned(),
        config.routes.to_string_lossy().to_string(),
        "--ledger".to_owned(),
        ledger.to_string_lossy().to_string(),
        "--token-file".to_owned(),
        token_file.to_string_lossy().to_string(),
        "--port".to_owned(),
        port.to_string(),
    ];
    let mut argv = argv;
    if let Some(path) = direct {
        argv.push("--direct-profile".to_owned());
        argv.push(path.to_string_lossy().to_string());
    }
    Ok(SidecarPlan {
        argv,
        port,
        url: format!("http://127.0.0.1:{port}"),
        token_file,
        ledger,
        routes: config.routes.clone(),
    })
}

/// Block until the service accepts a loopback connection, or the budget runs out.
///
/// # Errors
/// Returns a readable timeout; a port that never opens is reported, never assumed.
pub fn wait_until_listening(port: u16, budget: Duration) -> Result<(), String> {
    let deadline = Instant::now() + budget;
    let target = SocketAddrV4::new(Ipv4Addr::LOCALHOST, port);
    while Instant::now() < deadline {
        if TcpStream::connect_timeout(&target.into(), Duration::from_millis(200)).is_ok() {
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    Err(format!("Receptor 未在 {}s 内监听 127.0.0.1:{port}", budget.as_secs()))
}

/// `bh-receptor` on the current platform.
#[must_use]
pub fn exe_name(program: &str) -> String {
    if cfg!(windows) {
        format!("{program}.exe")
    } else {
        program.to_owned()
    }
}

/// A bearer token with 256 bits from the OS.
#[must_use]
pub fn bearer_token() -> String {
    format!(
        "{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple()
    )
}

/// Write bytes with `0600`, creating the file if needed.
fn write_private(path: &Path, bytes: &[u8]) -> Result<(), String> {
    use std::io::Write;
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options
        .open(path)
        .map_err(|error| format!("无法写入 {}：{error}", path.display()))?;
    file.write_all(bytes)
        .map_err(|error| format!("无法写入 {}：{error}", path.display()))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

/// `chmod 0700` on POSIX; a no-op on Windows, where the profile ACL already carries the
/// owner-only guarantee and the Receptor's own check is ACL-based there.
fn restrict_dir(dir: &Path) -> Result<(), String> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(dir)
            .map_err(|error| format!("无法读取 {}：{error}", dir.display()))?
            .permissions()
            .mode()
            & 0o777;
        if mode != 0o700 {
            std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700))
                .map_err(|error| format!("无法收紧 {} 的权限：{error}", dir.display()))?;
        }
    }
    #[cfg(not(unix))]
    let _ = dir;
    Ok(())
}

/// The env var `bioharness_model_api` reads when no path is passed explicitly.
pub const ROUTES_ENV: &str = "BIOHARNESS_MODEL_ROUTES";

/// The program the plan spawns, for callers that only need the allowlist entry.
pub const SIDECAR_PROGRAM: &str = BH_RECEPTOR;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base_url_rejects_cleartext_remote_and_credentials() {
        assert!(validate_base_url("http://api.example.com/v1").is_err());
        assert!(validate_base_url("https://user:pass@api.example.com/v1").is_err());
        assert!(validate_base_url("  ").is_err());
    }

    #[test]
    fn base_url_accepts_https_and_loopback() {
        assert_eq!(
            validate_base_url("https://api.example.com/v1/").unwrap(),
            "https://api.example.com/v1"
        );
        assert_eq!(
            validate_base_url("http://127.0.0.1:8000/v1").unwrap(),
            "http://127.0.0.1:8000/v1"
        );
    }

    #[test]
    fn a_direct_profile_becomes_a_serve_flag() {
        let workspace = std::env::temp_dir().join(format!("bh-sidecar-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&workspace).unwrap();
        let config = model_config(&workspace).unwrap();
        write_model_config(&config, "https://api.example.com/v1", "m", "sk-x", 2).unwrap();
        let direct = workspace.join("direct.json");
        std::fs::write(&direct, "{}").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&direct, std::fs::Permissions::from_mode(0o600)).unwrap();
        }
        let plan = plan_sidecar_with_direct(None, &workspace, &config, 8765, Some(&direct)).unwrap();
        let flag = plan.argv.iter().position(|argument| argument == "--direct-profile");
        assert_eq!(flag.map(|index| plan.argv[index + 1].clone()), Some(direct.display().to_string()));
        std::fs::remove_dir_all(&workspace).ok();
    }

    #[cfg(unix)]
    #[test]
    fn a_world_readable_direct_profile_is_refused() {
        let workspace = std::env::temp_dir().join(format!("bh-sidecar-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&workspace).unwrap();
        let config = model_config(&workspace).unwrap();
        write_model_config(&config, "https://api.example.com/v1", "m", "sk-x", 2).unwrap();
        let direct = workspace.join("direct.json");
        std::fs::write(&direct, "{}").unwrap();
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&direct, std::fs::Permissions::from_mode(0o644)).unwrap();
        }
        let refused = plan_sidecar_with_direct(None, &workspace, &config, 8765, Some(&direct));
        assert!(refused.unwrap_err().contains("属主私有"));
        std::fs::remove_dir_all(&workspace).ok();
    }

    #[test]
    fn routes_file_round_trips_model_and_base_url() {
        let dir = std::env::temp_dir().join(format!("bh-sidecar-{}", uuid::Uuid::new_v4()));
        let config = model_config(&dir).unwrap();
        write_model_config(&config, "https://api.example.com/v1", "gpt-4o-mini", "sk-x", 2).unwrap();
        let (model, base_url) = read_model_config(&config).unwrap();
        assert_eq!(model, "gpt-4o-mini");
        assert_eq!(base_url, "https://api.example.com/v1");
        let rendered = std::fs::read_to_string(&config.routes).unwrap();
        assert!(rendered.contains(&escape_toml_string(&config.key.display().to_string())));
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn routes_file_escapes_windows_owner_paths() {
        let rendered = render_routes(
            "https://api.example.com/v1",
            "gpt-4o-mini",
            Path::new(r"C:\Users\owner\app\model\api-key"),
            2,
        );
        assert!(rendered.contains(r#"api_key_file = "C:\\Users\\owner\\app\\model\\api-key""#));
        // A POSIX owner path carries no separator to escape, so the file is unchanged there.
        let posix = render_routes(
            "https://api.example.com/v1",
            "gpt-4o-mini",
            Path::new("/home/owner/app/model/api-key"),
            2,
        );
        assert!(!posix.contains('\\'));
        assert!(posix.contains(r#"api_key_file = "/home/owner/app/model/api-key""#));
    }

    #[test]
    fn plan_keeps_the_service_loopback() {
        let root = std::env::temp_dir().join(format!("bh-plan-{}", uuid::Uuid::new_v4()));
        let workspace = root.join("ws");
        std::fs::create_dir_all(&workspace).unwrap();
        let config = model_config(&root.join("cfg")).unwrap();
        let plan = plan_sidecar(None, &workspace, &config, 8765).unwrap();
        assert_eq!(plan.url, "http://127.0.0.1:8765");
        assert!(plan.argv.contains(&"serve".to_owned()));
        assert!(plan.argv.iter().any(|arg| arg == "--token-file"));
        assert!(plan.token_file.starts_with(&workspace));
        std::fs::remove_dir_all(&root).ok();
    }
}
