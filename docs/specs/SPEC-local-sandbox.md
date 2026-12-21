# SPEC-local-sandbox: 无服务器本地隔离开发与联调沙箱规格

| 文档属性 | 说明 |
|---|---|
| **模块 ID** | `local-sandbox`（对应 [`CAPABILITY-MAP.md`](CAPABILITY-MAP.md) 阶段 A 公共开发基础设施） |
| **文档版本** | v1.0 |
| **当前状态** | Draft（Phase 1 模块级技术规格，待评审签核） |
| **上游依赖** | `@bioharness/owner-contracts`（[`SPEC-owner-contracts.md`](SPEC-owner-contracts.md)） |
| **消费方** | `web-bff`、`web-ui`、`desktop-bridge`、`desktop-ui`、`client-verification`（GitHub Actions CI 与外部协作者本机） |
| **关联文档** | 总纲：[`PRD.md`](PRD.md) ｜ 桌面端 PRD：[`PRD-DESKTOP.md`](PRD-DESKTOP.md) ｜ Web 端 PRD：`PRD-WEB.md`（独立 Web 端规格，非本仓范围） ｜ 架构裁定：[`ADR-001`](../decisions/ADR-001-desktop-shell-selection.md) |

---

## 1. 模块目标与架构边界（Objective & Boundaries）

### 1.1 目标

外部 GitHub 协作者与自动化 CI 流水线**无法且不应访问任何内部科研服务器或私有运行环境**。`local-sandbox`（目录 `packages/local-sandbox/`）提供一套开箱即用、完全去敏感化的本地隔离开发与联调基础设施，使开发者在任意装有 `Python 3.12+`、`uv`、`Node.js 20+` 与 `Docker`（可选）的开发机上，10 分钟内即可拉起完整的 BioHarness 公开契约栈，完成 Web 与 Desktop 的全链路功能开发、边界故障注入与端到端回归测试。

本模块核心交付物包括：
1. **版本锁定的公开 Owner 栈引导器（`uv` 隔离环境）**：自动安装固定 Git SHA 的 `BioHarness-Core`、`BioHarness-Projects` 与 `BioHarness-Modules`（含 `Receptor` 与 `Hub`），生成临时 `0600` 回环凭据，不污染开发者全局 Python 环境；
2. **公开 CLI 驱动的合成课题夹具生成器（`fixture_builder.py`）**：严格通过公开 `bh-project` 与 `bioharness-host` 命令构建 4 类标准测试课题（多层级正常课题、损坏/漂移告警课题、根目录提升候选课题、零 Core 状态金丝雀课题）；
3. **零 API Key 确定性 `FunctionModel` 模拟剧本（`function_model_scenarios.py`）**：内置 7 种可复现执行剧本，无需外部大模型密钥即可 100% 触发正常交付、工具报错、子 Agent 委托、`LINK_PENDING`、`NO_PROGRESS`（R5-H）、`HOOK_FAILED` 与 SSE 断点续传；
4. **可逆故障注入工具箱（`fault_injector.py`）**：支持一键模拟只读 `project.db`、被强杀 `bh-mod`（`MANAGER_OUTCOME_UNKNOWN`）、SSE 提前断流、证据文件漂移（`EVIDENCE_CONTENT_DRIFT`）与 D-9 路径泄漏金丝雀；
5. **Desktop 专用本地 Docker `sshd` 环回容器（`docker-compose.yml`）与无 Docker 本机降级脚本（`bootstrap-local.sh`）**。

### 1.2 三层工程边界（Three-Tier Boundaries）

*   **始终遵守（Always Do）**：
    *   所有合成课题与 Core 请求必须**严格通过公开 Owner CLI / 公开库生成**，确保数据结构与校验规则与真实运行完全一致；
    *   所有生成数据必须显式标注 `[SYNTHETIC FIXTURE]`，测试报告中明确区分“合成沙箱工程验证”与“真实科研评估 / 生产部署验收”；
    *   所有运行时生成的密钥、SSH 测试私钥、SQLite 数据库与日志必须输出至 gitignored 的临时目录（默认 `.sandbox-runtime/`），绝不写入源码树；
    *   严格遵守无人工资源硬上限原则，不对模拟或真实科研回合设置时间、CPU、内存、Token 或轮次硬截断。
*   **需先审批（Ask First）**：
    *   升级锁定的上游 Owner 仓库 Git Commit SHA（须同步更新 `owner-contracts` 兼容测试）；
    *   修改沙箱默认回环端口布局或变更 `FixtureManifest` 输出 Schema。
*   **绝对禁止（Never Do）**：
    *   严禁手写 SQL 或直接创建 `.bioharness/`、`project.db`、`cells/` 内部文件来伪造测试数据；
    *   严禁将内部科研数据、隐藏 `BioHarness-Eval` Gold 数据集、真实服务器主机名、真实路径、内网 IP 或真实 API Key 纳入仓库或测试夹具；
    *   严禁宣称临时测试版 `Memory` 夹具的通过等同于正式 `Memory` 发行版的科研验收（遵循 `G26` / `O-10` 诚实边界）。

---

## 2. 包目录结构与标准命令（Package Layout & Commands）

```text
packages/local-sandbox/
├── README.md                          # 开发者 10 分钟快速上手指南
├── owner-pins.json                    # 锁定的公开上游仓库 URL 与不可变 Git SHA 清单
├── docker/
│   ├── Dockerfile.sshd-owner          # 轻量 Ubuntu + OpenSSH Server + uv 锁定 Owner 栈镜像
│   └── docker-compose.yml             # 暴露 127.0.0.1:2222 (sshd)，内部运行 Loopback Receptor/Hub
├── scripts/
│   ├── sandbox.py                     # 统一 CLI 入口（up / down / reset / doctor / inject-fault / smoke）
│   ├── bootstrap-local.sh             # 无 Docker 模式引导脚本（Linux / WSL2 / macOS 本机进程）
│   ├── fixture_builder.py             # 基于公开 bh-project / bioharness-host 生成 4 类合成课题
│   ├── function_model_scenarios.py    # 确定性 FunctionModel 路由配置与 7 大测试剧本
│   ├── fault_injector.py              # 可逆故障注入与状态恢复器
│   └── ssh_keygen.py                  # 生成一次性本地测试 Ed25519 密钥对与 known_hosts 片段
└── tests/
    └── sandbox-smoke.spec.ts          # 沙箱自检 E2E（验证 4 类夹具、7 种剧本与故障注入闭环）
```

### 标准工程命令

```bash
# 1. 启动本地沙箱（默认 Docker sshd 模式；加 --no-docker 使用本机隔离 venv 模式）
python3 packages/local-sandbox/scripts/sandbox.py up

# 2. 检查沙箱健康状态并输出脱敏连接配置（供 Web BFF / Desktop 导入）
python3 packages/local-sandbox/scripts/sandbox.py doctor

# 3. 注入指定可逆故障（如 readonly-db / kill-manager / sse-eof / evidence-drift / path-canary）
python3 packages/local-sandbox/scripts/sandbox.py inject-fault --name readonly-db --enable
python3 packages/local-sandbox/scripts/sandbox.py inject-fault --name readonly-db --disable

# 4. 运行沙箱端到端冒烟验证（覆盖全部夹具与 FunctionModel 剧本）
python3 packages/local-sandbox/scripts/sandbox.py smoke

# 5. 重置或销毁全部临时运行态目录（.sandbox-runtime/）
python3 packages/local-sandbox/scripts/sandbox.py reset
python3 packages/local-sandbox/scripts/sandbox.py down
```

---

## 3. 版本锁定的公开 Owner 栈与运行拓扑

### 3.1 上游锁清单（`owner-pins.json`）

沙箱构建时通过 `uv` 创建独立隔离虚拟环境（`{SANDBOX_RUNTIME}/venv`），安装以下版本锁定的公开包（生产/研发升级时仅修改此单一锁文件）：

```json
{
  "schema_version": 1,
  "python_version": "3.12",
  "packages": [
    {
      "name": "bioharness",
      "role": "Core scientific mainline CLI & MCP host",
      "source": "git+https://github.com/<org>/BioHarness.git@<pinned-core-sha>"
    },
    {
      "name": "bioharness-projects",
      "role": "Project & Cell organization library and bh-project CLI",
      "source": "git+https://github.com/<org>/BioHarness-Projects.git@<pinned-projects-sha>"
    },
    {
      "name": "bioharness-module-integration[hub,setup]",
      "role": "Modules Manager (bh-mod), Config (bh config), Store (bh store) and Hub (bh-hub)",
      "source": "git+https://github.com/<org>/BioHarness-Modules.git@<pinned-modules-sha>#subdirectory=integration"
    },
    {
      "name": "bioharness-model-api",
      "role": "Shared model routing layer",
      "source": "git+https://github.com/<org>/BioHarness-Modules.git@<pinned-modules-sha>#subdirectory=shared/model-api"
    },
    {
      "name": "bioharness-receptor",
      "role": "UI-less native Agent/Runner host (bh-receptor)",
      "source": "git+https://github.com/<org>/BioHarness-Modules.git@<pinned-receptor-sha>#subdirectory=integration/receptor"
    }
  ],
  "notes": [
    "All peer CLIs (bh-project, bioharness-host, bh-receptor, bh, bh-mod, bh-hub) reside in the same venv/bin.",
    "Optional temporary Memory fixture packages are isolated test fixtures only (G26/O-10), never release acceptance."
  ]
}
```

> **2026-12-21 上游锁定参考与私有仓访问说明**：完整推荐锁定 SHA（`BioHarness@31e14f6d0f176ae3d0fd51a3b785d9a6924b1104`、`BioHarness-Projects@cfe9fac860942ef302d07052128dde9024204784`、`BioHarness-Modules@35f847943634d21a99663871666f4270293d58e8`）见 [`docs/COLLABORATOR-HANDOFF.md`](../COLLABORATOR-HANDOFF.md) §4。当前上述三个上游仓为私有仓，外部协作者运行本地沙箱需具备对应仓 Git 只读权限或使用维护者提供的离线 wheel 产物，严禁在仓库中提交凭据或 Token。

### 3.2 本地回环端点与运行时目录布局（`.sandbox-runtime/`，强制加入 `.gitignore`）

```text
.sandbox-runtime/                      # 全量运行态目录（gitignored，禁止提交）
├── manifest.json                      # 生成的 FixtureManifest（供 Web/Desktop 测试读取 ID 与哈希）
├── venv/                              # uv 隔离虚拟环境（无 Docker 模式下使用）
├── manager-root/                      # bh-mod / bh config 私有管理根
│   ├── config/model-routes.toml       # 指向本地 FunctionModel 剧本路由（及可选 .env.local BYOK）
│   └── credentials/                   # 临时生成的 0600 占位密钥文件
├── receptor/
│   ├── receptor.token                 # 随机生成的 32 字节 Hex Bearer Token（权限 0600）
│   └── ledger.sqlite3                 # Receptor 独立运行账本
├── ssh/                               # Desktop SSH 联调专用一次性凭据
│   ├── id_ed25519_sandbox             # 临时生成的测试私钥（权限 0600）
│   ├── id_ed25519_sandbox.pub
│   └── known_hosts_sandbox            # 仅包含 [127.0.0.1]:2222 的预信任主机公钥
├── web/
│   └── ui-preferences.json            # {"schema_version":1,"scan_roots":["<abs>/scan_roots"]}
└── scan_roots/                        # 授权科研课题扫描根目录
    ├── study-alpha-multicell/
    ├── study-beta-damaged/
    ├── study-gamma-reroot-candidate/
    └── study-delta-empty-core/
```

| 服务 / 通道 | 监听地址（默认） | 访问方式 | 用途 |
|---|---|---|---|
| **Sandbox SSHD**（Docker 模式） | `127.0.0.1:2222` | `ssh -i .sandbox-runtime/ssh/id_ed25519_sandbox -o UserKnownHostsFile=.sandbox-runtime/ssh/known_hosts_sandbox -o StrictHostKeyChecking=yes` | 模拟远端 Linux 科研宿主，供 `BioHarness-Desktop` 验证 SSH 白名单命令、单引号转义与断开重连 |
| **Receptor Headless** | `127.0.0.1:8765` | Bearer Token（读取自 `receptor.token`） | 提供 `/v1/info`、`/v1/runs/*`、`/v1/events` SSE 与 `/v1/ledger` |
| **Modules Hub**（按需启用） | `127.0.0.1:18080` | MCP Token & Management Token | 提供 `tools/list`（含正常工具与 `UPSTREAM_UNAVAILABLE` 模拟工具）及 `/management/v1/*` |
| **Web BFF 预览服务**（Web 联调） | `127.0.0.1:18000` | 本地测试账号 Cookie + 本地操作员 Token | 挂载 `ui/client/dist` 或代理 Vite Dev Server |

---

## 4. 确定性合成课题夹具矩阵（`fixture_builder.py`）

`fixture_builder.py` 启动时清空旧 `scan_roots/`，严格调用 `bh-project` 与 `bioharness-host` 构建以下 4 个标准化合成课题，并将生成的所有 UUID、SHA-256 摘要与相对路径写入 `.sandbox-runtime/manifest.json`：

| 课题目录名 | 内部结构与构建方式 | 覆盖的端到端测试场景 |
|---|---|---|
| **`study-alpha-multicell`** | • 调用 `bh-project init` 创建课题（名称：`[SYNTHETIC] Comparative Sequence Motif Study`）；<br>• 入口 Cell（`entry_cell_id`）写入 1 条普通 T3 与 1 条 `handoff=true` 交接记录；<br>• 创建两个子 Cell：`branch-phylogeny`（含 1 个关联的已规划 Core Request `req_planned`，带 3 步多前驱 `depends_on` 计划、1 步已提交含文本/TSV/PDF/代码多模态证据、1 个非阻塞 `SUPPORTED_WITH_LIMITATIONS` 评审）与 `branch-structure`（通过 `bh-project link` 引用 `branch-phylogeny` 的 T3 记录，用于验证 `G42` 引用边不可用诚实提示）；<br>• 另建 1 个无 Scope 的 Core Request `req_unscoped`（验证新课题无 Scope 请求不报 404，以及 `G20` 历史缺口提示）。 | 课题发现、多层级树与 DAG 画布、`G42` 占位、Cell `enter`、跨分支 T3 引用、多模态证据预览、非阻塞评审展示、跨会话续接。 |
| **`study-beta-damaged`** | • 初始化课题并创建 2 条 T3 记录与 1 条已提交证据文件；<br>• 通过夹具损坏钩子使第 1 条记录文件在 `stat` 层不可读（进入 `damaged_records`），第 2 条记录发生等长字节篡改（触发 `RecordRefDigestMismatch` / `DamagedRecord`）；<br>• 修改已提交证据文件内容使其偏离登记的 `sha256`。 | 验证 `damaged_records` 与 `warnings` 强制置顶告警、`read_record` 拒绝替代内容、证据 `EvidenceIntegrityBar` 准确报告 `live_file_status: "DRIFTED"`（`409 EVIDENCE_CONTENT_DRIFT`）。 |
| **`study-gamma-reroot-candidate`** | • 在 `study-gamma-reroot-candidate/nested-inner/` 下初始化 1 个已有子课题（含独立 `ResearchIntent` 与 1 条 T3），外层目录无 `.bioharness/`。 | 验证对 `study-gamma-reroot-candidate` 调用 `init` 时准确返回 `ContainsProject`；传入 `force=true` + `confirm_force=true` 后成功提升至外层根目录，且完整保留原课题名称与 `ResearchIntent`。 |
| **`study-delta-empty-core`** | • 调用 `bh-project init` 初始化课题并登记一个**不存在于 Core** 的占位 Request ID，确保该课题目录下**不存在**任何 Core `.bioharness/requests` 状态目录。 | **G64 金丝雀护栏**：验证 Web BFF 与 Desktop Bridge 在查询该课题状态或读取该 Request 时，严格拒绝或保持只读，绝不触发 `bioharness-host now` 副作用创建 `.bioharness` 目录。 |

---

## 5. 确定性 `FunctionModel` 模拟剧本（`function_model_scenarios.py`）

为使外部开发者在**零外部大模型 API Key** 下即可完整验证全部 UI 状态机与异常横幅，沙箱在 `model-routes.toml` 中预置 7 条确定性路由（同时支持在 `.env.local` 中配置真实模型 Key 进行 BYOK 探索测试）：

| 路由名称（`route`） | 模拟行为序列 | 前端与桥接层断言目标 |
|---|---|---|
| `sim-happy-delivery` | 接收 `user_message` → 流式输出 3 段 `model.delta` → 调用 `science_begin`、`science_plan`（3 步多前驱 DAG）、`science_submit`（绑定合成 TSV 证据）、`science_deliver`（`FINAL`）→ 发送 `assistant.message` 与 `run.ended { reason: "DELIVERED", request_open: null }` | 验证流式拼接与 `assistant.message` 去重覆盖、Core 披露声明（`execution_verified: false`）原文展示、以及 `request_open: null` 投影为 `"UNKNOWN"` |
| `sim-tool-hub-mixed` | 依次调用 1 个正常工具（`state: "SUCCEEDED"`，附完整 `_meta.bioharness/hub` 身份）与 1 个不可用工具（`is_error: true`, `UPSTREAM_UNAVAILABLE`）→ 正常结束回合 | 验证工具卡片折叠/错误自动展开、Hub 版本/安装 ID 透出、脱敏 `SafeSourceRef` 展示 |
| `sim-subagent-delegate` | 发出 2 个并行子任务 `delegate.status`（`QUEUED` → `RUNNING` → `WAITING_TOOL` → `FINISHED`）与 `delegate.result` → 汇总回复 | 验证并行委托进度卡片实时更新、不新建科学 Cell 分支 |
| `sim-link-pending` | 执行 `science_begin` 生成真实 `request_id`，但模拟 Projects 关联未确认，发出 `link.pending { request_id, link_op_id }` 事件 | 验证吸顶 `LINK_PENDING` 横幅渲染、点击「核对并补登记」后先查 `find_op` 再以**同一 `link_op_id`** 补登记成功，且不重发 `science_begin` |
| `sim-no-progress-r5h` | 模型回合自然结束但未产生任何有效 Core 写或外部工具进展，触发 Core `stop` hook 拦截并最终发出 `stop.no_progress` + `run.ended { reason: "NO_PROGRESS", request_open: true }` | 验证 `NO_PROGRESS` 横幅与进展证据展示，Request 保持 `OPEN` 引导用户输入新方向 |
| `sim-hook-failed` | 模拟 Core `stop` / `prompt` hook 返回 `HOOK_FAILED`（`exit_code: 1`），发出 `hook.result { outcome: "HOOK_FAILED" }` + `run.ended { reason: "HOOK_FAILED", request_open: null }` | 验证 `HOOK_FAILED` 告警横幅原文展示、禁止自动重试或按成功交付处理 |
| `sim-slow-stream` | 每 250ms 输出 1 个 `model.delta`（共 20 段），支持中途接收 `interrupt` 或主动断开 SSE 连接 | 用于自动化测试中途点击「中断（`INTERRUPTED`）」以及断网后携带 `Last-Event-ID` 断点续传去重 |

---

## 6. 可逆故障注入钩子（`fault_injector.py`）

所有故障注入均通过 `sandbox.py inject-fault --name <id> --enable|--disable` 切换，且 `sandbox.py reset` 会自动清除全部激活故障：

| 故障 ID | 注入机制 | 验证的跨端安全与幂等规则 |
|---|---|---|
| `readonly-db` | 将 `study-alpha-multicell/.bioharness/project.db` 及其目录设为只读（`0444` / `0555`） | 复现写操作存储异常与 `LINK_PENDING` / `UnknownOperation`；恢复写权限后验证使用原 `op_id` 对账成功 |
| `kill-manager` | 在管理包装器中拦截 `bh-mod` 调用，输出半截 JSON 后以退出码 `137` 终止 | 验证 Web BFF 与 Desktop Bridge 均返回 `MANAGER_OUTCOME_UNKNOWN` 并立即重读 `bh-mod status`，**零自动重试** |
| `sse-eof` | 指示沙箱 Receptor 代理在发送第 3 个 `model.delta` 后直接关闭 TCP 连接（不发送 `run.ended`） | 验证双端绝不将提前 EOF 误判为回合成功，而是进入「连接已断开（可续传）」并支持 `Last-Event-ID` 续传 |
| `evidence-drift` | 向 `study-alpha-multicell` 已提交的 `inputs.tsv` 追加一行合成数据 | 验证 `EvidenceIntegrityBar` 独立报告 `live_file_status: "DRIFTED"`（`409 EVIDENCE_CONTENT_DRIFT`）并展示双哈希对比 |
| `path-canary` | 在模拟 Hub `cli-bindings` / `core-config` 响应中注入未审查字段 `debug_host_path: "/canary/private/host/path"` | 验证 Web BFF D-9 投影守卫触发 `502 HUB_PRIVATE_PATH_IN_RESPONSE`（fail-closed）且浏览器渲染零路径泄漏 |

---

## 7. Desktop 本地 Docker `sshd` 沙箱与无 Docker 降级模式

### 7.1 Docker `sshd` 环回容器（`docker/docker-compose.yml`）

*   **镜像构成**：基于 `python:3.12-slim`（或 `ubuntu:24.04`）构建，安装 `openssh-server`、`uv` 与 `owner-pins.json` 锁定的全部公开 Owner 包；
*   **安全配置**：仅映射 `127.0.0.1:2222:22`；禁用密码登录（`PasswordAuthentication no`），容器启动时自动挂载 `.sandbox-runtime/ssh/id_ed25519_sandbox.pub` 至专用非 root 测试用户 `sandbox-researcher` 的 `~/.ssh/authorized_keys`；
*   **自动生成连接档案**：`sandbox.py up` 启动成功后，自动生成 `.sandbox-runtime/desktop-sandbox-profile.json`（符合 `PRD-DESKTOP.md §2.1` 白名单字段，包含 `host: "sandbox-ssh"`、对应 `~/.ssh/config` 片段、`scanRoots`、`binDir` 派生的 4 个 CLI 路径、`receptorUrl: "http://127.0.0.1:8765"` 与容器内 `tokenFile` 路径引用），开发者或 CI 可直接导入验证。

### 7.2 无 Docker 本机降级模式（`scripts/bootstrap-local.sh`）

针对未安装 Docker 的 Linux / WSL2 / macOS 贡献者：
*   使用 `uv venv .sandbox-runtime/venv` 在本机临时目录安装锁定版 Owner 栈；
*   在后台以 `127.0.0.1` 随机空闲端口启动 `bh-receptor serve` 与 `bh-hub`，将实际端口号与 `0600` Token 路径写入 `.sandbox-runtime/manifest.json`；
*   Web BFF 直接连接本机环境变量配置；Desktop 在 Linux 本机可直接以 `transportMode: "local"` 运行结构化 `argv` 子进程测试。

---

## 8. 验收定义（Verification & Definition of Done）

1. **冷启动时效与自检闭环**：在具备常规网络或缓存的干净 Linux / macOS 环境中，执行 `sandbox.py up && sandbox.py smoke` 必须在 **3 分钟内**完成建库、起服、4 类夹具校验、7 种 `FunctionModel` 剧本与 5 类可逆故障注入自检，退出码为 `0`。
2. **跨语言向量一致性**：`sandbox.py doctor` 自动运行 `packages/owner-contracts/tests/vectors.json` 校验，确认本地环境中 Python 侧生成的 `uuid5 op_id` 与 `content_sha256` 与契约规范逐字符一致。
3. **零残留清理与去敏感化**：执行 `sandbox.py down` 后 `git status` 必须保持完全干净（零未跟踪运行态文件）；GitHub Actions CI 扫描 `packages/local-sandbox/` 全部源码与配置，确保零真实服务器标识、用户名、私密路径或真实凭据。
