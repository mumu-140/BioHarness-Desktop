# SPEC-client-verification: 双端联合质量门禁、故障注入与四层验收规格

| 文档属性 | 说明 |
|---|---|
| **模块 ID** | `client-verification`（对应 [`CAPABILITY-MAP.md`](CAPABILITY-MAP.md) 阶段 C 联合质量门禁） |
| **文档版本** | v1.0 |
| **当前状态** | Draft（Phase 1 模块级技术规格，待评审签核） |
| **上游依赖** | `local-sandbox`（[`SPEC-local-sandbox.md`](SPEC-local-sandbox.md)）、`web-ui`（`SPEC-web-ui.md`（独立 Web 端规格，非本仓范围））、`desktop-ui`（[`SPEC-desktop-ui.md`](SPEC-desktop-ui.md)） |
| **适用范围** | `BioHarness-Web`、`BioHarness-Desktop` 及共享包（`owner-contracts`、`shared-ui`、`local-sandbox`）的全部 PR 与 Release 准入 |
| **关联文档** | 总纲：[`PRD.md`](PRD.md) ｜ 能力拆分：[`CAPABILITY-MAP.md`](CAPABILITY-MAP.md) ｜ 桌面端 PRD：[`PRD-DESKTOP.md`](PRD-DESKTOP.md) ｜ Web 端 PRD：`PRD-WEB.md`（独立 Web 端规格，非本仓范围） |

---

## 1. 模块目标与验收铁律（Objective & Rules）

### 1.1 目标

`client-verification` 负责将 `PRD.md`、`PRD-WEB.md`、`PRD-DESKTOP.md` 及各模块 `SPEC-*` 中的架构红线、安全边界与诚实性契约，转化为**自动化、不可绕过的 GitHub Actions CI 流水线、可复现的故障注入测试矩阵与标准化四层独立验收报告**。

### 1.2 不可突破的验收铁律

1. **四层验收严格分离，绝不混报**：每次 PR 或 Release 必须分别独立报告 **① 源码与静态审计**、**② 隔离工程验证（合成沙箱）**、**③ 独立科学验证（真实科研课题 + `BioHarness-Eval`）**、**④ 正式部署验证**。合成沙箱全绿**只能**宣称“隔离工程验证通过”，绝不能宣称“已通过科研验收”或“已可生产上线”。
2. **无人为资源硬配额**：测试框架与被测客户端**严禁**对真实科研请求施加人工时间、CPU、内存、Token、轮次或输出字节硬上限，严禁为让测试变绿而静默截断结果或跳过失败用例；软阈值仅作可观测警告。
3. **公共仓库零泄漏底线**：任何 PR 只要命中真实服务器标识、内网 IP、硬编码私有路径、明文凭据或隐藏评测 Gold 数据特征，CI 直接阻断合并。

---

## 2. GitHub Actions CI 自动化门禁流水线

所有客户端仓库的 `pull_request` 与 `main` 推送均强制执行以下 5 个并行/串行门禁 Job：

```text
[Job 1: Static Privacy & AST Purity] ──┬──→ [Job 3: Web Sandbox E2E & Visual QA] ──┐
                                       │                                            ├──→ [Job 5: Gate Summary]
[Job 2: Cross-Lang Contract Vectors] ──┴──→ [Job 4: Desktop Bridge & SSH E2E]    ──┘
```

### 2.1 Job 1：去敏感化与架构边界 AST 静态审计（全仓强制）

| 检查项 | 覆盖范围 | 失败条件（Fail-Closed） |
|---|---|---|
| **去敏感化正则与 Secret 扫描** | 全仓库文本、代码、JSON、HTML、测试夹具 | 命中私有主机别名、内网/非示例 IP、真实用户家目录路径、私钥头（`BEGIN * PRIVATE KEY`）、Bearer/API Key 明文 |
| **`owner-contracts` 纯净度** | `packages/owner-contracts/src/` | 出现任何网络/平台/DOM/FS 导入（`fetch`、`@tauri-apps/*`、`react`、`fs`、`child_process`） |
| **`shared-ui` 零传输依赖审计** | `packages/shared-ui/src/` | 出现 `fetch(`、`XMLHttpRequest`、`EventSource`、`WebSocket`、`@tanstack/react-query`、`@tauri-apps/`、`react-router`、`localStorage`、`sessionStorage`、`indexedDB` |
| **`web-bff` 公开接口 AST 审计** | `backend/bioharness_web/bff/` | 导入 `bioharness_projects.__all__` 之外的私有符号；出现对 `.bioharness/`、`project.db`、`user-overrides.toml` 的直接文件读写；W6 后出现模型 SDK 导入 |
| **`desktop` 零 Web 耦合与最小权限** | `BioHarness-Desktop/` | 导入 `BioHarness-Web` 源码；非 `src/ipc/` 目录导入 `@tauri-apps/api/*`；`capabilities/default.json` 出现泛化 `shell`/`fs`/`http` 权限；`tauri.conf.json` CSP 允许外部公网域名 |
| **无循环依赖检查** | 全部 TS/Python/Rust 模块 | 存在任意跨模块循环导入 |

### 2.2 Job 2：跨语言契约向量对齐测试

加载 `packages/owner-contracts/tests/vectors.json`（含中文、特殊标点、乱序嵌套对象等 >= 10 组标准测试向量），分别驱动三端实现运行并断言输出**逐字节相等**：
*   TypeScript：`npm --workspace packages/owner-contracts test`
*   Python：`pytest tests/backend/test_contract_vectors.py`
*   Rust：`cargo test --manifest-path src-tauri/Cargo.toml contract_vectors`

### 2.3 Job 3：Web 隔离沙箱合约、故障注入与无头 Chromium QA

在 GitHub Actions Ubuntu Runner 中启动 `packages/local-sandbox/scripts/sandbox.py up --no-docker`：
1. **后端合约与故障注入**：`pytest tests/backend tests/contract`；
2. **前端构建与组件单测**：`npm --prefix ui/client run typecheck && npm --prefix ui/client run build && npm --prefix ui/client test -- --watchAll=false`；
3. **无头 Chromium 视觉与几何审计**：分别在 `1440×900`（桌面端）与 `390×844`（移动端）下覆盖 Notion Light 与 Linear Dark，自动断言：
   * `pageErrors.length === 0` 且 `http5xxUnexpected.length === 0`；
   * 顶栏按钮 `headerOverlaps.length === 0` 且 `anyHeaderClipped === false`；
   * 全页可见文本不包含任何宿主机绝对路径（验证 D-9）；
   * 单次 `Esc` 准确关闭抽屉/浮层且不触发 Tooltip 误重开；
   * 核心 `bh-*` `data-testid` 全部可定位。

### 2.4 Job 4：Desktop Rust 安全单测、SSH 沙箱 E2E 与跨平台构建检查

1. **Rust 静态与安全单测**：`cargo clippy -- -D warnings` + `cargo test`；
2. **Docker `sshd` 环回集成测试**：启动 `sandbox.py up`（暴露 `127.0.0.1:2222`），运行 `cargo test --features sandbox-e2e` 覆盖全量 21 组 IPC 命令与 4 类合成课题；
3. **桌面前端单测与构建**：`npm run typecheck && npm test && npm run build`；
4. **Tag 发布流水线（仅 `vX.Y.Z` Tag）**：并行在 `windows-latest`、`macos-latest`、`ubuntu-22.04` 构建安装包、生成 `SHA256SUMS.txt` 与 `source-provenance.json`。

---

## 3. 跨端强制故障注入回归矩阵（Fault-Injection Matrix）

以下 10 项负向与故障场景为 Web 与 Desktop 共同必测基线，任意一项回归失败均阻断合入：

| 编号 | 故障 / 负向场景 | 触发方式（`local-sandbox`） | Web 端预期断言 | Desktop 端预期断言 |
|---|---|---|---|---|
| **FI-01** | 只读课题库导致 `LINK_PENDING` | `inject-fault --name readonly-db --enable` + `sim-link-pending` | 显示 `bh-link-pending-banner`；恢复写权限后同 `op_id` 补登记成功，零重复 `science_begin` | 同左；且触发宿主级安全锁直至对账解锁 |
| **FI-02** | 管理子进程被强杀（exit 137） | `inject-fault --name kill-manager --enable` | 返回 `502 MANAGER_OUTCOME_UNKNOWN` + 自动重读 `status`，零自动重试 | `ops_mod_exec` 返回 `ReconcileRequired (MANAGER_OUTCOME_UNKNOWN)` + 重读状态，零自动重试 |
| **FI-03** | SSE 流提前 EOF（无 `run.ended`） | `inject-fault --name sse-eof --enable` + `sim-slow-stream` | 绝不标为成功；提示断线可续传，重连携带 `Last-Event-ID` 按 `seq` 去重 | 收到 `bh://run-stream-eof { clean_end: false }`，进入可续传态，绝不标为成功 |
| **FI-04** | 证据文件提交后被篡改（Drift） | `inject-fault --name evidence-drift --enable` 或 `study-beta-damaged` | 返回 `409 EVIDENCE_CONTENT_DRIFT`；`EvidenceIntegrityBar` 自动展开双 SHA-256 对比 | 同左；绝不以漂移后的现行文件冒充历史快照 |
| **FI-05** | 损坏 T3 记录与等长篡改 | `study-beta-damaged` | `bh-cell-damaged` 强制置顶展示；`read_record` 报 `409 DamagedRecord` | `CellInspectorView` 强制置顶展示；`RecordViewerDialog` 红框告警拒绝降级 |
| **FI-06** | Core R5-H 无进展与 `HOOK_FAILED` | `sim-no-progress-r5h` / `sim-hook-failed` | 渲染 `bh-stop-no-progress-banner`（Request 保持 `OPEN`）与 `HOOK_FAILED` 原文横幅 | 同左；且 `request_open: null` 强制显示 `UNKNOWN` |
| **FI-07** | 单子项目目录提升（`force` 确认） | `study-gamma-reroot-candidate` | 未传 `confirm_force=true` 返回 `409 ContainsProject`；确认后提升且保留原 Intent | `CreateProjectDialog` 弹出二次确认，确认后提升且保留原 Intent |
| **FI-08** | 零 Core 状态金丝雀护栏（`G64`） | `study-delta-empty-core` | 拒绝或保持只读，验证目录下**未生成** `.bioharness/requests` | `core_now` 前置归属校验拦截，目录下**未生成** `.bioharness/requests` |
| **FI-09** | D-9 路径金丝雀与反代头穿透 | `inject-fault --name path-canary --enable` + 伪造 `X-Forwarded-For` | 路径注入触发 `502 HUB_PRIVATE_PATH_IN_RESPONSE`；带反代头的管理写返回 `403` | 连接档案注入未知字段 `token` 被 `deny_unknown_fields` 拒绝；SSH 特殊字符被单引号安全转义 |
| **FI-10** | 写前安全日志中断与错误键解锁 | Desktop `run_start` 途中断开 SSH 容器 | —（Web 端由 `op_id` + `find_op` 对账覆盖） | 写入口被宿主级安全锁阻断；传入错误 `expected_key` 调用 `reconcile_ack` 被拒绝；核实后传正确键解锁 |

---

## 4. 标准化 PR 与发布验收报告模板

每个合入 `main` 的 PR 描述与每次 Release 说明必须包含以下四段式诚实报告（禁止合并或省略）：

```markdown
## 四层独立验收报告

### 1. 源码与静态审计（GitHub Actions CI）
- 提交 SHA / 上游 Owner 锁定版本：`...`
- 脱敏扫描 / AST 公开接口审计 / `shared-ui` 零传输审计 / 无循环依赖：`PASS`
- `bh-*` `data-testid` 变更：新增 `[...]`；退役 `[...]`（无则填 `无`）

### 2. 隔离工程验证（无服务器本地沙箱）
- 执行命令：`...`
- 覆盖范围：单测 `X/X PASS`、合约与故障注入 `FI-01..FI-10`、无头浏览器桌面/移动端审计 `PASS`
- 明确边界：基于 `[SYNTHETIC FIXTURE]` 与 `FunctionModel` 模拟，不含真实科研数据

### 3. 独立科学验证（真实科研课题 + BioHarness-Eval）
- 状态：`NOT_RUN`（或附独立科研验收回执编号；严禁由工程沙箱代填 PASS）

### 4. 正式部署验证
- 状态：`NOT_RUN`（或附独立运维签发记录与 SHA-256 产物校验清单）
```
