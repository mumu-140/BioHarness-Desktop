# ADR-002: BioHarness Desktop 本地优先独立运行、纯 Python Receptor 单栈、三层工具暴露、热插拔模块与两线并行演进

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

### 3. 单一纯 Python 轻量 Receptor 内核 + Cell 主轴 + Core 强约束（正式取消原 Track B 双栈内嵌）
* **正式取消原 Python 内嵌 Node.js `pi-agent-core` 双栈探针（Track B）**：实证评审确认，Python 托管 Node.js 子进程的双向 NDJSON IPC 会引入三语言四跳调用链、Windows 孤儿进程清理与取消竞态风险，且 Stage A 仅替换约 200 行循环而无法获得 `pi-mcp`/`codemode`/`Skills` 生态收益。
* **确立纯 Python 轻量 `Receptor` 为 Desktop 本地与远端唯一运行时**：
  * 仅在 Python 侧收口合并 `research.py` 与 `delegation.py` 重复的模型循环（约 150 行共用实现），**保留现行 `BH Ledger`（7 张 SQLite WAL 表）** 与单一 Receptor HTTP/SSE + Core/Projects CLI 公开契约；
  * **外部 Pi / Coding Agent 独立消费通道**：通过已验证的 `unified_http` Streamable HTTP MCP 对外开放 Core + Modules 能力，供外部 Pi、Claude Code、Codex 等客户端按需直连消费，不与 Desktop 内核互相绑架。
* **Project 适配以 Cell 为第一公民（Cell-First）**：
  * 科学身份与写归属的主轴锁定为 `Project → Cell → Core Request`；`Conversation / Run` 退居为选中 Cell 下的技术执行通道（可随时新建对话、换模型、换设备，不决定科学身份）。
  * **导航以 Project 为入口（2026-12-27 修订，归属不变）**：工作台首页的主体是 Project。打开一个目录先由 `bh-project locate` 判断它是 Project、位于某 Project 内、还是普通目录；普通目录只在用户确认后因 `bh-project init` 成为 Project。项目列表常驻并可切换，项目内直接列出已登记的 Core Request，Cell 呈现为项目内的「研究分支」—— 选 Cell 不再是查看研究的前置条件。请求的归属、登记与读取仍按上一行的 `Project → Cell → Request` 严格校验，导航放宽不改变任何归属规则。
  * 进入 Cell 时由 `bh-project cell enter`（`ResearchIntent`、祖先意图、完整 `handoff_text`）与 `bioharness-host now` 重建权威上下文，不依赖整段聊天记录搬运。
* **Core Prompt 注入与流程执行强约束**：
  * **宿主钉死 `request_id`**：模型不直接调用 `science_begin` 或伪造外部 `request_id`，由宿主在 Cell 入口原子完成 `science_begin` → `link.intent` → `request.link`。
  * **五连生命周期钩子与 Fail-Closed**：强制执行 Core `session-start`、`prompt`（用户原话修订裁决）、`post-tool`、`batch`（工具批次间节流单行 `kernel.anchor` 锚定防漂移）与 `stop`（检查 `must_not_stop`）；任一 Hook 失败触发 `HOOK_FAILED` 立即中止，绝不静默吞错。
  * **防虚假完工闭环**：模型停止调工具时，宿主独立核查 `science_now`；若 `must_not_stop=true` 且非 `waiting_for_user` 则强制回灌权威状态继续推进，连续无状态进展则触发 R5-H `NO_PROGRESS` 诚实停机。

### 4. 三层工具暴露策略 + Modules 无重启热插拔模块化
* **三层工具暴露（拒绝把核心科研 Modules 一刀切藏进通用 `tool_search`）**：
  1. **Layer 1 常驻直出层（Always Direct，约 10–12 个固定工具）**：Core 四件套（`science_now`/`plan`/`submit`/`deliver`）+ 高频认知检索原语（`memory_recall`、`knowledge_search`、`literature_search`/`literature_pubmed_search`）+ `ToolUniverse` 4 入口（`tooluniverse_find`/`describe`/`execute`/`read_skill`），避免模型偷懒跳过记忆、知识库与文献检索。
  2. **Layer 2 按 Cell 声明热装配层（Cell-Scoped Modules）**：领域与重型 Modules（`workspace-hub`、`environment-hub`、`team-togospace`、`legion`、`statistics`、`protein-methods`、`document-parser`、`web-hub` 及写操作类 `memory_*`）按当前 Cell 的 `capability_refs`（`bh-project cell capabilities`）与 Core `[[resources]]` 清单在回合启动前按需装配。
  3. **Layer 3 长尾科研工具与 Skills 层（3,200+）**：由 `bh-mod-bioharness-tooluniverse` 统一承载上游工具目录、Skills 与本地发布 Workflows 的发现、Schema 检视与经审核执行（发现权限与执行权限严格分离）。
* **Modules 真正热插拔（Task C4）**：
  * 区分**回合内冻结**（`PinnedHub` 锁死已启动回合的 `generation` 与工具摘要，确保科研溯源不变异）与**回合间热生效**。
  * 为 `bh-hub` 增加代际平滑重载（Graceful Generation Reload）：检测 `state.json` `generation N → N+1`（或显式管理重载请求）后，旧代际进入 draining 等待在途调用完成，原子切换至新 `Snapshot`、拉起新增模块并优雅回收禁用模块，无需重启 `bh-hub` 进程；透传 `notifications/tools/list_changed` 刷新桌面能力目录；Receptor 按 Cell `capability_refs` 动态裁剪每回合暴露工具集。

### 5. 远控两档分层 + 共享 Hub 叠加 + 显式跨机路径绑定
* **Tier 0（纯 SSH 基础远控，远端零安装）**：
  * 设备目录、文件校验传输、原生 Slurm/Pueue 作业与调度归 `Workspace Hub`；
  * 普通脚本/受控命令执行**归 `Receptor Direct`（在 `direct.py` 增加 `ssh` 传输适配，复用 `Workspace Hub` W1 设备声明与 `allowed_roots`）**，不在 `Workspace Hub` 中新增通用 Shell；
  * 明确以远端 OS 账户与执行环境作为真实隔离边界，SSH 断连即走 `DirectOutcomeUnknown` 对账，不自研远端迷你守护进程。
* **Tier 1（远端安装守护端/完整 BH 宿主，按需增强）**：通过已有 `AgentDock / NexusDock` 节点或远端完整 BH 宿主（`Receptor` Loopback HTTP/SSE + SSH 隧道），提供电脑关机后后台自治科研、远端权威 Project/Core（规避跨机 SQLite WAL 并发写）与课题组共享 Modules。
* **混合共享能力槽位**：允许本机私有 Project/Core 同时挂载课题组远端只读/共享 `bh-hub` 或 `unified_http` MCP 端点（各自独立鉴权与降级），覆盖实验室共享知识库/文献库/环境库而课题私有的主力协作形态。
* **混合模式路径绑定**：本机 Project 连接远端 Linux Hub/计算节点时，必须通过显式 `RemoteExecutionBinding` 关联「本机 Cell 权威目录 ↔ 远端节点及授权执行目录 ↔ SHA-256 证据回收路径」，严禁将 Windows/macOS 本地路径直接透传给远端 Linux Hub。

### 6. 全线前置 P0 安全门禁 + 两线并行推进（取消 Track B）
* **全线前置 P0**：先在 `BioHarness-Modules` 修复 `NATIVE_OUTCOME_UNKNOWN` 被误记为 `SUCCEEDED` 的调用链（`workspace_hub/mcp.py` 对 `status == "unknown"` 返回 `is_error=True` 并保留 `structured_content`；`receptor/owners.py` 对未知结构回执做纵深防御并置位 `PinnedHub._unknown`），固化“通信状态 / 实际执行状态 / 科研状态”三层解耦与故障注入测试。
* **两条并行研发线**（原 Track B 已正式取消，不再启动 `spike/pi-runner-20261218`）：
  1. **Desktop 线（Track A）**（独立仓 `BioHarness-Desktop`）：Cargo Workspace（纯 Rust `crates/desktop-bridge` + 薄 Tauri v2 `src-tauri/`）+ `shared-ui` + Cell 主轴工作台 + 本地/远端统一连接与断线对账；
  2. **BH 基础设施线（Track C）**（各 Owner 仓隔离 worktree）：P0 安全修复、`Core`/`Projects`/`shared/model-api`/`receptor` 原生跨平台（C1）、`Direct SSH`（C2）、`RemoteExecutionBinding`（C3）、`bh-hub` 无重启代际热重载与 Cell 能力裁剪（C4）。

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

### 方案 D：Python `Receptor` 内嵌 Node.js `pi-agent-core` 子进程双向 NDJSON IPC（原 Track B 方案）
* **缺点**：引入 Rust → Python → Node.js → Python → MCP 四跳嵌套与双栈安装包体积/冷启动成本，Windows 取消竞态与孤儿进程清理风险高，且 Stage A 仅替换约 200 行循环却无法使用 Pi 的 `pi-mcp`/`codemode`/`Skills` 生态；核心的 Cell 主轴与 Core 五钩子强约束仍需由 Python 承担。
* **结论**：**正式否决并取消 Track B**。外部 Pi 客户端通过 `unified_http` MCP 独立消费 BH，不内嵌进 Desktop/Receptor。

## Consequences

### 正向收益
* **产品上限打开**：同一个 `BioHarness-Desktop` 可覆盖个人离线/单机 API、个人电脑 + 纯 SSH 算力节点、个人电脑 + 远端完整 BH 后台托管三种主力场景。
* **零双栈包袱、专注科研护城河**：桌面端彻底免除随包分发 Node.js 22 运行时与跨进程 IPC 维护负担，研发精力集中于 Cell-First 工作台、Core 强约束、三层工具暴露与 Modules 真热插拔。
* **安全基线抬升**：提前堵住 `NATIVE_OUTCOME_UNKNOWN` 误记漏洞，避免在引入新远控或新 Agent 内核时放大静默重复提交风险。

### 代价与必须管控的约束
* **Spec 同步更新**：[`PRD-DESKTOP.md`](../specs/PRD-DESKTOP.md)、[`SPEC-desktop-bridge.md`](../specs/SPEC-desktop-bridge.md) 与 [`CAPABILITY-MAP.md`](../specs/CAPABILITY-MAP.md) 需在进入对应切片前补充 `Local` 跨平台解锁条件、`Direct SSH` 与 `RemoteExecutionBinding` 契约，不得边写代码边口头改需求。
* **纯 Python 循环收口与热重载测试**：Receptor 内部需将 `research.py`/`delegation.py` 重复模型循环收敛为单一共用实现；Task C4 的 `bh-hub` 代际平滑重载必须通过“在途调用不中断 + 新回合命中新代际 + 失败回滚零泄漏”并发回归验证。
* **原有 `ADR-001` 保留不删**：历史选型依据完整留档，本 ADR 仅修订其“无本机宿主 / Win-Mac 仅 SSH”约束并补充运行时与远控演进决策。
