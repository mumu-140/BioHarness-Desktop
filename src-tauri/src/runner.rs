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

/// Captured output of a bounded run.
pub struct BoundedOutput {
    /// Everything the child wrote to stdout before it exited or was killed.
    pub stdout: String,
    /// True when the deadline expired and the child was killed mid-stream.
    pub timed_out: bool,
}

/// Run `argv` with a wall-clock deadline, keeping whatever stdout arrived.
///
/// A live event stream never exits on its own, so the caller bounds it and then decides what
/// a partial stream means. Killing the local client does not cancel the run on the owner —
/// that is `bh-receptor interrupt`, an explicit action, never a side effect of scrolling away.
///
/// # Errors
/// Returns a readable message only when the process cannot be spawned or reaped; a deadline
/// is reported through [`BoundedOutput::timed_out`], not as an error.
pub fn run_program_bounded(
    argv: &[String],
    timeout: std::time::Duration,
) -> Result<BoundedOutput, String> {
    use std::io::Read;
    use std::process::Stdio;

    let Some((executable, rest)) = argv.split_first() else {
        return Err("空命令，拒绝执行".to_owned());
    };
    let mut child = Command::new(executable)
        .args(rest)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("无法启动 {executable}：{error}"))?;

    let stdout = child.stdout.take();
    let reader = std::thread::spawn(move || {
        let mut buffer = String::new();
        if let Some(mut pipe) = stdout {
            let mut raw = Vec::new();
            let _ = pipe.read_to_end(&mut raw);
            buffer = String::from_utf8_lossy(&raw).into_owned();
        }
        buffer
    });

    let deadline = std::time::Instant::now() + timeout;
    let mut timed_out = false;
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) => {}
            Err(error) => return Err(format!("等待 {executable} 失败：{error}")),
        }
        if std::time::Instant::now() >= deadline {
            timed_out = true;
            let _ = child.kill();
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
    let _ = child.wait();
    let stdout = reader.join().unwrap_or_default();
    Ok(BoundedOutput { stdout, timed_out })
}
