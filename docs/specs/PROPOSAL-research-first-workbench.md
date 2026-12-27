# 提案：桌面工作台以project为入口

**状态：待评审。本 PR 只提方案，不改产品行为。**

## 1. 背景与目标

macOS v0.1.2 的只读走查中，用户要依次输入工作区路径、选 Project、选 Cell，才看到科学工作流和证据。打开已有请求后，界面能读到 Core 的下一步，但主要显示 `NEEDS_PLAN` / `science_plan` 等接口术语；本机「对话」也不是可提交新研究问题的入口。[#34](https://github.com/mumu-140/BioHarness-Desktop/pull/34) 已改善未选 Cell 的跳转和等待反馈，但没有改变这条路径。

现状符合 [ADR-002 §3](../decisions/ADR-002-local-first-desktop-and-unified-runtime.md) 把导航与归属都放在 `Project → Cell → Core Request` 的设计。本提案只改**导航**：项目仍是容器，Cell 仍是科研分支和宿主执行上下文，`request_id` 仍标识具体工作。用户从一项研究进入，不必先理解或手选它属于哪个 Cell。

## 2. 改法与顺序

| 顺序 | 用户看到的变化 | 实现位置与边界 |
| --- | --- | --- |
| **P0：首页与研究列表** | 打开项目后直接看到已有研究；从列表点一项进入。不要求先点「读取 Cell」或手抄 ID。找不到项目时提示「打开项目」；成功读取但无已登记请求时提示「暂无已登记研究」和如何开始。 | 在 [App.tsx](../../apps/desktop/src/App.tsx) 将项目选择与 Cell 选择拆开。复用 [ipc.ts](../../apps/desktop/src/ipc.ts) 的项目发现和 Cell 列表，以 owner 返回的关联在项目内组织请求，用 ID 去重并保留已知分支。若列表只投影了摘要，优先透传 owner 已提供的关联；否则通过现有 Cell 详情按需读取，不逐条预取 Core 状态。区分载入、空、部分结果、读取失败与不可用；只有完整成功读取后才报空。保持现有未登记请求处理入口；不为首页新增、扩展或依赖 [ADR-004](../decisions/ADR-004-request-inventory-via-custody-read.md) 的存档读取例外，不自动登记。 |
| **P0：统一研究详情** | 同页看到「原问题 → 当前阶段与下一步 → 计划和评审 → 证据与交付」。默认用「待制定计划」等可读标题，原始状态与诊断放到详情。Cell 树留在「研究分支」；执行追踪、模型、SSH 和能力探活作为进阶入口。 | [ScienceAreas.tsx](../../apps/desktop/src/ScienceAreas.tsx) 按已选项目和显式 `request_id` 读取 Core，不把选中 Cell 当成读请求的 UI 前置；沿用现有桥接及归属校验。[CellAreas.tsx](../../apps/desktop/src/CellAreas.tsx) 的 T3 仍按所属 Cell 读取和校验，单独标为「分支资料」，不冒充当前研究证据。如现有桥接丢掉 Core 已返回的原问题或交付字段，只补透传和解析，不新增上游接口；上游未提供时明示不可用，不用 Cell 意图或 T3 代填。 |
| **P1：把开始和继续交给现有 Agent** | 「开始新问题」引导去当前项目已配置的 Agent 提问；「继续研究」带着明确的项目与请求上下文回到现有会话。没有可用会话或通道时给手动步骤，不显示一个不能发送的输入框。 | 仅复用已支持的 Agent/Receptor 通道。[SessionResume.tsx](../../apps/desktop/src/SessionResume.tsx) 只在能确认目标请求、分支和会话对应时复用；否则给出按 ID 恢复的指引。浏览不会启动、重放、登记或继续任务。没有受支持的直达能力时，不为一个按钮增加启动器。 |

**不做**：不改 Core、Projects 或 Receptor 的持久化与归属，不引入第二套科研状态，不新增或放宽权限、写入通道或门禁，不重做安装器或把侧栏补满。科学状态以 Core 为准；连接成功、运行结束和已交付分开显示。待评审同意后，由实现 PR 同步 ADR-002 与 [桌面 PRD](PRD-DESKTOP.md) 的导航条款；其运行约束不变。

## 3. 修改意见
1. 打开项目（选择文件夹） -- 识别是否为project/cell -- 是 -- 正常；否 -- 询问是否初始化project -- 是 - 初始化（CLI有次功能），否 - 常规使用
2. project 为主体，cell 仅为project的小单元
3. 并非仅一个project，工作台显示选中 project 的信息
4. 具体看demo页面（已同步至本 PR 的 [`docs/demos/`](../demos/README.md)）：
   - 全量交互原型（优先参考，直接用浏览器打开）：[`docs/demos/bioharness-web-demo-v7-full.html`](../demos/bioharness-web-demo-v7-full.html)（配套规格：[`FULL_UI_SPEC.md`](../demos/FULL_UI_SPEC.md)）
   - 主页工作台原型（直接用浏览器打开）：[`docs/demos/bioharness-web-homepage-final.html`](../demos/bioharness-web-homepage-final.html)（配套规格：[`HOMEPAGE_SPEC.md`](../demos/HOMEPAGE_SPEC.md)）
   
## 4. 验收

在授权 Linux 隔离环境，以合成项目及已安装 owner 组件验证。实现 PR 跑 `pnpm gate`；若改桥接适配，再跑 `cargo test -p desktop-bridge`；若改 SSH 合约，再跑 `pnpm test:contracts`。不在 macOS/Windows 工作站运行项目测试。

- [ ] 项目有两个 Cell 和多条已登记请求，含已交付请求：不选择 Cell 即能打开指定请求；先后切换两条请求，只按各自显式 ID 读 Core。切换项目和慢响应不得串出上一项目的数据。
- [ ] 同一次验收覆盖空项目、读取失败和字段缺失：三者显示不同；只有 owner 成功确认空时才显示空列表。Core 没提供的交付或证据不显示为已完成，T3 不混入请求证据。
- [ ] 打开详情、切换记录、刷新都不写入、不启动任务；支持续接时必须由用户明确操作，并继续原请求；通道缺失或会话不匹配时不发送、不重放请求。
- [ ] 研究者只看首页和详情，就能回答「我在研究什么、到了哪一步、下一步去哪做、现有证据和结论在哪里」。能读取部分结果但尚未交付时，不显示「已交付」。

本提案只记录产品走查与源码对照；上述实现和验收均尚未执行。
