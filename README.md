# BioHarness-Desktop

First-party cross-platform desktop scientific workbench (**Windows / macOS / Linux**) for BioHarness, built with **Tauri v2 (Rust native bridge) + React 18 / TypeScript + shared stateless `shared-ui`**.

`BioHarness-Desktop` is independent from `BioHarness-Web` and consumes only the official public contracts of `BioHarness-Core`, `BioHarness-Projects`, and `BioHarness-Modules` (`Receptor`, `Hub`, `Manager`, `Workspace Hub`).

## Status

**Ready for Task A1 (`D0`) scaffolding.** Architecture decisions, quality constraints, agent rules, specs, and the two-track rollout plan (`Track A: Desktop` + `Track C: BH Infrastructure`) are in place:

* **Track 0 (`NATIVE_OUTCOME_UNKNOWN` P0 safety gate)**: Merged upstream in `BioHarness-Modules` PR #241 (`548a57f`) with isolated fault-injection regression tests passing.
* **Core `G64` (read-only `bioharness-host now`)**: Fixed upstream in `BioHarness` PR #143 (`d5960cb`); Desktop retains ownership pre-checks and `FI-08` canary tests as defense-in-depth.
* **Collaborator onboarding**: See [`docs/COLLABORATOR-HANDOFF.md`](docs/COLLABORATOR-HANDOFF.md) for minimal repository permissions, workspace layout defaults, and pinned upstream SHAs.

## Architecture Overview

See [`docs/decisions/ADR-002-local-first-desktop-and-unified-runtime.md`](docs/decisions/ADR-002-local-first-desktop-and-unified-runtime.md) for the full design rationale:

* **Local-first standalone target**: Runs natively on personal machines once cross-platform `Core` / `Projects` / lightweight `Receptor` support lands (no mandatory WSL2 or Linux VM for general users).
* **Two-tier remote execution**:
  * **Tier 0 (Zero-install pure SSH)**: File transfer and native Slurm/Pueue jobs via `Workspace Hub`; bounded script runs via `Receptor Direct` SSH adapter.
  * **Tier 1 (Remote daemon / full BH host)**: Unattended background research after laptop shutdown, remote authoritative `Project`/`Core`, and shared lab `Modules` via `Receptor` loopback HTTP/SSE over SSH tunnel or `AgentDock/NexusDock` nodes.
* **Pure-Python lightweight `Receptor` single-stack & Cell-first Core strictness**: Anchors navigation and execution on `Project → Cell → Core Request` with Core's 5 lifecycle hooks, 3-tier tool exposure (`Always Direct` + Cell-scoped Modules + `ToolUniverse`), hot-pluggable `bh-hub` generation reload, and strict transport / execution / scientific status separation (`UNKNOWN`, `UNAVAILABLE (Gap ID)`, `damaged_records`, SHA-256 drift checks verbatim). External Pi clients consume `unified_http` MCP independently.

## Repository Layout

| Path | Purpose |
| :--- | :--- |
| [`AGENTS.md`](AGENTS.md) / [`CLAUDE.md`](CLAUDE.md) | Agent operating rules, authority boundaries, and session handoff protocol |
| [`CONSTRAINTS.md`](CONSTRAINTS.md) | Non-negotiable engineering, security, and scientific honesty gates |
| [`scripts/sanitize-check.sh`](scripts/sanitize-check.sh) | Calibrated sanitization & secret gate (active at bootstrap) |
| [`docs/COLLABORATOR-HANDOFF.md`](docs/COLLABORATOR-HANDOFF.md) | Collaborator onboarding, repo access boundaries, workspace layout default, and pinned upstream SHAs |
| [`docs/decisions/`](docs/decisions/) | Architecture Decision Records ([`ADR-001`](docs/decisions/ADR-001-desktop-shell-selection.md), [`ADR-002`](docs/decisions/ADR-002-local-first-desktop-and-unified-runtime.md)) |
| [`docs/specs/`](docs/specs/) | Desktop PRDs, capability map, and module-level technical specs ([`PRD-DESKTOP.md`](docs/specs/PRD-DESKTOP.md), [`SPEC-desktop-bridge.md`](docs/specs/SPEC-desktop-bridge.md), etc.) |
| [`tasks/plan.md`](tasks/plan.md) | Two-track implementation plan (`Track 0` + `Track A` + `Track C`), dependency graph, and risk register |
| [`tasks/todo.md`](tasks/todo.md) | Actionable sliced checklist with acceptance criteria and checkpoints |

## Planned Commands (Sanitization Active; Build Gates Wired in D0 Scaffold)

| Command | Description |
| :--- | :--- |
| `./scripts/sanitize-check.sh` | Sanitization & secret scan (active at bootstrap) |
| `pnpm typecheck` | TypeScript strict type check (`tsc --noEmit`) |
| `pnpm lint` | Frontend linter |
| `pnpm test --coverage` | Frontend & contract unit tests with coverage |
| `pnpm check:boundaries` | Static audit ensuring `shared-ui` has zero transport/Tauri/Web coupling |
| `cargo clippy -p desktop-bridge --all-targets -- -D warnings` | Headless Linux lint gate for zero-GUI `crates/desktop-bridge` (`--workspace` in full Tauri CI) |
| `cargo test -p desktop-bridge` | Unit & Docker `sshd` contract tests for `crates/desktop-bridge` (`--workspace` in full Tauri CI) |
| `pnpm test:contracts` | Linux Docker `sshd` loopback integration & fault-injection suite |

## Contributing

Read [`docs/COLLABORATOR-HANDOFF.md`](docs/COLLABORATOR-HANDOFF.md), [`AGENTS.md`](AGENTS.md), and [`CONSTRAINTS.md`](CONSTRAINTS.md) before opening a pull request. Never commit credentials, private paths, internal hostnames, or weakened quality gates.
