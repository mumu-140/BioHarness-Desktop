//! Opt-in: exercise the Project-open argv against a **real** `bh-project`.
//!
//! The unit tests pin the parsing; this one pins the contract with the owner binary — the
//! `locate` refusal code, the root the owner reports (it folds `/tmp` → `/private/tmp` on
//! macOS), and that `init` produces a Project the next `locate` recognises.
//!
//! Run it explicitly:
//! `BH_ENGINE_DIR=/Applications/BioHarness.app/Contents/Resources/engine/bh-engine \
//!  cargo test -p desktop-bridge --test locate_local -- --ignored`
//!
//! It is ignored by default because `cargo test` on CI has no owner binary.

use std::path::{Path, PathBuf};
use std::process::Command;

use desktop_bridge::{init_argv, is_project_not_found, locate_argv, parse_init, parse_locate};

fn engine_dir() -> PathBuf {
    let dir = std::env::var("BH_ENGINE_DIR").expect("BH_ENGINE_DIR 必须指向引擎载荷目录");
    let path = PathBuf::from(dir);
    assert!(
        path.join("bh-project").exists(),
        "{} 里没有 bh-project",
        path.display()
    );
    path
}

fn run(engine: &Path, args: &[String]) -> (bool, String) {
    let output = Command::new(engine.join("bh-project"))
        .args(args)
        .output()
        .expect("spawn bh-project");
    // The owner prints successes on stdout and refusals on stderr; the shell reads both in that
    // order, so this test does too instead of assuming one channel.
    let stdout = String::from_utf8_lossy(&output.stdout).into_owned();
    let stderr = String::from_utf8_lossy(&output.stderr).into_owned();
    let text = if stdout.trim().is_empty() {
        stderr
    } else {
        stdout
    };
    (output.status.success(), text)
}

fn scratch(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("bh-locate-{}-{name}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).expect("create scratch dir");
    dir
}

#[test]
#[ignore = "needs BH_ENGINE_DIR pointing at a built engine payload"]
fn locate_reports_plain_then_init_makes_the_same_directory_a_project() {
    let engine = engine_dir();
    let dir = scratch("alpha");

    let (ok, stdout) = run(
        &engine,
        &locate_argv(dir.to_str().expect("utf8 path")).expect("argv"),
    );
    assert!(!ok, "普通目录不该 locate 成功");
    assert!(
        is_project_not_found(&stdout),
        "应报 ProjectNotFound，实际：{stdout}"
    );

    let args = init_argv(
        dir.to_str().expect("utf8 path"),
        "0.2.0 集成测试项目",
        "打开目录能不能初始化成 Project",
        "验证打开目录的识别与初始化",
        "仅一次性临时目录",
    )
    .expect("argv");
    let (ok, stdout) = run(&engine, &args);
    assert!(ok, "init 失败：{stdout}");
    let created = parse_init(&stdout).expect("parse init");
    assert_ne!(created.entry_cell_id, "", "init 应返回入口分支");

    let (ok, stdout) = run(
        &engine,
        &locate_argv(dir.to_str().expect("utf8 path")).expect("argv"),
    );
    assert!(ok, "init 之后应能 locate：{stdout}");
    let located = parse_locate(&stdout).expect("parse locate");
    assert_eq!(
        std::fs::canonicalize(&located.root).expect("canonical"),
        std::fs::canonicalize(&dir).expect("canonical"),
    );

    // A sub-directory of a Project folds back to the Project root, not to "plain".
    let sub = dir.join("01data");
    std::fs::create_dir_all(&sub).expect("sub dir");
    let (ok, stdout) = run(
        &engine,
        &locate_argv(sub.to_str().expect("utf8 path")).expect("argv"),
    );
    assert!(ok, "项目内子目录应能 locate：{stdout}");
    assert_eq!(
        parse_locate(&stdout).expect("parse locate").root,
        located.root
    );

    let _ = std::fs::remove_dir_all(&dir);
}
