# BioHarness-Desktop 产品需求文档（PRD）

| 文档属性 | 说明 |
|---|---|
| **产品名称** | BioHarness-Desktop（跨平台桌面科研工作台） |
| **文档版本** | v2.1（按 ADR-002 补齐本地优先演进、两档远控、三层状态诚实与混合路径绑定约束） |
| **架构基准** | [`ADR-001`](../decisions/ADR-001-desktop-shell-selection.md) ｜ [`ADR-002`](../decisions/ADR-002-local-first-desktop-and-unified-runtime.md)（纯 Python 轻量 Receptor 单栈 + Tauri v2 Rust 原生桥 + 双端共享无状态科研展示组件 `shared-ui`） |
| **目标平台** | Windows 10/11 (x64/arm64)、macOS 13+ (Apple Silicon/Intel)、Linux (x64/arm64) |
| **协作方式** | GitHub 开源/协同开发；外部开发者通过本地隔离沙箱与 Docker `sshd` 环回容器完成全部开发与测试，无需访问任何内部环境 |
| **关联文档** | 总纲与权责红线：[`PRD.md`](PRD.md) ｜ 能力拆分：[`CAPABILITY-MAP.md`](CAPABILITY-MAP.md) ｜ Web 端 PRD：`PRD-WEB.md`（独立 Web 端规格，非本仓范围） |

---

## 1. 我们在做什么（一句话说清产品）

**BioHarness-Desktop 是一个轻量级桌面控制面与科研可视化工作台。**

科研者日常在自己的 Windows / macOS / Linux 电脑上办公，而真实的生信大数据集、计算容器、`BioHarness-Core`、`BioHarness-Projects` 和无界面 Agent 宿主 `BioHarness-Receptor` 运行在已授权的 Linux 科研宿主（或本机 Linux）上。研究者不需要在终端里手动敲几十条 `bh-project` / `bh-receptor` / `bioharness-host` 命令，也不需要依赖 Web 服务器和浏览器标签页：

1. **打开桌面端 → 选择一个已授权的宿主连接档案**（通过本机预配置好的 OpenSSH 密钥直连，或本机 Linux 直连）；
2. **左侧树浏览课题（Project）与科研分支（Cell）**，新建课题、派生子分支、写入与阅读带 SHA-256 校验的 T3 交接文档；
3. **中间主区像专业 IDE 一样切换 6 个独立视图**：对话流（流式回复 + 工具调用卡片 + 子 Agent 委托进度）、课题组织画布（DAG）、Core 科学工作流（主线 + 计划 DAG + 评审与交付）、多模态证据预览（带哈希漂移校验）、执行轨迹观测器、Hub 能力目录；
4. **右侧检查器常驻当前 Cell 的科研意图、最新 Handoff 交接、Core 实时状态与告警**；
5. **所有写操作都受 Rust 安全桥保护**：断网/SSH 中断不会静默重试或污染科研数据，而是锁定写入口并弹出对账窗，核实后再解锁；明文 Token 永远留在远端宿主的 `0600` 文件中，永不进入桌面客户端。

> **核心边界重申**：桌面端**不依赖** `BioHarness-Web` 或其 FastAPI BFF，**不自建**第二模型调用循环、第二科学状态机或第二聊天账本。
>
> **ADR-002 修订说明（2026-12-18）**：依据 [`ADR-002`](../decisions/ADR-002-local-first-desktop-and-unified-runtime.md)，桌面端演进为**本地优先独立运行 + 两档按需远控**——
> 1. **本机独立运行（D3 解锁）**：待 `Core + Projects + shared/model-api + 轻量 Receptor` 完成原生跨平台改造（Track C1）后，Windows / macOS 解锁 `transportMode = "local"`，不再将 WSL2 / Linux VM 设为普通用户必选依赖；C1 验收前 Windows / macOS 仍保持 fail-closed 拒绝（`LOCAL_HOST_UNSUPPORTED_PLATFORM`）。
> 2. **两档远控 + 混合绑定**：Tier 0 零安装纯 SSH（文件/Slurm/Pueue 归 `Workspace Hub`，有界脚本执行归 `Receptor Direct SSH`）与 Tier 1 远端守护/完整 BH 宿主并存；本机课题挂载远端 Linux 计算/Hub 时须经显式 `RemoteExecutionBinding` 并对回传证据执行 SHA-256 校验（详见 [`SPEC-owner-contracts.md §5.5`](SPEC-owner-contracts.md) 与 [`SPEC-desktop-bridge.md §4.4`](SPEC-desktop-bridge.md)）。
> 3. **三层状态诚实**：严格分离通信状态、实际执行状态（`NATIVE_OUTCOME_UNKNOWN` / `DIRECT_OUTCOME_UNKNOWN` 均须锁写对账，绝不显示为 `SUCCEEDED`）与 Core 科学状态。

---

## 2. 界面布局与逐屏交互规格（Screen-by-Screen Spec）

### 2.1 首次启动 / 连接配置界面（Onboarding & Connection Manager）

用户首次打开应用、尚未配置连接档案，或点击顶部切换/管理宿主时，进入连接管理界面。未完成有效连接前，主工作区明确显示 `UNAVAILABLE（未配置授权宿主）`，绝不展示假数据或模拟科研运行。

#### 表单字段与校验规则（严格白名单，Fail-Closed）

| 字段名 | 类型 | 必填 | 说明与校验规则 |
|---|---|---|---|
| `id` | `string` | 是 | 档案唯一 ID（UUID，系统生成） |
| `label` | `string` | 是 | 用户可读名称（如 `Lab Compute Node`、`Local Linux`） |
| `transportMode` | `"ssh" \| "local"` | 是 | Windows/macOS 仅允许 `"ssh"`；Linux 支持 `"ssh"` 或 `"local"` |
| `host` | `string` | SSH 时必填 | 已在本地 `~/.ssh/config` 与 `known_hosts` 预验证的 SSH 别名或 `user@host`；正则强制 `^(?:[a-zA-Z0-9_][a-zA-Z0-9_.-]*@)?[a-zA-Z0-9_][a-zA-Z0-9_.-]*$` |
| `scanRoots` | `string[]` | 是（至少 1 项） | 宿主机上允许发现课题的 POSIX 绝对目录列表；必须以 `/` 开头，禁止 `..`、控制字符、根目录 `/` 或泛化家目录 |
| `binDirHelper` | `string` | 否（辅助项） | 快捷输入框：输入宿主统一命令目录（如 `/opt/bioharness/bin`）点击「一键填充」，自动派生下方 4 个 CLI 路径 |
| `projectCliPath` | `string` | SSH 时必填 | 宿主上官方 `bh-project` 绝对路径（末尾文件名必须严格等于 `bh-project`） |
| `receptorCliPath` | `string` | SSH 时必填 | 宿主上官方 `bh-receptor` 绝对路径（末尾文件名必须严格等于 `bh-receptor`） |
| `coreCliPath` | `string` | 否（推荐） | 宿主上官方 `bioharness-host` 绝对路径（末尾文件名必须严格等于 `bioharness-host`） |
| `bhCliPath` | `string` | 否（运维用） | 宿主上官方 `bh` / `bh-mod` 绝对路径，用于设置中心模型路由与模块观测/管理 |
| `receptorUrl` | `string` | 是 | 宿主本机 Loopback 地址（形如 `http://{LOOPBACK}:{PORT}`，仅允许 IPv4 回环主机且端口 `1..65535`，无 path/query/userinfo），严禁公网或非回环 URL |
| `tokenFile` | `string` | 是 | **宿主机上的私有 Token 文件绝对路径引用**（如 `/path/to/receptor.token`），**绝不是 Token 明文值** |
| `defaultRoute` | `string` | 是 | 默认模型路由名；点击「探测宿主」后从 Receptor `/v1/info` 自动拉取下拉选项 |

#### 关键交互动作

1. **防误粘贴凭据保护**：保存与反序列化连接档案时采用严格字段白名单；若发现任何未声明键名（如 `apiKey`、`token`、`password`）或控制字符，立即报错拒绝保存。
2. **一键「探测宿主与模型路由」（Probe）**：
   * 并行调用远端/本地 `bh-receptor client info` 与 `bh-project discover`（以及可选的 `bh doctor --config`）；
   * 界面实时展示探测结果卡片：Receptor 版本、Hub 状态徽章（如 `scoped per run` / `unconfigured`）、可用模型路由下拉列表（显示 `routeName (modelName)`）、已发现课题数量；
   * 若 SSH 主机指纹未在 `known_hosts` 中或认证失败，明确提示用户在系统终端完成 SSH 信任配置，客户端绝不使用 `StrictHostKeyChecking=no` 绕过。
3. **多宿主切换**：顶部栏提供宿主切换下拉菜单；切换宿主时清空内存中的视图缓存，从新宿主重新拉取 Project 列表，并检查新宿主是否存在未对账的写锁定（Owner-scoped safety lock）。

---

### 2.2 主工作区三栏布局（Main Workbench）

桌面主窗口采用可自由拖拽宽度的三栏布局（支持快捷键折叠左/右栏，窗口最小推荐尺寸 `1100 × 700`）：

```text
┌─────────────────────────────────────────────────────────────────────────────────────┐
│ [宿主档案 ▾] [模式: Research | Chat]  [Project › Cell › Request 面包屑]  [对账状态] [⚙] │
├──────────────────┬───────────────────────────────────────────────┬──────────────────┤
│  左侧导航栏       │  主工作区 Tab：                                │  右侧检查器       │
│  (240~360px)     │  [对话] [画布] [工作流] [证据] [执行] [能力]    │  (280~420px)     │
│                  │ ───────────────────────────────────────────── │                  │
│ [+ 新建课题]      │  [横幅区: LINK_PENDING / NO_PROGRESS /        │ Tab1: Cell 详情   │
│ [⚡ 普通对话]     │          HOOK_FAILED / WAIT_FOR_USER]         │ - ResearchIntent │
│                  │                                               │ - workdir        │
│ ▼ 课题 A         │  主内容区（按当前选中 Tab 切换，共享 shared-ui） │ - 最新 Handoff   │
│   ├─ Entry Cell  │                                               │ - 损坏/告警区(常驻)│
│   │  └─ req-001  │                                               │ - T3 记录列表     │
│   └─ 子分支 B     │                                               │ - 关联 Request   │
│      └─ req-002  │                                               │ - 能力引用(声明态)│
│                  │ ───────────────────────────────────────────── │                  │
│ ▶ 课题 B         │  底部输入区 Composer（仅在「对话」Tab 显示）     │ Tab2: Core 实时   │
│                  │  [@引用T3] [Route ▾] [Thinking ▾] [save_t3]   │ - Phase / Action │
│ [↻ 刷新课题树]    │  [ 输入原始科研问题...          ] [发送/中断]  │ - 锁定需求 R1..n  │
└──────────────────┴───────────────────────────────────────────────┴──────────────────┘
```

#### 左侧导航栏（Project / Cell Tree）细节

*   **课题发现与加载**：调用 `bh-project discover` 遍历全部 `scanRoots`，再以**有界并发（并发度 4）**拉取每个课题的 `open` Manifest 与 `list_cells`（一次 `cell list` 即返回完整 `CellManifest`，包括 `parent_cell_id`、`intent`、`workdir`、`request_ids`、`record_refs`、`last_handoff`、`capability_refs`，避免多余的 SSH 往返）。
*   **树结构规则**：
    *   第一层为课题（Project），第二层及以下按 `parent_cell_id` 忠实嵌套展示 Cell 树；
    *   悬停课题行显示 `+ 子 Cell`、`结构检查 (check)` 按钮；悬停 Cell 行显示 `+ 子 Cell`、`写 T3` 按钮；
    *   **严禁拖拽改父节点（`draggable=false`）**；
    *   点击某个 Cell 时：同步更新当前上下文 `(project, cell)`，右侧栏调用 `enterCell` 刷新详情，中间「对话」区读取本地保存的该 Cell 指针并向 Receptor `/v1/ledger` 拉取权威历史记录。
*   **快捷普通对话入口**：点击「⚡ 普通对话」切换至 `Chat` 模式，解除课题与 Cell 绑定，左侧树取消 Cell 高亮，用于纯技术问答而不污染任何课题或触发 Core。
*   **以 Project 为主体的首页（2026-12-27）**：工作台先呈现 Project —— 「打开项目文件夹」走系统目录选择器，随后 `bh-project locate` 判断所选目录是 Project、位于某 Project 内（上提到该根）、还是普通目录（询问是否 `bh-project init`，名称 + 研究问题 + 目的 + 范围四项齐全才提交，拒绝则按普通目录继续）；最近打开与扫描发现的 Project 常驻左栏可随时切换。选中 Project 后，主区第一屏是该项目的**已登记研究**（Core Request，按更新时间倒序，标注所属分支与状态），Cell 折叠为「研究分支」区，不再要求先选 Cell 才能看研究。

---

#### 研究详情页：一页看全一条研究（2026-12-27，对齐 PR #38 的 P0）

从工作台的研究列表点一条研究，就在原地展开这一页，不再需要先切到科学工作流：

| 区块 | 来源 | 没有内容时怎么写 |
|---|---|---|
| 原问题 | Core 记录的 `question` | 「Core 未记录原问题」，不拿 request id 冒充 |
| 阶段与下一步 | `bioharness-host now`（`phase` / `action` / `instruction` / `must_not_stop` / `concerns`） | 「Core 状态未读取」；拒答保留 `code`、逐字段问题与 Core 认可的 id |
| 计划与评审 | Core 的 `review`（有产出步骤 / 已评审 / 待评审清单 / 交付物） | 「Core 未发布评审摘要」 |
| 证据与交付 | 分支声明的 `expected_delivery`、交接文档有无、T3 `record_refs`（点开由 owner 重算 sha256） | 空就写空：不拿执行日志冒充交付 |
| 分支上下文 | Cell 自己的问题 / 目的 / 范围 / 请求数 / 能力引用数 | 「还没读到分支声明」 |

页面与 request id 绑定，切换研究或项目时丢弃迟到的旧答案；页头一次列出这一页还没读到的东西（缺口清单）。
只读：本页不提供任何写入，继续推进仍从「进入科学工作流」或对话入口发起。

### 2.3 中间主工作区：6 大独立视图详细规格

严格遵守“五图分离 + 对话独立”原则，6 个标签页均复用 `shared-ui` 无状态组件渲染，切换标签页保留草稿与滚动位置且**绝不触发任何科学写操作**。

#### Tab 1：对话（Conversation）

1. **会话恢复机制**：
   * 选中 `(Project, Cell)` 后，从本地存储读取该范围最后一次不透明 `conversation_id` 指针；
   * 若存在指针，调用 `bh-receptor client ledger --conversation-id <cid>` 拉取权威历史事件并投影为完整回合列表（本地不存聊天记录）；
   * 若无指针，显示空状态卡片（展示当前 Cell 的 `ResearchIntent` 与最新 Handoff 摘要，提示输入原始问题即可启动首个 Request）。
2. **消息流渲染（虚拟滚动）**：
   * **用户消息**：原文展示 `user.message.text`（不改写、不润色）；
   * **模型流式输出**：收到 `model.request` 时显示轻量加载态与路由名；收到 `model.delta` 增量拼接 Markdown/LaTeX；收到权威 `assistant.message` 时以最终文本覆盖，防止重复渲染；
   * **工具调用卡片（折叠式）**：依据 `tool.result` 渲染调用卡片，显示 `tool` 名称、`server`（`core` / `hub` / `owner`）、状态徽章（`OK` / `ERROR`）与安全脱敏后的 `result_ref`（`operation_id · media_type · capture`）；报错卡片默认展开；点击「查看原始源载荷」调用 `client source`（在 `client source` 未交付前显式提示「待 Receptor 补齐 `client source` 命令」）；
   * **子 Agent / 团队委托卡片**：依据 `delegate.status` 与 `delegate.result` 实时展示委托任务 `operation_id`、角色 `role`、当前状态（`RUNNING` / `WAITING_TOOL` / `FINISHED`）及活跃工具名；
   * **回合结束脚标**：依据 `run.ended` 显示技术结束原因（`COMPLETED` / `DELIVERED` / `INTERRUPTED` / `NO_PROGRESS` / `HOOK_FAILED` / `ERROR`）与 `request_open` 状态（`true` 显示「科学请求仍开放」、`false` 显示「科学请求已关闭」、`null` 显示「Core 状态 UNKNOWN，请以 Core 面板为准」）。**严禁把技术 `FINISHED` 渲染为「科研已完成」**。
3. **四类高优告警横幅（吸顶于消息区顶部）**：
   * **`LINK_PENDING` 横幅**：显示 `request_id` 与原始 `link_op_id`，提供「核对并补登记」按钮（先调 `find_op`，确认 `ABSENT` 后以同 `op_id` 调 `link_request`，绝不重发 `science_begin`）；
   * **`NO_PROGRESS` 横幅（Core R5-H）**：显示无进展证据，标注 Request 仍为 `OPEN`，引导用户在输入框提供新方向；
   * **`HOOK_FAILED` 横幅**：原文展示 Core 钩子失败文本与恢复提示，禁止点击重试；
   * **待确认主线修订 / `WAIT_FOR_USER` 横幅**：高亮提示需研究者在输入框回复真实原话（经 `continue` 进入 Core `prompt` hook），绝不提供“一键确认”按钮绕过原话输入。
4. **底部输入区（Composer）**：
   * 顶部控制条：`Mode` 徽章（Research 显示当前 Cell 与目标 Request 选择器：新建 Request 或续接已有 `request_id`；Chat 显示“无科学范围”）、`Route` 选择器、`Thinking` 档位（`off`/`on`/`minimal`/`low`/`medium`/`high`/`xhigh`/`max`）、`save_t3` 开关（Research 模式可选）；
   * 文本输入框：支持多行自适应、`@` 唤起当前课题 T3 记录引用浮层（仅作只读上下文提示，不修改科学状态）、快捷键 `Cmd/Ctrl + Enter` 发送；
   * 运行中按钮自动变为「中断（Interrupt）」，点击调用 `bh-receptor client interrupt --run-id <rid>`；发送前若检测到宿主存在未对账写锁，按钮置灰并直接弹出 `ReconcileDialog`。

#### Tab 2：组织画布（Project Canvas）

*   基于 `shared-ui` 的 `@xyflow/react` + `@dagrejs/dagre` 渲染当前 Project 全部 Cell 的 DAG。
*   **节点内容**：Cell 名称、Intent 摘要（截断两行）、关联 Request 数量与状态圆点、损坏记录警示图标（若有）。
*   **边规则**：
    *   实线箭头表示 `parent_cell_id` 父 → 子关系，Dagre 仅依据父子边排版；
    *   虚线引用边（`ref`）在 Projects 公开接口缺口 **`G42`** 关闭前，画布右上角固定展示诚实提示条 **`引用边暂不可用（G42）`**，严禁前端读取 `record_refs` 自行画虚线。
*   **交互**：支持缩放、平移、自适应居中（Fit View）、点击节点联动更新左侧选中态与右侧 Cell 检查器；支持双击节点快速切回该 Cell 的「对话」视图。画布严格只读，新增子 Cell 走顶部工具栏按钮弹出 `CreateCellDialog`。

#### Tab 3：科学工作流（Workflow）

*   顶部提供 Request 选择器（列出当前 Cell 的 `request_ids`），选中后触发 `coreNow(projectRoot, cellId, requestId)`（严格先核对 Cell 归属，再调用 `bioharness-host now --workspace <root> <rid>`）。
*   **主线卡片**：展示 `question`、`mainline.version`、`mainline.purpose`、锁定需求 `requirements`（`R1..Rn`）与修订列表 `amendments`。
*   **Plan DAG**：按 `plan.steps` 中的 `depends_on` 绘制计划依赖图（忠实呈现多前驱边）；点击任意步骤节点在下方/侧边抽屉查看 `kind`、`serves`、`why`、`method`、`parameters`、`deliverable`、`check`、`needs`。前端不计算总体进度百分比。
*   **评审与交付区**：
    *   展示步骤最后评审（`last_review`）与未解关切（`open_concerns`），统一采用温和的**建议态（Advisory）**样式；无评审时显示 `未评审`；
    *   交付卡片原文展示交付类型（含 `PARTIAL`）、局限性及 Core 披露行（`execution_verified: false`、`scientific_truth_verified: false`）；
    *   若 `evidence_changed_since_submission` 非空，显著高亮「提交后证据文件已变更」告警；
    *   历史计划演化与交付后全量历史在 **`G20`** 补齐前显式标注 `历史视图受限（G20），当前仅展示 Core now 快照与本会话 Ledger 回执`。

#### Tab 4：证据与溯源（Evidence）

*   按 `Request → Submission → Evidence` 列出证据清单：`id`、`kind`、`source`、`sha256`、`bytes`。
*   选中任意证据时，经 Rust `desktop-bridge` 受控有界读取接口拉取内容，并在顶部固定展示**三元完整性条**：
    1. 记录引用匹配（Recorded Reference）；
    2. Core 快照完整性（Snapshot Integrity）；
    3. 现行文件哈希状态（一致 / **已漂移 Drift** / 不可读）。
*   **多模态安全预览（复用 `shared-ui`）**：
    *   文本/日志：首尾有界摘录（直接哈希上限 64 MiB）；二进制文件提示 `BINARY_PREVIEW_NOT_SUPPORTED`；
    *   CSV/TSV 表格：`AG Grid Community` 有界分页，截断时显示 `total_rows: unknown` 与 `仅对已加载行排序`；
    *   PDF：自托管 `PDF.js`（禁用文档脚本与外部打开）；
    *   代码/JSON：只读 `Monaco Editor`（禁用保存与执行）；
    *   图片与静态 HTML：受控图片查看器 / 纯文本或沙箱隔离 + `DOMPurify`。

#### Tab 5：执行轨迹（Execution）

*   数据源：当前会话的 Receptor `/v1/ledger`（分页拉取，只读）。
*   列表展示每次 Run 的模型请求、工具调用（带 `_meta.bioharness/hub` 中的模块名、版本、安装 ID）、耗时、`is_error`、委托批次与结束状态。
*   点击行展开详情：默认使用通俗科学语言摘要，原始入参/出参 JSON 与技术 ID 折叠在「技术详情」中；状态为 `error`、`partial` 或 `UNKNOWN` 时自动展开。
*   显著注明：「执行观测记录仅代表工具曾被调用，不代表独立科学验证」。

#### Tab 6：能力目录（Capabilities）

*   展示宿主已绑定模块、工具清单、可用/不可用原因（如 `UPSTREAM_UNAVAILABLE`、缺失外部依赖 `bwrap` 等）与资源说明。
*   支持手动点击「实时探测（Probe）」刷新状态；页面顶部标明上次探测时间与 `hub_generation`。
*   严格用不同标签区分：`Declared（已声明）` / `Installed（已安装）` / `Callable（可调用）` / `Unavailable（不可用）`。

---

### 2.4 右侧可折叠检查器（Right Inspector）

常驻展示当前选中 Cell 与 Request 的核心只读上下文，分为两个紧凑子标签：

*   **子标签 A：Cell 上下文（数据源：`bh-project enter`）**
    *   **受损与告警置顶区**：若 `damaged_records` 或 `warnings` 非空，以红色/琥珀色卡片强制置顶展示，不可关闭隐藏；
    *   **ResearchIntent（只读，`G09`）**：完整展示 `question`、`purpose`、`scope`、`expected_delivery`；
    *   **工作目录（`workdir`）**：可一键复制路径；
    *   **最新 Handoff 全文**：折叠/展开渲染 Markdown，提供「撰写新 T3 / 更新 Handoff」按钮；
    *   **T3 记录与跨 Cell 引用**：列出自有记录与引用的外部记录（显示源 Cell），点击弹出 `RecordViewerDialog` 按精确 `sha256` 查看原文；
    *   **关联 Request 列表**：点击某 `request_id` 直接跳转至「科学工作流」Tab 或在「对话」Tab 以该 Request 续接；
    *   **能力引用（`capability_refs`）**：标注「声明引用，非安装证明」，提供「编辑引用」按钮（调用 `bh-project cell capabilities`）。
*   **子标签 B：Core 实时摘要（数据源：`bioharness-host now`）**
    *   展示当前 Request 的 `phase`、`action`、`must_not_stop` 布尔徽章、`instruction` 摘要与「手动刷新」按钮；若未配置 `coreCliPath` 或尚未绑定 Request，诚实展示「未配置 Core CLI / 无绑定 Request」。

---

### 2.5 五大核心交互弹窗（Dialogs）

| 弹窗名称 | 触发入口 | 核心字段与行为 | 安全与幂等规则 |
|---|---|---|---|
| **1. `CreateProjectDialog`** | 左栏「+ 新建课题」 | 选择目标 `scanRoot`、输入子目录名（禁止 `..` 与绝对路径覆盖）、课题名称、可选 `ResearchIntent`（`question`/`purpose`/`scope` 须同填或同空）。 | 派生确定性 `uuid5 op_id` 调用 `bh-project init`；遇 `ProjectExists`/`NestedProject`/`ContainsProject` 原文展示；若返回单子项目可提升错误，弹出显式二次确认勾选框再传 `--force`（且不传名称/Intent，保留旧值）。 |
| **2. `CreateCellDialog`** | 树/画布「+ 子 Cell」 | 显示父 Cell 名称（只读），必填子 Cell 名称、`question`、`purpose`、`scope`。 | 携带确定性 `uuid5 op_id` 调用 `bh-project cell create`，成功后刷新课题树与画布。 |
| **3. `WriteRecordDialog`** | 右栏「写 T3」 | Markdown 编辑器、勾选「标记为最新 Handoff」、可选开启「并发保护 CAS」。 | 勾选 Handoff 且开启 CAS 时自动附带当前 `cell.last_handoff` 传 `--expected-last-handoff`；若发生并发更新报 `OpConflict`，提示刷新最新 Handoff 后再决策，绝不静默覆盖。 |
| **4. `RecordViewerDialog`** | 点击任意 T3 记录 | 调用 `bh-project record-read --cell <cid> --record <rid> --sha256 <hash>`，渲染完整 Markdown 原文与哈希指纹。 | 若返回 `DamagedRecord`（哈希校验失败），以醒目红框展示损坏告警与原始错误，绝不静默降级读取。 |
| **5. `ReconcileDialog`（核心安全锁）** | 存在未确认写操作时自动提示或点击顶部红标打开 | 展示被阻断的精确 `idempotency_key`（或 `op_id`）、模式（`research`/`chat`）、目标 `projectRoot`/`cellId`/`conversationId`；提供两步操作：<br>① 点击「刷新 Owner Ledger / 核实操作状态」查看远端是否已落盘；<br>② 人工确认结果后，勾选「我已核实该键状态」并点击「解锁写入口」。 | 严格核对 `expectedKey === pending.key` 后才清除本地 `ownerSafetyKey`；**全程绝不自动重放写请求**。 |

---

### 2.6 桌面端运维与设置视图（Settings）

以独立全宽抽屉/视图呈现，包含 6 个 Tab：

1. **连接档案（Connections）**：增删改查多宿主连接档案、测试连通性、设置默认启动档案。
2. **模型路由（Model Routes）**：通过受控 `bh config list` / `show` / `schema` 展示主备路由链与凭据可用态；新增/轮换密钥时，前端仅通过 Tauri IPC 将用户输入传给 Rust，由 Rust 经子进程 `stdin` 管道直接喂给远端/本机 `bh config secret-stdin`，**零磁盘落地、零日志打印、零回显**；支持调用 `bh config test <route>` 测试连通性。
3. **模块与商店（Modules & Store）**：展示 `bh-mod status`（版本、revision、`generation`、`config_drift`、`binding_drift`、`missing_external`）与 `bh store list`；单次直调 `bh store install/upgrade` 或 `bh-mod configure/set-enabled --expected-generation/unbind/uninstall`。异常退出立即展示 `MANAGER_OUTCOME_UNKNOWN` 并自动重读 `bh-mod status`，绝不自动重试。
4. **Core 配置（只读）**：展示 `bioharness-host doctor` 与 `rules`；在 `G31`/`G33` 公开写路径交付前保持只读并提供标准 CLI 操作指引；`doctor --ask-advisor` 需显式弹窗确认模型费用。
5. **系统诊断（Diagnostics）**：一键执行 `bh doctor --config`、`bh-project check [--deep]`、`bh-receptor client info`，展示结构化体检结果并支持复制脱敏诊断包（自动抹除路径与主机标识后用于 GitHub 提 Issue）。
6. **通用偏好（General）**：浅色 / 深色 / 跟随系统主题、界面语言（中文/English）、字体大小、快捷键一览、应用版本与许可证信息。

---

## 3. 核心架构、Rust 桥接契约与安全状态机（Developer Spec）

### 3.1 总体分层与目录结构

```text
BioHarness-Desktop/
├── src-tauri/                      # Tauri v2 Rust 原生薄壳（仅做受控传输与安全边界）
│   ├── capabilities/default.json   # 最小权限 Capability ACL（禁用前端外连与任意 FS/Shell）
│   ├── tauri.conf.json             # 严格 CSP、窗口配置与打包签名清单
│   └── src/
│       ├── main.rs / lib.rs        # Tauri 启动与 IPC 命令注册
│       ├── profile.rs              # 连接档案白名单校验、deriveOwnerCliPaths 与非秘密存储
│       ├── transport.rs            # 白名单 CLI 调度、SSH argv 逐项转义、JSON stdin、SSE 流读取
│       ├── owner_projects.rs       # bh-project 命令封装与 JSON 解析
│       ├── owner_core.rs           # bioharness-host now（含归属前置校验）与 doctor
│       ├── owner_receptor.rs       # bh-receptor client (info/start/continue/interrupt/events/ledger/source)
│       ├── owner_modules.rs        # bh / bh-mod / bh config / bh store 单次调用与 stdin 密管
│       └── safety_journal.rs       # Owner-scoped 写前安全日志（ownerSafetyKey）与对账解锁
├── src/                            # Vite + React 18 + TypeScript 桌面外壳装配层
│   ├── ipc/                        # Tauri invoke / listen 类型安全封装（对应 Rust 命令）
│   ├── stores/                     # 轻量客户端视图态（当前宿主、选中 Cell、活跃 SSE 投影、对账态）
│   ├── pages/                      # Onboarding、Workbench、Settings 装配页
│   └── dialogs/                    # 5 大核心业务弹窗
├── packages/                       # （或经版本化包引用）双端共享无状态资产
│   ├── owner-contracts/            # 共享 TypeScript 类型、SSE 信封与错误码
│   └── shared-ui/                  # 零网络/零 Tauri 依赖的纯展示科研组件
└── sandbox/                        # 无服务器本地隔离联调沙箱（Docker sshd + uv Owner 栈 + FunctionModel）
```

### 3.2 Rust `desktop-bridge` 核心 Tauri IPC 命令清单

前端渲染层**只能**通过以下受控 IPC 命令与外部世界通信，严禁暴露通用的 `exec_shell` 或 `read_any_file` 命令：

| IPC 命令名 | 底层白名单命令 | 核心入参 | 返回值 / 关键行为 |
|---|---|---|---|
| `profile_list` / `profile_save` / `profile_delete` | 本地 AppData 存储 | `DesktopConnectionProfile` | 严格白名单字段校验，拒绝未知键与凭据明文 |
| `profile_derive_cli_paths` | 纯函数 | `{ binDir }` | 校验绝对路径无 `..` 后返回 4 个官方 CLI 绝对路径 |
| `host_probe` | `bh-receptor client info` + `bh-project discover` | `{ profileId }` | 返回 Receptor 版本、路由列表、Hub 状态与可用课题数 |
| `projects_list` | `bh-project discover` + 并发 4 `open` | `{ profileId }` | 返回 `Project[]`（仅限授权 `scanRoots` 内） |
| `projects_init` | `bh-project init` | `{ profileId, scanRoot, subpath, name, intent?, force?, confirmForce?, opId }` | 限域校验 + 幂等 `op_id`；`force` 须显式 `confirmForce: true` |
| `projects_check` | `bh-project check [--deep]` | `{ profileId, projectRoot, deep }` | 返回结构化诊断结果 |
| `cells_list` | `bh-project cell list` | `{ profileId, projectRoot }` | 返回完整 `CellDetail[]`（单次调用带齐全部字段） |
| `cells_create` | `bh-project cell create` | `{ profileId, projectRoot, parentCellId, name, intent, opId }` | 返回新建 `CellDetail` |
| `cells_enter` | `bh-project enter --cell` | `{ profileId, projectRoot, cellId }` | 返回 `EntryContext`（含 `handoff_text`、`damaged_records`、`warnings`） |
| `records_read` | `bh-project record-read` | `{ profileId, projectRoot, cellId, recordId, sha256 }` | 校验 `sha256`，损坏返回类型化 `DamagedRecord` 错误 |
| `records_save` | `bh-project record` | `{ profileId, projectRoot, cellId, text, handoff, expectedLastHandoff?, opId }` | 支持乐观锁 CAS；过期预期返回 `OpConflict` |
| `records_link` / `cells_set_capabilities` | `bh-project link` / `cell capabilities` | `{ profileId, projectRoot, cellId, ..., opId }` | 幂等写入并返回最新状态 |
| `requests_reconcile_link` | `bh-project operation` → `request link` | `{ profileId, projectRoot, cellId, requestId, linkOpId }` | 先查 `find_op`；仅 `ABSENT` 时以同一 `linkOpId` 补登记 |
| `core_now` | `bh-project request owner` → `bioharness-host now` | `{ profileId, projectRoot, cellId, requestId }` | **强制前置归属校验**，确保 Request 属于该 Cell 才调 Core |
| `run_start` / `run_continue` | `bh-receptor client start` / `continue` | `{ profileId, mode, projectRoot?, cellId?, conversationId?, requestId?, userMessage, route, thinking, saveT3? }` | **写前安全日志保护**；用户原话仅通过 JSON `stdin` 发送 |
| `run_interrupt` | `bh-receptor client interrupt` | `{ profileId, runId }` | 请求取消当前回合，Request 保持 `OPEN` |
| `run_events_subscribe` / `unsubscribe` | `bh-receptor client events` | `{ profileId, runId, lastEventId }` | Rust 维持流式读取并经 Tauri Event 推送给前端；取消订阅不中断远端运行；异常 EOF 发显式错误事件 |
| `ledger_get` | `bh-receptor client ledger` | `{ profileId, conversationId, afterSeq? }` | 返回权威历史事件与投影回合 |
| `source_read` / `evidence_preview` | `bh-receptor client source` / 有界校验读 | `{ profileId, anchor, offset, pageSize }` | 严格锚点与 SHA-256 校验，上限 64 MiB |
| `reconcile_get` / `reconcile_ack` | 本地 `safety_journal` | `{ profileId, expectedKey }` | 读取或解锁未确认写操作安全锁 |
| `ops_config_exec` / `ops_mod_exec` | `bh config` / `bh store` / `bh-mod` | `{ profileId, action, payload, secretStdin? }` | 单次调用无队列/无重试；`secretStdin` 仅写管道 `stdin` 后立即清零内存；异常退出返回 `MANAGER_OUTCOME_UNKNOWN` |

### 3.3 SSH 与本地进程执行安全规约（强制红线）

1. **可执行文件严格白名单**：Rust 仅允许启动 `ssh`（远端模式）或 `bh-project` / `bioharness-host` / `bh-receptor` / `bh` / `bh-mod` / `bh-hub`（Linux 本机模式）。远端模式若指定绝对路径，必须校验以 `/` 开头、不含 `..` 与控制字符、且路径末段文件名**精确匹配**白名单命令名。
2. **固定 OpenSSH 安全参数**：
   ```text
   ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -o ClearAllForwardings=yes -- <validated_host> <posix_quoted_remote_argv>
   ```
   * 远端每个参数独立执行 POSIX 单引号转义（`'` 替换为 `'\''`）；
   * **用户 Prompt、T3 正文与密钥严禁出现在命令行参数中**，必须通过子进程 `stdin` 管道以 JSON 或纯文本流写入后关闭 `stdin`。
3. **同宿主范围强制校验**：单次科研会话内 `Projects`、`Core`、`Receptor` 必须共用同一 `DesktopConnectionProfile` 的已验证宿主；严禁混用不同宿主的 `projectRoot` 与 `receptorUrl`。

### 3.4 本地持久化键空间（零明文凭据、零聊天内容）

Desktop 仅在系统应用数据目录（`AppData`）的受控存储中保存以下 5 类非秘密小数据：

| 存储键模板 | 内容 | 严禁写入的内容 |
|---|---|---|
| `bioharness-desktop:profiles:v1` | `DesktopConnectionProfile[]`（仅位置与路径引用） | 明文 Token、API Key、密码、私钥 |
| `bioharness-desktop:pointer:v1:{ownerTag}:{root}:{pid}:{cid}` | 最近一次不透明 `conversation_id` 字符串 | 聊天消息、工具入参/出参、科研正文 |
| `bioharness-desktop:chat:v1:{ownerTag}:{url}:{route}` | 普通 Chat 模式最近一次 `conversation_id` | 聊天消息 |
| `bioharness-desktop:owner-pending:v1:{ownerTag}:{url}:{tokenFile}` | 写前安全日志 `{ key, mode, projectRoot, cellId, conversationId }` | 用户 Prompt 原文、模型输出 |
| `bioharness-desktop:ui-prefs:v1` | 主题、侧栏宽度、快捷键偏好、默认档案 ID | 任何科学状态或缓存的证据内容 |

### 3.5 写前安全日志（Write-Ahead Safety Journal）与对账流

为防止“发往远端 Receptor 的 `start`/`continue` 已提交，但 SSH 在回包前断开，用户误以为失败并重复发送导致重复创建科学请求或重复计费”，`run_start` / `run_continue` 必须严格执行以下 5 步状态机：

1. **前置门禁**：检查当前宿主 `ownerSafetyKey`；若非空，立即拒绝新写请求并提示打开 `ReconcileDialog`（安全锁按**宿主 Owner 维度**生效，即使用户切换课题或 Cell 也不允许绕过）。
2. **范围预检**：Research 模式下先校验 `(projectRoot, cellId)` 归属合法，再生成本次唯一的 `idempotency_key`（UUID v4）。
3. **落盘安全日志**：在真正启动 `ssh` / `bh-receptor` 进程**之前**，将 `{ key, mode, projectRoot, cellId, conversationId }` 持久化至 `ownerSafetyKey`（不含用户 Prompt 原文）。
4. **执行与指针更新**：调用 `bh-receptor client start/continue --idempotency-key <key>`；仅当收到合法 `conversation_id` 与 `run_id` 且成功更新本地 `pointerKey` 后，才删除 `ownerSafetyKey`。
5. **异常进入对账态**：若步骤 4 发生超时、SSH 断连、非零退出或 JSON 解析失败，保留 `ownerSafetyKey` 不删；前端弹出 `ReconcileDialog`，由用户触发只读 `ledger_get` 核对结果后调用 `reconcile_ack(expectedKey)` 显式解锁。

### 3.6 Receptor SSE 事件投影规约

事件消费者必须严格按 `event.run_id === state.runId && event.seq > state.lastSeq` 去重过滤，并遵循以下精确映射：

| SSE 事件 `type` | 状态投影行为 |
|---|---|
| `run.started` | 记录 `conversationId`，重置 `ending = null` |
| `request.bound` | 绑定权威 `requestId` |
| `user.message` | 追加用户原文至消息列表 |
| `model.request` | `modelPending = true`，更新当前 `modelRoute` |
| `model.delta` | `modelPending = false`，增量追加至 `assistantText` |
| `model.response` | `modelPending = false` |
| `assistant.message` | `modelPending = false`，以权威最终文本覆写 `assistantText`（防流式重复） |
| `tool.result` | 按 `call_id` 新增或更新工具卡片（`name`、`server`、`ok\|error`、脱敏 `resultRef`） |
| `delegate.status` / `delegate.result` | 按 `operation_id` 更新委托子任务角色、状态、活跃工具与 `source_ref` |
| `core.state` | 更新 `phase`、`nextAction`、`requestId`（仅采信 Owner 显式返回字段） |
| `link.pending` | 展示 `LINK_PENDING` 对账横幅并保存 `link_op_id` |
| `hook.result` | 当 `outcome === "HOOK_FAILED"` 时原文展示钩子错误横幅 |
| `stop.no_progress` | `modelPending = false`，`waitingKind = "NO_PROGRESS"`，展示无进展横幅 |
| `run.ended` | `modelPending = false`，记录 `ending = { reason, requestOpen: bool \| null }`；`null` 必须渲染为 `UNKNOWN` |
| `error` | `modelPending = false`，置顶展示 `error.message` |
| **流异常 EOF（未收到 `run.ended`）** | **绝不静默当成成功**；置为「连接已断开（可续传）」，提示以 `Last-Event-ID = lastSeq` 重新订阅或刷新 Ledger |

---

## 4. 无服务器本地开发沙箱与自动化测试（GitHub 协同指南）

外部开发者无需访问任何内部科研服务器。仓库内置 `sandbox/` 目录，支持在任意装有 `Rust`、`Node.js 20+`、`uv` 与 `Docker`（可选）的开发机上一键运行完整联调与测试：

### 4.1 本地沙箱构成（`sandbox/`）

1. **标准 Owner 栈容器（`sandbox/docker-compose.yml`）**：
   * 轻量 Ubuntu + `sshd` 容器，监听本机回环 SSH 端口（如 `localhost:2222`），内置一次性本地测试 Ed25519 密钥对与预生成 `known_hosts` 片段；
   * 容器内通过 `uv` 安装版本锁定的公开 `BioHarness-Core`、`BioHarness-Projects`、`BioHarness-Modules`（含 `Receptor` 与 `Hub`）；
   * 自动生成标准合成多 Cell 课题夹具（含正常 T3/Handoff、1 条预置损坏记录 `DamagedRecord`、1 个只读故障开关目录）及本地 `0600` 测试 Token 文件；
   * 容器内后台运行 Loopback `bh-receptor serve`，默认加载**确定性 `FunctionModel` 驱动**（零 API Key 即可复现正常交付、工具报错、`LINK_PENDING`、`NO_PROGRESS`、`HOOK_FAILED`、`INTERRUPTED` 全部 6 种分支），亦支持开发者在 `.env.local` 填入自有模型 Key（BYOK）。
2. **无 Docker 降级模式（Linux / WSL2 本机）**：提供 `sandbox/bootstrap-local.sh`，直接在本机临时目录初始化隔离 venv 与合成课题，以 `transportMode: "local"` 模式运行。

### 4.2 强制自动化测试矩阵（PR 合入必过）

| 测试层 | 工具栈 | 必覆盖用例 |
|---|---|---|
| **Rust 单元与安全测试** | `cargo test` | 白名单命令拒绝非法程序、路径穿越 `..` 拦截、POSIX 单引号转义防注入、非回环 `receptorUrl` 拒绝、未知连接字段（防 Token 误存）Fail-Closed、写前安全日志与 `reconcile_ack` 键匹配校验 |
| **SSH / CLI 合约集成测试** | `cargo test --features sandbox-e2e`（连本地 Docker `sshd`） | 真实 `bh-project` 发现/创建/提升/进 Cell/写 T3/CAS 冲突/读损坏记录；真实 `bioharness-host now` 归属前置拦截；真实 `bh-receptor client` 启动/续接/中断/SSE 提前 EOF 续传/`Last-Event-ID` 去重 |
| **共享组件与前端单测** | `vitest` + Testing Library | `shared-ui` 纯展示组件快照与交互测试、事件投影 reducer 边界用例、5 大弹窗校验、`ReconcileDialog` 解锁流 |
| **静态边界与脱敏门禁** | GitHub Actions CI | 零私有主机名/绝对路径/凭据扫描；AST 检查 `shared-ui` 零 `fetch`/`@tauri-apps/*` 导入、Desktop 零 `BioHarness-Web` 导入；`tauri.conf.json` 与 `capabilities/default.json` 最小权限校验 |

---

## 5. 分阶段交付路线（D0–D3）与验收定义（DoD）

| 阶段 | 核心交付物 | 阶段完成定义（Definition of Done） |
|---|---|---|
| **D0：立项、Tauri v2 骨架与沙箱闭环** | 初始化 `BioHarness-Desktop` 仓库；完成 Tauri v2 最小权限骨架、`profile.rs`/`transport.rs`/`safety_journal.rs` 核心桥接、接入 `owner-contracts` 与 `shared-ui`、搭建 `sandbox/` 本地 Docker `sshd` 环回环境与 GitHub Actions CI。 | 外部开发者 `git clone` 后 10 分钟内可在本地跑通 `cargo test` + `npm test` + 连接本地沙箱容器完成 `host_probe`；CI 全绿。 |
| **D1：组织、对话与幂等安全闭环** | 完整落地 Onboarding & 多宿主连接管理、左栏课题/Cell 树、右栏 Cell 检查器、对话 Tab（Research/Chat 双模式、流式渲染、工具/委托卡片、四大横幅）、`CreateProject`/`CreateCell`/`WriteRecord`/`RecordViewer`/`Reconcile` 五大弹窗与 `LINK_PENDING` 对账。 | 本地沙箱 E2E 覆盖全部 14 步核心旅程中的组织与对话链路；只读 `project.db` 故障注入与 SSH 中断对账测试 100% 通过。 |
| **D2：科学工作流、证据预览与能力目录** | 装配 `shared-ui` 落地组织画布（含 `G42` 诚实占位）、科学工作流（主线 + Plan DAG + 非阻塞评审 + 交付披露）、多模态有界证据预览（三元完整性条 + Drift 告警）、执行轨迹观测器、能力目录及 `bh-receptor client source` 载荷查看。 | 篡改测试文件触发 Drift 告警测试通过；PDF/HTML 注入脚本隔离测试通过；`G20`/`G42` 缺口诚实占位测试通过。 |
| **D3：运维设置中心与跨平台签名分发** | 落地 Settings 全宽视图（`bh config` 经 `stdin` 密管路由、`bh store`/`bh-mod` 单次直调与 `MANAGER_OUTCOME_UNKNOWN` 恢复、`bh doctor` 脱敏诊断包）；配置 GitHub Actions Windows（MSI/NSIS）、macOS（DMG/Universal）与 Linux（AppImage/DEB）自动打包、SHA-256 校验清单与签名发布。 | 被强杀 `bh-mod` 故障注入测试通过；三大桌面平台安装包构建通过且真机启动连接无阻塞缺陷。 |
