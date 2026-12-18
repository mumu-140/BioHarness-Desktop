# Constraints

Last reviewed: 2026-12-18 by BioHarness maintainers (initialized via `constraint-driven-development`)

> **Canonical Quality Contract**: This file defines the non-negotiable engineering, scientific honesty, and security bar for `BioHarness-Desktop` and its cross-track integration interfaces. Do not weaken any rule, threshold, or gate here to make a change pass.

## Floor (always enforced, no setup required)

* **No new suppression comments**: Never add `@ts-ignore`, `@ts-expect-error`, `eslint-disable`, `#[allow(...)]` (without reviewed exception), `# noqa`, `# type: ignore`, `istanbul ignore`, `nosemgrep`, or `gitleaks:allow`.
* **No unimplemented stubs**: Never leave `throw new Error("Not implemented")`, `todo!()`, `unimplemented!()`, empty `catch {}`, or silent error swallowing in production code.
* **No weakened or skipped tests**: Never delete assertions, add `.skip`/`#[ignore]`, or lower thresholds without an explicit recorded reason in the commit message and PR review.
* **No secrets or internal environment leakage**: Never commit API keys, bearer tokens, `.env` files, private SSH keys, internal hostnames, internal RFC1918 IP addresses, private absolute paths, private research data, or hidden Eval gold data.
* **No artificial scientific execution caps**: Never impose arbitrary hard limits on scientific execution time, model tokens, turns, or retries; retryable model API errors must allow at least 10 retries; uncertain side-effect writes must reconcile actual state instead of blind replay.
* **Honesty and single-authority redlines**:
  * Never read/write `.bioharness/`, `project.db`, `cells/`, or `user-overrides.toml` directly — consume Owner public CLI/HTTP/SSE contracts only.
  * Never import `BioHarness-Web` source/BFF or couple `shared-ui` to `fetch`, `@tauri-apps/*`, routing, or auth.
  * Never present technical `FINISHED` as scientific `DELIVERED`, never fabricate CoT, and always render `UNKNOWN` / `UNAVAILABLE (Gap ID)` / `damaged_records` / `warnings` verbatim.
* **Immutability of this bar**: This file is never loosened to turn a failing check green.

## Enforced with numbers

> **Bootstrap Note (2026-12-18)**: `BioHarness-Desktop` is at repository initialization (pre-code scaffold). Rows marked `Active at bootstrap` run immediately; rows marked `Activate in D0 scaffold` MUST be wired into `package.json` / `src-tauri/Cargo.toml` / `.github/workflows/ci.yml` and verified against a known violation + clean control before D0 closes.

| Dimension | Rule | Checked by | Runs at | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Sanitization & Secrets** | Zero secrets, private SSH keys, RFC1918 IPs, or private host paths in tracked/unignored files | `./scripts/sanitize-check.sh` (plus `gitleaks dir . --redact --no-banner` once installed) | every edit, CI | Active at bootstrap (calibrated) |
| **Floor Guard** | Zero new suppressions, stubs, or skipped tests in diff | Diff check script (`scripts/floor-guard.sh` derived from `constraint-driven-development`) | task end, CI | Activate in D0 scaffold |
| **TypeScript Types** | Zero type errors | `pnpm typecheck` (`tsc --noEmit`) | every edit, CI | Activate in D0 scaffold |
| **Rust Safety & Lint** | Zero compiler or Clippy warnings; zero `unsafe` in `crates/desktop-bridge` and `src-tauri` | `cargo clippy -p desktop-bridge --all-targets -- -D warnings` (headless Linux) and `cargo clippy --workspace --all-targets -- -D warnings` (full Tauri CI) | every edit, CI | Activate in D0 scaffold |
| **Frontend Lint** | Zero lint errors | `pnpm lint` | every edit, CI | Activate in D0 scaffold |
| **Architecture Boundaries** | `shared-ui` has zero `@tauri-apps/*`, `fetch`, or `BioHarness-Web` imports | `pnpm check:boundaries` (AST / dependency-cruiser check) | task end, CI | Activate in D0 scaffold |
| **Coverage (Changed Lines)** | Changed source lines >= 80% covered (TS & Rust bridge unit tests) | `pnpm test --coverage` + diff intersection; `cargo test -p desktop-bridge` (headless Linux) / `cargo test --workspace` (full Tauri CI) | task end, CI | Activate in D0 scaffold |
| **Fault Injection & Contract** | 100% pass on required FI matrix (`NATIVE_OUTCOME_UNKNOWN`, `LINK_PENDING`, `MANAGER_OUTCOME_UNKNOWN`, SSE EOF, SHA-256 Drift, D-9 path guard) | `pnpm test:contracts` + Linux Docker `sshd` integration suite | PR, CI | Activate in D1 |
| **Dependency Security** | Zero high/critical advisories | `osv-scanner scan source -r .` / `cargo audit` | CI | Activate in D0 scaffold |

## Measured, not yet enforced (Ratchets)

Record baseline metrics at D0 closeout; once recorded, metrics must not regress.

| Metric | Today | Direction |
| :--- | :--- | :--- |
| Overall TS unit coverage | TBD at D0 | must not fall |
| Overall Rust `desktop-bridge` coverage | TBD at D0 | must not fall |
| Desktop installer bundle size (Linux / macOS / Windows) | TBD at D1 | monitor & justify >10% growth |
| Cold-start to first interactive paint (local mode) | TBD at D1 | must not regress |

## Exceptions

| ID | Rule | Path | Reason | Owner | Expires |
| :--- | :--- | :--- | :--- | :--- | :--- |
| _None_ | — | — | — | — | — |
