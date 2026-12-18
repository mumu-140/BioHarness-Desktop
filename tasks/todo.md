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

### Task A1 (D0): Initialize Tauri v2 + React/TS Scaffold & Mechanical Quality Gates
**Description:** Bootstrap the minimal Tauri v2 Rust shell + React 18 / TypeScript / Tailwind v4 frontend skeleton, wire every `Activate in D0 scaffold` row in `CONSTRAINTS.md` into scripts and GitHub Actions CI, and prove each gate fails on a deliberate violation.

**Acceptance criteria:**
- [ ] `pnpm typecheck`, `pnpm lint`, `cargo clippy -- -D warnings`, `pnpm check:boundaries`, and `scripts/floor-guard.sh` run cleanly.
- [ ] Strict CSP and Tauri capability ACL block direct WebView external HTTP requests.
- [ ] GitHub Actions CI workflow runs static audit, sanitization scan, Rust checks, and TS checks on Linux.

**Verification:**
- [ ] Build succeeds: `pnpm build && cargo check --manifest-path src-tauri/Cargo.toml`
- [ ] Gate calibration: Deliberate violation fails gate; clean control passes

**Dependencies:** None (can start in parallel with Track 0)
**Estimated scope:** Medium (scaffold + CI config)

### Task A2 (D1): Rust `desktop-bridge` Profiles, Allowlisted CLI/SSH, & Safety Journal
**Description:** Implement `DesktopConnectionProfile` with `#[serde(deny_unknown_fields)]`, fail-closed path/loopback validation, allowlisted `bh-project`/`bh-receptor`/`bioharness-host` execution via structured `argv` + JSON `stdin`, and pre-write safety journal.

**Acceptance criteria:**
- [ ] Rejects unknown keys (`apiKey`, `token`, `password`), non-loopback `receptorUrl`, relative paths, and `StrictHostKeyChecking=no`.
- [ ] Windows/macOS reject `TransportMode::Local` until Task C1 unlocks native local support.
- [ ] Pre-write safety journal locks write endpoints on ambiguous exit and exposes reconciliation state.

**Verification:**
- [ ] Tests pass: `cargo test --manifest-path src-tauri/Cargo.toml`
- [ ] Manual check: Negative boundary tests for credential paste and shell metacharacter injection pass

**Dependencies:** Task A1
**Estimated scope:** Medium (3–5 Rust modules + tests)

### Task A3 (D1): Project/Cell Discovery, SSE `Last-Event-ID` Resume, & `ReconcileDialog`
**Description:** Connect `desktop-bridge` IPC to Project/Cell tree discovery (bounded concurrency 4), authoritative Receptor `/v1/ledger` restore, SSE streaming with `Last-Event-ID` resume, and `ReconcileDialog` for `LINK_PENDING` / `OUTCOME_UNKNOWN`.

**Acceptance criteria:**
- [ ] Reconnecting after simulated SSE EOF restores events without duplicate turns or lost state.
- [ ] `LINK_PENDING` reconciles via `find_op` + same `uuid5 op_id` without replaying `science_begin`.
- [ ] All integration tests pass against local Linux Docker `sshd` loopback sandbox.

**Verification:**
- [ ] Tests pass: `pnpm test:contracts` (Linux Docker `sshd` sandbox)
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

### Task C1: Native Cross-Platform `Core` & `Projects` Storage
**Description:** Replace Linux-only `fcntl`, `/proc/self/fd`, and `O_DIRECTORY` in `Core/src/bioharness/science/store.py` and `Projects/src/bioharness_projects/{store.py,_store_support.py}` with cross-platform locking and safe canonical path resolution while preserving Linux security semantics.

**Acceptance criteria:**
- [ ] Zero `fcntl` / `/proc/self/fd` import or runtime failures on Windows and macOS.
- [ ] All existing Linux concurrency, symlink/TOCTOU, and `RootChanged` tests continue passing.

**Verification:**
- [ ] Tests pass: Full `Core` and `Projects` pytest suites on Linux + cross-platform CI matrix

**Dependencies:** None
**Estimated scope:** Medium (3 core files + platform lock helper + tests)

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
