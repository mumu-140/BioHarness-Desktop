# BioHarness-Desktop v0.4 纠偏改造方案与后端稳定接口对齐清单

> **定位**：面向 `BioHarness-Desktop` 协作者的直接可执行改造规格书（基于 `main` `064fb9c` / `v0.3.0` 真机走查与源码审计，对齐 `v5/v7` 定稿原型规格与 2026-12-28 上游三大后端仓库最新 `origin/main` 稳定契约）。
> **不改底线**：不推翻 Rust `desktop-bridge`，不耦合 `BioHarness-Web` / BFF，不自建第二套科研状态机或账本，严格遵守 [`CONSTRAINTS.md`](../../CONSTRAINTS.md) 与 [`ADR-002`](../decisions/ADR-002-local-first-desktop-and-unified-runtime.md)。

> **2026-12-30 实机证据补编**：[v0.4 Windows 实机审计与协作修复方案](AUDIT-v04-native-workbench-20261230.md)。下文保留 v0.3→v0.4 原始 Wave 规划；补编记录 v0.4 两轮独立 Project、可复现 P0、已部署与候选后端版本、v5/v7 原型对齐、逐 PR 分工及验收门槛。以补编中的 owner 权威入口、作用域、实际游标合同和发布验收为后续纠偏依据，不另起平行架构。#67 已合并至 main（v0.5 视觉），#69 与 #68 已通过 CI 并合并，#57 仍 Draft；本地 P0 实施及剩余门禁见补编 §9。未完成正常模型结果和 v0.5 全量真机复验，不关闭相关 P0。

---

## 1. v0.3.0 实测暴露的 6 项核心偏离（为何当前版本无法操作）

1. **新项目 0 条研究时存在交互死锁**：
   * 顶栏虽然写着「对话工作台（`view="chat"`）」，但 `ConsoleArea`（`apps/desktop/src/App.tsx`）只渲染了项目列表和研究列表，**没有对话区和输入框**；
   * 左侧「对话（`DialogueArea`）」在本机模式下直接被「需切到 SSH」挡板拦截，且只能手填 `url / tokenFile / runId` 只读拉帧；
   * 唯一能发起 `startTurn` / `continueTurn` 的 `ResearchRunPanel`（`apps/desktop/src/ResearchRunPanel.tsx`）藏在 `ResearchPage` 内部，而 `ResearchPage` 只有点击一条**已存在**的研究记录（`detailRow !== null`）才会挂载；
   * 结果：**空项目（0 条研究）→ 进不去详情页 → 找不到输入框 → 永远发不出第一条研究**。
2. **模型配置藏在「执行追踪」，设置页指引错误**：
   * `SettingsArea.tsx` 的「模型与 API 路由」是纯只读键值表，且错误提示用户去「科学工作流 · 本机 Receptor」修改；
   * 实际填写 `baseUrl / model / apiKey / protocol`、测试连接与启停本机 Receptor 的表单被硬塞在 `ScienceAreas.tsx` 的 `TraceArea`（「执行追踪」）中。
3. **满屏过期的「只读、不写入、不执行」文案**：
   * 侧栏底部、顶栏副标题、顶栏 chip、顶部「尚无链路记录」提示条与工作台卡片标题共 5 处同时强调「只读 owner · 不写入不执行」，与已接通的 `initProject` / `linkRequest` / `startTurn` / `continueTurn` 事实矛盾，且「尚无链路记录」在用户去「宿主与通道」手工点校验前永不消失。
4. **双层导航与工程调试页平铺**：
   * 外层深蓝 9 项后台菜单（`CAPABILITY_AREAS`）套内层项目/分支栏，严重挤压视区；
   * 左侧 5 个业务页（工作流、对话、执行追踪、证据、能力目录）仍是早期按 CLI 接口拼出的调试面板，强依赖手动选 Cell、手填 `sci-YYYYMMDD-xxxxxx`、`tokenFile` 与 `runId`。
5. **v0.3.0 对齐 v7 原型流于贴皮**：
   * 顶栏 `分屏联动` 实现成了「项目列表 + 右侧静态状态栏」，而非原型定义的「研究画布 + 对话工作台」联动；
   * 右栏「项目文件」只列分支记录条数，并非真实目录树；
   * 证据预览没有右侧滑出抽屉，仍嵌在窄卡片 `<pre>` 中。
6. **Windows 路径校验 Bug（已在同 PR 顺手修复）**：
   * `packages/owner-contracts/src/index.ts` 的 `checkProfile` 原先硬编码 `!binDir.startsWith("/")`，会直接拒绝 Windows 装机版自动注入的盘符引擎路径（如 `D:\...\engine\bh-engine`）；已对齐 Rust `crates/desktop-bridge/src/path_rules.rs` 支持 POSIX / Windows 盘符 / UNC。

---

## 2. v7 原型 vs v0.3.0 逐项对齐矩阵（含后端就绪度）

> 标记说明：**🟢 现成可直连**（`src-tauri` 现有 IPC 已支持）｜ **🟡 需补薄桥接**（上游稳定 `origin/main` CLI 已就绪，补 `desktop-bridge` argv 与 IPC 即可）｜ **⚪ 上游缺口**（严格诚实标注，禁做假控件）。

| 区域 | v7 原型目标结构 | v0.3.0 现状 | 就绪度 | 改造要点 |
|---|---|---|---|---|
| **顶层壳层** | 顶部 `topbar`（`对话工作台 / 分屏联动 / 研究画布 / 设置中心` + `证据抽屉` + `深色模式`）+ 单层三栏 | 外层 9 项深蓝侧栏 + 内层项目栏 + 5 处过期只读文案 | 🟢 | 拆除 9 项外层侧栏与过期横幅；设置中心改为全宽视图切换 |
| **左栏：多项目与分支树** | 左栏顶部「打开文件夹 / 新建普通会话 / 搜索」；多项目色标切换；分支树隐藏 `Cell` 术语，悬停显「+ 子分支」；支持可选 2 级展示分类 | 打开/扫描堆在主区顶部；`BranchTree` 暴露「Cell 只是分支」且不能建子分支 | 🟢 展示 / 🟡 `cell create` & `category *` | `BioHarness-Projects` (`2dbde84`) 已稳定开放 `cell create` 与 `category {list,create,rename,move,assign,unassign,dissolve}` |
| **左栏：研究会话流** | 独立「研究会话」列表，区分科研会话（带项目色条）与普通会话（中性灰），点击切回对话 | 散落在 `DialogueArea` 的 `SessionResume.tsx` 且需手填 `tokenFile` | 🟢 / ⚠️ PR #257 | `bh-receptor client ... runs` 依赖 `BioHarness-Modules` PR #257；本机内置引擎已带该能力，需在契约文档标明 |
| **中区：对话工作台（默认主页）** | 顶栏显示当前分支/会话；中间流式消息区（用户原文、流式 Markdown、工具折叠卡、证据芯片、三层状态脚标）；底部 Composer（发送/中断） | `view="chat"` 无输入框，0 研究死锁；`ResearchRunPanel` 仅打印原始 SSE 帧列表且用 8s 轮询 | 🟢 推流 / 🟡 `interrupt` & `ledger` | 改用现有 `streamRunEvents` 做实时流式消息投影；补薄桥接 `bh-receptor client interrupt` / `ledger`（均在 `Modules origin/main` 稳定可用） |
| **中区：分屏联动** | 画布 + 对话工作台同屏联动，点击画布节点即切对话上下文 | 做成了「研究列表 + 右侧摘要栏」 | 🟢 | 改为 `CanvasMap` + `ConversationWorkbench` 真分屏 |
| **中区：研究画布** | 归属树 + 入口锚点 + 缩放平移 + 单击同步右栏 / 双击进对话；`G42` 跨分支引用与阴性反证保持未提供披露 | `CanvasMap.tsx` 已实现归属树与 `G42` 图例 | 🟢 | 补充双击进该分支对话，可选渲染 `bh-project category list` 虚线分组盒 |
| **右栏 Tab 1：研究实况** | 当前分支目标、最新 Handoff、多轮 Core 科学任务切换（原问题 / 阶段与下一步 / 计划与评审 / 交付与局限）、核心证据芯片 | 分散在 `ResearchPage` / `WorkflowArea` / `EvidenceArea`，需手填 `sci-...` ID | 🟢 | 复用现有 `coreNow`、`coreRequests`、`cellDetail`、`readRecord` 收编进右栏，未登记请求给一键「归档到当前分支」 |
| **右栏 Tab 2：项目文件** | 真实磁盘目录树（默认隐藏 `.bioharness/` 与符号链接），点击文件进抽屉预览 | `FilesTab` 仅列出分支记录数，不是文件树 | 🟡 | **直接消费 `BioHarness-Projects` (`2dbde84`) 新增稳定 CLI**：`bh-project --root <R> file list`（无需在 Rust 自写目录遍历） |
| **右栏 Tab 3：执行与工具** | 当前回合工具调用轨迹 + 工具状态；无 Hub 实时探活前不伪造绿点 | 静态灰字「调用工具 · 待接入」 | 🟢 轨迹 / ⚪ Hub 探活 | 先从 SSE `tool.result` 渲染真实调用记录与耗时/报错 |
| **右侧滑出证据抽屉** | `680px / 960px` 切换、`Esc` 关闭、SHA-256 核验条（一致 / 漂移对比 / 抽样截断 / 二进制不可预览）、文本/代码/表格预览 | 无抽屉，仅窄卡片内联 `<pre>` | 🟢 T3 / 🟡 工作区文件 | T3 走 `bh-project record-read`；工作区普通数据文件**直接消费 `bh-project --root <R> file read --path <P> [--max-bytes N] [--offset 0]`**（自带整文件 `sha256`、`encoding`、`truncated`、`complete`） |
| **设置中心：模型与宿主** | 全宽双栏设置中心：直接配置模型地址/模型名/协议/API Key/测试/保存；合并「宿主与连接（本机/SSH/混合绑定）」；未配置模型时首页顶部给直达引导 | 模型表单藏在 `TraceArea`，设置页纯只读且指引写错；宿主拆成独立一级菜单 | 🟢 单路由 / ⚪ 4 槽位 fallback (`G47/G48`) | 将 `TraceArea` 表单与 `BindingsPanel` 迁入 `SettingsArea`；`model-api 0.3.1` 已支持有序 fallback 链，待 `G47/G48` 命令行契约齐备后接多槽位 |

---

## 3. 分波次改造任务清单（可直接按 Wave 开子 PR）

### Wave 1（P0 · 止血与可用闭环）

* [ ] **Task 1.1：清理过期「只读 owner」文案与多余横幅**（`apps/desktop/src/App.tsx`）
  * 删除 5 处「只读 owner · 不写入不执行」和「尚无链路记录」常驻横幅；引擎正常就绪不再占首屏一行，仅在缺失或探活异常时展示告警。
  * _(注：`packages/owner-contracts/src/index.ts` 的 Windows 路径校验 Bug 已随本 PR 修复并补齐单测。)_
* [ ] **Task 1.2：将模型配置与宿主连接迁回设置中心，本机 Receptor 后台按需托管**（`apps/desktop/src/SettingsArea.tsx`、`ScienceAreas.tsx`、`App.tsx`）
  * 将 `TraceArea` 中的 `baseUrl / model / apiKey / protocol`、保存、`testLocalModelConfig` 探测完整迁入 `SettingsArea` 的 `models` 页签；修正设置页错误文案。
  * 将「宿主与通道 + `BindingsPanel`」合并进设置中心的「宿主与连接」页签。
  * 本机 Receptor 由壳层按需后台自动启动（对用户隐藏 `url / tokenFile / runId`），仅在「设置 → Core 与系统诊断」保留运行状态与重启/停止运维按钮。
  * 启动检测 `localModelConfig().configured === false` 时，在工作台顶部展示一条可直达设置的引导提示。
* [ ] **Task 1.3：拆除外层 9 项侧栏，落地 v7 单层三栏壳层与顶栏 4 入口**（`apps/desktop/src/App.tsx`、`styles.css`）
  * 顶栏：`对话工作台` / `分屏联动` / `研究画布` / `设置中心` + `证据抽屉` + `深色模式` + 宿主状态点。
  * 主工作区：单层三栏（左工作区 + 中主区 + 可折叠右检查器）；设置中心为全宽双栏视图。
  * 原 5 个独立调试页能力收编入工作台上下文，仅在「设置 → Core 与系统诊断」保留「高级原始事件流 / 手动 ID 排障」折叠入口。
* [ ] **Task 1.4：打通「对话工作台」首屏可发问闭环，解除 0 研究死锁**（新增 `apps/desktop/src/ConversationWorkbench.tsx`、`conversationView.ts` + 单测）
  * 选中任意 Project（即使 0 条研究）通过 Projects 公开 owner 契约获取权威入口分支作为科研上下文；不按 `cells[0]` 推测，入口未知则如实提示。直接在首屏展示对话区与底部 Composer；左栏「新建普通对话（`mode: "chat"`）」不携带科研 project/cell scope。
  * 使用 `streamRunEvents` 实时推流，纯函数投影 `user.message`、`model.delta`、`assistant.message`（终态覆盖防重复）、`tool.result`（折叠卡，报错展开）、`request.bound`、`run.ended`（三层状态脚标，绝不把 `FINISHED` 渲染为 `DELIVERED`）。
  * 顶部挂载 `@bioharness/shared-ui` 的 `ResearchAlertBanners`；回合结束自动刷新左栏研究列表与右栏 Core `now`。
  * 出现未绑定到当前分支的 `request_id` 时提供一键「归档到当前分支」（调用现有 `linkRequest`），不再要求手工抄写 `sci-...`。

### Wave 2（P1 · 薄桥接补齐 + v7 三态联动、真实文件树与证据抽屉）

* [ ] **Task 2.1：Rust 薄桥接补齐稳定上游 CLI（零自建文件读写逻辑）**（`crates/desktop-bridge/src/{owner,receptor}.rs`、`src-tauri/src/lib.rs`、`apps/desktop/src/ipc.ts`）
  * `bh-project --root <R> file list [--path <P>] [--limit N] [--offset 0]`（`BioHarness-Projects` `2dbde84` 稳定接口，自动过滤 `.bioharness/` 与符号链接/junction）。
  * `bh-project --root <R> file read --path <P> [--max-bytes N] [--offset 0]`（带整文件 `sha256`、`bytes`、`encoding`、`truncated`、`complete`）。
  * `bh-project --root <R> cell create --parent <ID> --name <N> --question <Q> --purpose <P> --scope <S> [--op-id <UUID5>]`。
  * `bh-project --root <R> category {list,create,rename,move,assign,unassign,dissolve}`（可选展示分类，纯展示不改科学树）。
  * `bh-receptor client --url <U> --token-file <F> --run-id <R> interrupt` 与 `bh-receptor client --url <U> --token-file <F> --conversation-id <C> ledger`（`BioHarness-Modules` `f2c18e5` 稳定接口）。
  * 所有新增 argv 与解析器补齐注入/越界/畸形 JSON 拒绝单测，并保持 `cargo clippy --workspace --all-targets -- -D warnings` 零警告。
* [ ] **Task 2.2：左栏重构（多项目切换 + 分支树 + 会话流）**（`BranchTree.tsx`、`projects.ts`、新增 `SidebarWorkspace.tsx`）
  * 左栏顶部收敛为「打开文件夹 / + 新建普通会话 / 搜索」；「扫描目录」收进弹出层或设置页。
  * 项目带专属色标，界面统一使用「研究分支」隐藏 `Cell` 术语；行悬停浮现「+ 子分支」；接通 `category list` 时可按虚线盒分组展示。
  * 下方独立「研究会话」列表（科研会话带项目色条、普通会话中性灰），切换会话经 `ledger` 回放真实历史，切换项目自动取消过期请求防串台。
* [ ] **Task 2.3：中区「分屏联动」与「研究画布」真联动**（`App.tsx`、`CanvasMap.tsx`）
  * `view === "split"` 渲染 `CanvasMap` + `ConversationWorkbench` 双窗格联动。
  * 画布单击节点同步右栏与左栏选中态，双击节点直接切入该分支对话；保持 `G42` 诚实图例。
* [ ] **Task 2.4：右栏三标签 + 右侧滑出式证据预览抽屉**（`ResearchRail.tsx`、新增 `EvidenceDrawer.tsx`）
  * 右栏整合「研究实况（分支目标 + Handoff + 多轮 Core `now` 计划评审与交付 + 证据芯片）」「项目文件（接 `bh-project file list`）」「执行与工具（消费 SSE 工具轨迹）」。
  * 新增 `EvidenceDrawer.tsx`：`680px / 960px` 宽屏切换、`Esc` 关闭、顶部 SHA-256 三元核验条（一致 / 漂移对比 / 抽样截断 / 二进制不可预览），T3 走 `record-read`，工作区数据文件走 `bh-project file read`。

### Wave 3（P2 · StyleKit 视觉精修与快捷键收口）

* [ ] **Task 3.1：StyleKit 视觉令牌与全局单浮层快捷键**（`styles.css`、`App.tsx`）
  * 亮色对齐 Notion 平面（`#f7f6f3` / `#ffffff` / `#37352f` / `#e6e5e0`），暗色对齐 Linear 零阴影（`#0a0a0b` / `#111113` / `#f4f4f5`），圆角收敛 `6px–8px`，正文 `13px–14px`。
  * 落地快捷键：`Esc`（单浮层关闭）、`Cmd/Ctrl + Enter`（发送）、`Cmd/Ctrl + .`（中断）、`Cmd/Ctrl + B`（折叠左栏）、`Cmd/Ctrl + J`（折叠右栏）、`Cmd/Ctrl + ,`（开关设置中心）。

---

## 4. 验收门禁（合并每个 Wave PR 前必过）

1. **自动化门禁（隔离 Linux CI / worktree）**：
   * `pnpm gate`（含 `sanitize-check`、`floor-guard`、`check:boundaries`、`typecheck`、`lint`、`test`）
   * `cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`
2. **真人端到端验收场景（替代纯桩图验收）**：
   * **场景 A（零研究冷启动）**：全新安装桌面包 → 打开设置中心填模型并测通 → 选空目录初始化为 Project（0 条研究）→ 在首屏对话工作台直接发问 → 自动拉起本机 Receptor、实时流式出字、回合结束后右栏出现 Core 阶段与下一步。
   * **场景 B（多项目切换与续跑）**：切到第二个 Project 再切回 → 历史对话经 `ledger` 完整还原且不串台 → 发送追问续跑成功，运行中可点击「中断」终止。
   * **场景 C（分屏联动、文件树与证据抽屉）**：切至「分屏联动」点画布节点联动对话 → 右栏「项目文件」展示真实目录树（隐藏 `.bioharness/`）→ 点击数据文件与 T3 证据滑出抽屉并核验 SHA-256 → `Esc` 关闭。
