//! Receptor intake custody. A single client-side pending pointer per owner, not a
//! run ledger. Store no prompt or credential; the existing owner Ledger decides
//! acceptance, whether a receipt exists, and the current run state.
use super::{owner_argv, owner_http_status, owner_refusal, runner};
use desktop_bridge::{
    receipt_argv, sha256_hex, start_argv, continue_argv, turn_operation_id,
    ConnectionProfile, Transport, BH_RECEPTOR,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::BTreeMap,
    io::Write,
    path::{Path, PathBuf},
    sync::Mutex,
    time::Duration,
};
use tauri::Manager;

// The shell has one main window. Serialise changes to its client pointer, not
// scientific jobs; accepted jobs keep running independently in Receptor.
static INTAKE: Mutex<()> = Mutex::new(());

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct PendingTurn {
    key: String,
    body_sha256: String,
    // All original routing fields, NOT user_message.
    context: Value,
    routes_sha256: String,
    ledger_id: String,
}

// All current Desktop intake fields are flat strings. Sort explicitly even if
// another dependency enables serde_json's preserve_order feature.
fn body_digest(body: &Value) -> Result<String, String> {
    let object = body.as_object().ok_or("无效的提交请求")?;
    let sorted: BTreeMap<_, _> = object.iter().collect();
    let bytes = serde_json::to_vec(&sorted).map_err(|e| e.to_string())?;
    Ok(sha256_hex(&bytes))
}

fn pending_for(key: String, body: &Value, routes_sha256: String, ledger_id: String)
    -> Result<PendingTurn, String>
{
    let mut context = body.clone();
    let _ = context.as_object_mut().ok_or("无效的提交请求")?.remove("user_message");
    Ok(PendingTurn { key, body_sha256: body_digest(body)?, context, routes_sha256, ledger_id })
}

fn retry_body(prior: &PendingTurn, expected_key: Option<&str>, text: String) -> Result<Value, String> {
    if expected_key != Some(prior.key.as_str()) {
        return Err("待对账提交已变化；重新查询后再决定".to_owned());
    }
    let mut body = prior.context.clone();
    body["user_message"] = json!(text);
    if prior.body_sha256 != body_digest(&body)? {
        return Err("原提交内容不一致；请重新输入原消息".to_owned());
    }
    Ok(body)
}

fn pointer_path(
    app: &tauri::AppHandle, profile: &ConnectionProfile, url: &str, token_file: &str,
) -> Result<PathBuf, String> {
    let _ = receipt_argv(url, token_file, "validate").map_err(|e| e.to_string())?;
    // Managed local sidecars pick a NEW port on restart, but their token path
    // identifies their workspace. Remote loopback origins stay explicitly pinned.
    let owner = if profile.transport == Transport::Local {
        json!(["local", token_file.trim()])
    } else {
        json!(["ssh", profile.ssh_destination(), profile.ssh_port, url.trim(), token_file.trim()])
    };
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("turn-reconcile");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join(format!("{}.json", sha256_hex(owner.to_string().as_bytes()))))
}

fn read_pointer(path: &Path) -> Result<Option<PendingTurn>, String> {
    match std::fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes).map(Some).map_err(|e| {
            format!("待对账提交记录损坏；禁止新提交：{e}")
        }),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

fn write_pointer(path: &Path, pending: &PendingTurn) -> Result<(), String> {
    let bytes = serde_json::to_vec(pending).map_err(|e| e.to_string())?;
    let temp = path.with_extension("tmp");
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    {
        let mut file = options.open(&temp).map_err(|e| e.to_string())?;
        file.write_all(&bytes).map_err(|e| e.to_string())?;
        file.sync_all().map_err(|e| e.to_string())?;
    }
    std::fs::rename(&temp, path).map_err(|e| e.to_string())?;
    #[cfg(unix)]
    if let Some(parent) = path.parent() {
        std::fs::File::open(parent).and_then(|dir| dir.sync_all()).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn read_owner(profile: &ConnectionProfile, args: &[String]) -> Result<Value, String> {
    let argv = owner_argv(profile, BH_RECEPTOR, args)?;
    let reply = runner::run_program_with_stdin(&argv, "", Duration::from_secs(30))?;
    if reply.timed_out {
        return Err("未能核对 owner 回执；禁止盲目重试".to_owned());
    }
    serde_json::from_str(&reply.stdout).map_err(|_| owner_refusal(&reply.stdout))
}

fn receipt(
    profile: &ConnectionProfile, url: &str, token_file: &str, key: &str,
) -> Result<Value, String> {
    let args = receipt_argv(url, token_file, key).map_err(|e| e.to_string())?;
    let value = read_owner(profile, &args)?;
    for field in ["ledger_id", "routes_sha256"] {
        if !value[field].as_str().is_some_and(|id|
            id.len() == 64 && id.bytes().all(|b| b.is_ascii_hexdigit())) {
            return Err(format!("owner 未公布有效 {field}；禁止提交"));
        }
    }
    match value["intake_state"].as_str() {
        Some("ABSENT" | "PENDING" | "FAILED") => Ok(value),
        Some("STARTED") if valid_ident(&value, "run_id") && valid_ident(&value, "conversation_id")
            && value["run_state"].is_string() => Ok(value),
        _ => Err("owner 回执格式不明；禁止新提交".to_owned()),
    }
}

fn verify_ledger(prior: &PendingTurn, status: &Value) -> Result<(), String> {
    if status["ledger_id"] == prior.ledger_id.as_str() {
        Ok(())
    } else {
        Err("当前 owner Ledger 与原提交不同；禁止重放或清除待对账指针".to_owned())
    }
}

fn valid_ident(value: &Value, field: &str) -> bool {
    value[field].as_str().is_some_and(|id| desktop_bridge::receptor::validate_run_id(id).is_ok())
}

fn accepted(mut receipt: Value) -> Result<String, String> {
    receipt["state"] = json!("accepted");
    receipt["duplicate"] = json!(true);
    serde_json::to_string(&receipt).map_err(|e| e.to_string())
}

fn intake_args(url: &str, token_file: &str, key: &str, body: &Value) -> Result<Vec<String>, String> {
    if let Some(conv) = body["conversation_id"].as_str() {
        continue_argv(url, token_file, conv, key)
    } else {
        start_argv(url, token_file, key)
    }.map_err(|e| e.to_string())
}

fn dispatch(
    profile: &ConnectionProfile, url: &str, token_file: &str, path: &Path,
    pending: &PendingTurn, body: &Value,
) -> Result<String, String> {
    let args = intake_args(url, token_file, &pending.key, body)?;
    let argv = owner_argv(profile, BH_RECEPTOR, &args)?;
    let output = runner::run_program_with_stdin(&argv, &body.to_string(), Duration::from_secs(180))?;
    if output.timed_out {
        return Err("受理结果未知；请先查询原提交回执，禁止重新开始".to_owned());
    }
    if let Ok(value) = serde_json::from_str::<Value>(&output.stdout) {
        if value["state"] == "accepted" && valid_ident(&value, "run_id")
            && valid_ident(&value, "conversation_id") {
            // Keep the pointer even after ACK: a crash before renderer receives
            // this return value must still allow exact read-only recovery.
            return Ok(value.to_string());
        }
    }
    // An explicit HTTP rejection + an authoritative ABSENT proves this
    // particular intake never reserved a key. Transport errors alone do not.
    if owner_http_status(&output.stdout).is_some_and(|s|
        ["400", "401", "403", "404", "409"].iter().any(|code| s.starts_with(*code))) {
        if let Ok(status) = receipt(profile, url, token_file, &pending.key) {
            verify_ledger(pending, &status)?;
            match status["intake_state"].as_str() {
                Some("ABSENT") => {
                    std::fs::remove_file(path).map_err(|e| e.to_string())?;
                }
                Some("PENDING" | "FAILED") => {
                    return Err(format!("原提交状态 {}；owner 受理结果待对账，禁止重放",
                        status["intake_state"]));
                }
                _ => {}
            }
        }
    }
    Err(owner_refusal(&output.stdout))
}

pub(super) fn submit(
    app: &tauri::AppHandle, profile: &ConnectionProfile, url: &str, token_file: &str,
    submission_id: &str, body: &Value,
) -> Result<String, String> {
    let _guard = INTAKE.try_lock().map_err(|_| "正在提交或核对回执，请勿重复点击")?;
    let key = turn_operation_id(submission_id).map_err(str::to_owned)?;
    // Reject malformed argv before creating the pending pointer.
    let _ = intake_args(url, token_file, &key, body)?;
    let digest = body_digest(body)?;
    let path = pointer_path(app, profile, url, token_file)?;
    if let Some(prior) = read_pointer(&path)? {
        let status = receipt(profile, url, token_file, &prior.key)?;
        verify_ledger(&prior, &status)?;
        if prior.key == key {
            if prior.body_sha256 != digest {
                return Err("同一次提交的内容或目标已变化；拒绝".to_owned());
            }
            if status["intake_state"] == "STARTED" {
                return accepted(status);
            }
            // Explicit retry, not a fresh submit. Never auto-retry PENDING/FAILED.
            return retry_exact(profile, url, token_file, &path, &prior, body, status);
        }
        if status["intake_state"] != "STARTED" {
            return Err("上一次提交尚未核对；先查询回执或重试原提交".to_owned());
        }
    }
    // Capability probe on the exact owner, before creating a pointer or POST.
    let probe = receipt(profile, url, token_file, &key)?;
    if probe["intake_state"] != "ABSENT" {
        return Err("提交 ID 已存在；拒绝作为新提交使用".to_owned());
    }
    let pending = pending_for(key, body,
        probe["routes_sha256"].as_str().ok_or("模型路由摘要缺失")?.to_owned(),
        probe["ledger_id"].as_str().ok_or("Ledger 身份缺失")?.to_owned())?;
    write_pointer(&path, &pending)?;
    dispatch(profile, url, token_file, &path, &pending, body)
}

fn retry_exact(
    profile: &ConnectionProfile, url: &str, token_file: &str, path: &Path,
    prior: &PendingTurn, body: &Value, status: Value,
) -> Result<String, String> {
    if status["intake_state"] != "ABSENT" {
        return Err(format!("原提交状态 {}，需 owner 对账，禁止重放", status["intake_state"]));
    }
    if prior.body_sha256 != body_digest(body)? {
        return Err("原提交内容不一致；请重新输入原消息，目标和路由不得变化".to_owned());
    }
    if status["routes_sha256"] != prior.routes_sha256.as_str() {
        return Err("模型路由已变化；不得将原提交当成新模型请求重试，请先对账".to_owned());
    }
    dispatch(profile, url, token_file, path, prior, body)
}

/// No retry_message means read only, even for ABSENT. A retry must be explicit,
/// re-enter the identical original message and use its pinned routing context.
pub(super) fn recover(
    app: &tauri::AppHandle, profile: &ConnectionProfile, url: &str, token_file: &str,
    retry_message: Option<String>, expected_key: Option<String>,
) -> Result<String, String> {
    let _guard = INTAKE.try_lock().map_err(|_| "正在提交或核对回执，请勿重复点击")?;
    let path = pointer_path(app, profile, url, token_file)?;
    let Some(prior) = read_pointer(&path)? else {
        return Ok(json!({"intake_state":"NONE"}).to_string());
    };
    let mut status = receipt(profile, url, token_file, &prior.key)?;
    verify_ledger(&prior, &status)?;
    if let Some(text) = retry_message {
        let body = retry_body(&prior, expected_key.as_deref(), text)?;
        if status["intake_state"] != "STARTED" {
            // Return the accepted intake even if the subsequent status read fails.
            let raw = retry_exact(profile, url, token_file, &path, &prior, &body, status)?;
            status = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
            status["intake_state"] = json!("STARTED");
        }
    }
    status["submission_key"] = json!(prior.key);
    status["context"] = prior.context;
    Ok(status.to_string())
}

#[cfg(test)]
mod tests {
    use super::{body_digest, pending_for, retry_body, verify_ledger, PendingTurn};
    use serde_json::json;

    #[test]
    fn pending_pointer_keeps_target_not_prompt_and_round_trips() {
        let body = json!({"mode":"research","route":"route-a","project_root":"/synthetic",
            "cell_id":"cell-a","user_message":"confidential synthetic prompt"});
        let saved = pending_for("key-a".to_owned(), &body, "routes-a".to_owned(), "ledger-a".to_owned()).unwrap();
        let raw = serde_json::to_string(&saved).unwrap();
        assert!(!raw.contains("confidential synthetic prompt"));
        assert!(!raw.contains("user_message"));
        let restored: PendingTurn = serde_json::from_str(&raw).unwrap();
        let exact = retry_body(&restored, Some("key-a"), "confidential synthetic prompt".to_owned()).unwrap();
        assert_eq!(body_digest(&exact).unwrap(), body_digest(&body).unwrap());
        assert_eq!(exact["cell_id"], "cell-a");
        assert_eq!(exact["route"], "route-a");
        assert!(retry_body(&restored, Some("key-b"), "confidential synthetic prompt".to_owned()).is_err());
        assert!(retry_body(&restored, Some("key-a"), "changed".to_owned()).is_err());
    }

    #[test]
    fn continuation_never_reselects_latest_conversation() {
        let body = json!({"conversation_id":"conv-original","user_message":"check"});
        let saved = pending_for("key-a".to_owned(), &body, "routes-a".to_owned(), "ledger-a".to_owned()).unwrap();
        assert_eq!(retry_body(&saved, Some("key-a"), "check".to_owned()).unwrap()["conversation_id"], "conv-original");
        assert!(verify_ledger(&saved, &json!({"ledger_id":"ledger-a"})).is_ok());
        assert!(verify_ledger(&saved, &json!({"ledger_id":"ledger-b"})).is_err());
        assert_ne!(body_digest(&body).unwrap(),
            body_digest(&json!({"conversation_id":"conv-other","user_message":"check"})).unwrap());
    }
}
