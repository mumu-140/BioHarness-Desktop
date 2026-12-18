# ADR-002: BioHarness Desktop 本地优先独立运行、五步复用原则、两档远控与三线并行演进

## Status

Accepted（2026-12-18；部分修订跨端架构决策 [`ADR-001`](ADR-001-desktop-shell-selection.md)）

## Date

2026-12-18

## Context

[`ADR-001`](ADR-001-desktop-shell-selection.md)（2026-12-16）确立了桌面端「Tauri v2 原生桥薄壳 + 双端共享无状态科研展示组件 `shared-ui` + 零 `BioHarness-Web` 依赖」的技术选型，同时设定了两项阶段性限制：

1. 桌面端不内嵌或随应用分发本地科研后端；
2. Windows / macOS 仅允许 `transportMode = "ssh"` 连接远端 Linux 科研宿主，仅 Linux 桌面开放 `local` 模式。

随着开源产品形态与真实科研工作流进一步明确，上述限制暴露出四类结构性缺口：

* **个人独立运行门槛过高**：没有课题组 Linux 服务器的普通研究者，下载桌面端后无法在个人 Windows / macOS / Linux 电脑上开箱即用。
* **通用 Agent 运行时维护负担**：`BioHarness-Modules` 中现有 `Receptor`（7,344 行，25 个源码文件）内部在主 Agent 与子 Agent 委托路径维护了多处重复的模型调用循环（合计约 1,910 行），需要明确上游复用边界，避免在通用循环、流式、压缩与多供应商适配上持续手搓。
* **远控分层与混合路径边界未显式建模**：实际科研既需要“远端零安装、纯 SSH 基础远控”（如超算登录节点、临时 GPU 机），也需要“远端安装守护端/完整 BH 宿主”（用于关机自治、远端权威 Project/Core 与团队共享）；此外，本机 Project（如 Windows 目录）连接远端 Linux Hub 时，不能把本机路径直接作为远端 `bioharness/execution.canonical_path`。
* **已确认的现存执行安全缺口（P0）**：源码核查确认 `workspace_hub/jobs.py` 抛出 `JobOutcomeUnknown` 后，`agent_ops.py` 转为 `NATIVE_OUTCOME_UNKNOWN`，但 `workspace_hub/mcp.py` 以普通结果返回（未设置 `is_error=True`），导致 `receptor/owners.py` 将未决原生作业误记为 `SUCCEEDED` 且未置位 `PinnedHub._unknown`。

## Decision

在**完整保留 `ADR-001` 的 Tauri v2 外壳、`shared-ui` 无状态展示边界、单一科研数据权威与零 `BioHarness-Web` BFF 依赖**的前提下，正式确立以下五项架构修订：

### 1. Desktop 定位升级：本地优先、独立运行、按需连远端
* 放开 `ADR-001` 中“桌面端不得随应用提供本机科研宿主”与“Windows / macOS 仅允许 SSH”的长期限制。
* `BioHarness-Desktop` 的正式目标形态为：**个人电脑开箱即用的完整科研工作台，同时按项目/按需连接远端科研节点**。
* 跨平台落地以 **`Core + Projects + 轻量 Receptor` 原生跨平台化**为正式路线（优先消除 `Core/src/bioharness/science/store.py`、`Projects/src/bioharness_projects/store.py` 与 `_store_support.py` 中的 `fcntl`、`/proc/self/fd`、`O_DIRECTORY` 依赖），**不将 WSL2 / macOS Linux VM 绑定为普通用户首期必选依赖**。在原生跨平台补丁验收前，Windows / macOS 的 `TransportMode::Local` 仍保持显式特性门控（Fail-Closed），不伪装为已就绪。

### 2. 成熟技术复用五步原则（纳入工程总则）
BioHarness 只死守六项核心护城河：**Core 科学主线与状态、Projects/Cell 持久组织、科研证据与溯源、科研 Memory/Knowledge、领域科研 Modules、执行治理与权限对账**。对通用技术能力，所有底层 Modules 与接入层统一遵循五步复用顺序，经验证后允许合并、替换或删除既有重复实现：
1. **直接使用**：优先直接采用成熟上游原生能力；
2. **配置适配**：优先通过公开配置满足需求；
3. **扩展适配**：通过 SDK、Extension、Hook 接入；
4. **局部复用源码**：仅用于独立且稳定的窄能力；
5. **自主开发**：仅承担上游无法满足的科研合同或治理刚需。

### 3. 单一 Runner 契约 + Pi Agent Core 候选内核验证（不搞双运行时分裂）
* **禁止“桌面跑一套运行时、远端跑另一套契约”**：无论本机还是远端，Web / Desktop / CLI 始终只消费同一套公开的 Receptor HTTP/SSE + Core/Projects CLI 契约。
* **以 `pi-agent-core`（固定验证官方 `1.10.0`）作为统一候选 Agent 内核**，保留 Python `Receptor` 作为科研适配层、治理层与对外契约边界，**保留现行 `BH Ledger`（7 张表）**，暂不采用仍处 Experimental 且无跨进程锁的 `pi-durable`。
* **隔离验证分两阶段推进**：
  * **Stage A**：Python `Receptor` 托管 Node.js Pi 子进程，注入 `streamFn`（复用现有 Model API）、自定义工具与生命周期回调；利用 Pi 1.10.0 原生 `executionMode: "sequential"` 配合每次派发前的跨会话 `Ledger.unresolved_mutations(project_root, cell_id, request_id)` 硬检查，验证科研治理零降级。
  * **Stage B**：独立评估 `pi-ai` 替换通用模型调用、`pi-coding-agent` 上下文压缩与多供应商收益，并与双栈打包/运行开销综合裁决是否正式切换。

### 4. 远控两档分层 + 职责不越界 + 显式跨机路径绑定
* **Tier 0（纯 SSH 基础远控，远端零安装）**：
  * 设备目录、文件校验传输、原生 Slurm/Pueue 作业与调度归 `Workspace Hub`；
  * 普通脚本/受控命令执行**归 `Receptor Direct`（在 `direct.py` 增加 `ssh` 传输适配，复用 `Workspace Hub` W1 设备声明与 `allowed_roots`）**，不在 `Workspace Hub` 中新增通用 Shell；
  * 明确以远端 OS 账户与执行环境作为真实隔离边界，SSH 断连即走 `DirectOutcomeUnknown` 对账，不自研远端迷你守护进程。
* **Tier 1（远端安装守护端/完整 BH 宿主，按需增强）**：通过已有 `AgentDock / NexusDock` 节点或远端完整 BH 宿主（`Receptor` Loopback HTTP/SSE + SSH 隧道），提供电脑关机后后台自治科研、远端权威 Project/Core（规避跨机 SQLite WAL 并发写）与课题组共享 Modules。
* **混合模式路径绑定**：本机 Project 连接远端 Linux Hub/计算节点时，必须通过显式 `RemoteExecutionBinding` 关联「本机 Cell 权威目录 ↔ 远端节点及授权执行目录 ↔ SHA-256 证据回收路径」，严禁将 Windows/macOS 本地路径直接透传给远端 Linux Hub。

### 5. 全线前置 P0 安全门禁 + 三线并行推进
* **全线前置 P0**：先在 `BioHarness-Modules` 修复 `NATIVE_OUTCOME_UNKNOWN` 被误记为 `SUCCEEDED` 的调用链（`workspace_hub/mcp.py` 对 `status == "unknown"` 返回 `is_error=True` 并保留 `structured_content`；`receptor/owners.py` 对未知结构回执做纵深防御并置位 `PinnedHub._unknown`），固化“通信状态 / 实际执行状态 / 科研状态”三层解耦与故障注入测试。
* **三条并行研发线**：
  1. **Desktop 线**（独立仓 `BioHarness-Desktop`）：Tauri v2 + `shared-ui` + Rust `desktop-bridge` + 本地/远端统一连接与断线对账；
  2. **Pi Runtime 线**（`BioHarness-Modules` 隔离 worktree）：Stage A/B 隔离 Spike 与合同回归；
  3. **BH 基础设施线**（各 Owner 仓隔离 worktree）：P0 安全修复、Core/Projects 原生跨平台、`Direct SSH`、`RemoteExecutionBinding`。

## Alternatives Considered

### 方案 A：桌面端直接内嵌完整 `pi-coding-agent` + 远端保留独立 Python `Receptor`（双运行时）
* **缺点**：被迫在 TypeScript 中重写约 5,400 行现有治理逻辑；本机与远端账本格式割裂（JSONL 树 vs SQLite `/v1/ledger`），破坏 `shared-ui` 单一契约复用。
* **结论**：**否决**。

### 方案 B：Windows / macOS 首版通过捆绑 WSL2 / macOS Linux VM 跑 Linux 版 BH
* **缺点**：普通用户安装与离线排障门槛极高；宿主机路径与虚拟环境路径天然分裂，直接冲击 Core 的文件 SHA-256 证据与漂移校验；跨文件系统挂载（如 `/mnt/c`）上运行 SQLite WAL 存在锁与性能风险。
* **结论**：**否决作为主路线**。仅允许高级用户自行在 WSL2/远端 Linux 部署作为可选方式。

### 方案 C：立即用 `pi-durable` 替换 `BH Ledger` 并同步重写稳定 Modules
* **缺点**：`pi-durable` 1.10.0 仍标明 Experimental 且无跨进程写入锁，无法直接覆盖 `api_requests`/`cell_activation`/`sources`/`unresolved_mutations` 治理表；同步重写已验收的稳定模块会阻断桌面端交付。
* **结论**：**现阶段否决**，待未来稳定后再按五步原则重新评估。

## Consequences

### 正向收益
* **产品上限打开**：同一个 `BioHarness-Desktop` 可覆盖个人离线/单机 API、个人电脑 + 纯 SSH 算力节点、个人电脑 + 远端完整 BH 后台托管三种主力场景。
* **零阻塞并行**：守住单一公开契约后，Desktop 开发不必等待 Pi Spike 结论，Pi 选型也无需为了赶 Desktop 进度仓促替换生产 Receptor。
* **安全基线抬升**：提前堵住 `NATIVE_OUTCOME_UNKNOWN` 误记漏洞，避免在引入新远控或新 Agent 内核时放大静默重复提交风险。

### 代价与必须管控的约束
* **Spec 同步更新**：[`PRD-DESKTOP.md`](../specs/PRD-DESKTOP.md)、[`SPEC-desktop-bridge.md`](../specs/SPEC-desktop-bridge.md) 与 [`CAPABILITY-MAP.md`](../specs/CAPABILITY-MAP.md) 需在进入对应切片前补充 `Local` 跨平台解锁条件、`Direct SSH` 与 `RemoteExecutionBinding` 契约，不得边写代码边口头改需求。
* **双栈打包成本实测**：若 Pi Spike 最终通过并引入 Node.js 22.19+ 子进程，必须在 Stage B 量化桌面安装包体积、冷启动时间、Windows/macOS 子进程回收与断电恢复成本，作为正式切换门槛。
* **原有 `ADR-001` 保留不删**：历史选型依据完整留档，本 ADR 仅修订其“无本机宿主 / Win-Mac 仅 SSH”约束并补充运行时与远控演进决策。
