# BioHarness Desktop v0.4.0｜实机审计与协作修复方案

2026-12-30 · 给桌面端、Projects、Receptor、Integration 维护者

> [既有 v0.4 工作台纠偏方案](PLAN-v04-workbench-remediation.md) 的实机证据与协作验收补编。安装版为 v0.4.0；本次提交时远端 main 已包含 v0.5 的 #67，尚未对 v0.5 安装版重做本报告所列全部实测。本文使用合成测试案例，省略内部宿主标识、私人路径、供应商实例名、实际 Request/Conversation/Run 标识和凭据，精确证据由测试方留存。部署快照仅代表采样时刻，不作为固定配置或能力白名单。

## 结论

桌面端当前的首要瓶颈不是换主题，而是**工作台状态、打包契约与远程连接模式没有闭环**。首次实机审计时 Windows v0.4.0 可启动和浏览项目，但本机路由尚未配置；文件树调用失败、切换视图丢失未发送草稿、空闲界面错误宣称执行中/断线。第二次独立 Project 真实 API 实操已补充在第 8 节：模型网关上游明确拒绝当前客户端，普通对话作用域错误、真实科研续轮旧状态串入、设置切换丢历史均已复现。现役远程宿主已有正式能力可复用，不应要求远程用户再配置本机模型或新增第二个后端。

建议在已有 `docs/specs/PLAN-v04-workbench-remediation.md` 上增加本次验收结果，不另起平行路线。**#67 已合并，负责 Demo 视觉对齐；#57 负责提交 intent、回执与幂等；#68 为最小状态投影修复（OPEN、需解冲突）；包契约、跨视图会话与远程 attach 分开收敛。**

## 1. 证据与范围

- 实机：Windows 已安装 BioHarness 0.4.0（Tauri 2.13.1，x86_64），实际安装版，不是旧 preview。
- 首次实机操作：启动 → 研究分支 → 模型设置 → 宿主连接 → 模块设置 → Core 诊断 → 分屏 → 研究画布 → 返回对话 → 项目文件 → 证据抽屉 → 执行与工具 → 临时草稿切视图。通过真实应用 UI Automation 点击和读回。未推送科研任务、未填写模型 key、未创建或删除科研数据。
- 代码基线：远端 main `115c638b3f0b982b1bbaaec6326cba0fd93c3857`（#63 2026-12-30 合并），不是本地旧 checkout；#67 `feat/v05-demo-alignment` 在首次审计时开放，现已合并；#57 submission intent/idempotency 仍为 Draft。
- 现役远程宿主的部署、公开 CLI 帮助、认证 Receptor info/只读接口、现有候选分支另行核验。所有项目回归在授权 Linux CI 隔离环境执行。
- 设计参考 HTML 已找到并核对结构与哈希；另一次本机独立浏览器渲染启动超时，本次视觉对 Delta 以实装截图与 HTML/PRD 源内容为依据。

## 2. 真机问题清单（优先级与验收）

| 优先级 | 状态 | 问题/实证 | 处理与验收 |
|---|---|---|---|
| P0 | 已复现 | 初始空分支：未受理（无 run.started）却显示“执行中”“连接已断开（可续传）”；用户尚未发问。 | 区分待发起/等待受理/已受理/读取中/事件流未收尾/回执未知/技术结束；无 run 不提示断线。三层状态独立，不把技术结束当科研交付。 |
| P0 | 已复现 | 输入未发送的临时草稿，切到分屏再返回：输入值消失（两次读取长度均为0）。 | 所有工作台视图使用同一 scoped 会话控制器，草稿按宿主/项目/分支/会话保存；切设置、画布、分屏不得销毁投影、草稿或远端任务。 |
| P0 | 已复现 | 右栏项目文件报 `No such option: --offset`；文件树无法读取。 | 修发行包的依赖 pin 与原生 CLI 合同探针。有分页能力才传 offset；老版本仅可显式提供有界首屏，不能假装完整。通过 0/非0 偏移、多页、空目录、不可读目录、完整文件和截断回归。 |
| P0 | 已复现+源核查 | “本机引擎就绪”，但本机 Receptor 未运行、路由未配置；发送钮禁用。在宿主设置里可选 SSH，实际对话仍要求本机路由。 | 将 Local 与连接已有远端宿主作为独立连接模式。按 profile 发现能力，连接现役远程宿主后使用其已有授权模型与 Receptor，远端不依赖本机启动/模型 key。 |
| P0 | 源核查＋第二轮复现 | 续写仅更新 runId，旧 ending/状态可能残留；第二轮已真实出现“等待新轮事件流”却显示上一轮 FAILED。实际 dev18 public Ledger 的 seq 跨两轮连续 1–46，不能一律假设每轮从 1 开始；单轮流的 cursor 契约仍需单独验证。 | 以 run/作用域区分历史回执与当次状态；按 owner 明示的游标语义测试两轮、重复帧、乱序帧、断流再接与最终消息替换。 |
| P0 | 源核查 | 按当前组件 mounted 判断事件有效性；切项目/分支/会话时旧 run 回调可能写到新作用域。普通会话 root 空时被拒，部分请求传入科学作用域。 | 作用域以 profile/project/cell/conversation/run 全键标识；generation guard，拒绝旧帧污染；普通 chat 无 project_root/cell_scope。禁止靠客户端猜分支归属。 |
| P0 | 源核查 | 本机 Receptor 复用只查 running/url/tokenFile，不核对 workspace/当前 profile；ledger 恢复后即使 lastRunState 是 RUNNING 也设为 idle，无法继续读取/请求中断。 | 真实宿主状态和 canonical scope 匹配后才复用；历史运行须使用 owner 状态恢复 read/interrupt 控件，不新发 run。 |
| P0 | 源核查 | 键盘 Ctrl+Enter 可绕过禁用发送钮触发 send；相同文本被作为跨提交幂等键；未知受理可能重复或吞提交。 | 与 #57 对齐：单个用户 intent 持久化，busy guard 覆盖按钮与键盘，owner 回执重查，同 intent 才重试，未知写入不盲目重发；没有 receipt 契约不假实现。 |
| P1 | 已复现+源核查 | 切换分屏出现瞬时假“先打开项目”，随后才恢复；项目/任务加载无条件清空当前数据。 | 区分 refreshing 与真正无数据；保留上次有效投影，确认 owner 结果后原子替换；目标加载失败可重试，不串作用域。 |
| P1 | 实机观察 | 初始界面出现多个调试式横幅、原始事件码、长说明文字；打开项目按钮断行，右栏资源不足。 | 按 Demo 优先级整理；正常时突出工作台输入/会话，状态异常才展开；技术原文、原始 ID 和四类诚实状态仍保留在详情/证据中。 |
| P1 | 源核查 | 固定读取前12个 Cell detail、内存仅最近20会话；文件截断无分页入口。 | 不用隐藏硬限制代替完整 owner 分页。使用公开分页/游标、显示加载状态与完整性；owner 未提供完整会话恢复时明确不可用。 |
| P1 | 实机+源核查 | 证据抽屉可打开并诚实显示无记录（正确），但缺标准对话框焦点管理；右栏“研究实况”主要是摘要。 | 保留真实证据空态；单抽屉、Esc 关闭、焦点还给原触发点；按授权展示 Core now/审查/计划、文件、工具、算力。 |
| P2 | 启动观察 | CLI 子进程可能短暂出现独立控制台窗口。 | 在普通用户启动路径复核（本次为远程 AgentDock 启动）；若稳定复现，Windows Rust bridge 使用适当无窗口启动策略，保留 stderr/退出码，不隐藏真实错误。 |

### 源码定位（#63 基线；合并前复核 #67/#57 diff）

- `apps/desktop/src/ConversationWorkbench.tsx`：约 157–165 resetKey；238–266 follow；275–331 send/continue；498–506 Ctrl+Enter。
- `apps/desktop/src/conversationView.ts`：约 119–129 去重；510–514 ledger 回放游标；状态投影与断流提示。实际 dev18 Ledger 本次为会话内连续 seq，须分别按 owner 的流和 ledger 契约核验。
- `apps/desktop/src/App.tsx`：约 307–339 设置视图；376、499 Cell detail 上限；474–479 loadProject 清空；663–738 分支/会话作用域；899–935 各视图独立渲染。
- `crates/desktop-bridge/src/owner.rs`：约 1269–1278 file list 与 1300–1310 file read 无条件传 `--offset`。
- `scripts/build-engine.ps1`：约 65–83 仅合成 name/version dist-info，不记录源码 SHA；131–135 只查根级 --help。Desktop handoff 指定的 Projects 2dbde84@0.1.0 实际具备 --offset，已装包同名版本缺失，表明 staged source/打包产物精确身份没有锁定。
- `src-tauri/src/lib.rs`：约 817 跨平台 root 绝对路径判断；1544–1551 local Receptor 拒绝 SSH transport；`ConversationWorkbench.tsx` 约 167–235、289、346–375 本机启动/恢复路径。
- `EvidenceDrawer` 约 38–61；`ResearchRail` 约 115–184/288。

## 3. UI 设计：有原型，按原型收敛

| 资源 | 用途 |
|---|---|
| `bioharness-web-homepage-final.html`，2026-12-27，135,542 B，SHA256 前8位 4869EF13 | 主页 v5：单层工作台、项目→分支→会话树、三类视图、聊天 Composer、右侧资源面板。 |
| `bioharness-web-demo-v7-full.html`，2026-12-27，75,442 B，SHA256 前8位 A3D9E120 | v7：全宽设置中心、模型与候选、模块/Skill/工具/知识、证据抽屉、真实故障状态。 |
| `bioharness_ui_v5_stylekit.html`，2026-12-13，147,010 B，SHA256 前8位 2FA36623 | 原始 StyleKit，统一 light/dark、背景、状态色、系统字体、圆角 6/8px。 |
| 《BioHarness-Web与桌面端产品需求文档(含接口参数与数据对象设计)》V2.0（12-17） | 最新双端独立口径：Desktop 独立消费原生 owner，Web 独立 BFF。历史 V1.0 “优先复用 Web”不作正式架构。 |

### 一套界面，三种视图，不是三套应用

- 顶栏：工作台、分屏、画布、设置；右端只保留当前宿主/连接的明确状态、主题和必要动作。连接状态不能以已存在 CLI 可执行文件替代 Receptor 可用性。
- 左栏：明确项目→分支→研究/会话树；最近与归档、恢复、搜索；新科研与普通会话的作用域明确。默认开启项目权威入口，不能用 `cells[0]` 猜入口。
- 中栏：一条共享会话/草稿状态；主输入优先，Enter/Shift+Enter/Ctrl+Enter 行为遵循 PRD 并处理中文 IME；发送失败保留草稿、已受理后才清理相应意图；可复制、定位与继续阅读。
- 右栏：按 v5 设计为研究实况/项目文件/执行与工具/算力等资源；缺权限和未提供与空数据明确区别。文件读取使用 owner 真实权限边界。
- 设置：按 v7 侧栏分类、宽屏合理 max width 与窄窗抽屉布局；模型路由、主候选、Fallback、技能/模块、MCP、记忆/知识均只向用户暴露真实 owner 能力。避免超长输入框、重复大标题、无意义全屏空白。
- 证据：单个可调整/收起的抽屉；技术、执行、科学三层状态在需要时展开；用真实 owner 证据、请求 ID、验签结论，未提供内容不生成占位。
- 交互指南：可缩窄的三栏、焦点/Tab/Esc、中文 IME、键盘动作、草稿无损、状态保持、长任务恢复、不应依赖鼠标专属动作。
- 原型只是设计依据，**不得复制模拟 JS 状态、假请求、虚构日志或假成功的模型/工作流入口**。

## 4. 后端现状与版本兼容

| 组件 | Win v0.4.0 随包 | 授权远程宿主（审计时现役） | 桌面处理 |
|---|---|---|---|
| Core | 0.2.1 | 0.2.1（e554fcb） | 仅公开 owner API 管理科学状态，不能用传输状态代替。 |
| Scientific Review | 0.9.3 | 0.9.2 | 不以“版本越新越兼容”推断；以真实功能/结果 schema 做适配。 |
| Projects | 0.1.0 | 0.1.1（abc4d535） | Win list/read 无 offset（默认 cap 500 / 262144）；现役远程宿主原生 `--path --limit --offset`、`--max-bytes --offset`。重打经过验收的 bundle，完整性与游标如实呈现。 |
| Integration / Hub | 0.4.10 | 0.4.12（6f9e1b96），Process Advisor 0.1.1 | Hub/MCP 走宿主公开能力；记录安装/授权/可调用三层，不能单靠静态表。 |
| Receptor | 0.1.0.dev18 | 0.1.0.dev19（旧独立 runtime，84e77c1） | 现役远程宿主认证 info 实测 8 routes，并支持 chat/research/subagents/T3/SSE/ledger/interrupt/cell-entry/activation/candidates；现役 `/v1/runs`、`/v1/intake/receipt` 为404。Win dev18 反而有 runs CLI；按真实 feature 而非版本号。 |
| Model API | 0.3.1 | 由实际 owner/profile 管理 | 信任宿主候选能力与路由，不向 renderer 复制密钥。 |

在现役远程宿主通过只读认证 Receptor info、原生 CLI 帮助及公开接口检查，确认 SSE/ledger、已知会话 start/continue/interrupt、Projects 文件/分类属于第一批可接入契约；本次未对现役宿主提交/中断科研运行。统一 MCP 网关使用现有授权仅执行 initialize/list_tools：57 项、57 个唯一工具（Core 5 + Hub 52，firecrawl_scrape 已可发现）；Hub 三档授权目录实测 production 52、receptor 36、public-edge 12 项唯一工具。该结果证明目录完整，不代替单个工具的真实调用验收。Owner API 的 `conversation_id`、`run_id`、`Last-Event-ID`/游标和 Core 科学回执各有不同作用，不能互相取代。

已合并但未切换到现役 Receptor/runtime 的主线（1f5257f）包含 #279 runs、#280 Hub generation reload、#281 Direct SSH、#283 Phase A、#284 参数/接口公开。正在推进的 OR-Tools、Legion、Scientific Graph / RSI、Receptor dev20 / Process Advisor、M4/M5 等候选，必须按“候选/已合并待部署/现役/授权可调用”显示，不能提前发布为可用。

### 远程接入（正式架构既有能力，补桌面缺口）

1. Settings 提供 **本机模式** 与 **连接已有 BH 宿主**。Remote profile 采用已有 SSH/AgentDock 或受权 loopback HTTP/SSE over SSH；由既有 owner 配置和授权进行连接，凭据留在安全的宿主/bridge，renderer 仅获得 profile handle。不能复制生产 key，更不能新增公网暴露端口。
2. SSH 已有安全 argv + JSON stdin 桥接能力；新增 remote attach/endpoint profile 与认证 info 的能力发现，在 remote 宿主上定位权威项目根。不要把本机 Windows 路径传作 Linux root；采用 owner-aware 路径验证、已验证 host key、受权 CLI 路径。
3. Workbench 的 adopt/history/ensureService/send/interrupt/resume 必须全部解析同一 profile 和 route。仅本机模式允许本机 sidecar 与本机模型配置；remote 模式不执行本机 Receptor 启动逻辑。
4. 已知 owner 会话的实时 start/continue/SSE/ledger/interrupt 可以优先接通。远程完整会话目录与接管等 #279 正式部署且探针通过后开放；未知受理回执、source 读取按真正公开合同开放。
5. 闭环语义：发送 → intent → owner acceptance → scoped run → 事件读取/恢复 → 独立科学回执。断流只影响读取，不取消远程任务；用户主动 Stop 先显示“已请求中断”，直至 owner 确认。
6. 模块能力从 Workspace/Cell 当前授权和发现结果得出。现役远程宿主 Manager 实测 20 release records/15 unique modules，未指定 scope 时 enabled/callable 为 unknown；不能因此显示15个可调用绿灯。Team/Swarm 等根据 request-scoped attestation 和真实 dispatch event 展示，不以静态 info 猜测。

## 5. 合作者分工与 PR 路线

| 顺序 | 责任 | 范围与合并条件 |
|---|---|---|
| A | Desktop（本轮最小修复） | 空闲/断流/受理未知的展示状态投影；保留科学三层口径，回归不触碰 backend/提交。 |
| B | Desktop release + Projects | 修 `--offset` 漂移。固定 upstream SHA/wheel hash/包内 manifest 与 capability probe；Linux 对发行候选的真实原生 CLI 进行契约验收。不能只装一个新 exe 覆盖现役客户端。 |
| C | Desktop + Receptor（#57 接续） | 共用会话控制器、draft persistence、run_id/seq、作用域/并发保护、跨模式恢复；提交 intent/receipt 和键盘重入归 #57。 |
| D | Desktop + Integration/Receptor | 实现 remote attach；不改 Core，不依赖 Web BFF，不创建第二科学账本或模型循环。按正式公开能力接入，待候选真实发布再扩充。 |
| E | Desktop UI（#67 接续） | 从 v5 主页 + v7 设置/证据做视觉、导航、布局、可访问性收敛；不得把已复现 P0 当作视觉问题覆盖。 |
| F | 发布维护者 | 授权隔离 Linux 回归 → 独立审核 → 真实打包版本验收；更新既有 plan/todo/发行 manifest。Win/Mac 只做用户手动体验，禁止本地项目自动化测试。 |

## 6. 验收门槛

- 0 条研究记录的新项目能进入编辑，普通会话与科学会话分离；本地未配置和远端可用状态不混淆。
- 同一未发送草稿在对话/分屏/画布/设置间保持；切项目后旧回调不得写入新项目。至少两连续轮，按 owner 实际 cursor/seq 合同测试重连、重复帧、最终消息去重和异常回执，不自造计数规则。
- 已知远端合法项目使用授权的远程宿主，完成启动、继续、流式、断流恢复、停止确认和 Core 回执核验。不得触碰现有科研项目作写入验收；在隔离测试项目进行。
- 发行包内公开命令与 bridge 完全一致，Projects 分页和 file read 完整性可核验，真实 permission/error 情况不被吞。
- 未提供/未授权/未配置/连接失败/刷新中/就绪的状态分别真实呈现；不可用按钮给出解除路径，不制造虚假模块或虚拟科研结果。
- 1366×768、宽屏、高 DPI、浅深主题；输入区域实际可达，窄窗可收叠，所有按钮有标签/焦点，证据抽屉可键盘关闭并恢复焦点。
- 保持项目治理：所有项目测试、集成与候选发行验收在授权 Linux CI 宿主；不修改生产配置和运行中科研任务，不放宽权限，不复制密钥，不改 Web BFF/权威结构，不新增任意执行时限或隐藏参数。

## 7. 首次审计交付边界

实机已关闭本轮启动的实例；临时草稿未提交，回访确认空。远程宿主的现役服务未重启、未升级、未改权限。HTML Demo 源内容已核对，独立渲染尝试超时。Windows 端由于本机 Receptor 未配置，**未发送临时科研请求，也未宣称真实流式端到端验证通过**。跨轮竞态及远程 attach 缺口来自真实主线源码核查，后续必须按上述隔离 owner 契约验收。

### 最小 PR（首次审计已提交）

- [#68 · 首屏未发起与真实读流未收尾提示（窄修复）](https://github.com/mumu-140/BioHarness-Desktop/pull/68)，HEAD `a00f515b77fbce5ca820d10fa394803237db8931`，base `115c638`；PR OPEN、非 Draft、未合并、未部署。随后四项 GitHub 检查通过，但 #67 合并后与 main 冲突；需重新收敛及复验。
- 仅改动三份 TS 源码/测试及既有 tasks/todo 验收回执；不碰 backend、提交和运行生命周期。无 run 的 untouched/starting/uncertain admission 区分，只有实际 stalled 的读流才呈现未收尾提示。
- 授权隔离 Linux 精确投影测试 20/20；完整 pnpm gate：189/189（owner-contracts 64、shared-ui 41、desktop 84），typecheck、lint、boundary、floor guard、sanitize 全通过。独立 backend 复审 PASS，worktree 干净。
- 独立审阅发现后将 PR 收窄以避免与 #57 并发冲突；旧 run receipt/ending、跨轮 seq、未知 ACK、草稿及跨作用域会话生命周期仍是明确 P0，交后续共享控制器与 #57，不能以 #68 关闭这些问题。

## 8. 第二轮｜2026-12-30 真实 API 与独立 Project 实机补充验收

### 8.1 隔离与实际 API

- 仍使用 Windows 安装版 0.4.0；通过真实“打开项目文件夹 → 初始化为 Project”创建独立测试根 `<isolated-test-project>`，只有合成数学问题与无害 README，不借用现有科研项目。
- Magpie 现役 v0.1.7899，loopback API `/v1`（具体端口由实际 profile 决定）。仅为验收创建专用短期 Key（短有效期、单模型、独立用户授权测试预算；不作为科学任务执行上限），明确禁止该 Key 的 MCP、admin、library、memory、usage、issuer 权限。Key 在 Windows 同一进程直接进入密码输入框，不经过对话输出、剪贴板或科研文件。
- 以原生模型设置分别测试 `openai` 与 `openai-responses`；两次均收到 `UNREVIEWED / ReviewOutputInvalid`，专用 key usage 从 466 到 932 tokens，证明请求到达网关，不证明正常模型输出或结构化科学评审成功。
- 临时保存测试路由以验证工作台交互，原生启动 Receptor 只监听 loopback，确认 serve command 绑定独立测试根，无原科研项目、Direct/Hub/远程执行配置，无 `BIOHARNESS_STATE` override。

**决定性阻塞不是 key 无效，也不是单纯结构化 schema 错误。** 两轮科研对话 owner Ledger 的四条 `model.delta` 全部相同，上游普通文本明确返回“本站仅限主流 Coding 客户端/CLI 使用……当前客户端不支持。” 因此本次选定 Magpie 路由不授权 BioHarness 客户端。已检查模型目录，当前仅有该受限供应商入口，未找到另一个明确授权通用自定义客户端的独立供应商。不得伪装客户端或绕过限制；尚需一个明确允许 BioHarness 通用 API 调用的路由，才能完成正常模型回复及科学交付验收。

### 8.2 实机验收结果与 Owner 证据

| 操作 | 实际结果 | 裁决 |
|---|---|---|
| 创建空项目 / 权威入口分支 | 原生 UI 初始化成功，测试根和分支正确 | PASS |
| 配置测试模型并启动本机 Receptor | 路由保存、独立 loopback service 启动成功 | PASS（服务启动，不等于模型/评审成功） |
| 模型连接探针（两协议） | 真实网关调用；返回上游客户端拒绝文本，评审为 ReviewOutputInvalid | BLOCKED（上游授权限制） |
| 普通 Chat 发送 | UI 显示“Chat · 无科学范围”，实际提交被拒“chat 轮次不接受项目范围：普通对话不绑定分支” | P0 实机确认，Desktop 不应传科学 projectRoot/cell scope |
| 研究 R1（合成 A+B） | run.started → request.bound → 25 events，13/13 owner operations SUCCEEDED；两次 model.request/delta/response，tools=0，stop.no_progress，run.ended FAILED | 真实 transport/owner hook 走通；无正常模型输出、无科学计划或交付 |
| 研究 R2（明确允许当前 Project 的 science_plan/owner 工作流） | 同一 conversation、同一科学 Request、新 run；21 events，12/12 owner operations SUCCEEDED；两次 model.response tools=0，仍返回同一拒绝文本 | 真实 continue 成功；上游仍阻塞，非重复同一 intent |
| R2 进行中 UI | 正在实时读新轮事件流，却同时显示上一轮“技术结束：FAILED” | P0 已复现：混淆历史 run 状态与当前 run 生命周期 |
| 两轮 owner Ledger | 不同 run（R1/R2），相同 conversation 与 scientific Request（原始标识由测试方留存）；46 条可读事件，seq 1–46 连续；无 assistant.message | 同一会话、Request 绑定及续轮成立；不能假设 seq 按每轮重启 |
| Core now | phase=NEEDS_PLAN, action=SUBMIT_PLAN, must_not_stop=true；两个技术 run FAILED、科学 Request OPEN | Core no-progress 保护正确；不存在 DELIVERED 科学结果 |
| 设置→对话工作台 | 切换前 R1/R2 文本及绑定 Request 可见，切回后中央对话与绑定状态全消失，提示“这一支还没有对话”；左侧记录仍存在且可进入 OPEN/NEEDS_PLAN 详情 | P0 已复现：统一会话控制器、恢复 owner 历史和当前 Request |
| 独立项目文件树 | 再次报 `No such option: --offset`，不仅发生在历史项目 | P0 契约漂移稳定复现 |

R1 的测试提示曾笼统禁止工具，可能阻止 Core 必需的计划提交，因此 R2 改为明确允许当前 Project 内正式 Core 工具、禁止外部工具与目录。R2 仍收到与 R1 完全一致的上游拒绝文本，这排除了本次仅因提示限制工具而没有科学进展的解释。不能用模型探针的 token 计费代替模型质量或成功的 tool invocation 验收。

### 8.3 新增精确整改项（与 #67/#57/#68 协同）

1. **P0：普通 Chat 的作用域。** `ConversationWorkbench.tsx` 发送 mode=chat 时只传聊天所需字段，不把已选 projectRoot/cell 作为科研 scope。后端的拒绝是正确契约，不能放宽 owner。
2. **P0：运行/回执投影。** 新一轮读流起始即显示本轮等待/受理/读取状态，旧 run 的 ending 必须由历史记录自身承载；不允许新 follow 与旧 FAILED 同时冒充本轮结果。
3. **P0：切视图和恢复。** 保留选中 conversation/request、胶合真实 owner Ledger；设置页退出、画布/分屏、重新打开 Project 后应恢复既有对话、草稿和 Request，不能提示虚假空分支。
4. **P0：API 连通/正常回复/评审能力分三层。** 当前 `test_local_model_config` 通过 Core advisor live probe 进行判定，UI 仅给“连接失败”，无法分辨正常网络传输与模型网关的拒绝文本。应显示脱敏错误类型、模型 transport state、是否返回可用模型内容、结构化输出验证和 owner 评审状态。对明确上游客户端限制应提示换成授权通用 API 路由，禁止把其拒绝当作正常模型生成。
5. **P1：准确显示 no-progress。** `conversationView.ts` 读取 `stop.no_progress.data.detail`，本次 owner 实际发的是 `{phase, reason}`。应显示 Receptor 因“research remains open without observed progress”安全终止、Core 仍 `NEEDS_PLAN`，不把模型 delta 或技术结束当作最终科学答复。
6. **P0：发行包测试。** 新 Project 再现旧 `--offset` 错误，必须以已验包内实际 CLI 合同而非版本号校验 release。
7. **计划状态更新：** #67 已合并，最新 Desktop main `c4058810`；#68 四路 GitHub checks 已通过，但 #67 后出现合并冲突，须隔离收敛并复验再合；#57 仍 Draft，Receptor 精确 intake receipt 配套仍缺。此次补验不修改 PR、源码或 远程生产服务。

### 8.4 关闭与后续

- 专用 key 最终独立使用统计为 2,330 tokens（仅代表此次请求使用量）；已执行撤销，精确 scoped lookup 确认 key 不存在，未接触任何已有凭据。
- 两次 research run 均确认终态 FAILED 后，通过原生 UI 停止本次独立 Receptor，关闭本次启动的应用。按创建时间、文件长度和路由内容精确核验后，仅移除本次临时 `api-key` 与 `model-routes.toml`，恢复最初未配置状态；保留测试 Project 和完整 owner Ledger/Project 证据，不删除其他项目。
- Windows 只执行人工 UI 操作及原生只读 owner 核验，未运行项目自动化测试；未修改远程正式服务、未动真实科研任务。
- 下一轮需要由用户提供或配置**明确授权支持通用 OpenAI/Responses API 自定义客户端的独立供应商路由**，随后使用新的短期测试 key 和隔离项目完成真正正常回复、结构化科学计划/评审、连续对话、重连/恢复和版本契约验收。

## 9. 实施接力状态（#69/#68 收敛及 P0 候选）

以下是本轮实施记录；上文保留实机试验时点，不用后续源码改动追认旧包为通过。

- #69（审计和协作规划）：四项 CI 在精确 HEAD `7ea24a9` 通过后 squash 合并 `2c30106`。
- #68（首屏状态投影）：只解决 `tasks/todo.md` 冲突，保留 #67/#69 台账与原 #68 修复；单独修正 ACK-only 不等于 `run.started`。71 本地 `pnpm gate` 190/190，独立审核通过；新 HEAD `c17534e` 四项 CI 通过后 squash `021d4b1`，main 树与审核候选完全一致。
- 本轮工作台 P0：不销毁会话工作台；区分项目/分支/模式/会话作用域与当前 run；普通 Chat 只传 chat 所需字段；同项目刷新保留数据；新 run 的受理与真实事件、终态独立；依据 owner 单调 seq 接续；过期回调不得污染新作用域；键盘/按钮使用同一提交门闩，未确认写入阻断重发；SSH 不借用本机启动、模型配置或诊断。
- 独立 Projects 文件候选（未合并）：历史 CLI 实测 `--offset 0` 返回 rc=2/No such option，省略该参数首屏可用；71 现役 Projects 0.1.1 原生合成项目实测现代分页、二进制 null 文本、整文件 SHA 与空文件。候选保留真实 owner 游标、完整度、SHA 和独立字节窗口；旧版仅提供首屏。71 `pnpm gate && pnpm build` 194/194 前端通过；Rust/Tauri、Clippy 与安装包仍待验，不能发布该候选。71 未具备可信 Rust 工具链及缓存，不绕过 TLS、不在生产宿主安装依赖。
- 最终工作台候选在 71 完整 `pnpm gate && pnpm build` 248/248（64/41/143，28 个前端测试文件，sanitize 187 个文件、floor/boundary/typecheck/lint 通过）。交叉审核通过；补充取消旧研究详情并行发送器、混合启动待 owner 合同、全量归属核验与 UNKNOWN 显示。本地文件候选提交 `eee93db` 保留，未推送。此轮未重打安装包。
- 未关闭：#57 的持久 intent 与精确 receipt/查询/恢复；重启后未知受理不能声称精确恢复；未授权远端 Receptor attach 与模块/路由发现；本机 sidecar 状态显式 dispatch identity、owner 原子启动/拒绝重绑，及 model transport/有效内容/科学评审的结构化诊断；无 Project 的普通 Chat 启动目录合同；实际 v0.5+ 安装包的 Windows 原生 UI、连续两轮正常模型输出、端到端断流/中断/重连验收。没有正常模型输出的试验仍是失败/阻塞，禁止升格为科研成功。
- 所有本轮本地 CI 在 71 隔离 worktree 执行，不更改生产 checkout、运行中服务、模型训练或科研任务；自动 GitHub checks 不替代本地主门禁。
