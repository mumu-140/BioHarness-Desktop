# BioHarness 客户端产品需求总纲（Shared PRD Overview）

| 文档属性 | 说明 |
|---|---|
| **文档版本** | v2.0（精简总纲版；双端详细需求已拆分至独立文档） |
| **适用范围** | `BioHarness-Desktop` 与 `BioHarness-Web` 共同遵循的领域模型、架构红线、上游公开契约、验收体系与跨仓缺口清单 |
| **详细需求入口** | **桌面端详细 PRD**：[`PRD-DESKTOP.md`](PRD-DESKTOP.md)（已细化至逐屏交互与 IPC 契约）<br>**Web 端详细 PRD**：`PRD-WEB.md`（独立 Web 端规格，非本仓范围）（已独立拆分，待按桌面版粒度细化） |
| **配套文档** | [`CAPABILITY-MAP.md`](CAPABILITY-MAP.md) ｜ [`ADR-001`](../decisions/ADR-001-desktop-shell-selection.md) ｜ [`ADR-002`](../decisions/ADR-002-local-first-desktop-and-unified-runtime.md) ｜ [`README.md`](../../README.md) |

---

## 1. 产品愿景与核心领域模型

BioHarness 面向长周期、非线性演化的真实科研工作。双端客户端均围绕同一四层领域模型提供**透明、诚实、可恢复**的科研交互工作台：

$$\text{Project（长期课题）} \longrightarrow \text{Cell（同构科研活动单元）} \longrightarrow \text{Core Request（正式科学请求）} \longrightarrow \text{Receptor Conversation / Run（技术执行载体）}$$

*   **Project**：锚定于单一规范工作区的长期科研课题容器。
*   **Cell**：承载 `ResearchIntent`、工作目录、T3 交接文档（Handoff）、跨单元记录引用、关联 Request 与能力引用的同构科研单元。
*   **Core Request**：由 `BioHarness-Core` 管理的唯一正式科学请求（原始问题、锁定需求、Plan DAG、非阻塞评审与交付）。
*   **Receptor Conversation / Run**：由无界面宿主 `BioHarness-Receptor` 托管的对话与执行回合，生命周期独立于任何 UI 窗口。

---

## 2. 双端独立架构与不可突破红线

```text
                             研究者 / 本地操作员
                       ┌──────────────┴──────────────┐
                       ▼                             ▼
              BioHarness-Web                 BioHarness-Desktop
       (Web 壳 + shared-ui + 轻 BFF)  (Tauri v2 壳 + shared-ui + Rust 桥)
           [独立产品线，零桌面耦合]            [独立产品线，零 Web BFF 依赖]
                       │                             │
                       └───────┬─────────────┬───────┘
                               │ 仅消费官方公开合同 │
           ┌───────────────────┼─────────────┼───────────────────┐
           ▼                   ▼             ▼                   ▼
    BioHarness-Projects  BioHarness-Core  Receptor (Runner)  Modules Hub/Manager
     (ProjectStore /     (bioharness-     (Loopback HTTP/    (Hub HTTP + bh-mod/
      bh-project CLI)     host CLI)        SSE & client CLI)  bh config/bh store)
```

### 三层工程边界（双端强制）

*   **始终遵守（Always）**：所有 Projects 写操作传确定性 `uuid5 op_id`；所有 Core 请求读传显式 `request_id`；原文展示 Owner 错误、`damaged_records`、`warnings`、非阻塞评审与 Core 披露声明（`execution_verified: false`）；所有 PR 在无服务器本地沙箱与 CI 通过脱敏与 AST 审计。
*   **先审批后变更（Ask First）**：修改 `CAPABILITY-MAP.md` 模块边界、覆盖 D-10 / `ADR-001` 选型、新增核心运行时依赖、退役既有 `bh-*` `data-testid`。
*   **绝对禁止（Never）**：
    1. 直接读写 `.bioharness/`、`project.db`、`cells/`、`user-overrides.toml` 或导入 Owner 未导出函数（D-8）；
    2. 在客户端或 Web BFF 中实现模型循环、工具调度、子 Agent 编排、操作重试队列、本地锁或第二账本（D-7）；
    3. Desktop 依赖 `BioHarness-Web` 源码/BFF，或在 `shared-ui` 中引入 `fetch`、`@tauri-apps/*`、路由或认证逻辑；
    4. 暴露明文 API Key/Token 或未授权宿主机绝对路径；对科研执行施加人工硬性时间/Token/轮次上限；
    5. 向 GitHub 提交任何真实服务器名、IP、私密路径、凭据、私有科研数据或隐藏评测 Gold。

### 可视化诚实性底线

*   **五图分离**：Project 组织画布、Core 科学工作流、证据溯源、Runner 执行轨迹、Hub 能力目录严格分离。
*   **八态严分**：严格区分 `已声明 / 已安装 / 可调用 / 已检索 / 已选用 / 已执行 / 已验证 / 已交付结论`。
*   **技术状态 ≠ 科学状态**：`Receptor FINISHED` 不等于 `Core DELIVERED`；`request_open === null` 必须显示 `UNKNOWN`。
*   **缺口与降级诚实**：公开接口缺口显示 `UNAVAILABLE (Gap ID)`；失联/503 保留上次已确认快照与时间戳，绝不渲染为空列表；严禁展示或编造私有思维链（CoT）。

---

## 3. 上游公开契约摘要

| Owner | 公开接入方式 | 核心能力 |
|---|---|---|
| **Projects** | `ProjectStore` 公开库（Web） / `bh-project` CLI（Desktop） | `discover`、`locate`、`open`、`init [--force]`、`create_cell`、`list_cells`、`enter`、`read_record`、`save_record [--handoff] [--expected-last-handoff]`、`link_record`、`set_capability_refs`、`link_request`、`cell_for_request`、`find_op`、`check` |
| **Core** | `bioharness-host` CLI | 只读：`now --workspace {root} {request_id}`、`doctor`、`rules`（科学写五调用由 Receptor 执行） |
| **Receptor** | Loopback HTTP/SSE + `bh-receptor client` CLI | `/v1/info`、`/v1/runs/{start,continue,interrupt}`、`/v1/events`（`Last-Event-ID`）、`/v1/ledger`、`/v1/sources`、`/v1/cells/{entry,activation,candidates}` |
| **Modules** | Hub HTTP + `bh-mod` / `bh config` / `bh store` / `bh doctor` | Hub `tools/list` / `status` / `probe` / `cli-bindings` / `core-config`；管理写单次直调，密钥仅走 `stdin` |

---

## 4. 四层独立验收与跨仓缺口清单

### 4.1 四层独立验收（报告不得混为一谈）

1. **源码与静态审计（GitHub Actions）**：类型、Lint、脱敏、AST 公开接口与 `shared-ui` 零传输依赖审计、无循环依赖。
2. **隔离工程验证（无服务器本地沙箱 + CI）**：单测、真实 Owner 合约测试、故障注入（`LINK_PENDING`、`MANAGER_OUTCOME_UNKNOWN`、SSE 提前 EOF、篡改文件 Drift、D-9 路径拦截）、无头 UI 与键盘可达性。
3. **独立科学验证（维护方受控环境）**：真实科研课题全流程与独立 `BioHarness-Eval` 评估。
4. **正式部署验证（运维方独立签发）**：生产最小权限部署、可回滚发布与端到端冒烟。

### 4.2 跨仓公开接口缺口（Gap Register）

在对应 Owner 仓关闭前，双端统一展示 `UNAVAILABLE (Gap ID)`：

| 优先级 | Gap / Ruling | 归属 Owner | 影响范围 | 最小公开契约诉求 |
|---|---|---|---|---|
| **P0 (已上游修复)** | **G64** | Core | 双端真实课题接入 | `bioharness-host now` 严格无副作用只读，不初始化缺失的 `.bioharness` 目录（已在 `BioHarness` PR #143 / `d5960cb` 修复；客户端保留前置归属校验与 `FI-08` 金丝雀回归） |
| **P0** | **G20 / O-2** | Core / Governance | Web W4 & Desktop D2 | 单 Request 完整历史公开只读接口（兼容无 Scope 请求） |
| **P0** | **`client source` 缺失** | Modules / Receptor | Desktop D2 | `bh-receptor client` 补充 `source` 子命令对接 `/v1/sources` |
| **P1** | **G42** | Projects | 双端组织画布 | 公开导出 Cell 间引用边语义，解除虚线引用边阻塞 |
| **P1** | **G40 / G09 (O-3)** | Projects | 双端 Cell 面板 | T3 记录补充 `saved_at`/标题/handoff 元数据；明确 `ResearchIntent` 修订策略 |
| **P1** | **G31 / G33 / G51** | Modules / Core | 双端设置中心 | `bh-mod core-config` 写接口、Hub 管理态 `drain`、非受管工作区写入口 |
| **P1** | **G14 / G23 / G27** | Modules | 双端健壮性 | `bh begin --link-op-id`、Hub 结构化错误 `_meta`、`bh-mod install` 脱敏错误尾部 |
| **P2** | **O-4 / O-7 / O-9** | Web / Modules | Web W5/W6 | 远程管理员认证设计、Memory 只读检查器边界、Receptor 附件正式 Schema |

### 4.3 剩余待拍板事项

1. **共享包仓库形态**：`owner-contracts`、`shared-ui` 与 `local-sandbox` 是建独立公共包仓库供 Web/Desktop 引用，还是以多包 monorepo（`BioHarness-Clients`）统一托管并分包发布？
2. **对外品牌命名**：GitHub 建仓阶段暂沿用 `BioHarness`，还是待新品牌名称确定后再统一替换？
