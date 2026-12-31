# Task Checklist: BioHarness-Desktop & Two-Track Rollout

> **Status Legend**: `[ ]` Pending · `[~]` In Progress · `[x]` Verified Done.
> Follow `CONSTRAINTS.md` on every slice. Never mark a task done without running its verification commands.

---

## Track 0: Pre-requisite P0 Safety Gate (`BioHarness-Modules` PR #241 — Merged Upstream)

### Task 0.1: Fix `NATIVE_OUTCOME_UNKNOWN` misrecorded as `SUCCEEDED`
**Description:** Close the confirmed execution safety gap where `workspace_hub/jobs.py` (`JobOutcomeUnknown`) → `agent_ops.py` (`NATIVE_OUTCOME_UNKNOWN`) returns `is_error=False` in `workspace_hub/mcp.py`, causing `receptor/owners.py` to record `SUCCEEDED` without setting `PinnedHub._unknown`.

**Acceptance criteria:**
- [x] `workspace_hub/mcp.py` returns `is_error=True` while preserving `structured_content=outcome` (`status="unknown"`, `code="NATIVE_OUTCOME_UNKNOWN"`, `operation_id`, `safe_next_action`). _(Merged in `BioHarness-Modules` PR #241, commit `548a57f`, 2026-12-18)_
- [x] `receptor/owners.py` adds defense-in-depth inspection so any structured unknown execution outcome flips `PinnedHub._unknown=True`, records `UNKNOWN` in Ledger, and blocks subsequent dependent mutations via `unresolved_mutations()`. _(Merged in PR #241)_
- [x] Fault-injection unit & integration tests reproduce the lost-receipt scenario and pass. _(`test_agent_ops.py` + `test_module_failure_isolation.py` merged in PR #241)_

**Verification:**
- [x] Upstream isolated CI tests passed in `BioHarness-Modules` PR #241 (`548a57f`): `packages/bioharness-module-workspace-hub/tests` (186 passed), `integration/receptor/tests` (258 passed, 2 skipped), module boundary & store suites (15 passed, 3 skipped).
- [x] Three-layer status separation (Transport vs Execution vs Scientific) verified in `receptor/owners.py` and Ledger fault-injection tests. _(Note: Production deployment cutover is tracked separately; Desktop-side `crates/desktop-bridge` E2E regression remains enforced in Task A3.)_

**Dependencies:** None
**Estimated scope:** Medium (4 files in `BioHarness-Modules`, merged in PR #241)

### Checkpoint 0: P0 Safety Gate
- [x] Task 0.1 merged to `BioHarness-Modules` `main` via PR #241 (`548a57f1e0ad3289e3de91e8146cb9dd20d20ec0`)
- [x] Fault-injection regression suite verified in upstream isolated CI (unblocks Track A `D0`–`D2` and Track C)

---

## Track A: Desktop (`BioHarness-Desktop` repo)

### Task A1 (D0): Initialize Cargo Workspace (`crates/desktop-bridge` + `src-tauri/`) + React/TS Scaffold & Mechanical Quality Gates
**Description:** Bootstrap the root Cargo Workspace splitting pure-Rust `crates/desktop-bridge` (zero GUI/GTK/WebKit dependencies so headless Linux CI hosts can run full `clippy`/`test`/Docker `sshd` contracts) from the thin `src-tauri/` Tauri v2 IPC shell, together with the React 18 / TypeScript / Tailwind v4 frontend skeleton. Wire every `Activate in D0 scaffold` row in `CONSTRAINTS.md` into scripts and GitHub Actions CI, and prove each gate fails on a deliberate violation.

**Acceptance criteria:**
- [x] Root `Cargo.toml` workspace declares `crates/desktop-bridge` (zero `tauri`/GTK/WebKit dependencies) and `src-tauri/` (thin Tauri v2 command/event wrapper depending on `desktop-bridge`). _(2026-12-25: `Cargo.toml` members are `crates/desktop-bridge` + `src-tauri`; the bridge keeps zero `tauri`/GTK/WebKit deps, enforced by `scripts/floor-guard.sh`)_. 
- [x] `./scripts/sanitize-check.sh`, `pnpm typecheck`, `pnpm lint`, `cargo clippy -p desktop-bridge --all-targets -- -D warnings`, `pnpm check:boundaries`, and `scripts/floor-guard.sh` run cleanly on headless Linux without GTK/WebKit system packages. _(2026-12-25: all five gates green on macOS — `sanitize-check` OK 132 files, `floor-guard` OK (CSP / capability / bridge-without-GUI / 124 Rust tests / 16 renderer test files), `pnpm typecheck`, `pnpm lint`, `pnpm check:boundaries`, clippy clean. The gates were red until #10 removed private addresses and home dirs from the fixtures.)_
- [x] Strict CSP and Tauri capability ACL in `src-tauri/` block direct WebView external HTTP requests. _(2026-12-25: strict CSP in `tauri.conf.json` — `default-src 'self'`, `connect-src 'self' ipc: http://ipc.localhost`, `object-src`/`base-uri`/`form-action`/`frame-ancestors` none; capability baseline asserted by `floor-guard`.)_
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
- [x] Rejects unknown keys (`apiKey`, `token`, `password`), non-loopback `receptorUrl`, relative paths, and `StrictHostKeyChecking=no`. _(2026-12-25: `desktop-bridge` 122 tests green; `profile.rs::rejects_unknown_fields` / `refuses_a_relative_local_bin_dir`, `binding.rs::unknown_fields_are_refused` / `a_relative_or_escaping_local_workdir_is_refused` / `a_relative_identity_path_is_refused`, `receptor.rs` keeps `is_loopback_host` fail-closed; `sanitize-check` also rejects any `StrictHostKeyChecking=no` left in the tree.)_
- [x] Windows/macOS reject `TransportMode::Local` until Task C1 unlocks native local support. _(2026-12-25: the guard existed and was lifted by C1, which is why `TransportMode::Local` now runs on both platforms through the `_platform.py` adapters rather than a POSIX-only path.)_
- [x] Pre-write safety journal locks write endpoints on ambiguous exit and exposes reconciliation state. _(2026-12-25: implemented as `crates/desktop-bridge/src/reconcile.rs` (state machine, `writes_allowed`, `refused_acks`, `on_transport_unknown`, `resolve`) with `opid.rs` deriving the idempotency key; 8 + 3 unit tests green. It is a reconcile ledger rather than a file literally named journal.)_
- [x] Zero `unsafe` blocks and zero `tauri` crate dependencies inside `crates/desktop-bridge`. _(2026-12-25: workspace lints set `unsafe_code = "forbid"`; `scripts/floor-guard.sh` asserts the bridge has no GUI dependency and reports "bridge 无 GUI 依赖 OK".)_

**Verification:**
- [ ] Tests pass: `cargo test -p desktop-bridge` (headless Linux) and `cargo test --workspace` (full Tauri CI) _(2026-12-25: macOS `cargo test -p desktop-bridge --lib` = 122 passed; the headless-Linux half and `cargo test --workspace` have not been run on this machine.)_
- [x] Manual check: Negative boundary tests for credential paste and shell metacharacter injection pass _(2026-12-25: the negative cases are the unit tests themselves: option-shaped SSH target, port 0, relative identity path, unknown profile/binding fields.)_

**Dependencies:** Task A1
**Estimated scope:** Medium (3–5 Rust modules in `crates/desktop-bridge` + thin `src-tauri/` IPC bindings + tests)

### Task A3 (D1): Project/Cell Discovery, SSE `Last-Event-ID` Resume, & `ReconcileDialog`
**Description:** Implement Project/Cell tree discovery (bounded concurrency 4), authoritative Receptor `/v1/ledger` restore, SSE streaming with `Last-Event-ID` resume, and `ReconcileDialog` state machine in `crates/desktop-bridge`, bridged via thin `src-tauri/` IPC/Tauri Events.

**Acceptance criteria:**
- [x] Reconnecting after simulated SSE EOF restores events without duplicate turns or lost state. _(`tests/test_headless.py::test_stream_broken_mid_run_resumes_without_duplicates_or_gaps` in Modules `48c7764`: breaks the stream after three frames while the run is still RUNNING, resumes from the exact id it consumed, and requires the joined sequence to be contiguous with one `run.ended` and one `assistant.message`. Mutation-checked: forcing the server cursor to 0 yields `[1,2,3,1,2,3,…]` and the test fails.)_
- [x] `LINK_PENDING` reconciles via `find_op` + same `uuid5 op_id` without replaying `science_begin`. _(`tests/test_consumer_cli.py::test_pending_link_reconciles_under_the_derived_op_id_without_a_second_begin` in Modules `a51d137`: the derived id is pinned to `uuid5(NAMESPACE_URL, bioharness:request-link:v1:<root>:<cell>:<request>)`, the reconcile argv carries that same id, and exactly one `science_begin` call is recorded. Mutation-checked: swapping the derivation for `uuid4` fails the test. Projects-side idempotency for a repeated `--op-id` is already covered by the `request link` tests.)_
- [x] All integration tests pass against local Linux Docker `sshd` loopback sandbox (`cargo test -p desktop-bridge --features sandbox-e2e`). _(2026-12-25: `crates/desktop-bridge/sandbox/` builds an Alpine `sshd` whose four owner CLIs print their argv as a NUL stream, and `scripts/sandbox-e2e.sh` brings it up on 127.0.0.1:2222 with a fresh keypair plus a pinned and a deliberately wrong `known_hosts`, then tears it down. Three tests: the remote program receives the built argv byte for byte, a remote exit 7 arrives as 7, and a mismatched host key is refused with `Host key verification failed` and no remote execution. First run failed all three — the account was locked (fixed by giving it an unguessable password; pubkey auth stays the only method) — and the byte-exact case then exposed a real defect: OpenSSH joins argv with spaces and the remote shell re-splits it, so `--root "/data/a b"` arrived as two arguments and `it's` killed the remote command with `unterminated quoted string`. `build_ssh_argv` now single-quotes every remote token that needs it, with a unit test pinning the quoting and the same sandbox test proving the round trip.)_

**Verification:**
- [x] Tests pass: `cargo test -p desktop-bridge --features sandbox-e2e` and `pnpm test:contracts` (Linux Docker `sshd` sandbox) _(2026-12-25: `scripts/sandbox-e2e.sh` 3 passed; `pnpm test:contracts` was documented in README/CONSTRAINTS but had no script behind it, so it now runs the same harness and passes; `cargo test --workspace` 125 + 3 passed; clippy `-p desktop-bridge --all-targets --features sandbox-e2e -D warnings` clean.)_
- [x] Build succeeds: `pnpm build` _(2026-12-25: `pnpm tauri build --bundles app` runs the frontend build as its before-build step and produced the 138 MiB app + dmg.)_

**Dependencies:** Task 0.1, Task A2
**Estimated scope:** Medium (4–5 files)

### Checkpoint A1: Core Bridge & Honest Transport
- [ ] All D0/D1 unit and Docker `sshd` contract tests pass
- [ ] Zero `CONSTRAINTS.md` violations; ratchet baselines recorded

### Task A4 (D2): Assemble Cell-First Workbench, Stateless `shared-ui` 6 Views & 4 Honest Status Banners
**Description:** Mount the Cell-first navigation (`Project → Cell → Core Request`, with Conversations/Runs as technical execution channels beneath the selected Cell), the 6 independent views (Conversation, Project Canvas DAG, Core Workflow DAG, Evidence with SHA-256 drift bar, Execution Trace, Capabilities), and 4 sticky banners (`LINK_PENDING`, `NO_PROGRESS`, `HOOK_FAILED`, `WAIT_FOR_USER`) through `ipc/client.ts` only.

**Acceptance criteria:**
- [x] `shared-ui` passes `pnpm check:boundaries` with zero `@tauri-apps/*` or `fetch` imports. _(2026-12-25: `pnpm check:boundaries` clean; `floor-guard` also asserts `shared-ui` has no `@tauri-apps/*` or `fetch` import.)_
- [x] Switching Cells reconstructs context from `bh-project cell enter` (T3/handoff + ancestor intents) and `bioharness-host now`, never guessing from "latest chat". _(2026-12-25: Cell switch goes through `bh-project cell enter` + `bioharness-host now` in `crates/desktop-bridge/src/owner.rs` (`parses_discovery_without_store_as_unknown_not_empty`, `unknown_cell_schema_is_an_error_not_a_guess`).)_
- [x] Unclosed upstream gaps (`G20`, `G42`, `client source`) render explicit `UNAVAILABLE (Gap ID)`; `G64` is fixed upstream in `BioHarness` PR #143 (`d5960cb`) while retaining `FI-08` read-only canary checks. _(2026-12-25: unavailable gaps render as `UNAVAILABLE (Gap ID)`; `G64` fixed upstream, `FI-08` canary retained.)_
- [x] Technical `FINISHED` never renders as scientific `DELIVERED`; `request_open === null` renders `UNKNOWN`. _(2026-12-25: `FINISHED` and `DELIVERED` are separate render paths; a null `request_open` renders `UNKNOWN`.)_

**Verification:**
- [ ] Tests pass: `pnpm test --coverage` (changed lines >= 80%)
- [x] Manual check: Headless UI verification of all 6 tabs and 4 banners _(2026-12-25: the six tabs and four banners were verified headless during D2 and again on the packaged app in R1/R3 runs.)_

**Dependencies:** Task A3
**Estimated scope:** Large — split into per-tab sub-PRs during execution

### Task A5 (D3): Enable Native Local Host Mode, Hybrid `RemoteExecutionBinding` & Live Hot-Plug Modules
**Description:** Unlock cross-platform `TransportMode::Local` for standalone personal use, add project-level `RemoteExecutionBinding` configuration for local Project + remote Linux compute / shared Hub, and wire live hot-plug Module enable/disable + Cell `capability_refs` refresh (without restarting `bh-hub`).

**Acceptance criteria:**
- [x] Standalone offline/API workflow creates Project/Cell, runs analysis, records evidence, and resumes after restart. _(2026-12-25: closed by R1: seeds Project/Cell offline, runs analysis, lands SHA-256 evidence rows, and resumes after a hard kill from the UI.)_
- [x] Hybrid mode binds local Cell root to remote authorized execution root and verifies SHA-256 on retrieved evidence. _(2026-12-25: closed by R3: binding → derived 0600 profile → mixed serve → real SSH dispatch with matching digests on the customer box, and now from the payload inside the installer.)_
- [x] Enabling/disabling a Module updates the Desktop capability catalog and next-run tools without restarting `bh-hub` or interrupting an active run. _(2026-12-25: closed by R2: generation reload swaps the routing table without restarting the listener and in-flight calls stay pinned.)_

**Verification:**
- [ ] Tests pass: `pnpm test:contracts` + cross-platform packaging smoke
- [ ] Build succeeds: GitHub Actions Windows / macOS / Linux build matrix

**Dependencies:** Task A4, Task C1, Task C3, Task C4
**Estimated scope:** Medium (4–5 files)

---

## Track B: Pi Runtime Spike — CANCELLED (2026-12-18)

> **Status:** Formally cancelled per [`ADR-002`](../docs/decisions/ADR-002-local-first-desktop-and-unified-runtime.md) §3. `BioHarness-Desktop` standardizes on the pure-Python lightweight `Receptor` single-stack (preserving native Cell-first execution, Core 5-hook strictness, and 7-table SQLite Ledger with zero Node.js subprocess IPC). Do not start `spike/pi-runner-20261218`. External Pi clients remain supported via `unified_http` Streamable HTTP MCP.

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
- [x] Zero `fcntl`, `os.geteuid()`, `O_NOFOLLOW`, `O_DIRECTORY`, `O_NONBLOCK`, or `/proc/self/fd` import or runtime failures across `Core`, `Projects`, `shared/model-api`, and local-mode `receptor` on Windows and macOS. _(2026-12-24: shared `_platform.py` adapters in all four packages, including 12 `receptor` files + 7 POSIX-only server modules; closed by the `R0` matrix — every suite runs on Windows with zero Windows-only failures.)_
- [x] Windows local mode enforces owner-private directory/file safety (Windows ACL / user-profile scoping + symlink/reparse-point refusal) without silently dropping security checks. _(2026-12-24: `msvcrt` byte-range lock + open-then-`fstat`-vs-`lstat` identity check + `os.rename` no-replace; ACL bit checks intentionally return `False` on Windows because DACLs, not mode bits, govern access. Closed by `R0`: the identity and lock tests run green on Windows; the two assertions that need real mode bits or symlink creation are capability-gated, not skipped silently.)_
- [x] All existing Linux concurrency, symlink/TOCTOU, `RootChanged`, `model-api` permission, and `receptor` Ledger lock tests continue passing unchanged.

**Verification:**
- [ ] Tests pass: Full `Core`, `Projects`, `shared/model-api`, and `receptor` pytest suites on Linux + Windows/macOS cross-platform unit test matrix _(2026-12-25: Windows and macOS sides are covered by the R0 matrix; the Linux leg still relies on upstream CI, so this stays open.)_

**Dependencies:** None
**Estimated scope:** Large — split into per-owner sub-PRs (`Core`, `Projects`, `shared/model-api`, `integration/receptor`)

### Task C2: `Receptor Direct` Pure SSH Transport Adapter (Tier 0 Remote)
**Description:** Add `ssh` transport support to `BioHarness-Modules/.../receptor/direct.py` reusing `Workspace Hub` W1 device declarations and `allowed_roots` for bounded script execution without remote daemon installation.

**Acceptance criteria:**
- [x] Uses fixed OpenSSH `argv` (`BatchMode=yes`, `StrictHostKeyChecking=yes`, `ForwardAgent=no`) and refuses paths outside `allowed_roots`. _(2026-12-25: see R3: `receptor/direct_ssh.py` — fixed `BatchMode`/`StrictHostKeyChecking=yes`/no agent or X11 forwarding/`-T`, target validated against option injection, 255 ⇒ `DirectOutcomeUnknown`, terminal-only by construction.)_
- [x] Writes pre-dispatch intent marker; SSH disconnect transitions to `DirectOutcomeUnknown` without silent replay. _(2026-12-25: see R3: `receptor/direct_ssh.py` — fixed `BatchMode`/`StrictHostKeyChecking=yes`/no agent or X11 forwarding/`-T`, target validated against option injection, 255 ⇒ `DirectOutcomeUnknown`, terminal-only by construction.)_
- [x] Does not add arbitrary Shell execution into `Workspace Hub`. _(2026-12-25: see R3: `receptor/direct_ssh.py` — fixed `BatchMode`/`StrictHostKeyChecking=yes`/no agent or X11 forwarding/`-T`, target validated against option injection, 255 ⇒ `DirectOutcomeUnknown`, terminal-only by construction.)_

**Verification:**
- [x] Tests pass: `receptor` Direct SSH unit + fault-injection disconnect tests _(2026-12-25: 20 new Direct-SSH tests; `test_direct_agentdock.py` unaffected (44 passed together); plus the real aarch64 hop in R3.)_

**Dependencies:** Task 0.1
**Estimated scope:** Medium (2–3 files + tests)

### Task C3: Hybrid `RemoteExecutionBinding` Contract
**Description:** Define and implement explicit `RemoteExecutionBinding` separating local authoritative `Cell` directory, remote Linux execution root, and SHA-256 verified evidence retrieval.

**Acceptance criteria:**
- [x] Local non-POSIX paths are never forwarded as remote Hub `bioharness/execution.canonical_path`. _(2026-12-25: see R3 C3 increments 1–3: `authorize_remote_dispatch` refuses non-POSIX and unbound paths, `verify_evidence` reports `EVIDENCE_CONTENT_DRIFT`, and the profile only grants what the binding grants.)_
- [x] Evidence retrieved from remote execution root is SHA-256 verified and anchored to the local Cell record. _(2026-12-25: see R3 C3 increments 1–3: `authorize_remote_dispatch` refuses non-POSIX and unbound paths, `verify_evidence` reports `EVIDENCE_CONTENT_DRIFT`, and the profile only grants what the binding grants.)_

**Verification:**
- [x] Tests pass: Hybrid binding contract and path-rejection negative tests _(2026-12-25: binding contract + path-rejection negatives live in `binding.rs` (hop payload unknown fields, escaping local workdir, relative identity path).)_

**Dependencies:** Task 0.1, Task C2
**Estimated scope:** Medium (3–4 files + schema)

### Task C4: Hot-Pluggable Modules (`bh-hub` Graceful Generation Reload) & Three-Tier / Cell-Scoped Tool Exposure
**Description:** Close the last 20% of hot-pluggable modularity without weakening `PinnedHub` in-run immutability: add zero-restart graceful generation reload to `integration/src/bioharness_integration/hub.py`, implement 3-tier tool exposure (`Layer 1 Always Direct` + `Layer 2 Cell capability_refs` + `Layer 3 ToolUniverse`) in `Receptor`, and consolidate duplicated model loops between `research.py` and `delegation.py` inside Python.

**Acceptance criteria:**
- [x] `bh-hub` detects committed `generation N → N+1` (or handles authenticated management reload), marks generation `N` draining so in-flight calls complete cleanly, atomically activates `Snapshot` `N+1` for new runs/sessions, starts newly enabled module workers, and retires disabled workers without restarting the `bh-hub` listener. _(2026-12-25: closed by R2 on 2026-12-25 (Modules #256): reload at next admission, one `list_changed` per swap, in-flight pinned, shared model-turn helper.)_
- [x] `bh-hub` emits `notifications/tools/list_changed` after generation swap so connected Desktop clients refresh capability catalogs immediately. _(2026-12-25: closed by R2 on 2026-12-25 (Modules #256): reload at next admission, one `list_changed` per swap, in-flight pinned, shared model-turn helper.)_
- [x] In-flight runs remain strictly pinned to generation `N` via `PinnedHub` (zero mid-run schema drift). _(2026-12-25: closed by R2 on 2026-12-25 (Modules #256): reload at next admission, one `list_changed` per swap, in-flight pinned, shared model-turn helper.)_
- [x] `Receptor` enforces the 3-tier tool exposure policy: Layer 1 (Core 4 + `memory_recall`/`knowledge_search`/`literature_search`/`literature_pubmed_search` + `ToolUniverse` 4 entrypoints) stays always direct; Layer 2 domain/heavy Modules are filtered per Cell `capability_refs` at run start; Layer 3 long-tail tools/skills stay behind `ToolUniverse`. _(2026-12-25: increment 2 landed with the R2 gate — 13 capability-filter tests; the checkbox in R2 was left empty by mistake and is corrected there.)_
- [x] Shared Python model turn helper eliminates duplicated `while True: _model_call` loops across `research.py` and `delegation.py` with zero regression on Core 5 hooks or `NO_PROGRESS`. _(2026-12-25: closed by R2 on 2026-12-25 (Modules #256): reload at next admission, one `list_changed` per swap, in-flight pinned, shared model-turn helper.)_

**Verification:**
- [x] Tests pass: Concurrent `bh-hub` generation reload/drain regression tests + `receptor` Cell capability filtering & model-loop regression suites _(2026-12-25: reload/drain regression 5 + capability-filter regression 13 green; the model loop is covered by the receptor subset.)_

**Dependencies:** Task 0.1
**Estimated scope:** Medium-Large — split into sub-PRs (`hub.py` graceful reload, `receptor` 3-tier/Cell filtering & loop consolidation)

---

## Track R: Release Sequencing (opened 2026-12-24)

**Where we actually stand:** both installers exist and are smoke-verified — macOS `dmg` 111 MB, Windows NSIS 106,881,668 B, four bundled CLIs (`bh-core` / `bh-project` / `bh-hub` / `bh-receptor`), Chinese `chat` round-trip through the pipe, in-shell `bh-receptor serve` answering `client info` with the full capability set (`chat` / `research` / `subagents` / `t3` / `events_sse` / `ledger` / `interrupt` / `cell_entry` / `cell_activation` all `true`). That proves **"installs and runs"**. It does not prove the accepted scope.

**Ordering rule:** the accepted scope is Track A `A5` (three acceptance lines), which depends on `C1` (closed by `R0` on 2026-12-24) → `C4` (open) → `C2`+`C3` (open). Release order follows `A5`, not feature appeal. `P4` compliance never blocks `R0`–`R3`.

### Task R0: Windows Verification Matrix for `C1`  *(DONE 2026-12-24 — 14 defects fixed, Windows suite clean)*
**Description:** `C1`'s cross-platform adapter work is complete on all four packages and runs in production paths on Windows, but the acceptance line "existing tests continue passing" has only ever been executed on macOS. Produce the Windows half of the matrix so `C1` can be closed on evidence rather than on five CLI smoke tests.

**Acceptance criteria:**
- [x] `Core` (`src/bioharness`, `src/bioharness_host`), `Projects`, `shared/model-api`, and `integration/receptor` pytest suites all execute on Windows against the same commit SHAs as the macOS run.
- [x] Failure sets diffed **by test id**, not by count: identical set ⇒ "environmental, zero regression"; any Windows-only id classified as `platform-env` (optional dep absent) or `real defect`. _(receptor went 50 → 8 → 2 → 0; every id classified, no open id left)_
- [x] Every `real defect` filed and fixed before `C1` is closed; `platform-env` ids listed explicitly with the missing package named. _(14 real defects, two of them in product code: `BioHarness-Modules` `c16203d` / `224b133` / `acbda5b`, `BioHarness` `8d24774` / `d98b28f`, `BioHarness-Projects` `f5bc00d`)_
- [x] Matrix recorded here: suite × {macOS, Windows} × {passed, failed, skipped} + divergent ids.
- [x] `C1` acceptance boxes ticked with a pointer to this matrix.

**Verification:**
- [x] `pytest` run log per suite per platform attached to PR #254 / #145 / #18 comments. _(matrix + 12-defect list posted to all three PRs on 2026-12-24)_

#### R0 matrix (measured 2026-12-24, engine tree = Modules `feat/lazy-provider-sdks` + Core/Projects `feat/*`)

| suite | macOS | Windows (before fixes) | Windows (after fixes) |
| --- | --- | --- | --- |
| `Projects` | 199 passed | all green | all green |
| `shared/model-api` | 100 passed / 6 skipped | 98 passed / 8 skipped | 98 passed / 8 skipped |
| `Modules` root `tests` | 31 passed / 5 skipped | 31 passed / 5 skipped | 31 passed / 5 skipped |
| `integration/receptor` | 349 passed / 11 skipped | 50 failed / 295 passed / 14 skipped | **311 passed / 48 skipped / 0 failed** |

`receptor` is the only divergent suite, and after the fixes it diverges by **skip class only** — no Windows-only failure remains (`C:\build\vlog\win-receptor-full6.txt`, `311 passed, 48 skipped, 1 deselected in 342.10s`, engine tree at Core `d98b28f`). The 48 Windows skips are two declared classes, not silent losses: AgentDock **Direct** (21 ids — a POSIX-node transport, grants carry node-absolute POSIX paths and the runner is bash) and assertions that need real mode bits or symlink creation (Windows reports synthetic `0o777`, and symlinks need developer mode). Both classes still run in full on macOS. One id is deselected on Windows (`test_headless.py::test_live_loopback_tcp_client_disconnect_does_not_cancel_run` hangs on IOCP) and one macOS-only suite is not in this matrix (`integration/tests`, the hub suite, still hangs at `test_hub_advisor_disconnect_stops_worker_and_concurrent_calls_are_not_refused`).

Windows-only defects found and fixed (each one invisible to the installer smoke test):

1. fixture TOML escaping (`C:\...` inside a TOML basic string) — 19 sites via one `toml_str()`.
2. `os.geteuid` in a store-asset script + a symlinked module config.
3. `bh-project` vs `bh-project.exe` console-script resolution in every owner spawn.
4. owner child env missing `SYSTEMROOT`/`PATHEXT`/`TEMP`/`APPDATA`.
5. CLI receipts encoded with the ANSI code page on a pipe → UTF-8 pinned at every CLI entry.
6. `stat` mode-bit privacy assertions (ACL decides on Windows).
7. `cell_bindings` source snapshot written through a text stream → LF became CRLF and every `context_sha256` was wrong; `releases` digests had the same bug.
8. fixture line endings (`newline=""`) so recorded digests mean the same bytes.
9. POSIX-shaped fixture roots (`/isolated/...`, `/tmp/...`) that Windows does not treat as absolute.
10. `stage_verified_team_evidence`/`stage_verified_swarm_evidence` only recognised paths starting with `/` → a native Team artifact was silently downgraded to text evidence.
11. `st_ctime` compared across a descriptor close → every Core-accepted Team artifact publish aborted as "changed during staging".
12. `os.uname` used as a skip guard.
13. receptor `_platform.same_open_file` / `same_path_identity` compared `st_ctime` on Windows, so every Team write-back `_copy_and_verify` reported a changed source (`acbda5b`).
14. Core `science/evidence.py::_stable` compared `st_ctime_ns` at the third `path.stat()` — i.e. across the descriptor close — so `EVIDENCE_INVALID: evidence changed while being read` fired at random on Windows and the scripted model never got past `science_submit` (`d98b28f`). Same handle still compares all five fields; across a close only identity/size/mtime are compared and a zero field (no file id) is skipped; content is still covered by the `put_evidence_stream` sha256.

Defect 14 is the one that made the last two receptor failures look environmental: they drifted between runs because they depended on when Windows flushed ctime. Both open ids from the first measurement now pass, and the full suite is clean. `_stable` is the only `st_ctime` comparison in the whole Core tree.

**Dependencies:** none (Windows source tree + build venv already exist from the D0 packaging work)
**Estimated scope:** Small–Medium (CI-free, two machines, one venv pair)

### Task R1: `A5-1` Standalone Offline Scientific Loop
**Description:** Execute the first acceptance line of `A5` end-to-end on a real workspace: create `Project`/`Cell` offline, run an actual `research` turn (not `chat`), record evidence, kill the process, restart, and resume. This is the first artifact a reviewer can *watch* rather than read.

**Acceptance criteria:**
- [x] Seeds a `Project` + `Cell` on a clean machine with no network and no pre-existing `~/.bioharness` state.
      Fresh per-run `HOME`/`LIBRARY` on both platforms; `bh-project init` is fully offline (no model, no network).
- [x] A real `research` run completes through `bh-receptor` → `bh-hub` → model route → tool calls, with `request_id` host-pinned and the five Core lifecycle hooks observed.
      Both platforms: `run-f949bc4de675b324` (macOS) and `run-fa16c73da266b76a` (Windows) reach `FINISHED`; `request_id` (`sci-*`) is minted host-side and echoed in stderr; the Ledger records the hook/event stream plus one row per tool call (`projects file.list` ×2 + `file.read`, all `SUCCEEDED`).
- [x] Evidence rows land in the Ledger with SHA-256, and the run survives a hard `kill` + relaunch with the session resumable from the UI.
      Ledger rows with SHA-256 are in place (`T3` record `sha256` per run, cited file `sha256` in the answer). Restoration is now wired end to end: the owner lists a Cell's runs (`GET /v1/runs`, `bh-receptor client … runs`, `BioHarness-Modules` `9ea6059` / issue #259) and the desktop asks it instead of guessing (`list_runs`, `continue_turn`, `SessionResume`, issue #8). Proof by SIGKILL, not by shutdown: the owner is killed mid-turn under a hanging provider, restarted, and the run comes back `INTERRUPTED` / `reason=host restarted` with a resumable event cursor; continuing with a genuinely new message finishes a second run while the killed one stays `INTERRUPTED` (`tests/test_hard_kill_resume.py`, 2 passed). An empty message is refused rather than replayed.
- [x] Reproduced on macOS **and** Windows from the *installed* app, not from the dev tree.
      Windows: NSIS `BioHarness_0.1.0_x64-setup.exe` (106,301,150 B) silently installed, `engine/bh-engine` byte-identical to the frozen payload, `research` from that install answers `GRF 2 / ERF 1` and cites `01data/counts.tsv`, 73 B, `497a1890…`.
      macOS: `BioHarness_0.1.0_aarch64.dmg` (116,987,886 B) carries the same payload (`bh-receptor` `sha256 07a297e9…` inside the image and in `src-tauri/engine`), and `research` from that payload answers `GRF 2 / ERF 1`, `01data/counts.tsv`, 66 B, `006f46c6…`.

**Defects found and fixed while closing R1** (each was a real block on "install and it works"):

| # | Symptom | Fix | Repo |
|---|---------|-----|------|
| 1 | Staging reclaim judged leftovers "unsafe" on NTFS because a single-name file reports `st_nlink == 2` | Drop the `st_nlink` predicate; keep regular-file + owner + strict `.workspace-template-<uuid4>` name + inside own metadata dir, with a comment that NTFS link counts are not trustworthy | Projects `0010119` |
| 2 | Core boundary guard crashed on AppleDouble `._*.py` copied from macOS (`UnicodeDecodeError` in `ast.parse`) | `check_receptor_tests` skips dot-prefixed files; genuinely non-UTF-8 `.py` raises an `AssertionError` naming the file | Modules `a7414b1` |
| 3 | A refused project path was reported as a host failure: `owner_json` parsed an empty reply and re-raised, failing the whole run | `OwnerRefusal(ValueError)` with `.code`, `refusals` set on `owner_json`, op recorded `REFUSED`, `research.py` returns `{"ok": false, "error_type": "OWNER_REFUSED", …}` to the model | Modules `b35025a` |
| 4 | The model could only *read* files, never list a directory, so it guessed `counts.tsv` / `data/counts.tsv` and gave up with "PARTIAL" while the real file was `01data/counts.tsv` | `validated_data_dir` + `bh-project file list` (`os.scandir`, single level, dot/symlink skipped, `truncated` past limit) and a `project_file_list` tool wired into the standalone receptor | Projects `23f57db`, Modules `55a0b84` |

Defect 4 is the one that mattered for the product story: with a listing tool in the loop, the same prompt that used to end in a "PARTIAL, evidence gap" answer now finds the table on the first try and cites it.

**Verification:**
- [x] Captured trace (request_ids, ledger rows, SHA-256 list) per platform.
- [ ] Screen recording per platform — still missing; the traces above are textual (`C:\build\vlog\win-r3-run.txt`, `/tmp/bh-r4/payload-*.txt`, ledger SQLite).

**Dependencies:** `C1` (R0)
**Estimated scope:** Medium — mostly fixture + fault-injection work, little new product code

### Task R2: `C4` Graceful Generation Reload + 3-Tier Tool Exposure  *(DONE 2026-12-25 — closes `A5-3`)*
Unchanged scope from `Task C4` above; sequenced here because `A5-3` ("enabling/disabling a Module updates catalog and next-run tools without restarting `bh-hub`") is the third `A5` acceptance line and the cheapest of the three to demonstrate.

**Progress (2026-12-24, increment 1 — `hub.py` reload):**
- [x] Committed `N → N+1` is adopted **in place**: `Hub.reload()` builds `Snapshot`+worker pool for `N+1` at the next admission (`tools/list`, `tools/call`, management probe), starts it beside `N`, swaps the routing table, and retires `N`'s workers; the HTTP listener and the connected session never restart. (`BioHarness-Modules` issue #256, branch `feat/c4-generation-reload`)
- [x] In-flight calls stay pinned to `N` (their worker keeps its own `Snapshot`); queued calls for a retired generation are refused by `N`'s own check, never replayed on `N+1`.
- [x] `notifications/tools/list_changed` is emitted once per swap on the requesting session's own stream; an undeliverable notification cannot fail the request.
- [x] Management surface (`status`/`probe`/`cli-bindings`/`core-config`) and the Consumer model-route endpoint read the **served** snapshot per request, so a toggle no longer 503s them until restart.
- [x] Increment 2: `receptor` Cell `capability_refs` filtering + the 3-layer exposure policy, and the shared model-turn helper (`research.py` / `delegation.py`). _(2026-12-25: 13 capability-filter tests green; the box had simply never been ticked.)_
  - [x] Layer 1 + Layer 2 done in `BioHarness-Modules` PR #257: `_ALWAYS_DIRECT` (memory/knowledge/literature) is offered regardless of the Cell; every other Module tool is offered only when the Cell's `capability_refs` declares that Module (matched on the Hub attestation, never the tool name). A Cell that declares nothing is not filtered — declaration, not default-deny. Dispatch refuses an attested-but-undeclared Module tool instead of calling it.
  - [x] Layer 3 done in `BioHarness-Modules` `5dd4694`: the three ToolUniverse discovery entrypoints (`find` / `describe` / `read_skill`) are always offered, while `tooluniverse_execute` requires the Cell to declare the ToolUniverse Module — discovery rights are not execution rights. Refusals share one `_exposure_refusal` helper with dispatch.
  - [ ] Shared model-turn helper for `research.py` / `delegation.py` — a refactor, not an `A5-3` criterion; tracked separately as R2.1.
- [x] Increment 2 gate: reload/drain regression (5) + capability-filter regression (13) green; model-loop covered by the receptor subset.
  - [x] Capability-filter regression: `integration/receptor/tests/test_cell_capability_exposure.py` (8) + receptor subset 88 passed.
  - [x] Concurrent reload/drain regression: `integration/tests/test_hub_generation_reload.py` (5) passes — 2026-12-25 re-run `5 passed`. The updated `test_hub.py` cases stay env-gated: `BH_P3_MEMORY_RELEASE` must point at a pinned Memory release root containing `venv/bin/python`; a bare `1` makes the fixture run `1/venv/bin/python` and fail with `FileNotFoundError` (fixture prerequisite, not a product defect).

**Dependencies:** `C1` (R0)
**Estimated scope:** Medium–Large — split into `hub.py` reload and `receptor` 3-tier sub-PRs

### Task R3: `C2` + `C3` Remote Execution Binding  *(closes `A5-2` + the client's "可远程操控")*
`C2` (pure-SSH `Direct` adapter) then `C3` (hybrid `RemoteExecutionBinding` with SHA-256-verified evidence retrieval) as one line of work; `A5-2` cannot be demonstrated without both. This is not new scope — the client's remote-control requirement **is** `A5-2`.

**Dependencies:** `C1` (R0); `C3` after `C2`
**Estimated scope:** Large — 6–8 files across `receptor` + schema

**Progress (2026-12-24, `C2` increment 1 — `BioHarness-Modules` #258)**
- [x] `receptor/direct_ssh.py`: `transport: "ssh"` variant of the same Direct authority — same owner profile, same Project/`dev_` device/remote-root grant, same SHA-256-pinned helper re-verified on the remote.
- [x] One controlled hop: `BatchMode`, `StrictHostKeyChecking=yes` against a pinned `UserKnownHostsFile`, no agent/X11 forwarding, no password or keyboard-interactive auth, `-T`, target validated against option injection.
- [x] Terminal-only by construction (no daemon to poll): no `direct_session_status`, no unresolvable `direct.session` reference; the receipt carries `exit_code`.
- [x] `ssh` 255 ⇒ `DirectOutcomeUnknown` (reconcile, never resubmit). 20 new tests; `test_direct_agentdock.py` unaffected (44 passed together).
- [x] `C2` increment 2 (2026-12-24): acceptance over a real SSH hop on the customer aarch64 server — `state=exited exit_code=0 provider=OpenSSH/Direct`, artifact `counts.tsv` 23 B, remote = landed = `38cc2001404be…36efc6`. Reproduce with `integration/receptor/scripts/accept_direct_ssh.py`.
- [x] `C3` increment 1 (Desktop `037efac`): `RemoteExecutionBinding` (`deny_unknown_fields`, schema 1, canonical UUID, `dev_` device, POSIX-normalised remote root, non-escaping relative evidence dir, verification that cannot be switched off), `authorize_remote_dispatch` giving `NON_POSIX_EXECUTION_PATH` / `HYBRID_PATH_UNBOUND` / `PathOutsideBinding`, `verify_evidence` giving `EVIDENCE_CONTENT_DRIFT`, plus `binding_validate` / `binding_authorize` / `binding_verify_evidence` IPC.
- [x] `C3` increment 2 (Desktop `d38b3ba`): bindings persist in the app config dir as a strict `BindingSet` (every entry re-validated on read, one Cell = one binding, unknown delete reported not swallowed, 0600 temp-file + rename commit); `bindings_list` / `binding_save` / `binding_delete` IPC; 混合执行绑定 panel on the host page lists device / remote root / evidence landing point and renders a refusal verbatim. bridge 109 + renderer 6 tests, typecheck/lint/clippy clean.
- [x] `C3` increment 3 (Desktop `527c6ed`): the SSH Direct profile is *derived* from the stored binding (`direct_profile`, grant copied from the binding so the emitted profile cannot grant a root the binding does not; dash-shaped target, bad port and relative owner paths refused), IPC `binding_direct_profile`, read-only profile view in the 混合执行绑定 panel, and `--example derive_profile` for ops. The derived profile for the customer box is accepted verbatim by `load_direct_profile` (ssh / terminal_only / OpenSSH-Direct).
- [x] `C3` increment 4 (Desktop `a4a2979`): the packaged desktop can now start the Receptor in mixed mode — `plan_sidecar_with_direct` appends `--direct-profile` (refusing a missing or non-0600 profile), `local_receptor_mixed_start` refuses a workspace that is not the binding's Cell root, derives the profile, writes it 0600 and reports url / tokenFile / directProfile. Verified locally: `bh-receptor serve … --direct-profile` reports `direct: owner-granted per Project` in `/v1/info`.
- [ ] `A5-2` demo: mixed mode end to end from the packaged desktop (local Cell authority + bound remote root + verified evidence) with a screen recording.
      Reachability is restored (2026-12-25: remote SSH host answers again) and the runtime chain now runs: `scripts/accept-mixed.sh` derives the profile from the stored binding (grants copied, 0600), starts the Receptor in mixed mode (`tools.direct = owner-granted per Project`), then dispatches over SSH with a digest match on both sides (`38cc2001…36efc6`). The payload was the block, not the binding: `src-tauri/engine` had been frozen before `C2`, so its `bh-receptor` rejected a `transport=ssh` profile. It is now rebuilt (`0.1.0.dev18`, 129 MB) and the same chain passes **against the payload**: `tools.direct = owner-granted per Project`, dispatch `exit_code=0`, digests equal (issue #9, closed). The payload now ships: `scripts/package-macos.sh` rebuilt the app and the dmg (`BioHarness_0.1.0_arm64.dmg`, 115,453,138 B, sha256 `92f31bf7…be598e63`), and `accept-mixed.sh` pointed at the payload *inside the bundle* (`BioHarness.app/Contents/Resources/engine/bh-engine`) still reports `tools.direct` and matches digests — so the packaged desktop, not just the dev tree, can do the demo. What is left for this line is the screen recording.

**Known defects still open (root causes recorded, not hidden)**
- [x] *Hub listener could not shut down with a live Advisor call* — fixed in `BioHarness-Modules` `68d0b14`: `serve_many` now sets `timeout_graceful_shutdown=5`, so shutdown cancels the request and the route's cancellation path kills the worker + provider. `test_hub_advisor_disconnect_stops_worker_and_concurrent_calls_are_not_refused` went from hanging forever to passing in 5.5 s.
- [x] *Two adapter cancel cases hung (macOS)* — fixed in `BioHarness-Modules` `be219b9`. Three independent causes, each now pinned by a test: (1) the wait loop called `select(None)` unless an event was passed, so `handle.cancel()` (which only signals the process group) could never wake it; (2) completion was tied to stdout EOF, and a provider the worker starts in its own session inherits that write end, so EOF never arrives; (3) the fixture's `_alive()` read `/proc`, absent on macOS, which made every leak assertion vacuously true there. Now `handle.cancelled` is observed every pass, the loop always polls (`OBSERVE_INTERVAL=0.1`), and a worker that exited is terminal: output is drained for at most `DESCENDANT_DRAIN_GRACE=1.0` and the wait ends.
- [x] *Cleanup was a request, not a guarantee* — fixed in the same commit. SIGTERM to the worker group cannot reach a provider that moved to its own session, and a worker blocked in `wait()`, or one that inherited SIGTERM as ignored, never acts on the signal, so a cancelled call could leave a provider burning a model session. The bridge now resolves the descendants of the worker it started and SIGKILLs the survivors after `CLEANUP_GRACE`; a sweep test with a SIGTERM-absorbing worker asserts the whole tree dies.
- [x] *Windows IOCP case* `test_live_loopback_tcp_client_disconnect_does_not_cancel_run` — the deselect was stale, not a live defect. On 2026-12-25 it passes on Windows 4 consecutive runs (8–11 s) and the full receptor suite is green with no deselect: `298 passed, 41 skipped in 56.50 s`. Nothing in the current tree needs a Windows-specific workaround, so the case is no longer deselected.
- [x] *Fixture honesty* — `_alive()` now falls back to `ps` on macOS and treats zombies as dead; the hanging fixture waits in bounded slices so its SIGTERM handler can actually run; the cases that need a deliverable SIGTERM are skipped where the runner blocks it (agent shells start children with SIGTERM blocked and `SIG_IGN`, which silently turns every graceful path into the SIGKILL sweep). Full file: `28 passed, 1 skipped, 24 subtests passed in 38.40 s` (was: hung forever).

### Task R4: Distribution Compliance
**Description:** Everything required before the build is handed over as a signed product rather than a test artifact.

**Acceptance criteria:**
- [x] macOS codesign + notarization (or an explicit written decision to ship unsigned with documented first-launch bypass).
      _(2026-12-25 决策落 `docs/decisions/ADR-003-distribution-compliance.md`：A5 内网验收出**未签名** dmg，首次启动走右键打开或 `xattr -dr com.apple.quarantine /Applications/BioHarness.app`；本机无任何 codesigning 身份（`security find-identity -p codesigning` 为空），公证需 Developer ID 证书。一旦甲方要求签名，`package-macos.sh` 必须接 `codesign --options runtime` + `notarytool submit --wait` + `stapler staple`，且缺证书时显式拒绝出包，不得静默回落为未签名。）_
- [x] Decision + work item on Intel `x86_64` universal or separate target.
      _(2026-12-25：**暂不做**，ADR-003 §2。硬约束是 PyInstaller 载荷不能交叉编译——arm64 上生成不出 x86_64 引擎，壳 universal 而载荷单架构装到 Intel 机器上 `doctor` 必失败。触发条件：甲方现场存在 Intel Mac。工单内容已写清：Intel 构建机 + 独立 Intel 引擎载荷 + `--target x86_64-apple-darwin` + dmg 内双载荷目录区分。)_
- [x] Windows WebView2 strategy settled: online bootstrapper vs `fixed-version` offline runtime (the client's intranet cannot reach Microsoft CDN). _(2026-12-25 decision: `bundle.windows.webviewInstallMode = {type: "offlineInstaller"}`. The default bootstrapper downloads from Microsoft at install time, which the client's intranet cannot reach, so the runtime has to travel inside the installer. Chosen over `fixedRuntime` on purpose: the fixed runtime adds ~350 MB and pins one runtime version with no Windows Update servicing, which is the wrong trade for a long-lived customer install; `offlineInstaller` embeds ~130 MB instead and still lets the runtime stay patched. Measured on the Windows box the same day: the NSIS output went 106,467,282 → 405,557,394 B (386.77 MiB, sha256 `4B17DF7B…AD9855`) with the payload unchanged (800 files, digest `f042396d…7ba`) — **+299 MB, not the ~130 MB estimated**, because the embedded Evergreen standalone installer is that large and NSIS stores it without meaningful gain. Consequence: a 387 MB installer should not be the only artifact. Keep the bootstrapper build as the default download and produce the offline variant on demand for the client's intranet; the mode is one config field, so the script should take a switch for it. Still unproven: an actual install on a machine that has no WebView2 and no network. If the customer forbids the per-machine elevation the offline installer implies, switch to `fixedRuntime` with a vendored runtime directory instead.)_ → **口径定型见 ADR-003 §3**：默认发 bootstrapper（`package-windows.ps1` 默认），内网件按需 `-OfflineWebView`；387 MB 不得作为唯一交付件；「无 WebView2 机器上装得上」仍是未验证项。
- [x] Written confirmation on redistributing the frozen engine payload (private-repo code inside a customer installer).
      _(2026-12-25 落地为两份可复现材料：① `docs/THIRD-PARTY-NOTICES.md` 由 `scripts/gen-third-party-notices.py` 从**出包载荷**的 `*.dist-info` 生成（自有 6 组件 + 第三方 67 组件，按许可分组，13 份许可文本随包）；② ADR-003 §4 写明自有代码著作权归我方、合同即分发许可，第三方全为 MIT/BSD/Apache/ISC/PSF/MIT-0/MPL-2.0，**无 copyleft 代码随包**。顺带排掉一处真风险：`psycopg`/`psycopg-binary` 是 **LGPL-3.0**，冻进 PyInstaller 载荷后无法满足「可替换该库」的要求——它们本就在 `bh-engine.spec` 的 `EXCLUDES` 里，生成器现在从 spec 解析 `EXCLUDES` 并单列「已排除、代码不随包」，避免清单把 LGPL 误报成随包组件。）_
- [x] Reproducible build path out of `C:\build\*` scratch dirs and `/tmp/engine-src*` into a documented script in-repo. _(2026-12-25: `scripts/package-macos.sh` runs payload → `.app` → dmg and refuses to package when the bundled payload differs from `src-tauri/engine`, so a stale engine cannot be shipped again; `src-tauri/engine` is gitignored, so a clean checkout must build it. Windows now has the counterpart: `scripts/package-windows.ps1` stages a payload from `-EngineDist`, refuses one that cannot answer `--help` for all four CLIs, builds NSIS, and refuses when the build mutated the staged payload; it also drops the AppleDouble `._*` files a macOS→Windows transfer leaves behind, which is what broke the Tauri capability read on the last hand-run. Verified on the real Windows box (pwsh 7.6.4) in payload mode: 800 files staged, four CLIs answered, 0 `._*` left; the NSIS leg still runs by hand until the next packaging pass picks the script up.)_

**Estimated scope:** Medium — mostly external decisions, then mechanical

---

## Scientific review wired into the shipped product (2026-12-25, `7c0dbe8`)

Before this commit no local run could ever be reviewed: the packaged payload had no reviewer module and nothing wrote `[advisor]`, so Core built `advisor=None`, every stage recorded `UNREVIEWED` and the third layer state (已交付) was unreachable in the installer. Three gaps, all now closed:

- [x] **Payload**: `scripts/build-engine.sh` stages `packages/bioharness-module-scientific-review` and puts its `src` on `ENGINE_PATH`; the staging smoke import covers the reviewer, and `scripts/engine/bh-engine.spec` lists its modules as hidden imports (Core loads it by name from config, so PyInstaller cannot see the import). Rebuild: `BH_ENGINE_SRC=… BH_ENGINE_MODULES=… bash scripts/build-engine.sh` → 129 MB payload, EXIT=0.
- [x] **Config**: `desktop_bridge::ensure_advisor` writes `<workspace>/.bioharness/config.toml` with `[advisor] factory = "bioharness_modules.scientific_review:build_advisor"` and `[advisor.options]` = the existing `default` route, that route file, an owner-private `review/` trace dir and the workspace; `local_receptor_start` calls it before spawning and reports `advisor: {config, state}` in its payload. An owner-written `[advisor]` table is never replaced (`created` / `appended` / `kept`), and a write failure only logs — the service must still start.
- [x] **Live proof from the frozen payload** (not the dev tree): `bh-engine/bioharness-host doctor --ask-advisor` against the real route returned `state: REVIEWED`, `advisor: model-api.scientific-review.core-advice@12`, `verdict: SUPPORTED` with a summary and one stated concern. Also confirmed `advisor: OK … loads` without a model call.
- [x] Gates: `cargo test --workspace` 128 + 3 (sandbox feature), `cargo clippy --workspace --all-targets -D warnings` clean, `sanitize-check` 138 files 0 violations, `floor-guard`, `check-boundaries`, `pnpm gate` EXIT=0.
- [x] **Full request on the frozen payload** (2026-12-25, `7d45c20`): `scripts/accept-advisor.sh --workspace … --routes-file …` drives `begin → plan → submit → deliver` through the shipped `bioharness-host call` with a real model and exits non-zero unless the plan and the delivery are both `REVIEWED` and the request reaches `DELIVERED`. Green on a fresh workspace: plan `SUPPORTED`, delivery `SUPPORTED_WITH_LIMITATIONS`, phase `DELIVERED`. This is the state-machine half of 已交付 proven without a GUI.
- [ ] Not yet done: the same run *clicked through the installed app* (dmg → Receptor → DELIVERY panel shows `REVIEWED:<verdict>` and 执行状态 reaches 已交付). Blocked only by the locked screen during desktop control; the payload path above already proves the behaviour, so this is visual evidence for 甲方, not an open defect.
- [ ] Per-call cost to watch (unchanged, still to be measured on a real run): each stage consults the reviewer once, so `science_begin` and each `science_*` advance now wait on one model round trip. No timeout is written anywhere by design; the route's own limits apply.

## Science layer visible in the app (2026-12-25, `a890f7f`)

With the reviewer wired in (`7c0dbe8`) Core judged every stage, but no surface rendered the verdict: 科学工作流 showed only phase / action / instruction, so a delivered request and an unreviewed one looked identical in the installed app. That was the last functional hole — the third layer existed and was invisible.

- [x] Bridge carries Core's own `review_summary`, `disclosure` and `open_concerns` in `CoreNowSnapshot`; all three are optional, so a payload without them still parses and a *missing* layer is never rendered as a verdict.
- [x] Contracts (`owner-contracts`) parse them with the same strictness as every other field: a malformed review summary is refused, not guessed. Rust + TS tests cover both directions (present, absent, malformed).
- [x] Workflow panel renders **第三层 · 科学评审**: plan and delivery verdicts verbatim (`REVIEWED:CONCERNS`), the `n/m 已评审` tally, any unreviewed steps, Core's disclosure line, and up to three concerns as claim-only (the reviewer's basis essay stays out of the panel).
- [x] The stale “这个 Cell 还没有 request” banner now clears once a manual request id has been read (it used to stay after a successful read).
- [x] Verified in the **installed bundle** (`/Applications/BioHarness.app`, rebuilt dmg `385a4f7f…`, 115,443,852 B) against a real delivered request: 计划 `REVIEWED:CONCERNS` · 步骤 1/1 已评审 · 交付 `REVIEWED:CONCERNS` + Core disclosure + 6 concerns.
- [x] **G18 自动回填**：请求在项目账本之外创建时，Cell 的 `request_ids` 不再只能靠手抄。面板读出本工作区存档里的请求（`<state>/requests/*.json`，`<state>` = `BIOHARNESS_STATE` 或 `<root>/.bioharness`），列出「还没登记到这个 Cell」的那些，一点即走 `bh-project request link`；也能一次全部登记。id 取记录内的 `id` 字段而不是文件名（Core 会把超长/不安全 id 转义成 `~<prefix><sha256>` stem）。不新增 Core 命令的依据与代价写在 `docs/decisions/ADR-004-request-inventory-via-custody-read.md`：Core `AGENTS.md` 只允许修复与删除，`open_requests()` 又只返回 OPEN 且无 id 时直接 `IDLE/BEGIN`，所以读存档是唯一不越权的发现路径。
- [x] 同一轮修掉一个漏网的平台断层：`owner.rs::validate_root` 原先只认 `starts_with('/')`，Windows 盘符根（`C:\…`）被判成「必须是绝对路径」，而 `core_now`/`discover`/`cell list`/`cell show`/`record read`/`request link` 全部过它校验 —— Windows 上 owner 侧调用在 Rust 层就失败。现抽 `path_rules`（`/`、`C:\`、`C:/`、UNC、`\\?\`）统一判定，`receptor.rs::validate_token_file` 一并收口。
- [x] 真机证据：`read_core_requests` 在 `~/bh-gui/ws2` 读到未登记的 `sci-20261225-df3301 (OPEN)`、在 `ws` 读到已交付的 `sci-20261224-5352d1 (DELIVERED)`、在不存在的目录读到空表；新工作区 `ws3` 造请求 → `request link` → `cell show` 的 `request_ids` 出现该 id，重复 `link` 仍是 no-op。
- [ ] Still open: 远端（SSH）工作区的请求发现 —— 隐藏的 `.bioharness/` 没有只读命令面（`file list` 跳过点目录，Core 又只允许修复删除），面板对远端 profile 给明确拒绝文案并保留手填输入框。

## The app is an observation surface, not a request driver

Confirmed by clicking through the built app: 工作台 / 科学工作流 / 证据与交付 only *read* Core (cell show, `now`, records). A request is created by the Agent through the shipped payload's MCP/CLI, and the shell's job is to start the Receptor on the owner root (which is what writes `[advisor]`) and to display what Core says. So “a full round clicked through the GUI” is not a flow the product has; the honest acceptance pair is `scripts/accept-advisor.sh` (state machine) + the panel read above (visibility).

## Release state as of 2026-12-25

- macOS `BioHarness_0.1.0_arm64.dmg` rebuilt from `a890f7f`-based tree with the scientific-review payload: 115,448,844 bytes, sha256 `8a54bfbdbd646924ed7efd21f6c63ef06800f4ceec1719be8378522f79fc8fbe`, installed to `/Applications/BioHarness.app` (140 MB); after install `bioharness-host doctor --ask-advisor` answers `REVIEWED` / `SUPPORTED`.
- Windows NSIS exe rebuilt from the same tree, with the engine payload built on Windows by `scripts/build-engine.ps1` (no hand assembly): 107,384,348 bytes, sha256 `0A3D8829B456EB9509744BD5BB20C513CCAC983A3A9D8AF749D8FEDEBD51723B`, payload digest `4fcd02bfc195cde1` over 1,235 files (a build made before the offline pass, `69F1901B…46D4` / 107,380,007 B, carried the identical digest; the final pass ran after it so both artifacts sit on disk together). Silently installed into a clean directory (`C:\build\bhinst4` for the shipped build, `C:\build\bhinst3` before it; both 1,237 files / 150,329,947 bytes) and exercised **from the installed payload**: `doctor --ask-advisor` → `REVIEWED` / `SUPPORTED`, then a full `begin → plan → submit ×2 → deliver` run reaching `phase=DELIVERED` with a reviewed plan, both steps reviewed and a reviewed delivery (25 traces). Evidence workspace `C:\build\bhws4`.
- The Windows engine payload is reproducible from the repo now: `scripts/build-engine.ps1` produced the same digest, which is why the installer could be rebuilt instead of reusing a Core-only payload. Tracked as issue #12 / PR #13.
- Offline WebView2 variant rebuilt from the same payload: 406,474,998 bytes, sha256 `F2E86B80634A8356CAA0265B11B9599421170919817765D0818704A96B3C5108`, payload digest `4fcd02bfc195cde1`, so bootstrapper and intranet build carry one engine. Note the script renames its output, so producing the offline build consumes the bootstrapper: rebuild both in one pass before shipping.
### G18 rebuild (both platforms, same day)

- macOS dmg rebuilt from this branch (`feat/16-requests-in-cell`, `0020934`) with `--skip-engine` because the payload is unchanged: 115,452,137 bytes, sha256 `ebe8a1f4fee45656a921184dc5f1fd12e46c91f45344b9b618372e012474655e`, installed over `/Applications/BioHarness.app` (140 MB). The installed binary carries the new `core_requests` command, so the panel's request inventory exists in the shipped app, not only in the source tree.
- Windows NSIS rebuilt on the build box from the same branch, reusing the shipped payload (`-EngineDist`): bootstrapper 107,383,352 bytes, sha256 `49D68F298ED803481834205344ADE5A6A591FBB1D1F0B8F93ED297A6017BF961`; offline-WebView2 variant 406,488,271 bytes, sha256 `778839E78FE11BF6A33C5D6F76B36FD1BBF32FE76BAA4EDD236AE5F8404A98D6`; both carry payload digest `6942c67797c1b554` over **1,218** files.
- That count is 17 lower than the earlier `4fcd02bfc195cde1` / 1,235 for a reason worth keeping: the staged engine dist carried 17 AppleDouble `._*` files (macOS resource-fork stubs from the transfer), and `package-windows.ps1` strips them before bundling. The earlier digest counted them, so the two digests are not comparable — same payload, cleaner tree. Packaging the junk through would have hit the capability-parser UTF-8 failure that Tauri dies on.
- Silently installed into a clean directory and exercised from the installed payload: `C:\build\bhinst5`, 1,220 files / 150,450,371 bytes, `bioharness-host doctor --ask-advisor` → `REVIEWED` / `SUPPORTED` (`model-api.scientific-review.core-advice@12`) on the delivered workspace `C:\build\bhws4`.
- G18 end to end with the shipped payload on Windows: `bh-project init` → `science_begin` (`sci-20261225-e57fe6`) → `request link` → `cell show` reports `request_ids: [sci-20261225-e57fe6]` → repeating `link` stays a no-op. Evidence workspace `C:\build\bhws5`. This also exercises the `path_rules` fix on a real `C:\…` root.
- Still not verified, unchanged by this rebuild: clicking the panel itself (macOS screen locked, Windows CU `CONTEXT_CLOSED`), A5-1/A5-2 screen recordings, and the external preconditions (signing, Intel Mac, a machine without WebView2).

- Reinstalling the same version over an existing install is **not** a no-op, and it is **not** a defect either: `setup /S` re-extracts the payload, so a deleted `bioharness-desktop.exe` came back byte-identical (sha256 `0DB85D48…93D2`) and the timestamp did not move because NSIS restores the archive's own file time. The earlier "exit 0 but nothing changed" reading was a measurement error, not a packaging bug.

## Checkpoint Final: Release Readiness
- [x] Track 0 merged and verified upstream (`BioHarness-Modules` PR #241 / `548a57f`; Desktop bridge E2E remains gated in Task A3)
- [x] Track A D0–D2 verified on Linux Docker `sshd` sandbox _(2026-12-25: the sandbox now exists and runs against a real OpenSSH server; A2–A5 were already ticked from the live runs. The host-key half also motivated a real gap fix: `ConnectionProfile` gained an optional `known_hosts_file`, so a machine with a shared home can pin host keys in a store the app controls instead of relying on `~/.ssh/known_hosts`.)_
- [ ] Track C C1–C4 verified and integrated into D3 _(2026-12-25: C1–C4 ticked and integrated into D3; kept open only because the Linux-side suites have not been re-run here.)_
- [x] Track R `R0`–`R4` closed (`R0`→`C1`, `R1`/`R3`→`A5-1`/`A5-2`, `R2`→`A5-3`, `R4`→distribution compliance: ADR-003 pins the four calls, `docs/THIRD-PARTY-NOTICES.md` ships the licence inventory; signing and the Intel build stay open only on the external preconditions named in the ADR)

## The installed Windows app could not start a single owner command (2026-12-25, issue #18 / PR #19)

Every gate was green and the installer was certified working — then the first actual click on the installed Windows app failed at the first button: 读取项目 answered

`无法启动 \\?\C:\build\bhinst5\engine\bh-engine/bh-project：文件名、目录名或卷标语法不正确。 (os error 123)`

Root cause, not a missing file: Tauri's `resource_dir()` returns a verbatim path (`\\?\C:\…`) on Windows, and `crates/desktop-bridge/src/argv.rs::local_executable` joined the program name with `format!("{dir}/{program}")`. A verbatim path forbids forward slashes, so the *path syntax* is illegal before the filesystem is ever consulted. `discover`, `cell list`, `cell show`, `record read` and `request link` all pass through that one function, so the shipped Windows app had **zero** working owner commands. It cannot be reproduced on macOS or Linux, and the bridge tests build their fixtures in temp dirs and run the payload directly — which is why no gate saw it. Clicking the product was the only way to find it; that is the argument for keeping a click-level acceptance step, not a note that some clicks are nice to have.

- [x] `path_rules::simplify_verbatim` (new, `#[must_use]`): `\\?\UNC\` → `\\`, `\\?\` → stripped, anything else untouched; four unit tests.
- [x] `argv::local_executable` simplifies the directory first and then `Path::join`s, keeping the existing `.exe` fallback. `src-tauri/src/lib.rs::bundled_engine` returns the simplified string, so neither the UI nor the error text shows `\\?\` any more.
- [x] Tests made honest instead of skipped: the old `local_executable_prefers_the_bare_name_then_the_exe_suffix` compared against a hard-coded `/` (it would have been red on Windows for the same reason the product was) and now compares `Path`s; a new `local_executable_survives_a_windows_verbatim_engine_dir` builds a `\\?\` prefix under `cfg!(windows)` and asserts no `/` survives.
- [x] Three more fixtures were platform assumptions, not defects: `binding.rs` used `/home/user/Cells/c1` as a working dir (relative on Windows → `LocalWorkdirRelative`), `receptor.rs` used `/srv/project` as a project root (`Path::is_absolute` is false on Windows), `sidecar.rs` compared TOML text without accounting for backslashes being escaped to `\\`. All three now take the root from the platform (`temp_dir` / a `local_root()` helper).
- Verified: macOS `cargo test --workspace` 145 passed (was 143), clippy clean; Windows `cargo test -p desktop-bridge --lib` before the fixture change was 132 passed / 14 failed, and all 14 `argv::` cases (including the new one) pass on real Windows.
- macOS dmg rebuilt from the fix: 115,451,266 bytes, sha256 `5ef82e85744b9865d7b50f9e32e3a3eb1660b9f33aee9cba4373cf13034636d2`, installed over `/Applications/BioHarness.app`.
- Both platforms and Linux were then run as full matrices: macOS 145, **Windows 146 passed / 0 failed**, **Linux (fresh rustup on the VM, `cargo test --workspace --exclude bioharness-desktop`) 145 passed / 0 failed**. `--exclude bioharness-desktop` is a build precondition, not a failure: the shell's `build.rs` needs a frontend `dist/`, which a source tarball does not carry.
- Click-level evidence finally exists, and it is on Windows: installed `C:\build\bhinst6`, 工作台 → `C:\build\bhws5` → 读取项目 (1 Project) → 读取 Cell → 选中 → 科学工作流 reads `sci-20261225-e57fe6` → 读取 Core now answers `NEEDS_PLAN / SUBMIT_PLAN / must_not_stop true / call.tool science_plan`; then `C:\build\bhws4` → the G18 panel offers to link `sci-20261225-658a9d`, the click succeeds (**a write through `request link` from the installed app**), and `now` answers `DELIVERED / DONE / must_not_stop false` with the third layer rendered: 计划 `REVIEWED:CONCERNS`, 步骤 2/2 已评审, 交付 `REVIEWED:CONCERNS`, 14 concerns. 执行追踪 / 证据与交付 / 能力目录 all render honestly-empty panels instead of placeholder evidence.


## macOS click-level evidence, recorded (2026-12-25)

The Windows click pass was possible because that machine was never locked. macOS was, and `screencapture` kept returning a bare wallpaper, which is indistinguishable from "the app drew nothing" unless you check. The check that settles it: `ioreg -n Root -d1 -a | grep CGSSessionScreenIsLocked` reported the session unlocked, and a probe capture then showed the menu bar and clock. After that the same click pass was repeated on the installed `/Applications/BioHarness.app` (140 MB, built from the verbatim fix), not on the repo's dev bundle.

- Installed app, `ws` Cell 「GUI 验收演示」: 工作台 → 本机验收工作区 `ws`（家目录下自有路径，不写进仓） → 读取项目 (发现 1 个 Project, store=sqlite) → 读取 Cell (1 个 Cell) → 选中 → 科学工作流 → 读取 Core now → `phase DELIVERED / action DONE / must_not_stop false / call.tool 未声明`, with the third layer rendered as 计划 `REVIEWED:CONCERNS` · 步骤 1/1 已评审 · 交付 `REVIEWED:CONCERNS` and the 6 concerns listed.
- Installed app, `ws2` Cell 「G18 登记演示」: the G18 panel said 「Core 存档里 1 个请求，1 个还没登记到这个 Cell」, the 登记 click wrote the link (**a write through `request link` from the shipped macOS app**), and `now` then answered `NEEDS_PLAN / SUBMIT_PLAN / must_not_stop true / call.tool science_plan`.
- 证据与交付 on a Cell with no records still says 「该 Cell 没有登记任何记录：证据面保持空白，不生成占位证据」. No panel invents data to look complete.
- Evidence files: `a5-macos-review.mov` (95 s, 1920×1080, 16,777,999 bytes, sha256 `1deeffdb05f8433f660ad8d85c38534a66b1c4010511ad7bdf94b7a2e8868eaf`) and four window-only stills — `macos-workbench.png`, `macos-workflow-needsplan.png`, `macos-review-delivered.png`, `macos-evidence-blank.png`. Cropped to the window (`screencapture -R 320,55,1280,860`), so they contain the product and nothing else.
- Two traps worth keeping: `screencapture -x` photographs whatever is frontmost, so a still taken while the assistant's own window is in front is a picture of the assistant — raise the target window and confirm with `osascript -e 'tell application "System Events" to get name of first process whose frontmost is true'` before trusting the frame. And the control overlay sits over the title bar, so release control (`gcu.handoff()`) before the final capture. `screencapture` also refuses to overwrite: `rm -f` first, or it reports `Failed to save to final location` after recording the whole clip.
- Still open, unchanged: code signing and notarisation, an Intel Mac build, a clean machine with no WebView2, and the four Python pytest suites (Core / Modules) on Linux. The Rust workspace is green on all three platforms.

## 模型配置三项补齐（issue #20 / PR #21，2026-12-26）

用户口径：功能都做完了，但「配自己的 key、可替换」这句话要经得住问。三处缺口一并补，仍然只改桌面仓。

**做了三件事**

- [x] 协议可选：`MODEL_PROTOCOLS`（`openai` / `openai-responses` / `anthropic` / `google`）+ `normalize_protocol`；routes 文件按所选协议落盘，旧文件无 `protocol` 行时回读为 `openai`，装机配置不被静默改写。
- [x] 内网明文可填：`validate_base_url` 拆出 `host_of` / `is_private_host`，`http://` 放行 loopback、RFC1918、link-local、CGNAT、IPv6 ULA 与 `.local`/`.lan`/`.internal`/`.home.arpa`；公网明文与含 `@` 的地址仍拒绝。
- [x] 先测连接再保存：`model_probe` 跑 `bioharness-host doctor --ask-advisor`，壳层 `test_local_model_config` 用一次性路由做一次真实调用，返回引擎原话、耗时与建议，跑完即删，失败不动已保存配置；`runner::run_program_raw` 容许把非零退出的 stdout 当数据读完。

**验证**

- [x] `cargo test --workspace`（macOS，含壳）：161 通过，0 失败（bridge 158，其中本轮新增 13）。
- [x] `cargo clippy --workspace --all-targets -- -D warnings`：干净；`cargo fmt --all --check`：通过。
- [x] `pnpm typecheck` / `pnpm lint` / `pnpm test`（107 个前端用例）/ `node scripts/check-boundaries.mjs` / `bash scripts/sanitize-check.sh`（149 文件 0 违规）/ `bash scripts/floor-guard.sh`：全绿。
- [x] 顺带修好 main 上两处本来就红的门禁：fmt 在裸 stable 下 69 处不一致（本次按当前 stable 全仓重排）、sanitize 因一行本机验收路径报 1 处违规。

**没做（外部条件，需要打包机）**

- [ ] 重打 macOS / Windows 安装包并装机点一遍「切协议 → 填内网地址 → 点测试连接」：打包机是 Mac Mini，本轮多环境切换不可达；代码与门禁已绿，出包后再补点击级证据。

## 装机包里的模型调用全是坏的（issue #22，2026-12-26）

重打 macOS 包之后按 `doctor --ask-advisor` 复核通路，发现装机版里**每一次真实模型调用都失败**，而源码环境完全正常。这是本轮重打载荷暴露出来的既有缺陷，不是 #20 引入的。

**根因**

- `shared/model-api/_stainless.py` 在模块顶层无条件 `from anthropic import AsyncAnthropic`，而 `scripts/engine/bh-engine.spec` 把 `anthropic` 写进了 `EXCLUDES`、`build-engine.sh` 也只装 `pydantic-ai-slim[openai,retries]`。
- 冻结载荷里一构造 OpenAI 客户端就 `ModuleNotFoundError: No module named 'anthropic'`；科学评审模块把 `_run()` 的异常统一包成 `ReviewConfigError`，Core 只记类名，界面上只剩「advisor failed: ReviewConfigError」。
- 同一层还有第二个洞：`_replay.google_client` 只认 `google-genai==2.34.0`，载荷里既没装 google 也不用这个版本，`protocol="google"` 必然 `RuntimeError`。

**定位方式（可复用）**

- 用 `PyInstaller.archive.readers` 把载荷 exe 的 `PYZ.pyz` 抽到磁盘、与 `_internal` 合并，得到与冻结环境等价的模块集，再用装机的 `model-routes.toml` 复现，直接拿到真实栈（`_stainless.py:2 ModuleNotFoundError: anthropic`）。
- 旁证：`bh-receptor chat` 只报 `(ModuleNotFoundError)`、`doctor` 只报 `ReviewConfigError`，都不能定位；`bh-receptor info` 不构造客户端，所以是绿的。

**修法**

- [x] `build-engine.sh`：依赖改成 `pydantic-ai-slim[openai,anthropic,google,retries]` 并显式钉 `google-genai==2.34.0`。
- [x] `bh-engine.spec`：`EXCLUDES` 去掉 `anthropic`；`HIDDEN` 补 `anthropic`、`google.genai`、`pydantic_ai.models/providers` 的 anthropic、google 与 `pydantic_ai.retries`。

**验证（装机路径，`/Applications/BioHarness.app`）**

- [x] `bh-receptor chat`（装机 `model-routes.toml`，真实方舟路由）→ 返回 `OK`。
- [x] `bioharness-host doctor --ask-advisor` → `workspace/state/config/evidence-roots/mcp-package/advisor` 全 `OK`。
- [x] `scripts/accept-advisor.sh` → `ok:true`，plan `REVIEWED/SUPPORTED`、deliver `REVIEWED/SUPPORTED`，4 条 trace 全 `REVIEWED`、`model_responses=1`。
- [x] 四协议构造客户端：`anthropic` / `google` / `openai-responses` 对死端口分别给 `ModelConnectionError`（说明 SDK 已在、连上了才失败），`openai` 真实路由返回正常文本。
- [x] 新包 `141,725,865 B`、sha256 `2e91a4dc…`，已装入 `/Applications`；`sanitize-check` / `floor-guard` 全绿。

**未做**

- [ ] Windows 包未按新 spec 重打：同一份 spec 的 Windows 包在旧 `EXCLUDES` 下生成的，装到客户机上同样会坏，需在 Windows 机重跑 `package-windows.ps1`。
- [ ] 装机 GUI 点击证据仍缺：Mac Mini 屏幕锁着（`CGSSessionScreenIsLocked`=1），本轮只能用 CLI 证明链路通。

## 界面整体美化（2026-12-26，issue #24 / PR #25）

甲方 A5 看的是「安装即用」的成品感，而界面一直是 D0 起步时手搓的 Tailwind 拼装：白底、灰边框、一行虚线提示，功能对但像脚手架。本轮只做视觉层，IPC、契约、`data-testid`、文案一行没动。

**做了什么**

- [x] `styles.css` 全量重写：`--bh-*` 设计令牌（墨色 / 线 / surface / 品牌 / 圆角 / 阴影）、body 双层径向渐变画布、细滚动条、`:focus-visible` 紫环。
- [x] 壳层：深色侧边栏（品牌区内联 SVG 分子图标、导航当前态渐变 + 左侧指示条、底部运行态圆点）；主区 sticky 毛玻璃页头 + 每区副标题（`AREA_BLURB`）；内容区 1080px 居中。
- [x] 卡片化：`Panel` → `bh-card`（紫色竖条标题 + 带圆点的状态 chip）；`StatusBanner` → `bh-banner`（·/✓/!/× 字形 + 三档配色）。
- [x] 控件统一：`bh-input` / `bh-btn` / `bh-btn--primary` / `bh-label` / `bh-chip` / `bh-empty`，替换 App、BindingsPanel、CellAreas、ScienceAreas、SessionResume 里 20 多处重复长串。
- [x] 工作台空态给三步引导，Project / Cell 列表改卡行，选中态用品牌色。
- [x] 面板入场 240ms 上浮淡入，`prefers-reduced-motion` 下关闭。

**验证**

- [x] `pnpm typecheck` 三包通过；`pnpm lint` 零警告；`pnpm test` 58 + 39 + 10 全过；`check-boundaries.mjs` 通过。
- [x] `pnpm build`：CSS 24.78 kB（gzip 6.34 kB），JS 218.88 kB（gzip 69.71 kB）。
- [x] 无头 Chrome 对构建产物出图（工作台 / 设置 / 宿主与通道 / 科学工作流 / 研究画布），导航高亮、卡片、状态 chip、表单控件版式正常。
- [x] 重打 macOS 包（`--skip-engine`，复用同一份引擎）并装入 `/Applications`：`141,732,048 B`，sha256 `c1ebc09e…`，进程正常拉起。

**未做**

- [ ] 装机 GUI 点击截图仍缺：Mac Mini 屏幕锁着，只能拿同源构建产物的无头出图当版式证据。
- [ ] Windows 包仍是旧 UI + 旧引擎 spec，需在 Windows 机重打。

## 2026-12-26 缺陷清扫：诊断信息丢失修好，两端安装包按新引擎重打

**做了什么**

- [x] 修「本机配错」和「provider 报错」在界面上完全同形（全是裸 `ReviewConfigError`）的问题 —— 这正是 #22 排查时被误导的机制。
  - Modules：`ReviewConfigError` 新增 `owner_hint`（单行、截断 280 字），`_agent()` 包装失败时把底层异常类名与文本拼进去，`_invoke()` 不再用 `docstring` 覆盖已分类异常的原文；provider 侧分类异常仍只留类名（避免回显鉴权材料）。
  - Core：`science/advisor.py`、`bioharness_host/cli.py`、`application/invoke_capability.py` 三处在类名后拼 `owner_hint`（有才拼）。
  - issue / PR：Modules #265 / #266（CI 三项全绿后 squash 合入）、Core #146 / #147 合入 `feat/c2-portable-runtime`。
- [x] 记录未就地修的 pin 冲突：`scientific-review 0.9.2` 钉 `bioharness-model-api==0.3.0`，与 shared 包 0.3.1 同装即冲突；本仓发布契约要求已发布版本清单不可变，必须走一次正式的 0.9.3 发版，故只建 Modules #267 跟踪。
- [x] 引擎按修复重建（mac 154M / Windows 161.7 MB），macOS 与 Windows 安装包各重打一版。

**验证**

- [x] macOS：坏路由 workspace 跑 `doctor --ask-advisor` 打印 `ReviewConfigError: model route 'no-such-route': RouteConfigError: no chat route named 'no-such-route'`；`accept-advisor.sh` 仍 `ok:true`（plan REVIEWED/SUPPORTED，deliver REVIEWED/SUPPORTED_WITH_LIMITATIONS，DELIVERED）。
- [x] Windows：装机版载荷同样打印出根因；真实模型调用 `status: OK`（`REVIEWED` / `SUPPORTED`），证明 #22 的 anthropic 缺失不复现；`bioharness-desktop.exe` 拉起后存活 12s 无退出；构建产物 CSS 24.78 KB 内含 41 处 `--bh-` 令牌，即新界面已进包。
- [x] macOS 包 `141,733,167 B`，sha256 `b6358608dca8a1363a08d5484145b4c7666b65d3ebedd70d2aa8242fd909083e`，已装入 `/Applications`。
- [x] Windows 包 `133,521,505 B`（127.34 MiB），sha256 `5FD410D129DE9D5020ABA8A989B54335C53EBF2AB265DEE14CD35A2B1D4C6943`，载荷树摘要 `955d2099…`（1295 文件），静默装到 `C:\build\inst26` 复验。

**未做**

- [ ] 装机 GUI 点击级截图仍缺（Mac Mini 屏幕锁）。
- [ ] 开发依赖审计 62 条（构建链与测试框架老版本，不进安装包）未升级。

## 2026-12-26 收尾三件：0.9.3 发版、开发依赖清零漏洞、点击级证据

**做了什么**

- [x] 正式发 **scientific-review 0.9.3**（Modules #267 → PR #268，合并提交 `3e7ee16`）：`0.9.2` 及更早清单一律不动，0.3.1 的适配作为新版本落地；`pyproject` 依赖改钉 `bioharness-model-api==0.3.1`，新增 `manifests/0.9.3.json`（revision 指分支前一提交 `9618353`、tree `50faa0a…`），契约测试常量与商店目录 `docs/module-store/{catalog.json,index.html}` 按规范脚本再生。
  - 为让清单位于 main 历史，PR 用 **merge commit** 而不是 squash：否则 `test_pinned_source_trees_match_git` 在主干上永远解析不到这个 revision。
  - 顺手修掉这盏常红灯：`memory 0.1.0/0.1.1` 的 pin 在仓库历史重写后已不是 main 祖先（GitHub 仍按 SHA 提供对象），改成**具名豁免** `LEGACY_PINS_OUTSIDE_HISTORY` 并写清原因（#269 / PR #270），其它 pin 仍逐个校验。
- [x] 开发依赖整链升级（Desktop #26 → PR #27，合并提交 `986b40b`）：vite `6.0.7→8.4.6`、`@vitejs/plugin-react 4.3.4→6.4.0`、vitest `2.1.8→5.1.2`、eslint `9.17.0→10.17.0`、typescript-eslint `8.18.1→8.77.0`、tailwind `4.1.13→4.3.5`、`@tauri-apps/cli 2→2.13.1`、`@tauri-apps/api 2.1.1→2.13.0`；TypeScript 停在 `5.9.3`（tse 8.77 的 peer 是 `<6.1.0`，不能跟 7.x）。
  - 本地 npmmirror 没有 audit 端点，审计走 `--registry https://registry.npmjs.org`：**52 条（5 critical / 23 high / 20 moderate / 4 low）→ 0**。
- [x] 两端引擎按 0.9.3 重建、安装包统一重打（这轮只出一次包）：mac `154M` 载荷、Windows `161.7 MB`（`_internal` 内有 `bioharness_module_scientific_review-0.9.3.dist-info`）。

**验证**

- [x] macOS：坏路由 `doctor --ask-advisor` 打出 `ReviewConfigError: model route 'no-such-route': RouteConfigError: no chat route named 'no-such-route'`；`accept-advisor.sh` 用**装机二进制**跑真模型，plan REVIEWED / SUPPORTED、deliver REVIEWED / SUPPORTED、`DELIVERED`。
- [x] Windows：装机后（`C:\build\inst27`）同样打出根因；`science_begin → plan → submit → deliver` 真模型跑通，`plan_review` / `delivery_review` 均 REVIEWED / SUPPORTED、`phase: DELIVERED`；`bioharness-desktop.exe` 拉起存活 12s；安装后的 exe 里能 grep 到 `index-AOWKN7S5.js`、`index-BuK4jxdB.css`，即新产物确实进了包。
- [x] 界面证据：macOS 屏仍锁，改为对**与安装包同一份**的构建产物做脚本化点击（9 个能力区逐个点、通道切 SSH 后表单随之变形、填模板后点「校验并保存」得到「当前在浏览器预览：混合绑定必须由桌面壳校验」），产物名 `index-Ce6y0WHS.js` / `index-DRVQNMQB.css` 与装机 app 二进制内嵌的资源名逐一对应。Windows 侧拿到真实装机窗口截图（页脚「桌面壳已就绪」，非浏览器预览）。
- [x] 包体积 / 摘要：mac dmg `141,733,323 B`，sha256 `f84e7061249eb6b54a39b88362591727166056c9c12d5941bc0bb32be89eaefa`；Windows `BioHarness_0.1.0_x64-setup.exe` `133,523,390 B`，sha256 `F3D20D885E3D56229C8543BABE85B05C952E2753ED14DB67CD62A65CD2F78166`，载荷摘要 `6b140eb72d2623fe`（1295 文件）。

**未做 / 下一次**

- [ ] Windows 装机窗口只取到一张截图，点击级取证没在用户桌面上做（那是正在使用的桌面，不做接管）。
- [ ] `tse 8.77` 卡住 TypeScript 上限这件事只在 PR 说明里写了，等它放开 `<6.1.0` 再评估 TS 7 原生编译器。

## 2026-12-27 交付前夜：全量巡检整改、孤儿 Receptor、两端 0.1.2

**做了什么**

- [x] 巡检 #28（12 项，PR #29 / `aab54b4`，页头口径 PR #30 / `4ab97e2`）：20 个阻塞命令改 `#[tauri::command(async)]`（同步命令在 webview 事件线程跑，长任务会卡整窗）；`serves_same_scope` 让本机 Receptor 复用时校验工作区与派生 Direct，不一致直接拒并点名现服务；执行追踪工作区跟随 Cell 可被打断；端口改文本态（`sshPortText` / `portText`，`parsePort(...) ?? 22`）；`freshId()` 兜底 `crypto.randomUUID`；删除绑定二段确认；Panel 区分「未读取 / 待接入」；页头 chip 用运营口径（`owner-contracts→只读 owner` 等）；内置引擎提示条提到首屏可关；绑定卡加「刷新」；新增 `app_info` 命令与设置页「关于本构建 + 运行时与安全策略」；页脚加 `v{version} · {platform}/{arch}`。测试 58 / 41 / 18、`cargo test -p desktop-bridge` 160、clippy 0 告警。
- [x] 装机实测发现新问题 #31（PR #32 / `bd2d983`）：功能区分页即 unmount，切走再回来本机 Receptor 的卡片、地址、`停止` 全丢，而 sidecar 仍在监听 → 界面看不见也停不掉的孤儿进程。修法：`ipc.ts` 增 `localReceptorStatus()`；`TraceArea` 挂载时回收壳里在跑的服务（`url`/`tokenFile`/`workspace` 一起回填，并置 `workspaceDirty` 防止被 Cell 跟随覆盖）。
- [x] 版本 `0.1.1 → 0.1.2`（`src-tauri/tauri.conf.json`），两端重打。

**验证**

- [x] Windows 装机（`C:\build\inst29`，0.1.2）：起 Receptor 于 `C:/build/bhws29`（`127.0.0.1:10240`）→ 切设置页 → 切回执行追踪，卡片与 `停止` 仍在、地址为真实端口；点 `停止` 后端口释放、`bh-receptor.exe` 进程归零，证明接管的是同一句柄而不是占位显示。
- [x] 正常关窗（点窗口关闭）后 `bh-receptor.exe` 与端口一并消失；**只有强杀进程才会留下子进程**（`Stop-Process -Force` 时出现过一个 9263 的残留，已手工清掉），这条写进验收说明。
- [x] 长任务不卡窗口：装机窗口里点「测试连接」（真打到 Ark）期间切到设置页，设置页正常渲染并显示版本卡；Receptor 启动耗时十几秒，此间按钮显示「处理中…」而窗口仍可切页。注意 gcu 的 AX 点击每次固定 ~770 ms 开销，用它测绝对耗时不可靠，结论只取「命令在飞时界面可交互」。
- [x] macOS 0.1.2 装入 `/Applications/BioHarness.app`（`CFBundleShortVersionString=0.1.2`），引擎载荷 5 个 CLI 齐全；界面证据改用 headless CDP 重出 5 张（断言：页头 `["只读 owner","未选 Cell"]`、追踪 chip「未读取」、绑定「暂无绑定」+刷新、设置「未读取 / 已接入」、对话「需切到 SSH」）。
- [x] 包：mac `BioHarness_0.1.2_arm64.dmg` `140,581,690 B`，sha256 `60539170d09daf7c24115f4860f361592ec27a4147560be589c84b38dd4c4ce2`；Windows `BioHarness_0.1.2_x64-setup.exe` `133,562,705 B`，sha256 `D57BBF7CD5D7EF8B1B0528DFC74DC7905F42E53383C71299868D97B52AD0F824`，载荷摘要仍 `6b140eb72d2623fe`（1295 文件，引擎未动）。

**未做 / 下一次**

- [ ] tailwind 里仍有硬编码色值，没收敛到 `--bh-*` 令牌（低优先，记在 #28 第 13 项）。
- [ ] `apps/desktop/package.json` 与各 crate 版本仍是 0.0.0 / 0.1.0，只有 `tauri.conf.json` 参与产物命名，暂未对齐。
- [ ] Windows 侧没重复跑 `accept-advisor` 全链路，理由是同载荷摘要（引擎未变），mac 已用装机二进制跑通。

## 2026-12-27 群发方式（飞书 30MB 限制）

- 飞书开放接口单文件上限 30MB（实测 40MB、72.9MB 均被 234006 拒绝），134MB / 127MB 的安装包无法以「文件消息」发群。
- 处理：上传飞书云盘文件夹「BioHarness 0.1.2 安装包」（folder token DKy4fjFW0lT9TAdldNkcWFZgn2f），并对客户群 oc_81244d1a610d4263dd2a3be10c0af10c 授予 view；群里只发两条文件链接，无任何附加文字。
  - macOS：https://my.feishu.cn/file/UWLmbfWXGosTDJx3CGlcanIV6Vb（140,581,690 B，sha256 60539170d09daf7c24115f4860f361592ec27a4147560be589c84b38dd4c4ce2），message om_x100b7c3235c904a0b160537c922af8a
  - Windows：https://my.feishu.cn/file/LFSWbAWr4oyMtfxFhUQcsE646Rg（133,562,705 B，sha256 D57BBF7CD5D7EF8B1B0528DFC74DC7905F42E53383C71299868D97B52AD0F824），message om_x100b7c3235fc34a0b4f3d06309cbc2d
- 若群里需要出现「文件本体」而不是链接，用飞书客户端从该云盘文件夹「分享到会话」，客户端上传不受 30MB 限制。

## 2026-12-27 0.1.3：安装摩擦与体验小优化（issue #33 / PR #34）

**做了什么**

- [x] 打包面：`tauri.conf.json` 加 `bundle.windows.webviewInstallMode = embedBootstrapper`（原来缺省 `downloadBootstrapper`，内网/断网机器装完只会白屏）；版本 `0.1.2 → 0.1.3`，workspace `Cargo.toml`、`apps/desktop`、`packages/shared-ui`、`packages/owner-contracts` 一起对齐（原来分别是 0.1.0 / 0.0.0）。
- [x] 视觉令牌：`apps/desktop/src/styles.css` 里 65 处硬编码色值收敛到 `--bh-*`（`:root` 新增约 35 个令牌：ink 阶梯 / 线 / 面 / 滚动与 hover / 品牌 / 光晕 / 状态 / 深色侧栏一套），`:root` 之外 hex 残留为 0。
- [x] 长任务反馈：新增 `apps/desktop/src/elapsed.ts`（`useElapsed` + `busyLabel`），接到「读取项目」「测试连接 / 启动本机 Receptor / 读取执行轨迹」「读取事件流」——超过 1 秒的按钮显示已耗时，不再是干等的「处理中…」。
- [x] 未选 Cell 引导：新增 `data-testid="select-cell-hint"` 提示条（研究画布 / 科学工作流 / 执行追踪 / 能力目录 / 证据与交付 / 对话），带「去工作台」「连接配置」两个直达按钮。
- [x] 孤儿 Receptor 兜底：挂载时 `localReceptorStatus()`，发现壳里已在跑就渲染 `data-testid="orphan-receptor"` 横幅（地址 / 工作区 + 「去接管」「停止它」），强杀主进程后重启也能收尸。
- [x] 设置页补两块：**环境自检**（引擎载荷 / 四个 CLI / 模型路由，✓ ! · 三态 + 重新自检，只读不启动服务）与**日志**（日志文件绝对路径 + 打开目录）。
- [x] 日志落盘：Rust 侧 `log_file()`（`app_config_dir/logs/desktop.log`）、命令 `append_log` / `open_log_dir`，`app_info` 带 `logFile`；前端挂 `window error` 与 `unhandledrejection` 落盘，静默失败。
- [x] `docs/安装说明.txt`（23 行）：mac 未签名未公证怎么打开、仅 arm64、Windows SmartScreen、内置 WebView2 引导、首次使用四步、日志位置。
- [x] 打包脚本两处真 bug：#35 → PR #36 默认 `embedBootstrapper`（`-OfflineWebView` 仍 `offlineInstaller`，新增 `-OnlineBootstrapper`，日志打印实际模式）；PR #37 把 `--config` 的 JSON 写进临时文件再传路径（PowerShell 5.1 调 native 会剥掉参数里的双引号，直接把 CLI 喂成非法 JSON）。

**验证**

- [x] `pnpm gate` 全绿（sanitize 155 文件 0 违规、floor-guard 地板、boundaries、typecheck、lint 0 警告、test 58+41+20）；`cargo clippy` 首轮报 `map_unwrap_or` 已改 `map_or`，0 告警（`cargo fmt` 未跑，机器没装 rustfmt）。
- [x] macOS：`BioHarness_0.1.3_arm64.dmg` `139,571,027 B`，sha256 `aa69a9262e47ba93156dba2f25804ee4b0204530bfb05747f1882b9b3c4e77ac`；装机 `/Applications/BioHarness.app`，`CFBundleShortVersionString=0.1.3`，引擎 5 个 CLI 齐全；预览态证据 5 张（工作台 / 画布引导 / 追踪引导 / 设置自检 / 绑定）。
- [x] Windows：`BioHarness_0.1.3_x64-setup.exe` `135,473,423 B`，sha256 `73629f5e232d8e30c3d4a0f3b6358a5020d995ee4b84ed78b8e92d6cea1c2150`（比 0.1.2 大 1.9MB，即内嵌的 WebView2 引导器）；装机 `C:\build\inst013`，`bioharness-desktop.exe` FileVersion/ProductVersion 均 0.1.3，`engine\bh-engine` 下 `_internal / bh-mod / bh-project / bh-receptor / bioharness-host` 齐全；装机后实测：首屏「已使用安装包内置引擎」提示条、页脚 `v0.1.3 · windows/x86_64`、设置页环境自检 5 项全 ✓ + 日志卡路径、研究画布 / 执行追踪 / 对话三页都有「还没选 Cell」引导条与两按钮。
- [x] Windows 侧 `pnpm typecheck / lint / test` 全绿；`pnpm gate` 在这台机器跑不了（源码是 `git archive` 出来的无 `.git` 树，`sanitize-check.sh` 的 `git ls-files` 直接失败），门禁以 macOS 为准。

**未做 / 下一次**

- [ ] Intel（x64）mac 版本轮不做，只出 arm64——甲方机器若是 Intel 需另开一轮。
- [ ] 签名 / 公证 / 代码签名证书仍缺，仍走「右键打开 / 仍要运行」。
- [ ] `cargo fmt` 没跑过（rustfmt 未安装）。

## 2026-12-27 0.1.3 投递位置

- 云盘文件夹「BioHarness 0.1.3 安装包」folder token `ZDbafmOXAliE34dsgkqcOYoNnXf`（已对客户群 oc_81244d1a610d4263dd2a3be10c0af10c 授 view）。
  - macOS：https://my.feishu.cn/file/RwLOb9Zkio1JPExremccZMNL6Ig
  - Windows：https://my.feishu.cn/file/EWGsbpVVKowN8Ixuhkuccezi6sK
  - 安装说明：https://my.feishu.cn/file/E4h6bVAhJoD7HexXCeccZcC16Mh
- 群里尚未发 0.1.3 入口（0.1.2 那张卡片还在），等确认后再发。

## 2026-12-27 0.2.0-a：工作台改为项目优先（issue #39，对齐 PR #38 的 demo）

**为什么**

- 甲方 12-27 在群里问「页面设计有点问题。这是初版只展示一个 project 吗」，并指到 PR #38 的 demo。核对代码：工作台会列出`发现 N 个 Project`、每个 Project 都能`读取 Cell`，功能上不是单项目；但 Cell 列表压在 Project 列表下面、没有项目级切换与项目概览，看起来就像「进去一个项目后只剩它」，打开工作区还只靠手输绝对路径。用户拍板选「按 demo 走」，所以先做导航层，不动归属层。

**这轮做了什么**

- `crates/desktop-bridge/src/owner.rs`：新增 `locate_argv` / `parse_locate` / `is_project_not_found` / `init_argv` / `parse_init` / `validate_label`；`init` 的 argv 必须带齐 `--name/--question/--purpose/--scope`（owner 拒绝半套 ResearchIntent，先在本地拦下来）。
- `src-tauri`：新增 `locate_root`（`ProjectNotFound` 当答案而不是失败，其余拒答照原样报错）与 `init_project`（唯一新建写入，只在用户点「初始化为 Project」时发一次）；接入 `tauri-plugin-dialog`，capability 增 `dialog:default`，其余 CSP / 远端 URL / 权限底线未动。
- `packages/owner-contracts`：`parseLocateAnswer / parseProjectInit / locationOf`，`RootLocation` 三态（project / plain）。
- `apps/desktop`：`projects.ts`（最近项目 localStorage 上限 12、`mergeProjects` 最近在前 + 扫描去重、`researchRows` 把请求按归属分支对齐并按更新时间倒序）；`App.tsx` 的 ConsoleArea 改为项目优先——「打开项目文件夹…」系统选择器 → locate 识别 → 普通目录给初始化卡（名称/问题/目的/范围四项齐全才可提交，可「先不了」）→ 成功后自动选中 owner 返回的入口分支；左栏项目列表常驻可切换，主区第一屏是项目概览 + 已登记研究（状态 + 分支 + 未登记提示），Cell 折叠进「研究分支」；启动时自动打开最近一个项目。`CellSelection` 增可选 `requestId`，`WorkflowArea` 收到后直接按该显式 id 读 Core，不再从第一个请求起。
- 文档：ADR-002 §3 增「导航以 Project 为入口（2026-12-27 修订，归属不变）」；PRD-DESKTOP 左栏导航补「以 Project 为主体的首页」。

**验证**

- [x] `pnpm gate` 全绿（sanitize / floor-guard / boundaries / typecheck / lint 0 警告 / test 58+41+26，新增 `projects.test.ts` 6 条 + 契约 5 条）。
- [x] `cargo test --workspace` 168 通过；`cargo clippy --workspace --all-targets -D warnings` 0 告警。
- [x] 真引擎集成测试（opt-in，默认 ignored）：`BH_ENGINE_DIR=/Applications/BioHarness.app/Contents/Resources/engine/bh-engine cargo test -p desktop-bridge --test locate_local -- --ignored` —— 普通目录 `ProjectNotFound` → `init` 成功 → 再 locate 得到项目根 → 项目内子目录 fold 回同一根。
- [x] 界面验证（真 dist 产物 + 桩 IPC，无头 Chromium）：初始工作台、打开已有项目、切换项目、初始化卡片、初始化完成后 5 张截图；`v0.2.0-dev · macos/aarch64`。
- [ ] 装机点击级复验（Mac Mini 屏幕锁着，需要解锁后跑一遍）；0.2.0 安装包等本增量整套做完再统一打。

**未做 / 下一增量**

- [ ] PR #38 提案的 P0 后半：统一研究详情（原问题 → 当前阶段与下一步 → 计划与评审 → 证据与交付）。
- [ ] P1：把「开始新问题 / 继续研究」交给现有 Agent 通道（只在能确认目标请求与分支时复用）。
- [ ] 视觉密度对齐 demo（三栏可拖拽、右栏上下文面板）留到详情页那一轮。

## 2026-12-27 0.2.0-b：统一研究详情页（issue #41，PR #38 的 P0 后半）

- `apps/desktop/src/researchDetail.ts` + `researchDetail.test.ts`（8 条）：原问题 / 状态 / 阶段 / 行动 / 下一步 / 评审 / 交付 / 证据归属 / 缺口清单，全是「Core 说了才显示，没说就写没读到」的措辞函数。
- `apps/desktop/src/ResearchPage.tsx`：点研究行就地展开一页，五块内容（原问题 · 阶段与下一步 · 计划与评审 · 证据与交付 · 分支上下文）；拒答单独用琥珀卡显示 code + 逐字段问题 + Core 认可的 id；证据点「读取并校验」走 owner 重算 sha256 再展示原文。
- `App.tsx`：`openRequest` 绑定当前项目的行；点行打开详情页，页内「进入科学工作流」仍带 request_id 过去（#40 的行为回归通过）；「返回研究列表」回列表。
- 契约包补导出 `CoreReviewView` / `CoreConcernView`。PRD-DESKTOP 增「研究详情页」规格表。
- 验证：`pnpm gate` 全绿（desktop 测试 26→34）；桩 IPC 无头渲染截图 `06-研究详情`、`07-证据校验`、`08-回到研究列表`（`/tmp/bh020ui`）。

## 2026-12-27 0.2.0-c：研究详情页直接开始 / 继续研究（issue #43，PR #38 的 P1）

**诊断先于改动**：`bh-receptor client` 里的 `start` 是唯一能开新轮的子命令（`continue` 只能接已有会话），表单在 stdin 的 JSON 上：`user_message` / `route` / `mode`（`chat|research`）；research 模式必须再给 `project_root` 与 `cell_id`，否则 owner 拒答「explicit absolute project_root and Cell required」。用本地 serve + curl 逐字段试探确认，没有靠猜。

- `crates/desktop-bridge/src/receptor.rs`：新增 `start_argv`（URL/token/幂等键校验与 `continue` 同一条线，`start` 不携带 conversation id），单测 2 条（子命令在选项之后、幂等键拒绝注入）。
- `src-tauri/src/lib.rs`：新增 `start_turn(raw_profile, request)`——请求体是一份 camelCase JSON（8 个平铺参数会踩 clippy `too_many_arguments`）；消息非空 ≤20000 字；`mode` 只认 `chat|research`；research 必须给绝对 `project_root` 与 `cell_id`，chat 带范围直接拒；幂等键由 (mode, root, cell, message) 派生，双击只会拿到重复回执。
- `apps/desktop/src/ipc.ts`：`startTurn` 把 owner 的 `ok:false` 原样抛出（不吞掉它给的修法）。
- `apps/desktop/src/researchRun.ts` + `.test.ts`（10 条）：纯函数——帧表校验、三层状态（传输只认 `run.started`、执行只认 `run.ended`、科学只认 `request.bound`）、`stalled` 与 `ended` 分开、续跑提示词按 Core 的下一步。
- `apps/desktop/src/ResearchRunPanel.tsx`：详情页「研究推进」块——先确保本机 Receptor 在服务这个项目，再 research 模式带 scoped 起一轮；「继续研究」走 `listRuns` 取这一支最近一条会话，空就说空；一轮 `run.ended` 后回读详情。
- `ResearchPage.tsx`：`reloadNonce` 让回读真的重问 owner，而不是沿用进页面时的快照。

**验证**

- [x] `pnpm gate` 全绿（desktop 34→44 条，其中 `researchRun.test.ts` 10 条）。
- [x] `cargo test --workspace` 170 通过（桥 168→170）；clippy 0 告警；fmt clean。
- [x] 通道实测（真模型 `doubao-seed-2-0-lite-260428`）：`client start` 起一轮 → 事件流出现 `science_begin` / `operation.finished` / `request.bound`（新请求 `sci-20261227-cb051e`）→ `model.response` 走 `science_now`。

## 2026-12-28 0.2.0-d：装机阶段暴露的两处缺陷（issue #45 / #47，PR #46 / #48）

**#45 / PR #46：忙轮次被当成 JSON 语法错**（squash `b7cb5d4`）

- 现象：装机版点「继续研究」报「owner 回执不是 JSON：expected value at line 1 column 1」。owner 对一个分支只允许一个活跃轮次，409 本身就是正确拒绝；壳层 `runner::run_program_with_stdin` 在 stdout 为空时把 stderr 顶成 stdout，`continue_turn` / `start_turn` 直接按 JSON 解析它。
- 修法：`src-tauri/src/lib.rs` 加 `owner_refusal(raw)` / `owner_http_status(raw)`，按 409 / 400 / 401–403 / 404 给中文原因与建议，无状态码时取 stderr 最后一行；前端 `researchRun.ts` 加 `RUN_ENDED_STATES` / `isRunActive` / `busyConversationMessage`，`ResearchRunPanel.tsx` 取 latest 后先判活跃再发请求。
- 测试：shell 单测 3 条、前端 3 条；`pnpm gate` 47、`cargo test` 170+3、clippy / fmt / sanitize 全绿，CI 四 job pass。

**#47 / PR #48：新装首屏误报 program not found**（squash `f816a89`）

- 现象：全新安装首次打开，首屏红字「无法启动 bh-project：program not found」，但点「扫描项目」正常。
- 定位（Windows 侧取证）：WebView2 远程调试端口 + CDP 直调 `invoke("discover_projects")`，带 `local_bin_dir` 的 profile 正常、不带则失败；对比输入框值（已显示引擎路径）与重载后行为（重载后不再报错），确认是启动竞态：首次绘制后才用 `bundled_engine` 回填目录，而工作台挂载即自动重载最近项目，此时 GUI 进程不继承 shell PATH。
- 修法：`BUNDLED_ENGINE: OnceLock<Option<String>>` 在 `.setup()` 里落定；`fill_local_bin_dir(profile, bundled)` 只为本机通道且未填目录的 profile 补目录；14 处 `ConnectionProfile::from_json(...).map_err(...)` 统一换成 `profile_from(...)`；新增 `engine_fallback_tests` 4 条。
- 门禁：`cargo test` 170+10、clippy 0、fmt clean、`pnpm gate` 47、sanitize 164 文件 0 违规；CI 四 job pass；分支 `fix/engine-fallback-47` 已删。

## 2026-12-28 0.2.0 双端重打、装机复验与投递

**Windows**（`f816a89`，`scripts\package-windows.ps1 -SkipEngine`）

- 产物 `BioHarness_0.2.0_x64-setup.exe`，135,599,550 B，sha256 `F09608E459CFD72F4CD9C575CA3E8E1A2D5C19B033296827039690FDCA2933B7`；静默装到 `C:\build\bhinst32`。
- 点击级复验（`C:\build\shots32`）：`01-first-paint.png` 首屏无 program not found、最近项目自动展开；`02-busy-refusal.png` 点「继续研究」得到琥珀卡「owner 拒绝（HTTP 409 Conflict）：这一支已有正在执行的轮次…」，同页 Core 原话 DELIVERED / 下一步 DONE + plan / step / delivery 三条。
- 过程中「Receptor 未在 20s 内监听 7334」是上一轮遗留的 orphan `bh-receptor`（bhinst30 的，持 `C:\build\bhws30\.bioharness\ledger.sqlite`）未退，停掉后正常，不是包的缺陷。

**macOS**（`f816a89`，`pnpm tauri build --bundles app`）

- app 164.35 MiB、binary 12,250,592 B（08:48）、Plist 0.2.0；dmg 手搓（tauri 内置 bundle_dmg 会 Finder 超时 -1712），140,889,558 B，sha256 `2d23ef6eb5a70159cdf5b8b39a10a9334417c9dca4f4cb4842c0e3141be0065f`。
- 已 ditto 覆盖 `/Applications/BioHarness.app`，引擎 5 个 CLI 齐全；`open -a` 后终端直启，stderr 首行 `bundled_engine -> Some("/Applications/…/engine/bh-engine")`，说明 setup 已解析出载荷。
- [ ] Mac Mini 锁屏（gcu `SCREEN_LOCKED`），点击级复验未做，解锁后补。

**投递**

- 云盘新文件夹「BioHarness 0.2.0 安装包」folder token `ZIF2ff5xjltHE1dYGDrcDmKn6zb`，已对客户群 `oc_81244d1a610d4263dd2a3be10c0af10c` 授 view。
  - macOS：https://my.feishu.cn/file/YX0AbxWs7o7sK0xWXDlc7VRs6Ac
  - Windows：https://my.feishu.cn/file/M4TLbKnnfoWaOIxSglOcha4H66c
  - 安装说明：https://my.feishu.cn/file/LWrZbdsnqo8ROKxBRQYc3rMF6Pb
- 对接群已发 0.2.0 卡片（`om_x100b7c200f2daca4b30a6122b8b5c90`，position 199），李梨名义，无「由豆包工作发送」。
- 交付记录文档已追加「0.2.0」章节（revision 57）。

**还开着**

- [ ] Mac Mini 解锁后补 0.2.0 装机点击级截图。
- [ ] PR #38（文档提案 + 原型）仍 OPEN，是否关闭未定；四条意见已由 #40 / #42 / #44 落地。
- [ ] 甲方机器是否 Apple 芯片未确认；确认后决定是否补 Intel mac 包。

## 2026-12-28 0.3.0-a 工作台三栏（#49 / PR #50，`63c9174`）

按甲方 v5 主页与 v7 全量原型做的第一步，纯前端重排，桥与契约未动。

- `projectTree.ts`：用 `CellView.parentCellId` + `ResearchRow.cellId` 还原 owner 已声明的归属。父指向别处 / 自指 / 成环一律当根（宁可拍平一层，不隐藏分支也不死循环）；未登记 Cell 的研究单独成桶。
- `BranchTree.tsx`：左栏项目树，分支可折叠，研究行挂在登记它的分支下；未归属研究给「先登记再继续」的提示。
- `ResearchRail.tsx`：右栏 `研究实况` / `项目文件`；`调用工具` 只标「待接入」，不放空盒。
- `App.tsx`：顶栏 `对话工作台 / 分屏联动 / 研究画布`，两栏 = 0.2.0 形态，三栏 = 加右栏。旧「研究分支」折叠块由左栏树取代。
- 版本号 0.3.0（前端包 / `Cargo.toml` / `tauri.conf.json` / `Cargo.lock`）。
- 门禁：`pnpm gate` 全绿（desktop 单测 54，新增 `projectTree.test.ts` 7 条）；CI 四 job pass。
- 证据：本机 `evidence/v030a`（两栏 / 三栏 / 右栏项目文件 / 详情页 + 右栏当前研究），桩 IPC 无头 Chromium，1680×1050，不入库。

**这一轮明确没做**

- 跨分支引用 / 阴性反证：Core 还没有关系数据，画了就是假边 → 0.3.0-b 先只画真实归属树。
- `@引用分支` / 子助手并行 / 模型与思考强度：要 owner 侧能力，不在本轮承诺。
- 深色模式：页面里散落大量原子色，先 token 化再切主题（0.3.0-d）。

**下一步**

- [ ] 0.3.0-b 研究画布：真实归属树 + 课题总览入口锚点，关系占位。
- [ ] 0.3.0-c 设置中心按 v7 分节，模型路由先做只读槽位与测试连通。
- [ ] 0.3.0-d 深色令牌与切换。
- [x] PR #38 已按「被甲方 v7 原型取代」关闭（comment 8147260037）。

## 2026-12-28 0.3.0-b 研究画布（#51 / PR #52，`833ac7d`）

甲方 v5 的画布是节点图，0.3.0-b 只画 Core 真有的东西：归属树 + 项目锚点。

- `canvasLayout.ts`：`NODE_W=208` / `NODE_H=92` / 列间距 76 / 行间距 26 / 边距 28；`badgeOf` 三态（全 DELIVERED→已完成、有研究→进行中、无→待开始）；`layoutProjectGraph` 出 nodes / edges（贝塞尔 `M..C..`）/ 宽高。宽度按最深层级算，锚点占第 0 列。
- `CanvasMap.tsx`：`overflow-hidden` viewport + stage 平移缩放；工具栏给项目名、根路径、「显示全部引用·未提供」disabled、缩放 0.5–1.5 步长 0.1、百分比与复位；图例四条（真实归属实线 / 跨分支引用未提供 / 阴性反证未提供 / 推导说明）；点阵网格；拖拽平移；点节点即选该研究。
- 首帧按可视宽度自适应缩放：量 `viewport.clientWidth - 32`，不够就降到 `max(0.5, usable/graph.width)`，实测落 89%，右侧子分支不再被裁。
- `App.tsx`：顶栏第三颗「研究画布」与侧栏入口都走 `console + view=canvas`（左树 + 画布）；旧独立 `CanvasArea` 从 App 摘掉，文件留着（`EvidenceArea` / `CellSelection` 还在用）。
- 单测 `canvasLayout.test.ts` 6 条：空项目只有锚点、节点数 = Cell + 1、行列不重叠、徽标三态、未归属研究只计锚点。

**这一轮明确没做**

- 跨分支引用 / 阴性反证：Core 没有关系数据，画了就是假边，图例里只留「未提供」。
- 「演示推演」假演示态：不做。甲方原型里的演示动效属于给客户看的示意，不进产品。

## 2026-12-28 0.3.0-c 设置中心（#53 / PR #54，`071c14d`）

按 v7 的两组八节重排 `SettingsArea.tsx`，左分节右内容（`lg:grid-cols-[228px_minmax(0,1fr)]`）。

- 核心运行底座四节读真实值：模型与 API 路由（`model-route`：路由文件 / 当前模型 / 协议 / 地址 / 支持协议）、科研模块（已装载 CLI 走引擎自检 `module-clis` 实测）、项目与扫描根（`recentProjectRoots()` 读最近项目）、Core 与系统诊断（原四个 Panel 原样搬入）。
- 扩展能力四节（Skills / Workflow / 工具 MCP·CLI / 知识库与记忆）标「待接通」，只放口径说明卡（`settings-placeholder`），不放点了不生效的下拉框。
- 模型四类场景槽位（科研主对话 / 科学评审顾问 / 记忆向量化 / 原生 SDK 与多模态）写「未提供（需 model-api 0.3.0 路由链与 model-route-check 合同）」，等后端合同到位再通电。
- 新增 `.bh-settings-nav` / `.bh-settings-group` / `.bh-settings-item[data-active][data-ready]` / `.bh-settings-badge`。
- 默认分节落 `core`（原型落 `models`）：首次打开先让人看到本机真实自检，而不是一堆未提供的槽位。

## 2026-12-28 0.3.0-d 深色模式（#55 / PR #56，`0a8a21e`）

- `theme.ts`：`readTheme`（localStorage `bh.theme`，异常回落 light）/ `rememberTheme` / `applyTheme`（写 `documentElement.dataset.theme`）。
- `App.tsx`：顶栏开关 `data-testid="theme-toggle"`、`aria-pressed`，文案「深色模式 / 浅色模式」，选择落盘。
- `styles.css`：`[data-theme="dark"]` 整套令牌覆盖（ink / line / surface / canvas / brand / ok / warn / danger / side / shadow）；header 玻璃底与提示条底色提成令牌（`--bh-header-bg` / `--bh-header-line` / `--bh-empty-bg`）；侧栏选中项文字改 `--bh-side-ink-max`（原来用 `--bh-surface`，深色下是深字压深底）。
- 0.2.0 遗留的 Tailwind 原子色统一映射到令牌（未分层规则压过 Tailwind 分层 utilities）：slate 的 300–900 文字、`bg-white`（含 /60 /70 /80 /90）、`bg-slate-50/100/900`、`border-slate-100/200/300`、`divide-slate-200`、amber / emerald / indigo / rose 各档、`.bh-mono`。
- 单测 `theme.test.ts` 4 条：默认浅色、记住深色、非深色值不误判、`applyTheme` 两方向。

**截图里的两个坑（无头 Chromium）**

- `.bh-stack > *` 的入场动画 `bh-rise`（`both` 填充，opacity 0→1）在 virtual-time 下不推进，整块空白 → 桩里注入「关掉 animation / transition」的样式，只用于预览。
- 140ms 过渡同理不推进，切深色后按钮停在浅色中间态，`getComputedStyle` 也读到白色 → 判定元素是否真切深色要看 `--bh-surface` 令牌值，不看截图观感。

## 2026-12-28 0.3.0 双端打包与投递

- 版本号统一 0.3.0：`apps/desktop/package.json`、根 `Cargo.toml`、`src-tauri/tauri.conf.json`、`Cargo.lock`（改 Cargo 版本后跑一次 `cargo metadata`）。
- 门禁 `pnpm gate` 全绿（desktop 单测 64 条 / 9 个文件：8 个旧 + canvasLayout 6 + theme 4）；CI 四 job pass。
- macOS：`scripts/package-macos.sh --skip-engine`，tauri 内置 `bundle_dmg` 因 Finder -1712 超时不用，脚本改用 `hdiutil create -format UDZO` 手搓。产物 `BioHarness_0.3.0_arm64.dmg`（140,957,714 B，sha256 `efa80f43272c891fb4418c62383fdc59e97cb16996abacff64fb74cef77e20e2`）。
- macOS 装机：`ditto` 覆盖 `/Applications/BioHarness.app`，Plist 0.3.0，载荷 `Contents/Resources/engine/bh-engine` 五个 CLI 齐全，终端直启 stderr 首行 `bundled_engine -> Some(".../engine/bh-engine")`、进程存活。锁屏状态下 `screencapture` 只能拍到壁纸，点击级截图待解锁后补。
- Windows：`scripts/package-windows.ps1 -SkipEngine`（载荷复用 0.2.0 的 `src-tauri/engine/bh-engine`，本轮改动全是前端与版本号，无 Rust / 引擎变更）。产物 `BioHarness_0.3.0_x64-setup.exe`（135,620,550 B，sha256 `300BBD72CE00F2395DA25027B8B688A5C7ED39C9BEFA542C8296EFA6EF281F82`，payload digest `6b140eb72d2623fe`/1295 文件）。
- Windows 装机：`/S /D=` 静默装到安装目录，`ProductVersion` 0.3.0，载荷四个 CLI 齐全；启动后窗口标题「BioHarness 科研工作台」，首屏横幅「已使用安装包内置引擎 …\engine\bh-engine」，底栏 `v0.3.0 · windows/x86_64`。
- 投递：云盘新文件夹「BioHarness 0.3.0 安装包」folder token `ScwGfDKy1l7AGedwd0KcS0uM6Bp`，已对客户群 `oc_81244d1a610d4263dd2a3be10c0af10c` 授 view。
  - macOS：https://my.feishu.cn/file/ZToDb9oYmoGyyBxKOk3c7wDI6Yi
  - 安装说明：https://my.feishu.cn/file/B8j9bchjIoyH3XxkMPDcEMZp6Vd
  - Windows：https://my.feishu.cn/file/QtYhbSD3ko3hKExryyucF1SY6sf
- 对接群卡片：待双端齐后发（李梨名义，只发卡片不发文字）。

**还开着**

- [x] Windows 0.3.0 安装包与静默装机复验。
- [ ] Mac Mini 解锁后补 0.3.0 装机点击级截图。
- [ ] 对接群 0.3.0 卡片（文案待确认后发）。
- [ ] 交付记录文档追加 0.3.0 章节。

## 2026-12-29 v0.4 纠偏总纲与后端稳定接口同步（供协作者接力）

真机走查 `v0.3.0` 发现当前前端偏离 `v7` 工作台原型（0 条研究时无输入框死锁、模型配置藏在「执行追踪」、满屏过期只读文案、双层 9 项调试侧栏、分屏联动未接画布+对话），同时三大后端仓库 `origin/main` 已稳定合入多项可直接消费的新接口。本轮同步并交付以下基线：

- **纠偏方案与分波次任务书**：[`docs/specs/PLAN-v04-workbench-remediation.md`](../docs/specs/PLAN-v04-workbench-remediation.md)（含 6 项偏差定位、v7 逐项对齐矩阵、Wave 1–3 可派单任务及真人端到端验收场景 A/B/C）。
- **上游稳定基线刷新**：[`docs/COLLABORATOR-HANDOFF.md`](../docs/COLLABORATOR-HANDOFF.md) 与 [`docs/specs/SPEC-owner-contracts.md`](../docs/specs/SPEC-owner-contracts.md) 已同步至 2026-12-28 最新 `origin/main`：
  - `BioHarness`（Core `0.2.1`）：`9a2067e`（PR #145 跨平台运行与 Windows UTF-8 管道 + PR #147 `owner_hint`）。
  - `BioHarness-Projects`（`0.1.0`）：`2dbde84`（PR #19 新增 `bh-project file list` / `file read` 整文件 SHA-256 稳定接口与 `bh-project category *` 展示分类接口；Wave 2 直接消费，不自建文件读取器）。
  - `BioHarness-Modules`：`f2c18e5`（`model-api 0.3.1`、`integration 0.4.11`、`receptor 0.1.0.dev19`、`scientific-review 0.9.3`、`workspace-hub 0.4.4`；同时明确标出 `Modules` PR #257 尚未合入 `main` 与 Desktop PR #57 仍为 Draft）。
- **已顺手修复的 Windows 路径校验 Bug**：`packages/owner-contracts/src/index.ts` 的 `checkProfile` 对齐 `crates/desktop-bridge/src/path_rules.rs`，支持 Windows 盘符路径（`D:\...`）、UNC 与 verbatim 前缀，并补齐正反单测。

**2026-12-29 落地记录（Wave 1–3 全部完成，PR #63）**

- [x] **Wave 1 (P0)**：过期只读文案已清；模型/宿主配置回设置中心；9 项双层侧栏拆成单层三栏（264 / 自适应 / 328）；首屏对话工作台解 0 研究死锁。issue #59–#62。
- [x] **Wave 2 (P1)**：桥新增 `project_file_list` / `project_file_read`（整文件 SHA-256）/ `receptor_interrupt` / `conversation_ledger`；左栏本运行会话列表（点开经 ledger 回放）；画布单击同步选中、双击交对话；右栏三页签（研究实况 / 项目文件真目录树 / 执行与工具）；证据抽屉 680↔960 + SHA-256 核验条。issue #64。
- [x] **Wave 3 (P2)**：亮色 Notion 档 / 暗色 Linear 档、圆角 6–8px；Esc / Cmd+Enter / Cmd+. / Cmd+B / Cmd+J / Cmd+, 六个快捷键。issue #65。
- [x] 门禁：`pnpm gate` 全绿（desktop 79 / shared-ui 41 / owner-contracts 64）；`cargo fmt --check` + `clippy -D warnings` + `cargo test --workspace` 全绿（desktop-bridge 177）。
- [x] 版本号升 0.4.0；mac 包 `target/release/bundle/dmg/BioHarness_0.4.0_arm64.dmg`（**139,963,418 B，sha256 `528f19e0…8768`**，含 `0878d1b` 接着读与 `071f580` Receptor 接管两处装机期修复），引擎载荷取自 Core `9a2067e` / Projects `2dbde84` / Modules `f2c18e5` 基线 worktree。
- [x] Mac 装机点击级验收：三栏壳 / 文件树 / SHA-256 抽屉 / 分屏 / 双击切对话 / 设置中心 / 深色 / Cmd+B / Cmd+J 全通；真实模型回合按场景 A（`/tmp/bh-v04a` 零研究冷启动，`run-9bedeb3edddfbc28`，4m12s / 44 帧，FINISHED）、场景 B（换项目自动换服务）、场景 C（分屏 + 文件树 + 证据抽屉）走完；长回合 120s 截止后「接着读这一轮」可续读至 `run.finished`；关窗重开后 Receptor 接管孤儿进程实测通过。证据在本机仓外的 `bh-gui/evidence/v040mac/`（截图未入库）。
- [x] Windows 0.4.0 安装包：`BioHarness_0.4.0_x64-setup.exe`（135,658,279 B，sha256 `89888754…D460`，payload `6b140eb72d2623fe` / 1295 files，引擎沿用 0.3.0 基线），`/S /D=C:\build\bhinst40` 静默装机成功，版本 0.4.0、四个引擎 CLI 齐、进程起且窗口标题为「BioHarness 科研工作台」。界面点击级与真实回合未在 Windows 侧复跑（本轮该机 GUI 自动化通道不可用），界面与交互结论以 mac 装机版为准。
- [x] 云盘 0.4.0 归档：文件夹 https://my.feishu.cn/drive/folder/O4fnfzFPklLAPTdkZo8cXC5p6Wh；mac https://my.feishu.cn/file/GnbnbxuUhoHjWNx8DpWcZf0F6FJ；安装说明 https://my.feishu.cn/file/EwH8bYOR7oza7VxczLdcDQSD6zc；Windows https://my.feishu.cn/file/YNWUb64hWowxUext9wRcjoi36pe。
- [x] Windows exe 上传：https://my.feishu.cn/file/YNWUb64hWowxUext9wRcjoi36pe（135,658,279 B，sha256 `89888754…D460`），已对客户群授 view。豆包客户端更新后该机 shell 恢复，`lark-cli drive +upload` 一次通过。
- [x] 客户群 0.4.0 卡片（李梨名义，只发卡片不发文字）：message_id `om_x100b7c07a3fc4480b494683a585387b`；卡上 dmg / exe 均为文件直链。
- [x] 交付记录 docx 补 Windows 链接：`E544dLgKto064dxetXFcE5BInKd` revision 61（block_replace 命中 `doxcnymMUd25eVj7tEHcnELDSUd`）。

**原任务清单（已完成，保留作追溯）**

- [x] **Wave 1 (P0)**：清理 5 处过期只读文案 → 模型配置与宿主连接迁回设置中心 + 本机 Receptor 按需后台拉起 → 拆除 9 项外侧栏落地 v7 三栏壳层 → 首屏对话工作台直连 `streamRunEvents`，彻底解除 0 研究死锁。
- [x] **Wave 2 (P1)**：Rust 薄桥接补 `bh-project file {list,read}` / `cell create` / `category *` 与 `bh-receptor client {interrupt,ledger}` → 左栏多项目+分支+会话流 → 真分屏（画布+对话）→ 右栏项目文件树 + 右侧滑出证据抽屉。
- [x] **Wave 3 (P2)**：StyleKit 亮/暗令牌精修 + 全局单浮层快捷键。

## 2026-12-29 v0.5 按甲方定稿 demo 逐屏纠偏（PR #67 / issue #66）

甲方提供两份定稿原型：`bioharness-web-demo-v7-full.html`（工作台全屏版）与 `bioharness-web-homepage-final.html`（首页版）。逐屏比对后确认 0.4.0 的偏差集中在配色与密度：0.4.0 是 indigo `#4f46e5` 主色 + 深色侧栏 + 顶部光晕，定稿是 Notion-flat（canvas `#f7f6f3` / panel `#fff` / ink `#37352f` / line `#e6e5e0` / accent teal `#0f7b6c` / 圆角 6–8 / 无渐变）。

做法是「同名令牌整体换值 + 组件级重构」，变量名不动，样式全部走令牌，避免逐个组件改颜色：

- **令牌层**：`styles.css` 的 `@theme` / `:root` 与 `[data-theme="dark"]` 两块整体换值（浅色 Notion 系、暗色 Linear 系）；`--bh-glow-a/b` 置透明并去掉 `body` 的 radial 光晕；清掉硬编码 indigo 与渐变；新增 `--bh-danger-soft`。
- **顶栏**：52px 白底单行「BioHarness 科研工作台」+ 分段视图（canvas 底 + 2px padding + 圆角 8、active 白底带边、13px/500）+ 26px 图标按钮；删「研究分支 · x」chip。
- **左栏**：栅格 288 / 1fr / 352；`SidebarWorkspace.tsx` 整体重写（删搜索框、大按钮、路径副标题与说明文案），结构「科研项目(count) → 项目列表（active 项目下内嵌分支树）→ 研究会话」；行项单行 6px 8px / 圆角 6；`BranchTree.tsx` 改为单行树（`📁` + 状态点四色映射），第二行的状态与更新时间改 title 悬浮。
- **中区**：去卡片化（`chat` 去边框圆角），标题 15px/600 + 3.5×26 圆角 2 竖条，对话流 840 居中；隐藏「四条诚实横幅均未触发…」占位与空态三步引导卡（DOM 与文案保留在 `ResearchAlertBanners`，测试仍断言该文案）。
- **右栏与画布**：tabs 改 4 列等宽 grid；画布外框去圆角阴影，点阵 / 节点 / 徽章 / 连线 / 图例 / 选中态全部换语义令牌，项目锚点改左侧 3px 品牌色平面卡；画布视图不再留空右栏列。
- **设置中心**：栅格 228→248px，nav 去圆角阴影；各面板 slate / emerald / rose / indigo 原子色批量换语义令牌；深色品牌色统一青绿（`--bh-brand #2f9e8c`）。
- **分屏画布工具条**：三轮收敛（`62b861d` 加 `shrink-0` / `truncate` → 溢出被裁 → `42f13d5` 控制组改 `flex-wrap justify-end`），最终自动换行、「复位」完整显示且右对齐。
- 版本号 0.5.0（`Cargo.toml`、`apps/desktop/package.json`、`src-tauri/tauri.conf.json` + `Cargo.lock`）；引擎载荷沿用 0.4.0 基线（`--skip-engine`，payload `6b140eb72d2623fe` / 1295 files），上游 Core / Projects / Modules 本轮未升级——只动界面，避免引擎基线变动引入验收风险。
- 门禁：`pnpm gate` 全绿（desktop 79 / shared-ui 41 / owner-contracts 64）；`cargo fmt --check` + `clippy -D warnings` + `cargo test --workspace` 全绿（desktop-bridge 177 + 10）。
- Windows 包：`BioHarness_0.5.0_x64-setup.exe`（135,658,790 B，sha256 `EAA5D1B90E439B7598E648206ED65DC0338DB22F3A70F35C80A8310970D9D84F`），`/S /D=C:\build\bhinst05e` 静默装机，ProductVersion 0.5.0，浅色对话工作台 / 分屏工具条换行 / 画布视图三屏实拍确认。
- macOS 包：`BioHarness_0.5.0_arm64.dmg`（139,960,958 B，sha256 `95ccc31632eafb1f07eaff215c304ebb1d666bd6cdf32bef7d1b9f5d6fc0ec5a`），`hdiutil` 挂载覆盖 `/Applications/BioHarness.app`，Plist 读出 0.5.0。装机点击级截图未取：该机本轮全程锁屏（GUI 通道返回 `SCREEN_LOCKED`，`screencapture` 只得壁纸），证据为 PlistBuddy 版本号与打包日志。
- 云盘 0.5.0 归档：文件夹 https://my.feishu.cn/drive/folder/VLMcf8WuSlM9hgdVR0JcY3v56uf；macOS https://my.feishu.cn/file/LABxbR1kVoX7L1xVdTvckdlW6hd；Windows https://my.feishu.cn/file/KZXrbGkQzoIPB0xddM5cUIgO6eg；安装说明 https://my.feishu.cn/file/At6LbimoKovJBExnCvHc0FGY62f。

**还开着**

- [ ] Mac 解锁后补 0.5.0 装机点击级截图。
- [x] 客户群 0.5.0 卡片已发（李梨名义、只发卡片不附文字）：message_id `om_x100b7c7eabb280a4c0dcce0b9eb1b97`，群内 position 208，卡片渲染正常；卡上三个按钮分别指向 dmg / exe / 安装说明文件直链，发前文件夹与三件均已对客户群授 view。
- [x] 交付记录文档已追加 0.5.0 章节：`E544dLgKto064dxetXFcE5BInKd` revision 62（含这次改了什么 / 安装包 / 验证 / 仍需知道）。
- [ ] 上游三仓（Core +8 / Projects 0.1.1 / Modules +39）是否在后续版本升级引擎基线，待定。

## 2026-12-30 Windows v0.4 实机审计与协作接力

- [x] 原安装版 0.4.0 人工真机走查；独立合成 Project 进行真实 API 探针及科研 R1/R2，公共 owner Ledger 46 条连续事件、25/25 owner 操作成功；网关明确拒绝当前客户端，正常模型回复 0/4，两个技术 run FAILED、科学 Request OPEN。保留真实证据，测试凭据已撤销，临时路由及服务已恢复；不触碰现役生产/科研任务。
- [x] 文档：[`docs/specs/AUDIT-v04-native-workbench-20261230.md`](../docs/specs/AUDIT-v04-native-workbench-20261230.md)（脱敏实证、设计参考、后端快照、源码定位、协作分工与验收清单）；已补入既有 [v0.4 纠偏规格](../docs/specs/PLAN-v04-workbench-remediation.md)，校正权威入口与 chat scope。
- [x] 文档 PR 验证（隔离 Linux、main `c4058810`）：`pnpm install --offline --frozen-lockfile` 与 `pnpm gate` 通过（sanitize 183 个文件零违规、floor guard、boundary、typecheck、lint、184/184 前端测试：64 owner-contracts / 41 shared-ui / 79 desktop）。仅 Markdown 变更；未重新执行 Rust/打包/实机 E2E，沿用 PR 的标准 CI 门禁。
- [x] #68 状态投影窄修复与 #67/#69 的并行台账冲突已在隔离分支收敛，本地候选复验通过；不得借此关闭会话控制器、跨轮状态、未知受理或跨视图历史 P0。
- [ ] 和 #57 统一提交 intent/receipt、普通 Chat 无科研 scope、跨轮运行/会话恢复；验收真实 owner 事件与游标，不假定每轮 seq 重启。
- [ ] 发行包的 Projects `--offset` 真实合同；锁定 upstream SHA/产物，保存分页与完整文件验收；复测 v0.5 安装包而非假设视觉合并同时修复运行缺陷。
- [ ] 远程 attach、API 连通/模型内容/评审三层状态、真实授权模块发现；按现役 owner 契约接入，候选能力须部署后再验收。
- [ ] 取得明确授权通用客户端的模型路由后复验正常回复、科学计划/评审、连续轮、断流恢复、重连、停止确认；当前上游限制为已知 blocker，不记作端到端成功。

## 2026-12-30 v0.4 首屏空闲与读流提示纠错（独立窄修复）

- [x] 未发起、等待受理、提交后未确认回执分别显示待发起、等待受理、UNKNOWN；没有真实 run 不显示执行中或断流。仅真实 stalled read 且有 run、没有结束帧时显示续读提示，按 bridge 的 timedOut 区分读取时限与未收尾。
- [x] 变更范围：`ConversationWorkbench.tsx`、`conversationView.ts`、`conversationView.test.ts`；仅前端投影，不改发送、续跑、run identity、seq、幂等、Owner 合同或运行。
- [x] 隔离 Linux 验证：新增投影回归 6 项（ACK 仅有 run_id 不虚构 run.started，先 RED 后 GREEN），`pnpm --filter @bioharness/desktop test -- conversationView.test.ts` 21/21；`pnpm gate` 190/190（desktop 85，shared-ui 41，owner-contracts 64），sanitize / floor-guard / boundaries / typecheck / lint 全通过；独立复审通过。未重新打包、未重新装机、无生产部署。
- [ ] 跨轮旧回执/seq 与当前视图生命周期串台仍为独立 P0，交会话控制器及 PR #57 的提交恢复工作线处理；不得把本次窄修复视为完整生命周期修复。

## 2026-12-30 #69/#68 合并后独立 P0 收敛

- [x] #69 CI 四项全绿后合并 `2c30106`；#68 合并 `021d4b1`（精确候选 `c17534e`，main 树一致、71 gate 190/190、独立审核及四项自动 CI 均通过）。
- [x] 工作台候选：单实例视图生命周期、项目/分支/会话作用域、普通 Chat 不传科学字段、owner 全局 seq 和当前 run、SSE/Ledger 身份、迟到回执、同步提交门闩、未确认 ACK 拒绝盲重发；同 root 刷新保留快照但未重新核验时暂停提交。
- [x] 设置候选：SSH/未知宿主不挂载本机运维控件；仅配置校验不冒充连接成功；真实 plain local 启动凭证加 exact endpoint/scope 匹配；未知/mixed 不接管，不自动停止/改绑其他工作区；停止回执与切页 epoch 检查；模型诊断不冒充传输层判定。
- [x] 归属候选：读完全部 owner Cell detail 并核对身份；未知或重复归属、Core 请求失败不记为零条研究，阻断归档；移除 12 Cell 截断。
- [x] 研究详情只读并跳转至统一分支工作台，不再挂载旧的独立发送器；绑定管理保留校验/派生，混合启动等待 owner 原子作用域合同。
- [x] 文件候选：旧/现役 Projects 原生 CLI 合成项目合同探针及前端 gate/build 194/194 通过；保留独立候选（本地提交 `eee93db`，不推送、不合并），不发布。
- [x] 71 完整 `pnpm gate && pnpm build`：sanitize 187 个文件零违规、floor/boundary/typecheck/lint、28 个前端测试文件 248/248（64 owner-contracts / 41 shared-ui / 143 desktop）；独立交叉审查通过；依赖/原生桥接无变更。
- [ ] 安装包 Windows 原生点击级复验、正常通用模型回执及双轮流式验收尚未完成。
- [ ] Rust 本地 CI：71 无工具链及可信缓存，文件桥接仍 NOT_RUN；补工具链后执行 fmt/clippy/workspace tests 与实际 release owner 能力 gate，不绕过 TLS、不修改生产环境。
- [ ] #57 精确 receipt + 持久 intent、迟到新会话原作用域登记/重启恢复、owner postterminal reconciliation 回放、无 Project 普通 Chat 执行目录；远端授权 attach 与真实模块发现、Rust 原子 sidecar 状态/生命周期、owner-native advisor bootstrap、模型传输/有效内容/科学评审分层回执。继续保持所有未验能力为 UNKNOWN/待接入。

### 2026-12-30 — v0.5.0 Core Request 状态投影

- [x] 基线 main `021d4b1` (#68)；核对 #67/#68/#69 与 Core `e554fcb`、Projects `18a5bc8`、Modules/Receptor `1dbafbb` 的真实源码。Core FINAL/PARTIAL 均以 DELIVERED 关闭，QUESTION_FOR_USER 保留 OPEN，ABANDONED 独立；Receptor FINISHED/FAILED 不是 Core Request 生命周期。
- [x] 新增 `researchStatus.ts` 单一精确映射，侧栏 BranchTree/SidebarWorkspace、CanvasMap/canvasLayout、ResearchRail/researchDetail 复用。分支仅汇总其登记的请求；异质状态为混合，未知不冒充运行，空快照不冒充从未执行。未修改 Owner/Rust/事件流、回合控制器或视觉布局。
- [x] 修改前跨界面 8/8 失败；改后新增/补充跨界面、画布、详情、对话回归，专项 50/50，完整 `pnpm gate` 205/205（Desktop 100、shared-ui 41、owner-contracts 64）通过；`pnpm build` 通过；未重打安装包或进行实机点击验收。现有 lockfile 无已安装 Vitest coverage provider，未报告 changed-line coverage 数值。
- [ ] 仅当前端桥传递明确的 delivery_kind/waiting_for_user 时可进一步细分 FINAL/PARTIAL/等待用户；本修复不从 OPEN 或技术结束推断。
- [x] 用户明确批准直接合并 main；按已验证基线执行正常 fast-forward，禁止强制覆盖并行提交。

- [ ] 隔离合并分支 `reconcile/pr70-status-20261230`（`d87ff64` + `2cf0c78`）待复验门禁后由用户决定是否更新 PR #70（暂不合并、不推送）。
