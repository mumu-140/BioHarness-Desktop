# Collaborator Handoff & Onboarding Guide (`BioHarness-Desktop`)

Last updated: 2026-12-29

This guide summarizes the verified upstream baseline, repository access boundaries, workspace packaging defaults, and active remediation / PR slices so collaborators can work on `BioHarness-Desktop` immediately without ambiguity.

---

## 1. Current Baseline (2026-12-29)

* **Repository stage**: `v0.3.0` (`064fb9c`) shipped the Tauri v2 shell, Rust `desktop-bridge`, bundled engine packaging, and initial three-pane / canvas / settings / dark-mode slices, but real-machine verification revealed UX/architecture drift from the `v7` workbench design (see [`docs/specs/PLAN-v04-workbench-remediation.md`](specs/PLAN-v04-workbench-remediation.md) for the prioritized Wave 1–3 remediation checklist).
* **Core (`BioHarness`, `0.2.1`) — Latest stable `origin/main` (`9a2067e`)**:
  * Includes **PR #143** (`d5960cb`, `G64` read-only `FileScienceStore` fix), **PR #145** (`9a2067e`, C2 cross-platform runtime: unified `_platform.py`, LF record writes on all OSes, UTF-8 pinned piped stdio for Windows receipts, Windows concurrency & evidence close-boundary stable-field checks), and **PR #147** (`owner_hint` diagnostic propagation).
  * Desktop Bridge still keeps `core_now` ownership pre-checks and `FI-08` (`study-delta-empty-core`) canary regression tests as defense-in-depth.
* **Projects (`BioHarness-Projects`, `0.1.0`) — Latest stable `origin/main` (`2dbde84`)**:
  * Includes **PR #19** (`2dbde84`, C1 Windows atomic store, junction/reparse-point link rejection, UTF-8 piped CLI stdio) and **two stable CLI surface groups now ready for Desktop v0.4**:
    * **Workspace file browsing & bounded digest-verified reads**: `bh-project --root <R> file list [--path ""] [--limit N] [--offset 0]` (automatically excludes hidden `.bioharness/` and symlinks/junctions) and `bh-project --root <R> file read --path <P> [--max-bytes N] [--offset 0]` (returns whole-file `sha256`, `bytes`, `offset`, `returned_bytes`, `truncated`, `complete`, `next_offset`, `encoding`, plus text/base64 payload). Desktop should consume these owner CLIs directly for the right-rail Project Files tree and Evidence Drawer instead of writing custom filesystem readers in Rust.
    * **Optional display categories (pure UI grouping, max 2 levels, direct children of entry Cell only)**: `bh-project --root <R> category {list, create, rename, move, assign, unassign, dissolve}`.
    * Full Cell/T3/Request CLI suite remains stable: `init`, `locate`, `discover`, `project`, `enter`, `check [--deep]`, `operation`, `cell {create, list, show, capabilities}`, `record`, `record-read`, `link`, `request {link, owner}`.
* **Modules (`BioHarness-Modules`) — Latest stable `origin/main` (`f2c18e5`)**:
  * Includes **PR #241** (Track 0 `NATIVE_OUTCOME_UNKNOWN` P0 safety gate), **PR #252 / #253 / #255** (`bioharness-receptor 0.1.0.dev19`, `bioharness-module-integration 0.4.11`), **PR #264 / #266 / #268** (`bioharness-module-scientific-review 0.9.3` with Windows trace fix, `owner_hint` propagation, and `bioharness-model-api 0.3.1` ordered fallback-chain support), and **PR #271 / #272 / #273** (Hub catalog isolation for busy/retiring providers, Workspace-Hub Pueue terminal state normalization, and multi-node productization: `bh-mod node {export, bundle, bootstrap, preflight, enroll, execution-authorized, recover}`, `bh {connect, store, setup, config, doctor}`).
  * Stable `bh-receptor client` actions on `origin/main`: `info`, `start`, `continue`, `interrupt`, `events`, `ledger`, `cell-entry`, `cell-activation`, `cell-candidates` (backed by loopback `/v1/{info, runs/start, runs/continue, runs/{id}, runs/{id}/interrupt, events, ledger, sources, cells/*}`).
* **In-flight cross-repo dependencies (NOT yet on upstream `origin/main` — do not conflate with stable baseline)**:
  * **`BioHarness-Modules` PR #257 (`feat/c4-generation-reload`, `OPEN` / Changes requested)**: holds `bh-receptor client ... runs` pagination, Tier 0 Direct SSH transport, Layer 2/3 Cell capability & ToolUniverse filtering, and Hub in-place generation reload. Keep any Desktop usage explicitly tracked against PR #257 until merged.
  * **`BioHarness-Desktop` PR #57 (`DRAFT`)**: submission-intent vs. idempotent-retry separation, blocked on upstream `GET /v1/intake/receipt` / `bh-receptor client receipt`. Do not merge or ship standalone before the companion Receptor contract lands.
* **Remaining open upstream contract gaps**: `G20` / `O-2` (single-request full history), `CLIENT_SOURCE_CLI` (`bh-receptor client source`), `G42` (Cell derived reference edges), `G40` / `G09`, `G47` / `G48` (multi-route list/delete/fallback CLI write surface), and `G31` / `G33` / `G51` remain open and must render explicit `UNAVAILABLE (Gap ID)` until closed in their owner repositories.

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

When creating or updating `packages/local-sandbox/owner-pins.json` (`SPEC-local-sandbox.md` §3.1) or building the bundled engine (`scripts/build-engine.sh` / `scripts/build-engine.ps1`), pin to these verified upstream `origin/main` commits (as of **2026-12-28**; resolve `<org>` to the repository owner organization):

| Package | Upstream Repo | Subdirectory | Pinned Commit SHA | Version / Key Inclusion |
| :--- | :--- | :--- | :--- | :--- |
| `bioharness` | `BioHarness` | _(root)_ | `9a2067e9dd33d6841b48ad0b60aaf9b9843e4aec` | `0.2.1` — PR #143 (`G64` read-only store), PR #145 (C2 cross-platform runtime, UTF-8 piped stdio, Windows concurrency & evidence boundary), PR #147 (`owner_hint`) |
| `bioharness-projects` | `BioHarness-Projects` | _(root)_ | `2dbde84cdec9a444733875113446f102c1eb4bbd` | `0.1.0` — PR #19 (C1 Windows atomic store, junction guard, UTF-8 stdio, `bh-project file {list,read}` with whole-file SHA-256, `bh-project category *`) |
| `bioharness-module-integration[hub,setup]` | `BioHarness-Modules` | `integration` | `f2c18e52d14bd4f4711477e7bb66746c04c87ddd` | `0.4.11` — PR #271/#273 (Hub catalog isolation, multi-node `bh-mod node *` & `bh {connect,store,setup,config,doctor}`) |
| `bioharness-model-api` | `BioHarness-Modules` | `shared/model-api` | `f2c18e52d14bd4f4711477e7bb66746c04c87ddd` | `0.3.1` — Ordered fallback-chain validation/expansion & multi-protocol routing |
| `bioharness-receptor` | `BioHarness-Modules` | `integration/receptor` | `f2c18e52d14bd4f4711477e7bb66746c04c87ddd` | `0.1.0.dev19` — PR #241 (`NATIVE_OUTCOME_UNKNOWN`), PR #252/#253/#255 (T3 CAS & `client {info,start,continue,interrupt,events,ledger,cell-*}`) |
| `bioharness-module-scientific-review` | `BioHarness-Modules` | `packages/bioharness-module-scientific-review` | `f2c18e52d14bd4f4711477e7bb66746c04c87ddd` | `0.9.3` — PR #264/#266/#268 (Windows trace fix, `owner_hint`, pins `model-api 0.3.1`) |
| `bioharness-module-workspace-hub` | `BioHarness-Modules` | `packages/bioharness-module-workspace-hub` | `f2c18e52d14bd4f4711477e7bb66746c04c87ddd` | `0.4.4` — PR #272 (Pueue terminal job normalization & enrollment hardening) |

> **Cross-repo branch note**: `BioHarness-Modules` PR #257 (`feat/c4-generation-reload`, still `OPEN` / Changes requested) carries `bh-receptor client ... runs`, Tier 0 Direct SSH, Layer 2/3 capability filtering, and Hub in-place generation reload. Do not list PR #257 commits as `origin/main` stable pins until merged.
> **Private upstream note**: `BioHarness`, `BioHarness-Projects`, and `BioHarness-Modules` are currently private repositories. Running `local-sandbox` requires authenticated Git Read access (SSH key or fine-grained read token in local environment only) or offline wheels provided by maintainers. Never commit tokens or credentials into the repository.

---

## 5. Recommended Reading Order & Active Remediation PR Slices

1. Read [`AGENTS.md`](../AGENTS.md) and [`CONSTRAINTS.md`](../CONSTRAINTS.md) first (non-negotiable redlines & quality gates).
2. Read [`docs/specs/PLAN-v04-workbench-remediation.md`](specs/PLAN-v04-workbench-remediation.md) and [`tasks/todo.md`](../tasks/todo.md) to pick the active v0.4 remediation wave:
   * **Wave 1 (P0)**: Unblock 0-research first-turn conversation, move model/host config into Settings, collapse 9-item debug sidebar into v7 three-pane shell, remove stale read-only banners.
   * **Wave 2 (P1)**: Add thin Rust bridge bindings for stable upstream CLIs (`bh-project file {list,read}`, `cell create`, `category *`, `bh-receptor client {interrupt,ledger}`), wire true Split View (Canvas + Chat), real Project Files tree, and slide-over Evidence Drawer.
   * **Wave 3 (P2)**: StyleKit light/dark tokens + global single-overlay keyboard shortcuts.
3. Reference specs by slice:
   * **Contracts & Verification**: `docs/specs/SPEC-owner-contracts.md`, `docs/specs/SPEC-client-verification.md`.
   * **Bridge & Sandbox**: `docs/specs/SPEC-desktop-bridge.md`, `docs/specs/SPEC-local-sandbox.md`.
   * **UI & Prototypes**: `docs/specs/PRD-DESKTOP.md`, `docs/specs/SPEC-shared-ui.md`, `docs/specs/SPEC-desktop-ui.md`.
4. Before every PR:
   * Run `pnpm gate` (`sanitize-check` 0 violations, `floor-guard`, `check:boundaries`, `typecheck`, `lint`, `test`) and `cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`.
   * Keep PRs sliced cleanly per task/wave and include the four-tier honest verification block from [`docs/specs/SPEC-client-verification.md`](specs/SPEC-client-verification.md) §4 (never label synthetic sandbox checks as scientific or production acceptance).
