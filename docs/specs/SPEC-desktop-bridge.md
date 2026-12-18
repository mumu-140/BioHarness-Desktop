# SPEC-desktop-bridge: 桌面端 Tauri v2 Rust 原生受控桥接规格

| 文档属性 | 说明 |
|---|---|
| **模块 ID** | `desktop-bridge`（对应 [`CAPABILITY-MAP.md`](CAPABILITY-MAP.md) 阶段 B Desktop 支线） |
| **文档版本** | v1.1（按 ADR-002 增补本机跨平台解锁条件、`NATIVE_OUTCOME_UNKNOWN`、`Direct SSH` 与 `RemoteExecutionBinding` 桥接契约） |
| **当前状态** | Draft（Phase 1 模块级技术规格，待评审签核） |
| **上游依赖** | `@bioharness/owner-contracts`（[`SPEC-owner-contracts.md`](SPEC-owner-contracts.md)） |
| **消费方** | `desktop-ui`（Tauri v2 前端装配层）、`client-verification`（合约与安全门禁测试） |
| **架构依据** | [`ADR-001`](../decisions/ADR-001-desktop-shell-selection.md) ｜ [`ADR-002`](../decisions/ADR-002-local-first-desktop-and-unified-runtime.md)（纯 Python 轻量 Receptor 单栈 + Tauri v2 Rust 原生桥 + 本地优先独立运行 + 两档远控） |
| **关联文档** | 桌面端 PRD：[`PRD-DESKTOP.md`](PRD-DESKTOP.md) ｜ 本地沙箱：[`SPEC-local-sandbox.md`](SPEC-local-sandbox.md) ｜ 桌面 UI 规格：[`SPEC-desktop-ui.md`](SPEC-desktop-ui.md) |

---

## 1. 模块目标与三层工程边界（Objective & Boundaries）

### 1.1 目标

`desktop-bridge`（位于 `src-tauri/`）是 `BioHarness-Desktop` 唯一被允许接触操作系统进程、OpenSSH 客户端与本地非秘密应用存储的可信原生边界。它的职责被严格收敛为五件事：

1. **受控传输执行**：通过固定白名单可执行文件（远端模式仅 `ssh`，Linux 本机模式仅官方 Owner CLI）与结构化 `argv` + `stdin` 管道直连宿主上的 `bh-project`、`bioharness-host`、`bh-receptor`、`bh`、`bh-mod`、`bh-hub`；
2. **零明文凭据保护**：仅持久化宿主机上的 `0600` Token 文件路径引用，从不读取、传输、缓存或打印明文 Token；管理员新增模型密钥时经子进程 `stdin` 管道直传并立即擦除内存缓冲（`zeroize`）；
3. **写前安全日志与幂等对账（Write-Ahead Safety Journal）**：在发起具副作用的 `run_start` / `run_continue` 之前按宿主 Owner 维度落盘安全锁，异常中断后强制锁死新写入口直至用户核对远端 Ledger 并显式解锁；
4. **SSE 流式转发与异常 EOF 诚实上报**：在 Rust 侧维护 `bh-receptor client events` 长连接，按 `Last-Event-ID` 续传并经 Tauri Event 推送给前端；取消订阅不中断远端运行，未收到 `run.ended` 的提前 EOF 绝不静默报成功；
5. **Tauri v2 Capability ACL 最小权限收口**：前端 WebView 只能调用显式注册的业务 IPC 命令，关闭任意文件读写、任意 Shell 执行与前端直接外连网络。

### 1.2 三层工程边界（Three-Tier Boundaries）

*   **始终遵守（Always Do）**：
    *   所有连接档案、CLI 路径、Loopback 地址与不透明 ID 在进入子进程前必须经过 Rust 强类型解析与白名单正则校验（Fail-Closed）；
    *   所有 `core_now` 调用前强制校验该 `request_id` 属于目标 `(project_root, cell_id)`，防止触发无归属目录读取；
    *   所有 `Projects` 写操作透传符合 `SPEC-owner-contracts.md §3.2` 的确定性 `uuid5 op_id`；
    *   所有用户 Prompt 原文、T3 正文与密钥仅通过子进程 `stdin` 管道传输，绝不拼接进命令行参数或 Shell 字符串。
*   **需先审批（Ask First）**：
    *   向白名单可执行文件集合新增命令名；
    *   扩大 `src-tauri/capabilities/default.json` 权限或放宽 `tauri.conf.json` 中的 CSP 策略；
    *   变更本地持久化键名或安全日志存储格式。
*   **绝对禁止（Never Do）**：
    *   调用 `BioHarness-Web` 的任何 BFF HTTP 路由或依赖 Web 会话认证；
    *   直接读取或修改 `.bioharness/`、`project.db`、`cells/`、`user-overrides.toml`；
    *   使用 `StrictHostKeyChecking=no`、`UserKnownHostsFile=/dev/null` 或 `sh -c` / `cmd /C` 执行拼装命令；
    *   对 `MANAGER_OUTCOME_UNKNOWN` 或未确认的 `run_start` / `run_continue` 执行自动重放。

---

## 2. Rust Crate 结构与标准命令（Layout & Commands）

```text
src-tauri/
├── Cargo.toml                       # tauri v2, tokio, serde, serde_json, uuid (v4/v5), sha2, zeroize, thiserror
├── tauri.conf.json                  # 严格 CSP、单实例、窗口默认尺寸 1280x820 (min 1100x700)
├── capabilities/
│   └── default.json                 # Tauri v2 最小权限 Capability ACL
└── src/
    ├── main.rs                      # 桌面二进制入口
    ├── lib.rs                       # Tauri Builder、状态注入与 21 个受控 IPC 命令注册
    ├── error.rs                     # BridgeError 枚举与 OwnerErrorDetail 序列化映射
    ├── profile.rs                   # DesktopConnectionProfile 白名单校验、derive_cli_paths、非秘密存储
    ├── transport.rs                 # 白名单命令构造、POSIX 单引号转义、tokio::process 子进程与 SSE 读流
    ├── safety_journal.rs            # Owner-scoped 写前安全日志与 reconcile_ack 解锁状态机
    ├── owner_projects.rs            # bh-project 封装（discover/open/init/cell/enter/record/link/op/check）
    ├── owner_core.rs                # bioharness-host now（含前置归属校验）与 doctor/rules
    ├── owner_receptor.rs            # bh-receptor client（info/start/continue/interrupt/events/ledger/source）
    ├── owner_modules.rs             # bh / bh-mod / bh config / bh store 单次直调与 zeroize stdin 密管
    └── evidence_reader.rs           # 受控有界证据读取、64 MiB 哈希上限与三元完整性核验
```

### 标准工程命令

```bash
# Rust 编译与严格 Clippy 静态审计
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings

# 运行全部 Rust 单元与安全护栏测试（零外部依赖）
cargo test --manifest-path src-tauri/Cargo.toml

# 连接本地 Docker sshd 沙箱运行真实 Owner 合约集成测试
cargo test --manifest-path src-tauri/Cargo.toml --features sandbox-e2e
```

---

## 3. Tauri v2 最小权限配置（Capability ACL & CSP）

### 3.1 `src-tauri/capabilities/default.json`

前端 WebView 仅授予窗口基础控制与白名单自定义 IPC 命令调用权限，**不引入** `tauri-plugin-shell` 通用执行、`tauri-plugin-fs` 泛化读写或 `tauri-plugin-http` 前端外连插件：

```json
{
  "$schema": "../gen/schemas/desktop-schema.json",
  "identifier": "bioharness-desktop-default",
  "description": "Least-privilege capability set for BioHarness Desktop main window.",
  "windows": ["main"],
  "permissions": [
    "core:default",
    "core:event:default",
    "core:window:allow-set-title",
    "core:window:allow-minimize",
    "core:window:allow-maximize",
    "core:window:allow-unmaximize",
    "core:window:allow-close",
    "core:window:allow-start-dragging"
  ]
}
```

### 3.2 `tauri.conf.json` 关键安全项

*   **严格 CSP**：`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ipc: http://ipc.localhost; object-src 'none'; frame-ancestors 'none';`（彻底阻断 WebView 直接发起公网或局域网 HTTP 请求，所有数据必须经 Rust `desktop-bridge` IPC 通道）。
*   **静态资源自托管**：PDF.js Worker、Monaco Editor Worker 与 KaTeX 字体全部打包至前端构建产物内，零外部 CDN 请求。

---

## 4. 核心 Rust 数据结构与白名单校验规约

### 4.1 连接档案与传输目标（`src/profile.rs`）

```rust
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TransportMode {
    Ssh,
    /// Linux 原生可用；Windows / macOS 在 C1 原生跨平台改造验收解锁前保持 fail-closed 拒绝
    /// （返回 LOCAL_HOST_UNSUPPORTED_PLATFORM），见 ADR-002 §1
    Local,
}

/// 严格白名单连接档案：serde(deny_unknown_fields) 防止用户误粘贴 api_key/token/password 字段
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DesktopConnectionProfile {
    pub id: String,
    pub label: String,
    pub transport_mode: TransportMode,
    pub host: Option<String>,
    pub scan_roots: Vec<String>,
    pub project_cli_path: Option<String>,
    pub receptor_cli_path: Option<String>,
    pub core_cli_path: Option<String>,
    pub bh_cli_path: Option<String>,
    /// 宿主本机 Loopback 地址（仅允许 IPv4 回环主机 127.0.0.1 及 1..=65535 端口，无 path/query）
    pub receptor_url: String,
    /// 宿主机上 0600 私有 Token 文件的 POSIX 绝对路径引用，绝非 Token 明文
    pub token_file: String,
    pub default_route: String,
}
```

#### 强校验规则（全部 Fail-Closed）

1. **禁止未知字段**：结构体标注 `#[serde(deny_unknown_fields)]`，出现任何额外键直接报错拒绝保存。
2. **SSH Host 校验**：正则 `^(?:[a-zA-Z0-9_][a-zA-Z0-9_.-]*@)?[a-zA-Z0-9_][a-zA-Z0-9_.-]*$`，拒绝空格、分号、引号、控制字符及 `-` 开头参数注入。
3. **POSIX 绝对路径校验**：`scan_roots`、`token_file` 与各 `*_cli_path` 必须以 `/` 开头、不含 `\0` 与控制字符（`0x00..=0x1F | 0x7F`）、路径段中不含 `..`；`scan_roots` 额外拒绝根目录 `/`；`*_cli_path` 末段文件名必须**精确匹配**允许的白名单程序名（`bh-project` / `bh-receptor` / `bioharness-host` / `bh` / `bh-mod`）。
4. **Loopback URL 校验**：仅允许 `scheme == "http"`、`host == "127.0.0.1"`、`port in 1..=65535`、`path in ("", "/")`、`query == None`、`fragment == None`、`userinfo == None`。

### 4.2 白名单命令调度与 POSIX 转义（`src/transport.rs`）

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AllowedOwnerProgram {
    BhProject,
    BioharnessHost,
    BhReceptor,
    Bh,
    BhMod,
    BhHub,
}

impl AllowedOwnerProgram {
    pub const fn binary_name(self) -> &'static str {
        match self {
            Self::BhProject => "bh-project",
            Self::BioharnessHost => "bioharness-host",
            Self::BhReceptor => "bh-receptor",
            Self::Bh => "bh",
            Self::BhMod => "bh-mod",
            Self::BhHub => "bh-hub",
        }
    }
}

/// POSIX 单引号安全转义：每个远端参数独立转义，绝不拼接用户 Prompt 或密钥
pub fn quote_posix_arg(value: &str) -> Result<String, BridgeError> {
    if value.contains('\0') {
        return Err(BridgeError::ValidationError("NUL byte in argument".into()));
    }
    Ok(format!("'{}'", value.replace('\'', "'\\''")))
}
```

*   **远端 SSH 命令固定模板**：
    ```text
    ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -o ClearAllForwardings=yes -- <validated_host> <quoted_remote_argv>
    ```
*   **标准输入管道**：用户原话（JSON）、T3 Markdown 正文与模型 API 密钥统一通过 `ChildStdin::write_all(...)` 写入并调用 `shutdown().await` 关闭 EOF；密钥字节数组使用 `zeroize::Zeroizing<String>` 持有，写入管道后立即清零内存，**严禁记录至日志或错误消息**。
*   **并发控制**：`projects_list` 发现多个课题后，通过 `tokio::sync::Semaphore::new(4)` 限制并发 `open` / `list_cells` 数量为 4，防止打满远端 SSH `MaxSessions`。

### 4.3 写前安全日志状态机（`src/safety_journal.rs`）

```rust
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PendingReconciliationRecord {
    pub key: String, // UUID v4 Idempotency-Key
    pub mode: String, // "research" | "chat"
    pub project_root: Option<String>,
    pub cell_id: Option<String>,
    pub conversation_id: Option<String>,
    pub recorded_at: String,
}
```

*   **安全锁作用域（Owner-Scoped）**：键名为 `bioharness-desktop:owner-pending:v1:{ownerTag}:{encodedReceptorUrl}:{encodedTokenFile}`。即使用户切换当前课题或 Cell，只要同一宿主的 Receptor 存在未对账记录，所有新的 `run_start` / `run_continue` 均返回 `BridgeError::ReconcileRequired`。
*   **原子落盘顺序**：
    1. 校验 `safety_journal` 为空 + Research 模式下校验 `(project_root, cell_id)` 归属；
    2. 写入临时文件并 `fsync` + `rename` 原子落盘 `PendingReconciliationRecord`（**不含用户 Prompt 原文**）；
    3. 调用 `bh-receptor client start/continue --idempotency-key <key>`；
    4. 仅当收到合法 `RunStartResult` 且成功更新 `pointer` 指针后，删除 `PendingReconciliationRecord`；
    5. 任意传输中断、超时、非零退出或 JSON 解析错误均保留该锁；仅允许用户核实远端 `ledger_get` 后调用 `reconcile_ack(profile_id, expected_key)` 且精确匹配 `expected_key == pending.key` 才解除锁定。

### 4.4 ADR-002 扩展边界：三层状态投影、`Direct SSH` 与 `RemoteExecutionBinding`

依据 [`ADR-002`](../decisions/ADR-002-local-first-desktop-and-unified-runtime.md) 与 `SPEC-owner-contracts.md §5.5`，Rust `desktop-bridge` 额外承担三项 fail-closed 校验与结构映射职责（**不自建远端守护进程，也不绕过 Receptor/Workspace Hub 权威**）：

```rust
/// 混合模式：本机权威 Cell 与远端 Linux 授权执行目录的显式绑定（deny_unknown_fields）
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RemoteExecutionBinding {
    pub schema_version: u8, // 必须为 1
    pub binding_id: String, // Canonical UUID
    pub project_id: String,
    pub cell_id: String,
    /// 本机权威 Cell 目录（仅在本机生效，严禁原样转发至远端 Linux Hub）
    pub local_cell_workdir: String,
    /// 对应 Workspace Hub W1 device_id 或远端授权连接档案 ID
    pub remote_device_id: String,
    /// 远端 Linux POSIX 绝对路径（以 "/" 开头、无 ".."、无控制字符）
    pub remote_execution_root: String,
    /// 远端产物回收落点（相对 local_cell_workdir，禁止绝对路径或 ".." 逃逸）
    pub local_evidence_subdir: String,
    /// 必须为 true：回收产物未经 SHA-256 核验不得锚定至本机 Cell 证据记录
    pub require_sha256_verification: bool,
}
```

1. **`NATIVE_OUTCOME_UNKNOWN` 与 `DIRECT_OUTCOME_UNKNOWN` 映射**：
   * 解析 Receptor `ledger_get` / SSE `tool.result` 或错误载荷时，若发现 `code == "NATIVE_OUTCOME_UNKNOWN"`、`code == "DIRECT_OUTCOME_UNKNOWN"` 或 `status == "unknown"`，**无论底层 MCP/SSH 传输是否返回 HTTP 200**，bridge 均映射为 `BridgeError::ReconcileRequired`（`requires_reconciliation: true, retryable: false`），并经 `bh://reconcile-state-changed` 通知前端锁定同范围后续写入口，直至用户按 `safe_next_action` 核对真实状态。
2. **Tier 0 `Direct SSH` 边界**：
   * 普通脚本与受控命令执行由 `Receptor Direct`（`receptor/direct.py` 新增 `ssh` 传输适配）统一承载，复用 `Workspace Hub` W1 设备声明与 `allowed_roots`；`desktop-bridge` **绝不**向前端暴露任意 SSH Shell 透传命令，也不在 `Workspace Hub` 中新增通用 Shell。
3. **混合模式路径防泄露（Fail-Closed）**：
   * 当 `transport_mode == TransportMode::Local` 且本机为非 POSIX 平台（或目标为远端 Linux Hub/计算节点）时，若请求缺少已校验的 `RemoteExecutionBinding`，或检测到 Windows 盘符/反斜杠路径试图写入远端 `bioharness/execution.canonical_path`，bridge 直接返回 `HYBRID_PATH_UNBOUND` / `NON_POSIX_EXECUTION_PATH` 拒绝派发。
   * 通过 `binding_verify_evidence` 拉回远端证据时，强制对远端摘要与本机落盘文件执行双端 SHA-256 核验，不一致即返回 `EVIDENCE_CONTENT_DRIFT`。

---

## 5. 全量 Tauri IPC 命令与事件契约（`src/lib.rs`）

所有 IPC 命令返回 `Result<T, OwnerErrorDetail>`，错误结构严格对齐 `SPEC-owner-contracts.md §7`。

### 5.1 命令清单（21 组受控命令）

| 命令分类 | Tauri IPC 命令名 | 底层 Owner 命令 / 存储 | 关键安全与契约约束 |
|---|---|---|---|
| **连接档案** | `profile_list` / `profile_save` / `profile_delete` | AppData 受控存储 | `deny_unknown_fields` 校验，拒绝明文凭据 |
| | `profile_derive_cli_paths` | 纯函数校验 | 输入 `bin_dir` 派生 4 个官方 CLI 绝对路径 |
| | `host_probe` | `bh-receptor client info` + `bh-project discover` | 返回 `SafeReceptorInfo`、Hub 状态与可用课题数 |
| **Projects** | `projects_list` | `bh-project discover` + 并发 4 `open` | 仅限档案 `scan_roots` 内 |
| | `projects_init` | `bh-project init` | 限域 `scan_roots`；`force=true` 须 `confirm_force=true`；传 `op_id` |
| | `projects_check` | `bh-project check [--deep]` | 只读诊断，绝不暴露 `gc` |
| | `cells_list` / `cells_create` / `cells_enter` | `bh-project cell list / create / enter` | `enter` 原样返回 `damaged_records` 与 `warnings` |
| | `records_read` / `records_save` / `records_link` | `bh-project record-read / record / link` | `read` 强制校验 `sha256`；`save` 支持 CAS `--expected-last-handoff` |
| | `cells_set_capabilities` | `bh-project cell capabilities` | 传 `op_id` 整体替换声明引用 |
| | `requests_reconcile_link` | `bh-project operation` → `request link` | 先查 `find_op`；仅 `ABSENT` 时以同一 `link_op_id` 补登记 |
| **Core** | `core_now` | `bh-project request owner` → `bioharness-host now` | **强制前置归属校验**；受 `G64` 约束，无状态目录不触发初始化 |
| | `core_doctor` / `core_rules` | `bioharness-host doctor / rules` | `--ask-advisor` 须前端二次费用确认标记 |
| **Receptor** | `run_start` / `run_continue` | `bh-receptor client start / continue` | 写前安全日志保护；原话仅经 JSON `stdin` 传递 |
| | `run_interrupt` | `bh-receptor client interrupt` | 结束当前回合为 `INTERRUPTED`，Request 保持 `OPEN` |
| | `run_events_subscribe` / `unsubscribe` | `bh-receptor client events` | 维护后台流读取并发送 Tauri Event；取消订阅不杀远端 Run |
| | `ledger_get` | `bh-receptor client ledger` | 只读拉取权威历史事件 |
| | `source_read` / `evidence_preview` | `bh-receptor client source` / 有界校验读 | 锚点与 SHA-256 校验，直接哈希上限 64 MiB |
| **对账与指针** | `pointer_get` / `reconcile_get` / `reconcile_ack` | AppData 受控存储 | 仅读写不透明 `conversation_id` 指针与安全锁 |
| **混合绑定（ADR-002）** | `binding_list` / `binding_save` / `binding_delete` / `binding_verify_evidence` | AppData 受控存储 + 远端 SHA-256 核验 | 显式维护 `RemoteExecutionBinding`；拒绝非 POSIX 远端路径与未校验产物回写（D3 / C3 启用） |
| **运维管理** | `ops_config_exec` / `ops_mod_exec` | `bh config` / `bh store` / `bh-mod` | 单次直调无重试；密钥走 `zeroize stdin`；异常退出报 `MANAGER_OUTCOME_UNKNOWN` 并重读状态 |

### 5.2 Tauri 后端向前端推送事件（Tauri Events）

| 事件名 | 负载类型 | 语义约束 |
|---|---|---|
| `bh://run-event` | `ReceptorSseEnvelope` | 逐条转发解析后的 SSE 事件，前端按 `seq > lastSeq` 去重 |
| `bh://run-stream-eof` | `{ run_id, last_seq, clean_end: boolean, reason: string }` | 若未收到 `run.ended` 即断流，`clean_end: false`，前端进入可续传提示态，绝不按成功结束处理 |
| `bh://reconcile-state-changed` | `{ profile_id, pending: PendingReconciliationRecord \| null }` | 安全锁落盘或解锁时立即通知前端刷新锁定横幅 |

---

## 6. 错误变体与验收测试矩阵（Verification）

### 6.1 `BridgeError` 映射表

所有 Rust 错误统一实现 `From<BridgeError> for OwnerErrorDetail`（对齐 `SPEC-owner-contracts.md §7.2`）：
*   `ValidationError` / `InvalidProfile` → `retryable: false`, `requires_reconciliation: false`；
*   `NotFound` / `ScopeMismatch`（如 `REQUEST_NOT_IN_PROJECT`）→ `retryable: false`；
*   `IntegrityError`（`DamagedRecord`、`EVIDENCE_CONTENT_DRIFT`）→ 透出双哈希对比，禁止降级；
*   `ReconcileRequired`（`UnknownOperation`、`MANAGER_OUTCOME_UNKNOWN`、`NATIVE_OUTCOME_UNKNOWN`、`DIRECT_OUTCOME_UNKNOWN`、写前锁阻塞）→ `requires_reconciliation: true`；
*   `Unavailable`（`HUB_UNCONFIGURED`、`LOCAL_HOST_UNSUPPORTED_PLATFORM`）→ 明确降级提示，绝不伪造已就绪；
*   `SecurityViolation`（凭据反射、非法路径、未知档案字段、`HYBRID_PATH_UNBOUND` 越权透传）→ 立即扣留并脱敏告警。

### 6.2 必过自动化测试清单

1. **安全与注入单元测试（`cargo test`）**：
   * 非白名单程序名、路径含 `..`、非回环 `receptor_url`、SSH Host 含 `;` 或 `-o`、连接档案夹带 `token` 字段 → 100% 拒绝；
   * 含单引号、换行、`$()`、反引号的参数经 `quote_posix_arg` 转义后在真实 POSIX Shell 中还原为逐字节相等的原字符串；
   * 写前安全日志模拟进程崩溃后，跨课题的新 `run_start` 被拒绝，且传入错误 `expected_key` 时 `reconcile_ack` 拒绝解锁；
   * `NATIVE_OUTCOME_UNKNOWN` 与 `DIRECT_OUTCOME_UNKNOWN` 故障注入测试：即使模拟响应传输成功且 `is_error=false`，bridge 仍映射为 `ReconcileRequired` 并触发写锁；
   * `RemoteExecutionBinding` 负向测试：缺少绑定或包含非 POSIX 本机路径/相对逃逸 `local_evidence_subdir` 时 100% fail-closed 拒绝；
   * 跨语言测试向量校验：`src-tauri` 计算的 `uuid5 op_id` 与 `content_sha256` 与 `packages/owner-contracts/tests/vectors.json` 100% 匹配。
2. **Docker `sshd` 沙箱集成测试（`cargo test --features sandbox-e2e`）**：
   * 对接 `SPEC-local-sandbox.md` 的 `127.0.0.1:2222` 容器，实测 `study-alpha-multicell` 发现与 `enter`、`study-beta-damaged` 损坏告警与 Drift、`study-gamma-reroot-candidate` `ContainsProject` + `force` 提升、`study-delta-empty-core` `G64` 拦截、以及 `sim-slow-stream` + `sse-eof` 故障下的 `Last-Event-ID` 断点续传与 `kill-manager` 下的 `MANAGER_OUTCOME_UNKNOWN`。
