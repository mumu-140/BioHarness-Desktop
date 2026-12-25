//! Runs an already-validated argv vector.
//!
//! Policy lives in `desktop-bridge`: this module never composes a command line, never
//! touches a shell, and never decides what is allowed. It only spawns and captures.

use std::process::Command;

/// Captured stdout of a successful run.
pub struct RunOutput {
    pub stdout: String,
}

/// Spawn `argv` directly (no shell) and return its stdout.
///
/// # Errors
/// Returns a readable message when the binary is missing, the process cannot be spawned,
/// the exit status is non-zero, or the child produced no output. stderr is included so the
/// UI can show the owner's own message instead of a generic failure.
pub fn run_program(argv: &[String]) -> Result<RunOutput, String> {
    let Some((executable, rest)) = argv.split_first() else {
        return Err("空命令，拒绝执行".to_owned());
    };
    let output = Command::new(executable)
        .args(rest)
        .output()
        .map_err(|error| format!("无法启动 {executable}：{error}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let tail = stderr.trim();
        let detail = if tail.is_empty() {
            format!("退出码 {:?}", output.status.code())
        } else {
            tail.chars().take(600).collect::<String>()
        };
        return Err(format!("{executable} 执行失败：{detail}"));
    }

    if output.stdout.is_empty() {
        return Err(format!("{executable} 没有输出，按契约判为失败"));
    }
    Ok(RunOutput {
        stdout: String::from_utf8_lossy(&output.stdout).into_owned(),
    })
}
