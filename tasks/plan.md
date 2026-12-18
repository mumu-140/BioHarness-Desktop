# Implementation Plan: BioHarness-Desktop & Three-Track Architecture Evolution

## Overview

Build `BioHarness-Desktop` as a local-first, cross-platform scientific workbench (**Tauri v2 + React 18 / TypeScript + stateless `shared-ui` + Rust `desktop-bridge`**) that operates standalone on personal machines and connects on demand to remote scientific infrastructure (Tier 0 zero-install pure SSH and Tier 1 remote daemon / full BioHarness host), while preserving a single Runner contract across local and remote execution.

Work is structured into **one mandatory pre-requisite safety gate (Track 0)** followed by **three parallel engineering tracks (Track A: Desktop, Track B: Pi Runtime Spike, Track C: BH Infrastructure)** so Desktop delivery is never blocked by runtime evaluation and runtime evaluation never forces premature rewrites.

## Architecture Decisions

* **[`ADR-001`](../docs/decisions/ADR-001-desktop-shell-selection.md) (Retained Core)**: Tauri v2 shell, stateless `shared-ui` with zero transport/Web coupling, single scientific authority in `Core` / `Projects` / `Modules`, zero `BioHarness-Web` BFF dependency.
* **[`ADR-002`](../docs/decisions/ADR-002-local-first-desktop-and-unified-runtime.md) (2026-12-18 Amendment)**:
  1. Local-first standalone Desktop target via native cross-platform `Core + Projects + shared/model-api + lightweight Receptor` (no mandatory WSL2/Linux VM for end users);
  2. Upstream Reuse Five-Step Principle (`Direct use → Config → SDK/Extension/Hook → Narrow stable source → Custom only for scientific/governance contracts`);
  3. Single Runner HTTP/SSE contract across local and remote hosts; evaluate `pi-agent-core` (`1.10.0`) inside Python `Receptor` in Stage A (injected `streamFn` + tools) and Stage B (`pi-ai` + packaging ROI); keep `BH Ledger` (7 tables) and defer experimental `pi-durable`;
  4. Two-tier remote execution: Tier 0 zero-install SSH (`Workspace Hub` for files/Slurm/Pueue + `Receptor Direct` SSH adapter for bounded scripts) and Tier 1 remote daemon / full BH host; hybrid local-Project + remote-Hub requires explicit `RemoteExecutionBinding`;
  5. Mandatory P0 fix for `NATIVE_OUTCOME_UNKNOWN` misrecorded as `SUCCEEDED` before parallel rollout.

## Dependency Graph

```text
Track 0 (P0 Safety Gate: NATIVE_OUTCOME_UNKNOWN fix in Modules)
    │
    ├──► Track A (BioHarness-Desktop repo)
    │       ├── D0: Cargo Workspace (`crates/desktop-bridge` + thin `src-tauri/`), React/TS scaffold, CI & CONSTRAINTS gates, owner-contracts
    │       ├── D1: Zero-GUI `crates/desktop-bridge` (SSH + Linux local, safety journal, ReconcileDialog) + thin Tauri IPC wiring
    │       ├── D2: 6 scientific views via stateless shared-ui + SSE projection
    │       └── D3: Local native host mode (unlocked after C1) + hybrid RemoteExecutionBinding (after C3)
    │
    ├──► Track B (BioHarness-Modules isolated worktree: Pi Runtime Spike)
    │       ├── B1 (Stage A): Python Receptor <-> Node.js pi-agent-core 1.10.0 NDJSON IPC + injected streamFn
    │       ├── B2 (Stage A Gate): Core 5 hooks, R5-H, Hub _meta, sequential write + cross-session unresolved_mutations
    │       └── B3 (Stage B): pi-ai provider swap + context compaction + bundle/cold-start ROI decision
    │
    └──► Track C (Owner repos isolated worktrees: BH Infrastructure)
            ├── C1: Core, Projects, shared/model-api & lightweight Receptor native cross-platform (shared lock/permission helper; remove Linux-only fcntl/geteuid/O_NOFOLLOW/O_DIRECTORY//proc/self/fd)
            ├── C2: Receptor Direct SSH transport adapter (bounded script run + DirectOutcomeUnknown)
            └── C3: Hybrid RemoteExecutionBinding (local Cell root <-> remote exec root + SHA-256 evidence pull)
```

## Task List

Tasks, detailed acceptance criteria, verification commands, and checkpoints are tracked in [`tasks/todo.md`](todo.md).

### Track 0: Pre-requisite P0 Safety Gate (`BioHarness-Modules` worktree)
* [ ] Task 0.1: Fix `NATIVE_OUTCOME_UNKNOWN` propagation (`workspace_hub/mcp.py` + `receptor/owners.py` defense-in-depth) and add fault-injection regression tests.

### Checkpoint 0: P0 Safety Gate
* [ ] Fault-injection test proves `JobOutcomeUnknown` → `NATIVE_OUTCOME_UNKNOWN` sets `is_error=True`, flips `PinnedHub._unknown=True`, records `UNKNOWN` in Ledger, and blocks subsequent dependent writes until reconciled.

### Track A: Desktop (`BioHarness-Desktop` repo)
* [ ] Task A1 (D0): Initialize Cargo Workspace (zero-GUI `crates/desktop-bridge` + thin `src-tauri/` Tauri v2 shell) and React 18 / TypeScript / Tailwind v4 scaffold, wire `CONSTRAINTS.md` scripts (`sanitize-check`, `floor-guard`, `typecheck`, `lint`, `cargo clippy/test -p desktop-bridge`, `check:boundaries`), and verify GitHub Actions CI.
* [ ] Task A2 (D1): Implement `crates/desktop-bridge` connection profiles (fail-closed `deny_unknown_fields`), allowlisted CLI/OpenSSH `argv` + JSON `stdin`, and pre-write safety journal (exposed via thin `src-tauri/` IPC commands).
* [ ] Task A3 (D1): Implement Project/Cell tree discovery, `Receptor` loopback SSE `Last-Event-ID` resume, and `ReconcileDialog` state machine in `crates/desktop-bridge` + thin `src-tauri/` events, verified against local Docker `sshd` sandbox.
* [ ] Task A4 (D2): Integrate stateless `shared-ui` 6 views (Conversation, Project Canvas, Workflow DAG, Evidence with SHA-256 drift bar, Execution Trace, Capabilities) and 4 honest status banners.
* [ ] Task A5 (D3): Enable cross-platform `TransportMode::Local` (gated on C1) and hybrid `RemoteExecutionBinding` UI/IPC (gated on C3).

### Track B: Pi Runtime Spike (`BioHarness-Modules` isolated worktree)
* [ ] Task B1 (Stage A): Design minimal bidirectional NDJSON IPC between Python `Receptor` and Node.js `pi-agent-core@1.10.0` with injected `streamFn` and custom tool bridge.
* [ ] Task B2 (Stage A Gate): Pass Core 5 hooks, R5-H `NO_PROGRESS`, `HOOK_FAILED` fail-closed, Hub `_meta["bioharness/execution"]`, `executionMode: "sequential"` + cross-session `Ledger.unresolved_mutations`, and clean process/interrupt teardown.
* [ ] Task B3 (Stage B Decision): Benchmark `pi-ai` swap, context compaction, bundle size, and cold-start overhead; produce formal Go/No-Go ADR.

### Track C: BH Infrastructure (Owner isolated worktrees)
* [ ] Task C1: Implement native cross-platform file locking, canonical path resolution, and owner-private permission checks across all 4 local-mode packages — `Core` (`science/store.py`, `bioharness_host/settings.py`), `Projects` (`store.py`, `_store_support.py`, `_workspace_template.py`), `shared/model-api` (`routes.py`), and `integration/receptor` (`ledger.py`, `headless.py`, `cli.py`, `direct.py`, plus explicit POSIX/Linux-only gating for `cell_bindings.py`, `rsi_memory.py`, and `team_*.py`) — with cross-platform CI verification.
* [ ] Task C2: Implement `ssh` transport in `receptor/direct.py` reusing `Workspace Hub` W1 device declarations and `allowed_roots` with `DirectOutcomeUnknown` on disconnect.
* [ ] Task C3: Define and implement `RemoteExecutionBinding` contract for local Project + remote Linux Hub execution and SHA-256 evidence retrieval.

## Risks and Mitigations

| Risk | Impact | Mitigation |
| :--- | :--- | :--- |
| Cross-process Python ↔ Node.js IPC latency, cancel race, or orphan process on Windows | High | Explicitly validate cancel/teardown and orphan cleanup in Task B1/B2 before Stage B; retain Python Receptor as fallback |
| `shared-ui` accidentally couples to Tauri IPC or `fetch` | High | Enforce AST / dependency-cruiser gate (`pnpm check:boundaries`) in CI from Task A1 |
| Local Windows/macOS paths leaking into remote Linux Hub calls | High | Fail-closed validation in `PinnedHub` and `desktop-bridge`; require explicit `RemoteExecutionBinding` (Task C3) |
| Upstream owner contract gaps (`G64`, `G20`, `client source`, `G42`) block UI panels | Medium | Render explicit `UNAVAILABLE (Gap ID)` per honesty contract; track closure independently in Owner repos |
| `NATIVE_OUTCOME_UNKNOWN` regression across new adapters (Direct SSH / Pi) | High | Make Track 0 fault-injection suite mandatory across Python Receptor, Direct SSH, and Pi Spike |

## Open Questions

* **Shared package distribution**: Whether `owner-contracts` and `shared-ui` are published as versioned packages consumed by both `BioHarness-Desktop` and `BioHarness-Web`, or synced via workspace package registry.
* **Public branding name**: Temporary use of `BioHarness` until final public product naming is locked.
