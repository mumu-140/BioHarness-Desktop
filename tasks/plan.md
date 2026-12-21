# Implementation Plan: BioHarness-Desktop & Two-Track Architecture Evolution

## Overview

Build `BioHarness-Desktop` as a local-first, cross-platform scientific workbench (**Tauri v2 + React 18 / TypeScript + stateless `shared-ui` + Rust `desktop-bridge`**) that operates standalone on personal machines and connects on demand to remote scientific infrastructure (Tier 0 zero-install pure SSH and Tier 1 remote daemon / full BioHarness host), while preserving a single Runner contract across local and remote execution.

Work is structured into **one mandatory pre-requisite safety gate (Track 0)** followed by **two parallel engineering tracks (Track A: Desktop, Track C: BH Infrastructure)**; the earlier **Track B (Python-embedded Node.js `pi-agent-core` spike)** is formally cancelled in [`ADR-002`](../docs/decisions/ADR-002-local-first-desktop-and-unified-runtime.md) in favor of a pure-Python lightweight `Receptor` single-stack while keeping `unified_http` MCP open for external Pi clients.

## Architecture Decisions

* **[`ADR-001`](../docs/decisions/ADR-001-desktop-shell-selection.md) (Retained Core)**: Tauri v2 shell, stateless `shared-ui` with zero transport/Web coupling, single scientific authority in `Core` / `Projects` / `Modules`, zero `BioHarness-Web` BFF dependency.
* **[`ADR-002`](../docs/decisions/ADR-002-local-first-desktop-and-unified-runtime.md) (2026-12-18 Amendment)**:
  1. Local-first standalone Desktop target via native cross-platform `Core + Projects + shared/model-api + lightweight Receptor` (no mandatory WSL2/Linux VM for end users);
  2. Upstream Reuse Five-Step Principle (`Direct use → Config → SDK/Extension/Hook → Narrow stable source → Custom only for scientific/governance contracts`);
  3. **Pure-Python lightweight `Receptor` single-stack (Track B cancelled)**: keep `BH Ledger` (7 SQLite WAL tables) and single Runner HTTP/SSE contract across local and remote hosts; deduplicate the internal model loop in Python instead of embedding Node.js; expose external Pi / Coding Agent access via `unified_http` MCP;
  4. **Cell-first Project axis & Core strictness**: anchor navigation and execution on `Project → Cell → Core Request` (Conversations/Runs as technical channels beneath Cells); enforce host-pinned `request_id`, Core's 5 lifecycle hooks, `HOOK_FAILED` fail-closed termination, independent `science_now` verification, and R5-H `NO_PROGRESS`;
  5. **Three-tier tool exposure & hot-pluggable Modules**: Layer 1 Always Direct (Core 4 + `memory_recall`/`knowledge_search`/`literature_search` + `ToolUniverse` 4 entrypoints), Layer 2 Cell-scoped BH Modules via `capability_refs`, Layer 3 3,200+ long-tail scientific tools/skills via `ToolUniverse`; add `bh-hub` zero-restart graceful generation reload (Task C4);
  6. Two-tier remote execution (Tier 0 zero-install SSH + Tier 1 remote daemon / full BH host / shared Hub) with explicit `RemoteExecutionBinding` for hybrid paths, gated on mandatory Track 0 P0 fix for `NATIVE_OUTCOME_UNKNOWN`.

## Dependency Graph

```text
Track 0 (P0 Safety Gate: NATIVE_OUTCOME_UNKNOWN fix in Modules)
    │
    ├──► Track A (BioHarness-Desktop repo)
    │       ├── D0: Cargo Workspace (`crates/desktop-bridge` + thin `src-tauri/`), React/TS scaffold, CI & CONSTRAINTS gates, owner-contracts
    │       ├── D1: Zero-GUI `crates/desktop-bridge` (SSH + Linux local, safety journal, ReconcileDialog) + thin Tauri IPC wiring
    │       ├── D2: Cell-first workbench + 6 scientific views via stateless shared-ui + SSE projection + live capability catalog
    │       └── D3: Local native host mode (unlocked after C1) + hybrid RemoteExecutionBinding (after C3) + hot-plug module UI (after C4)
    │
    └──► Track C (Owner repos isolated worktrees: BH Infrastructure)
            ├── C1: Core, Projects, shared/model-api & lightweight Receptor native cross-platform (shared lock/permission helper; remove Linux-only fcntl/geteuid/O_NOFOLLOW/O_DIRECTORY//proc/self/fd)
            ├── C2: Receptor Direct SSH transport adapter (bounded script run + DirectOutcomeUnknown)
            ├── C3: Hybrid RemoteExecutionBinding (local Cell root <-> remote exec root + SHA-256 evidence pull)
            └── C4: Hot-pluggable Modules (`bh-hub` zero-restart graceful generation reload + Receptor 3-tier / Cell `capability_refs` tool filtering)

(Track B — Python-embedded Node.js `pi-agent-core` spike — formally CANCELLED; external Pi consumes `unified_http` MCP.)
```

## Task List

Tasks, detailed acceptance criteria, verification commands, and checkpoints are tracked in [`tasks/todo.md`](todo.md).

### Track 0: Pre-requisite P0 Safety Gate (`BioHarness-Modules` — Merged Upstream)
* [x] Task 0.1: Fix `NATIVE_OUTCOME_UNKNOWN` propagation (`workspace_hub/mcp.py` + `receptor/owners.py` defense-in-depth) and add fault-injection regression tests — **Merged in `BioHarness-Modules` PR #241 (`548a57f`, 2026-12-18)** with isolated CI verification passing (`workspace-hub`: 186 passed; `receptor`: 258 passed, 2 skipped). Production host cutover remains tracked separately; Desktop bridge and Track C adapters must retain `NATIVE_OUTCOME_UNKNOWN` / `DIRECT_OUTCOME_UNKNOWN` fault-injection tests.

### Checkpoint 0: P0 Safety Gate
* [x] Upstream source & isolated fault-injection suite verified in `BioHarness-Modules` PR #241 (`548a57f`), proving `JobOutcomeUnknown` → `NATIVE_OUTCOME_UNKNOWN` sets `is_error=True`, flips `PinnedHub._unknown=True`, records `UNKNOWN` in Ledger, and blocks subsequent dependent writes until reconciled. Track A (`D0`–`D2`) and Track C are unblocked.

### Track A: Desktop (`BioHarness-Desktop` repo)
* [ ] Task A1 (D0): Initialize Cargo Workspace (zero-GUI `crates/desktop-bridge` + thin `src-tauri/` Tauri v2 shell) and React 18 / TypeScript / Tailwind v4 scaffold, wire `CONSTRAINTS.md` scripts (`sanitize-check`, `floor-guard`, `typecheck`, `lint`, `cargo clippy/test -p desktop-bridge`, `check:boundaries`), and verify GitHub Actions CI.
* [ ] Task A2 (D1): Implement `crates/desktop-bridge` connection profiles (fail-closed `deny_unknown_fields`), allowlisted CLI/OpenSSH `argv` + JSON `stdin`, and pre-write safety journal (exposed via thin `src-tauri/` IPC commands).
* [ ] Task A3 (D1): Implement Project/Cell tree discovery, `Receptor` loopback SSE `Last-Event-ID` resume, and `ReconcileDialog` state machine in `crates/desktop-bridge` + thin `src-tauri/` events, verified against local Docker `sshd` sandbox.
* [ ] Task A4 (D2): Integrate Cell-first navigation (`Project → Cell → Request / Runs`) and stateless `shared-ui` 6 views (Conversation, Project Canvas, Workflow DAG, Evidence with SHA-256 drift bar, Execution Trace, Capabilities) plus 4 honest status banners.
* [ ] Task A5 (D3): Enable cross-platform `TransportMode::Local` (gated on C1), hybrid `RemoteExecutionBinding` UI/IPC (gated on C3), and live hot-plug Module enable/reload reflection (gated on C4).

### Track B: Pi Runtime Spike — CANCELLED
* Cancelled per [`ADR-002`](../docs/decisions/ADR-002-local-first-desktop-and-unified-runtime.md) §3 (`spike/pi-runner-20261218` will not be pursued). External Pi clients connect over `unified_http` Streamable HTTP MCP.

### Track C: BH Infrastructure (Owner isolated worktrees)
* [ ] Task C1: Implement native cross-platform file locking, canonical path resolution, and owner-private permission checks across all 4 local-mode packages — `Core` (`science/store.py`, `bioharness_host/settings.py`), `Projects` (`store.py`, `_store_support.py`, `_workspace_template.py`), `shared/model-api` (`routes.py`), and `integration/receptor` (`ledger.py`, `headless.py`, `cli.py`, `direct.py`, plus explicit POSIX/Linux-only gating for `cell_bindings.py`, `rsi_memory.py`, and `team_*.py`) — with cross-platform CI verification.
* [ ] Task C2: Implement `ssh` transport in `receptor/direct.py` reusing `Workspace Hub` W1 device declarations and `allowed_roots` with `DirectOutcomeUnknown` on disconnect.
* [ ] Task C3: Define and implement `RemoteExecutionBinding` contract for local Project + remote Linux Hub execution and SHA-256 evidence retrieval.
* [ ] Task C4: Implement hot-pluggable Modules (`bh-hub` zero-restart graceful generation reload draining in-flight calls on generation `N` while atomically activating `N+1` + `notifications/tools/list_changed`) and 3-tier / Cell `capability_refs` tool filtering in `Receptor` (plus consolidating duplicated Python model loops).

## Risks and Mitigations

| Risk | Impact | Mitigation |
| :--- | :--- | :--- |
| Hot-reload generation race leaking new tool schemas into an active scientific run | High | Preserve strict in-run `PinnedHub` immutability; drain old generation `N` for in-flight calls and apply `N+1` only to new runs/sessions (Task C4) |
| `shared-ui` accidentally couples to Tauri IPC or `fetch` | High | Enforce AST / dependency-cruiser gate (`pnpm check:boundaries`) in CI from Task A1 |
| Local Windows/macOS paths leaking into remote Linux Hub calls | High | Fail-closed validation in `PinnedHub` and `desktop-bridge`; require explicit `RemoteExecutionBinding` (Task C3) |
| Upstream owner contract gaps (`G20`, `client source`, `G42`; note `G64` fixed upstream in Core PR #143 / `d5960cb`, keep `FI-08` guard) block UI panels | Medium | Render explicit `UNAVAILABLE (Gap ID)` per honesty contract; track closure independently in Owner repos |
| `NATIVE_OUTCOME_UNKNOWN` regression across new adapters (Direct SSH / hot-reloaded modules) | High | Make Track 0 fault-injection suite mandatory across `workspace-hub`, Python `Receptor`, and `Direct SSH` |

## Open Questions

* **Shared package distribution (D0–D2 default set)**: Start with `packages/owner-contracts`, `packages/shared-ui`, and `packages/local-sandbox` inside `BioHarness-Desktop` workspace under strict `pnpm check:boundaries` isolation (see [`docs/COLLABORATOR-HANDOFF.md`](../docs/COLLABORATOR-HANDOFF.md) §3); revisit extracting/publishing versioned packages for `BioHarness-Web` after D2 stabilizes.
* **Public branding name**: Temporary use of `BioHarness` until final public product naming is locked.
