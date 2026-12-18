# Task Checklist: BioHarness-Desktop & Three-Track Rollout

> **Status Legend**: `[ ]` Pending · `[~]` In Progress · `[x]` Verified Done.
> Follow `CONSTRAINTS.md` on every slice. Never mark a task done without running its verification commands.

---

## Track 0: Pre-requisite P0 Safety Gate (`BioHarness-Modules` worktree `fix/outcome-unknown-20261218`)

### Task 0.1: Fix `NATIVE_OUTCOME_UNKNOWN` misrecorded as `SUCCEEDED`
**Description:** Close the confirmed execution safety gap where `workspace_hub/jobs.py` (`JobOutcomeUnknown`) → `agent_ops.py` (`NATIVE_OUTCOME_UNKNOWN`) returns `is_error=False` in `workspace_hub/mcp.py`, causing `receptor/owners.py` to record `SUCCEEDED` without setting `PinnedHub._unknown`.

**Acceptance criteria:**
- [ ] `workspace_hub/mcp.py` returns `is_error=True` while preserving `structured_content=outcome` (`status="unknown"`, `code="NATIVE_OUTCOME_UNKNOWN"`, `operation_id`, `safe_next_action`).
- [ ] `receptor/owners.py` adds defense-in-depth inspection so any structured unknown execution outcome flips `PinnedHub._unknown=True`, records `UNKNOWN` in Ledger, and blocks subsequent dependent mutations via `unresolved_mutations()`.
- [ ] Fault-injection unit & integration tests reproduce the lost-receipt scenario and pass.

**Verification:**
- [ ] Tests pass: `pytest` on `workspace-hub` and `receptor` fault-injection suites
- [ ] Manual check: Confirm three-layer status separation (Transport vs Execution vs Scientific) in Ledger event output

**Dependencies:** None
**Estimated scope:** Medium (3–5 files in `BioHarness-Modules`)

### Checkpoint 0: P0 Safety Gate
- [ ] Task 0.1 merged or validated on `BioHarness-Modules` isolated worktree
- [ ] Fault-injection test verified against both failing (pre-fix) and passing (post-fix) states

---

## Track A: Desktop (`BioHarness-Desktop` repo)

### Task A1 (D0): Initialize Cargo Workspace (`crates/desktop-bridge` + `src-tauri/`) + React/TS Scaffold & Mechanical Quality Gates
**Description:** Bootstrap the root Cargo Workspace splitting pure-Rust `crates/desktop-bridge` (zero GUI/GTK/WebKit dependencies so headless Linux CI hosts can run full `clippy`/`test`/Docker `sshd` contracts) from the thin `src-tauri/` Tauri v2 IPC shell, together with the React 18 / TypeScript / Tailwind v4 frontend skeleton. Wire every `Activate in D0 scaffold` row in `CONSTRAINTS.md` into scripts and GitHub Actions CI, and prove each gate fails on a deliberate violation.

**Acceptance criteria:**
- [ ] Root `Cargo.toml` workspace declares `crates/desktop-bridge` (zero `tauri`/GTK/WebKit dependencies) and `src-tauri/` (thin Tauri v2 command/event wrapper depending on `desktop-bridge`).
- [ ] `./scripts/sanitize-check.sh`, `pnpm typecheck`, `pnpm lint`, `cargo clippy -p desktop-bridge --all-targets -- -D warnings`, `pnpm check:boundaries`, and `scripts/floor-guard.sh` run cleanly on headless Linux without GTK/WebKit system packages.
- [ ] Strict CSP and Tauri capability ACL in `src-tauri/` block direct WebView external HTTP requests.
- [ ] GitHub Actions CI workflow runs static audit, `./scripts/sanitize-check.sh`, `cargo clippy/test --workspace` (with Linux Tauri deps), and TS checks.

**Verification:**
- [ ] Headless Linux build/check succeeds: `pnpm build && cargo check -p desktop-bridge --all-targets && cargo test -p desktop-bridge`
- [ ] Full Tauri CI check succeeds: `cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`
- [ ] Gate calibration: Deliberate violation fails gate; clean control passes

**Dependencies:** None (can start in parallel with Track 0)
**Estimated scope:** Medium (Cargo Workspace + Tauri/React scaffold + CI config)

### Task A2 (D1): `crates/desktop-bridge` Profiles, Allowlisted CLI/SSH, & Safety Journal
**Description:** Implement `DesktopConnectionProfile` with `#[serde(deny_unknown_fields)]`, fail-closed path/loopback validation, allowlisted `bh-project`/`bh-receptor`/`bioharness-host` execution via structured `argv` + JSON `stdin`, and pre-write safety journal inside `crates/desktop-bridge`, wired through thin `src-tauri/` IPC commands.

**Acceptance criteria:**
- [ ] Rejects unknown keys (`apiKey`, `token`, `password`), non-loopback `receptorUrl`, relative paths, and `StrictHostKeyChecking=no`.
- [ ] Windows/macOS reject `TransportMode::Local` until Task C1 unlocks native local support.
- [ ] Pre-write safety journal locks write endpoints on ambiguous exit and exposes reconciliation state.
- [ ] Zero `unsafe` blocks and zero `tauri` crate dependencies inside `crates/desktop-bridge`.

**Verification:**
- [ ] Tests pass: `cargo test -p desktop-bridge` (headless Linux) and `cargo test --workspace` (full Tauri CI)
- [ ] Manual check: Negative boundary tests for credential paste and shell metacharacter injection pass

**Dependencies:** Task A1
**Estimated scope:** Medium (3–5 Rust modules in `crates/desktop-bridge` + thin `src-tauri/` IPC bindings + tests)

### Task A3 (D1): Project/Cell Discovery, SSE `Last-Event-ID` Resume, & `ReconcileDialog`
**Description:** Implement Project/Cell tree discovery (bounded concurrency 4), authoritative Receptor `/v1/ledger` restore, SSE streaming with `Last-Event-ID` resume, and `ReconcileDialog` state machine in `crates/desktop-bridge`, bridged via thin `src-tauri/` IPC/Tauri Events.

**Acceptance criteria:**
- [ ] Reconnecting after simulated SSE EOF restores events without duplicate turns or lost state.
- [ ] `LINK_PENDING` reconciles via `find_op` + same `uuid5 op_id` without replaying `science_begin`.
- [ ] All integration tests pass against local Linux Docker `sshd` loopback sandbox (`cargo test -p desktop-bridge --features sandbox-e2e`).

**Verification:**
- [ ] Tests pass: `cargo test -p desktop-bridge --features sandbox-e2e` and `pnpm test:contracts` (Linux Docker `sshd` sandbox)
- [ ] Build succeeds: `pnpm build`

**Dependencies:** Task 0.1, Task A2
**Estimated scope:** Medium (4–5 files)

### Checkpoint A1: Core Bridge & Honest Transport
- [ ] All D0/D1 unit and Docker `sshd` contract tests pass
- [ ] Zero `CONSTRAINTS.md` violations; ratchet baselines recorded

### Task A4 (D2): Assemble Stateless `shared-ui` 6 Views & 4 Honest Status Banners
**Description:** Mount the 6 independent views (Conversation, Project Canvas DAG, Core Workflow DAG, Evidence with SHA-256 drift bar, Execution Trace, Capabilities) and 4 sticky banners (`LINK_PENDING`, `NO_PROGRESS`, `HOOK_FAILED`, `WAIT_FOR_USER`) through `ipc/client.ts` only.

**Acceptance criteria:**
- [ ] `shared-ui` passes `pnpm check:boundaries` with zero `@tauri-apps/*` or `fetch` imports.
- [ ] Unclosed upstream gaps (`G64`, `G20`, `G42`, `client source`) render explicit `UNAVAILABLE (Gap ID)`.
- [ ] Technical `FINISHED` never renders as scientific `DELIVERED`; `request_open === null` renders `UNKNOWN`.

**Verification:**
- [ ] Tests pass: `pnpm test --coverage` (changed lines >= 80%)
- [ ] Manual check: Headless UI verification of all 6 tabs and 4 banners

**Dependencies:** Task A3
**Estimated scope:** Large — split into per-tab sub-PRs during execution

### Task A5 (D3): Enable Native Local Host Mode & Hybrid `RemoteExecutionBinding`
**Description:** Unlock cross-platform `TransportMode::Local` for standalone personal use and add project-level `RemoteExecutionBinding` configuration for local Project + remote Linux compute.

**Acceptance criteria:**
- [ ] Standalone offline/API workflow creates Project/Cell, runs analysis, records evidence, and resumes after restart.
- [ ] Hybrid mode binds local Cell root to remote authorized execution root and verifies SHA-256 on retrieved evidence.

**Verification:**
- [ ] Tests pass: `pnpm test:contracts` + cross-platform packaging smoke
- [ ] Build succeeds: GitHub Actions Windows / macOS / Linux build matrix

**Dependencies:** Task A4, Task C1, Task C3
**Estimated scope:** Medium (4–5 files)

---

## Track B: Pi Runtime Spike (`BioHarness-Modules` worktree `spike/pi-runner-20261218`)

### Task B1 (Stage A): Python `Receptor` ↔ Node.js `pi-agent-core@1.10.0` NDJSON IPC Prototype
**Description:** Build an isolated spike where Python `Receptor` spawns a managed Node.js `pi-agent-core@1.10.0` subprocess, injects `streamFn` (calling existing Python Model API) and custom tools, and streams events back to existing `BH Ledger`.

**Acceptance criteria:**
- [ ] Single unified loop drives both main Agent and subagent delegation without duplicating `while True: _model_call`.
- [ ] `interrupt` cancels in-flight model/tool calls cleanly with zero orphan Node.js processes.

**Verification:**
- [ ] Tests pass: Isolated spike integration tests (streaming, cancel, crash recovery)

**Dependencies:** Task 0.1
**Estimated scope:** Medium (3–5 files in isolated spike dir)

### Task B2 (Stage A Gate): Scientific Governance & Contract Parity Verification
**Description:** Verify the Pi subprocess prototype preserves 100% of BioHarness scientific governance contracts.

**Acceptance criteria:**
- [ ] Core 5 hooks (`session-start`, `prompt` verbatim confirmation, `post-tool`, `batch`, `stop` R5-H `NO_PROGRESS`, `HOOK_FAILED` fail-closed) pass parity tests.
- [ ] Hub `_meta["bioharness/execution"]` and pinned tool attestation pass without drift.
- [ ] Mutating tools use Pi 1.10.0 `executionMode: "sequential"` plus pre-dispatch cross-session `Ledger.unresolved_mutations()` gate; `NATIVE_OUTCOME_UNKNOWN` halts dependent writes.

**Verification:**
- [ ] Tests pass: Existing `receptor` contract test subset passes against Pi-backed engine

**Dependencies:** Task B1
**Estimated scope:** Medium (contract test adapter + parity assertions)

### Task B3 (Stage B Decision): `pi-ai` Swap, Context Compaction & Packaging ROI Go/No-Go
**Description:** Evaluate replacing generic model calls with `pi-ai`, adopting `pi-coding-agent` context compaction, and measuring Node.js 22.19+ + Python dual-stack bundle size and cold-start overhead.

**Acceptance criteria:**
- [ ] Quantitative comparison table (provider maintenance, context compaction quality, cold start ms, bundle MB, Windows/macOS teardown reliability).
- [ ] Written Go/No-Go ADR recording whether `Pi` becomes Receptor v2 default engine or remains optional.

**Verification:**
- [ ] Manual check: Human review and sign-off on Go/No-Go ADR

**Dependencies:** Task B2
**Estimated scope:** Small (benchmark script + ADR)

---

## Track C: BH Infrastructure (Owner isolated worktrees)

### Task C1: Native Cross-Platform Storage, Model API & Lightweight Receptor (`Core` / `Projects` / `shared/model-api` / `integration/receptor`)
**Description:** Eliminate Linux/POSIX-only dependencies (`fcntl.flock`, `os.geteuid()`, `os.O_NOFOLLOW`, `os.O_DIRECTORY`, `os.O_NONBLOCK`, `/proc/self/fd`, and POSIX `0o077` mode bitmasks) across all four packages required by local standalone Desktop mode, using a shared cross-platform file-lock and owner-private permission adapter while preserving full Linux TOCTOU/symlink/UID security semantics.

**Required package & file inventory:**
- **`BioHarness-Core`**: `src/bioharness/science/store.py` (`fcntl`, `O_DIRECTORY` dir fsync) and `src/bioharness_host/settings.py` (`os.geteuid()`).
- **`BioHarness-Projects`**: `src/bioharness_projects/store.py` (`O_DIRECTORY`, `/proc/self/fd`), `src/bioharness_projects/_store_support.py` (`fcntl`, `/proc/self/fd`), and `src/bioharness_projects/_workspace_template.py` (`os.geteuid()`).
- **`BioHarness-Modules/shared/model-api`**: `src/bioharness_model_api/routes.py` (`os.geteuid()`, `O_NOFOLLOW`, `O_NONBLOCK`, `0o077` checks on `model-routes.toml` and API key files).
- **`BioHarness-Modules/integration/receptor`**:
  - Local-mode required: `ledger.py` (`fcntl.flock`, `geteuid`, `O_NOFOLLOW`, `0o077`), `headless.py` (`geteuid`, `O_NOFOLLOW`, `0o077`), `cli.py` (`geteuid`, `O_NOFOLLOW`, `0o077`), `direct.py` (`geteuid`, `O_NOFOLLOW`, `0o077`).
  - Server/POSIX-only modules (`cell_bindings.py`, `rsi_memory.py`, `team_cell_mapping.py`, `team_cell_writeback.py`, `team_evidence.py`): either adopt the shared platform helper or keep explicit Fail-Closed Linux-only feature gating when running on Windows/macOS local mode.

**Acceptance criteria:**
- [ ] Zero `fcntl`, `os.geteuid()`, `O_NOFOLLOW`, `O_DIRECTORY`, `O_NONBLOCK`, or `/proc/self/fd` import or runtime failures across `Core`, `Projects`, `shared/model-api`, and local-mode `receptor` on Windows and macOS.
- [ ] Windows local mode enforces owner-private directory/file safety (Windows ACL / user-profile scoping + symlink/reparse-point refusal) without silently dropping security checks.
- [ ] All existing Linux concurrency, symlink/TOCTOU, `RootChanged`, `model-api` permission, and `receptor` Ledger lock tests continue passing unchanged.

**Verification:**
- [ ] Tests pass: Full `Core`, `Projects`, `shared/model-api`, and `receptor` pytest suites on Linux + Windows/macOS cross-platform unit test matrix

**Dependencies:** None
**Estimated scope:** Large — split into per-owner sub-PRs (`Core`, `Projects`, `shared/model-api`, `integration/receptor`)

### Task C2: `Receptor Direct` Pure SSH Transport Adapter (Tier 0 Remote)
**Description:** Add `ssh` transport support to `BioHarness-Modules/.../receptor/direct.py` reusing `Workspace Hub` W1 device declarations and `allowed_roots` for bounded script execution without remote daemon installation.

**Acceptance criteria:**
- [ ] Uses fixed OpenSSH `argv` (`BatchMode=yes`, `StrictHostKeyChecking=yes`, `ForwardAgent=no`) and refuses paths outside `allowed_roots`.
- [ ] Writes pre-dispatch intent marker; SSH disconnect transitions to `DirectOutcomeUnknown` without silent replay.
- [ ] Does not add arbitrary Shell execution into `Workspace Hub`.

**Verification:**
- [ ] Tests pass: `receptor` Direct SSH unit + fault-injection disconnect tests

**Dependencies:** Task 0.1
**Estimated scope:** Medium (2–3 files + tests)

### Task C3: Hybrid `RemoteExecutionBinding` Contract
**Description:** Define and implement explicit `RemoteExecutionBinding` separating local authoritative `Cell` directory, remote Linux execution root, and SHA-256 verified evidence retrieval.

**Acceptance criteria:**
- [ ] Local non-POSIX paths are never forwarded as remote Hub `bioharness/execution.canonical_path`.
- [ ] Evidence retrieved from remote execution root is SHA-256 verified and anchored to the local Cell record.

**Verification:**
- [ ] Tests pass: Hybrid binding contract and path-rejection negative tests

**Dependencies:** Task 0.1, Task C2
**Estimated scope:** Medium (3–4 files + schema)

---

## Checkpoint Final: Release Readiness
- [ ] Track 0 merged and verified
- [ ] Track A D0–D2 verified on Linux Docker `sshd` sandbox
- [ ] Track B Stage A/B Go/No-Go ADR ratified
- [ ] Track C C1–C3 verified and integrated into D3
