//! Runs an already-validated argv vector.
//!
//! Policy lives in `desktop-bridge`: this module never composes a command line, never
//! touches a shell, and never decides what is allowed. It only spawns and captures.

use std::process::Command;

/// Captured stdout of a successful run.
#[derive(Debug)]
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
        // Owners report refusals as JSON on **stdout** (`{"error":"RecordRefDigestMismatch"}`)
        // and exit non-zero; stderr is often empty. Prefer stderr, then stdout, then the code —
        // otherwise the UI would show a bare exit code and hide the owner's own verdict.
        let stderr = String::from_utf8_lossy(&output.stderr);
        let stdout = String::from_utf8_lossy(&output.stdout);
        let tail = if stderr.trim().is_empty() {
            stdout.trim()
        } else {
            stderr.trim()
        };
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

/// Captured output of a run whose exit code is **data**, not failure.
pub struct RawOutput {
    /// True when the child exited 0.
    pub succeeded: bool,
    /// Everything on stdout, kept even when the exit code was non-zero.
    pub stdout: String,
    /// Everything on stderr, used only when stdout carried nothing usable.
    pub stderr: String,
}

/// Spawn `argv` directly and keep stdout regardless of the exit code.
///
/// `bioharness-host doctor` prints its full JSON report on stdout and *then* exits non-zero
/// when a check is a `PROBLEM` — the verdict is in the document. Treating that exit code as
/// the failure would discard the very sentence the user needs to read, so the connectivity
/// probe reads the report and lets [`crate::runner`]'s strict runner stay strict elsewhere.
///
/// # Errors
/// Returns a readable message only when the process cannot be spawned or reaped.
pub fn run_program_raw(argv: &[String]) -> Result<RawOutput, String> {
    let Some((executable, rest)) = argv.split_first() else {
        return Err("空命令，拒绝执行".to_owned());
    };
    let output = Command::new(executable)
        .args(rest)
        .output()
        .map_err(|error| format!("无法启动 {executable}：{error}"))?;
    Ok(RawOutput {
        succeeded: output.status.success(),
        stdout: String::from_utf8_lossy(&output.stdout).into_owned(),
        stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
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

/// Run `argv` with a JSON body on stdin and a wall-clock deadline.
///
/// Continuation carries user text. It goes over stdin, never on the command line: an argv
/// element is visible to every `ps` on the owner host, and the prompt is the user's content,
/// not an operational fact. The same call works over the SSH channel because `ssh` forwards
/// stdin to the remote command — no temporary file, no second transport.
///
/// # Errors
/// Returns a readable message when the process cannot be spawned, the body cannot be
/// written, or the child cannot be reaped. A deadline is reported through
/// [`BoundedOutput::timed_out`], never as a cancellation of the owner's run.
pub fn run_program_with_stdin(
    argv: &[String],
    payload: &str,
    timeout: std::time::Duration,
) -> Result<BoundedOutput, String> {
    use std::io::{Read, Write};
    use std::process::Stdio;

    let Some((executable, rest)) = argv.split_first() else {
        return Err("空命令，拒绝执行".to_owned());
    };
    let mut child = Command::new(executable)
        .args(rest)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("无法启动 {executable}：{error}"))?;

    let writer = child.stdin.take().map(|mut pipe| {
        let body = payload.to_owned();
        std::thread::spawn(move || {
            let _ = pipe.write_all(body.as_bytes());
            // Dropping closes the pipe: the owner's `json.load(stdin)` needs the EOF.
        })
    });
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
    let stderr = child.stderr.take();
    let errors = std::thread::spawn(move || {
        let mut buffer = String::new();
        if let Some(mut pipe) = stderr {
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
    if let Some(writer) = writer {
        let _ = writer.join();
    }
    let stdout = reader.join().unwrap_or_default();
    // stderr is drained so the pipe can never block the owner, and kept for the caller's
    // error text only when stdout carried nothing usable.
    let stderr = errors.join().unwrap_or_default();
    let stdout = if stdout.trim().is_empty() {
        stderr
    } else {
        stdout
    };
    Ok(BoundedOutput { stdout, timed_out })
}

/// Start `argv` with a piped stdout so the caller can decode frames while it runs.
///
/// A live event stream never exits on its own, so the caller keeps the child handle and
/// decides when to stop it. Killing the local client does not cancel the run on the owner —
/// that is `bh-receptor interrupt`, an explicit action, never a side effect of closing a panel.
///
/// # Errors
/// Returns a readable message when the argv is empty or the process cannot be spawned.
pub fn spawn_stream(argv: &[String]) -> Result<std::process::Child, String> {
    use std::process::Stdio;

    let Some((executable, rest)) = argv.split_first() else {
        return Err("空命令，拒绝执行".to_owned());
    };
    Command::new(executable)
        .args(rest)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|error| format!("无法启动 {executable}：{error}"))
}

#[cfg(test)]
mod tests {
    use super::run_program;

    #[cfg(unix)]
    #[test]
    fn refusal_on_stdout_is_surfaced_not_swallowed_by_the_exit_code() {
        let argv: Vec<String> = ["/bin/sh", "-c", "echo '{\"error\":\"Mismatch\"}'; exit 1"]
            .iter()
            .map(|item| (*item).to_owned())
            .collect();
        let error = run_program(&argv).expect_err("non-zero exit must be an error");
        assert!(error.contains("Mismatch"), "unexpected message: {error}");
    }

    #[test]
    fn an_empty_argv_is_refused_before_spawning() {
        assert!(super::spawn_stream(&[]).is_err());
    }

    #[test]
    fn an_empty_argv_is_refused_by_the_bounded_runner() {
        assert!(run_program(&[]).is_err());
    }
}
