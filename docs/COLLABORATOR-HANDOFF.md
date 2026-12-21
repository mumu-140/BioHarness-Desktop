# Collaborator Handoff & Onboarding Guide (`BioHarness-Desktop`)

Last updated: 2026-12-21

This guide summarizes the verified upstream baseline, repository access boundaries, workspace packaging defaults, and recommended first-PR slices so collaborators can start building `BioHarness-Desktop` immediately without ambiguity.

---

## 1. Current Baseline (2026-12-21)

* **Repository stage**: Ready for **Task A1 (`D0`)** scaffolding. Architecture decisions (`ADR-001`, `ADR-002`), specs (`docs/specs/*`), quality contract (`CONSTRAINTS.md`), and sanitization gate (`scripts/sanitize-check.sh`) are in place.
* **Track 0 (`NATIVE_OUTCOME_UNKNOWN` P0 safety gate) — Merged upstream**:
  * Fixed in `BioHarness-Modules` **PR #241** (merge commit `548a57f1e0ad3289e3de91e8146cb9dd20d20ec0`, 2026-12-18) across `workspace_hub/mcp.py`, `receptor/owners.py`, and fault-injection regression suites (isolated CI: `workspace-hub` 186 passed; `receptor` 258 passed / 2 skipped; boundary & store tests passed).
  * Track A (`D0`–`D2`) is **unblocked** from Track 0. New adapters (`Direct SSH`, hot-reloaded modules) and Desktop bridge tests must still keep `NATIVE_OUTCOME_UNKNOWN` / `DIRECT_OUTCOME_UNKNOWN` fault-injection coverage active.
  * Note: Production host cutover is tracked separately from source merge; synthetic sandbox passes never substitute for independent scientific or production acceptance.
* **Core `G64` (`bioharness-host now` read-only guarantee) — Fixed upstream**:
  * Fixed in `BioHarness` (Core) **PR #143** (merge commit `d5960cb45cf81f58916fb7ad3e54e88fe54ee621`, 2026-12-11): `FileScienceStore` reads (`__init__`, `session`, missing request queries) no longer create `.bioharness` directories or lock files; writers create required directories only immediately before mutation.
  * Desktop Bridge still keeps `core_now` ownership pre-checks and `FI-08` (`study-delta-empty-core`) canary regression tests as defense-in-depth against older Core versions or regressions.
* **Remaining open upstream contract gaps**: `G20` / `O-2` (single-request full history), `CLIENT_SOURCE_CLI` (`bh-receptor client source`), `G42` (Cell derived reference edges), `G40` / `G09`, and `G31` / `G33` / `G51` remain open and must render explicit `UNAVAILABLE (Gap ID)` until closed in their owner repositories.

---

## 2. Repository Scope & Minimal Access Matrix

Choose the minimal repository access needed for your assigned scope:

| Work Scope | Required Repositories & Access | Notes |
| :--- | :--- | :--- |
| **Scope 1: D0 scaffold, Rust `desktop-bridge` unit tests, & D2 stateless `shared-ui` views** (`Tasks A1, A2, A4` unit/mock layer) | **`BioHarness-Desktop`** only (Fork + PR or Write) | Can start immediately with zero private-repo access; use typed contract fixtures and `FunctionModel`/mock payloads until sandbox integration. |
| **Scope 2: Full D0–D2 Desktop loop + real Docker `sshd` contract sandbox** (`Task A3` + `pnpm test:contracts`) | **`BioHarness-Desktop`** (Write / PR) + **Read** access to **`BioHarness`** (Core), **`BioHarness-Projects`**, and **`BioHarness-Modules`** | Needed so `packages/local-sandbox` (`uv`) can install pinned upstream packages. Alternatively, maintainers can supply pre-built wheels for the pinned SHAs below. |
| **Scope 3: Track C native cross-platform local mode, Direct SSH, `RemoteExecutionBinding`, & hot-plug Modules** (`Tasks C1–C4`, unlocking `Task A5 / D3`) | **Write / PR** access to **`BioHarness-Desktop`**, **`BioHarness`**, **`BioHarness-Projects`**, and **`BioHarness-Modules`** | Work inside isolated branches/worktrees per owner repository; never bypass owner repo test suites. |

### Explicitly Out-of-Scope Repositories

* **`BioHarness-Web`**: **Do not import or couple.** Per `ADR-001` and `CONSTRAINTS.md`, Desktop has zero dependency on `BioHarness-Web` source, BFF routes, or web auth sessions.
* **`BioHarness-Eval`**: **Do not request or touch.** Independent scientific evaluation and hidden gold datasets remain strictly isolated from client development and synthetic sandboxes.

---

## 3. Shared Package Layout Default (D0–D2)

To avoid blocking D0 on cross-repo package publishing, start with a **monorepo workspace inside `BioHarness-Desktop`**:

```text
BioHarness-Desktop/
├── Cargo.toml                   # Workspace root: crates/desktop-bridge + src-tauri
├── crates/desktop-bridge/       # Zero-GUI Rust bridge (CLI/SSH argv, profiles, safety journal, SSE)
├── src-tauri/                   # Thin Tauri v2 shell (strict CSP, capability ACL, IPC registration)
├── packages/
│   ├── owner-contracts/         # @bioharness/owner-contracts (types, schemas, cross-lang vectors)
│   ├── shared-ui/               # @bioharness/shared-ui (pure stateless React 18 scientific views)
│   └── local-sandbox/           # Serverless Docker sshd + uv pinned owner stack + FI hooks
└── src/ (or apps/desktop/)      # Desktop shell wiring ipc/client.ts -> shared-ui
```

* Enforce `pnpm check:boundaries` from D0 so `packages/owner-contracts` and `packages/shared-ui` remain 100% transport/Tauri/Web-agnostic and ready to be extracted or published for `BioHarness-Web` after D2 stabilizes.

---

## 4. Recommended Pinned Upstream Baseline (`owner-pins.json`)

When creating `packages/local-sandbox/owner-pins.json` (`SPEC-local-sandbox.md` §3.1), pin to these verified upstream `main` commits (as of 2026-12-21; resolve `<org>` to the repository owner organization):

| Package | Upstream Repo | Subdirectory | Pinned Commit SHA | Key Inclusion |
| :--- | :--- | :--- | :--- | :--- |
| `bioharness` | `BioHarness` | _(root)_ | `31e14f6d0f176ae3d0fd51a3b785d9a6924b1104` | Includes PR #143 (`G64` read-only store fix) |
| `bioharness-projects` | `BioHarness-Projects` | _(root)_ | `cfe9fac860942ef302d07052128dde9024204784` | Frozen Project/Cell identity & CLI quickstart |
| `bioharness-module-integration[hub,setup]` | `BioHarness-Modules` | `integration` | `35f847943634d21a99663871666f4270293d58e8` | Hub / Manager / Store / Config |
| `bioharness-model-api` | `BioHarness-Modules` | `shared/model-api` | `35f847943634d21a99663871666f4270293d58e8` | Shared model routing layer |
| `bioharness-receptor` | `BioHarness-Modules` | `integration/receptor` | `35f847943634d21a99663871666f4270293d58e8` | Includes PR #241 (Track 0 `NATIVE_OUTCOME_UNKNOWN` fix) |

> **Private upstream note**: `BioHarness`, `BioHarness-Projects`, and `BioHarness-Modules` are currently private repositories. Running `local-sandbox` requires authenticated Git Read access (SSH key or fine-grained read token in local environment only) or offline wheels provided by maintainers. Never commit tokens or credentials into the repository.

---

## 5. Recommended Reading Order & First PR Slices

1. Read [`AGENTS.md`](../AGENTS.md) and [`CONSTRAINTS.md`](../CONSTRAINTS.md) first (non-negotiable redlines & quality gates).
2. Read [`tasks/plan.md`](../tasks/plan.md) and [`tasks/todo.md`](../tasks/todo.md) to pick an active slice.
3. Read only the specs relevant to your active slice:
   * **Slice 1 (`Task A1 / D0`)**: `docs/specs/CAPABILITY-MAP.md`, `docs/specs/SPEC-owner-contracts.md`, `docs/specs/SPEC-client-verification.md`.
   * **Slice 2 (`Tasks A2–A3 / D1`)**: `docs/specs/SPEC-desktop-bridge.md`, `docs/specs/SPEC-local-sandbox.md`.
   * **Slice 3 (`Task A4 / D2`)**: `docs/specs/PRD-DESKTOP.md`, `docs/specs/SPEC-shared-ui.md`, `docs/specs/SPEC-desktop-ui.md`.
4. Before every PR:
   * Run `./scripts/sanitize-check.sh` (must report `0 violations`).
   * Keep PRs sliced cleanly per task/tab and include the four-tier honest verification block from [`docs/specs/SPEC-client-verification.md`](specs/SPEC-client-verification.md) §4 (never label synthetic sandbox checks as scientific or production acceptance).
