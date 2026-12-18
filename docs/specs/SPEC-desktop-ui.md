# SPEC-desktop-ui: 桌面端 Tauri v2 界面装配与跨平台打包规格

| 文档属性 | 说明 |
|---|---|
| **模块 ID** | `desktop-ui`（对应 [`CAPABILITY-MAP.md`](CAPABILITY-MAP.md) 阶段 B Desktop 支线） |
| **文档版本** | v1.0 |
| **当前状态** | Draft（Phase 1 模块级技术规格，待评审签核） |
| **上游依赖** | `@bioharness/owner-contracts`（[`SPEC-owner-contracts.md`](SPEC-owner-contracts.md)）、`@bioharness/shared-ui`（[`SPEC-shared-ui.md`](SPEC-shared-ui.md)）、`desktop-bridge`（[`SPEC-desktop-bridge.md`](SPEC-desktop-bridge.md)） |
| **消费方** | Windows / macOS / Linux 终端用户、`client-verification`（端到端与视觉门禁） |
| **架构依据** | [`ADR-001`](../decisions/ADR-001-desktop-shell-selection.md)（Tauri v2 薄壳 + 复用 `shared-ui` + 零 Web BFF 依赖） |
| **关联文档** | 桌面端 PRD：[`PRD-DESKTOP.md`](PRD-DESKTOP.md) ｜ Rust 桥接规格：[`SPEC-desktop-bridge.md`](SPEC-desktop-bridge.md) |

---

## 1. 模块目标与三层工程边界（Objective & Boundaries）

### 1.1 目标

`desktop-ui`（位于 `BioHarness-Desktop/src/`）是运行在 Tauri v2 WebView 内的桌面应用壳与页面装配层。它的核心职责是**把 Rust `desktop-bridge`（IPC 命令与流事件）与跨端共享的无状态科研组件库 `@bioharness/shared-ui` 胶合为完整、流畅的跨平台桌面工作台**：

1. **宿主连接与多档案切换**：提供首次引导（Onboarding）、多宿主连接档案表单（含 `binDir` 一键派生 CLI 路径与「探测宿主与模型路由」）、无有效宿主时的诚实 `UNAVAILABLE` 空态；
2. **三栏桌面科研工作区装配**：承载顶部宿主/模式/面包屑栏、左侧课题与 Cell 树、中间 6 大独立科研视图（全部复用 `@bioharness/shared-ui`）与右侧双标签检查器（`Cell 上下文` + `Core 实时摘要`）；
3. **5 大核心弹窗与 6-Tab 桌面设置中心**：完整装配 `CreateProjectDialog`、`CreateCellDialog`、`WriteRecordDialog`（含可选 CAS）、`RecordViewerDialog` 与 `ReconcileDialog`（写前安全锁核实解锁流），以及面向本地/SSH 宿主的 6-Tab 运维设置视图；
4. **桌面原生体验与跨平台分发**：支持系统级深浅色自适应、桌面高频快捷键、自托管静态 Viewer 资源（PDF.js / Monaco）以及 Windows / macOS / Linux GitHub Actions 自动构建、SHA-256 校验清单与代码签名分发。

### 1.2 三层工程边界（Three-Tier Boundaries）

*   **始终遵守（Always Do）**：
    *   所有外部数据读取与写操作必须且只能通过 `src/ipc/client.ts` 调用 `desktop-bridge` 注册的 Tauri IPC 命令；
    *   直接装配 `@bioharness/shared-ui` 提供的 6 大科研视图与四大诚实告警横幅，不在 `desktop-ui` 中重复手写 DAG 画布、证据预览器或评审卡片；
    *   在 UI 层严格保持 `bh-*` `data-testid` 命名一致，便于跨端复用自动化测试选择器；
    *   关闭窗口或切换页面时仅调用 `run_events_unsubscribe` 释放前端监听器，**绝不隐式调用 `run_interrupt` 取消远端科研运行**。
*   **需先审批（Ask First）**：
    *   引入新的前端状态管理库或新增桌面端专属重型 UI 依赖；
    *   修改默认快捷键映射或跨平台打包/签名证书策略。
*   **绝对禁止（Never Do）**：
    *   导入任何 `BioHarness-Web` 源码、调用 Web BFF HTTP 接口或复刻 Web 登录表单；
    *   在前端直接发起 `fetch` / `WebSocket` / `EventSource` 访问外部网络或宿主机端口；
    *   在前端内存、Redux/Zustand 状态、DOM 属性、截图或诊断导出中缓存或显示明文 Token / API Key；
    *   绕过 `ReconcileDialog` 自动重试处于安全锁状态的科研写请求。

---

## 2. 目录结构与标准命令（Layout & Commands）

```text
src/
├── main.tsx                         # React 18 入口，挂载 @bioharness/shared-ui/tokens.css
├── App.tsx                          # 顶层状态协调：未连接态 Onboarding / 主工作区 / Settings 抽屉
├── ipc/
│   ├── client.ts                    # 类型安全的 Tauri invoke 封装（严格对应 21 组 Rust 命令）
│   └── events.ts                    # Tauri listen 封装（bh://run-event, bh://run-stream-eof, bh://reconcile-state-changed）
├── stores/
│   ├── connectionStore.ts           # 当前宿主档案、探测结果、宿主级安全锁状态（pendingReconciliation）
│   ├── workspaceStore.ts            # 当前选中 Project/Cell/Request、左侧树折叠态、三栏布局偏好
│   ├── conversationStore.ts         # 活跃 Run 投影状态机（纯函数 projectReceptorEvent + seq 去重）
│   └── themeStore.ts                # Light / Dark / System 主题同步（驱动 <html>.dark）
├── pages/
│   ├── OnboardingView.tsx           # 首次连接向导与多宿主连接档案表单
│   ├── WorkbenchLayout.tsx          # 三栏可调工作区（顶部栏 + 左树 + 中间 6 Tab + 右检查器）
│   ├── ConversationPane.tsx         # 对话流（@tanstack/react-virtual）+ Composer + 4 大横幅
│   └── SettingsView.tsx             # 6-Tab 全宽桌面设置中心（连接/路由/模块/Core只读/诊断/通用）
├── dialogs/
│   ├── CreateProjectDialog.tsx      # 新建课题 + ContainsProject 单子项目 --force 二次确认
│   ├── CreateCellDialog.tsx         # 派生子分支 Cell
│   ├── WriteRecordDialog.tsx        # 撰写 T3 + 标记 Handoff + 可选 CAS 保护
│   ├── RecordViewerDialog.tsx       # 按 sha256 查看 T3 原文（DamagedRecord 红框警示）
│   └── ReconcileDialog.tsx          # Owner-scoped 写前安全锁两步核实解锁弹窗
└── tests/
    ├── conversation-reducer.spec.ts # SSE 乱序/去重/assistant.message 覆写/异常 EOF/UNKNOWN 投影单测
    ├── dialogs.spec.tsx             # 5 大弹窗校验、CAS 冲突提示与 ReconcileDialog 键匹配解锁单测
    └── workbench-wiring.spec.tsx    # Mock Tauri IPC 下三栏装配、shared-ui 注入与快捷键单测
```

### 标准工程命令

```bash
# 前端类型检查与单测
npm run typecheck
npm test

# 启动 Tauri v2 开发热重载（配合 packages/local-sandbox 使用）
npm run tauri dev

# 生产构建当前平台安装包
npm run tauri build
```

---

## 3. 前端 IPC 适配与 `shared-ui` 装配规范

### 3.1 `src/ipc/client.ts` 类型安全桥接

`client.ts` 是 `desktop-ui` 中**唯一**允许导入 `@tauri-apps/api/core` 与 `@tauri-apps/api/event` 的目录。所有导出函数直接消费并返回 `@bioharness/owner-contracts` 类型：

```typescript
import { invoke } from "@tauri-apps/api/core";
import type {
  CellManifest,
  CoreNowSnapshot,
  EntryContext,
  EvidenceAnchor,
  EvidencePreviewResponse,
  ProjectGraph,
  RecordDocument,
  RecordRef,
  RunContinueInput,
  RunStartInput,
  RunStartResult,
  SafeReceptorInfo,
} from "@bioharness/owner-contracts";

export const desktopIpc = {
  hostProbe: (profileId: string) =>
    invoke<{ receptor: SafeReceptorInfo; project_count: number; hub_status: string }>(
      "host_probe",
      { profileId },
    ),
  cellsEnter: (profileId: string, projectRoot: string, cellId: string) =>
    invoke<EntryContext>("cells_enter", { profileId, projectRoot, cellId }),
  recordsRead: (profileId: string, projectRoot: string, ref: RecordRef) =>
    invoke<RecordDocument>("records_read", {
      profileId,
      projectRoot,
      cellId: ref.cell_id,
      recordId: ref.record_id,
      sha256: ref.sha256,
    }),
  coreNow: (profileId: string, projectRoot: string, cellId: string, requestId: string) =>
    invoke<CoreNowSnapshot>("core_now", { profileId, projectRoot, cellId, requestId }),
  runStart: (profileId: string, input: RunStartInput) =>
    invoke<RunStartResult>("run_start", { profileId, input }),
  runContinue: (profileId: string, input: RunContinueInput) =>
    invoke<RunStartResult>("run_continue", { profileId, input }),
  runInterrupt: (profileId: string, runId: string) =>
    invoke<void>("run_interrupt", { profileId, runId }),
  evidencePreview: (profileId: string, anchor: EvidenceAnchor, offset = 0, pageSize = 200) =>
    invoke<EvidencePreviewResponse>("evidence_preview", {
      profileId,
      anchor,
      offset,
      pageSize,
    }),
};
```

### 3.2 `shared-ui` 6 大视图装配映射

`WorkbenchLayout.tsx` 通过以下映射将 `desktop-bridge` 状态注入 `@bioharness/shared-ui`，确保零业务逻辑复制：

| 中间主区 Tab / 右栏面板 | 装配的 `@bioharness/shared-ui` 组件 | 数据来源（`desktop-bridge` IPC） | 写操作回调绑定 |
|---|---|---|---|
| **画布（Canvas）** | `ProjectCanvasView` | `cells_list` 组装 `ProjectGraph`（`edges` 仅含 `parent`，`unavailable` 含 `G42`） | `onRequestCreateChildCell` → 打开 `CreateCellDialog` |
| **工作流（Workflow）** | `ScientificWorkflowView` | `core_now(profileId, root, cellId, requestId)` + `G20` 缺口声明 | `onResumeRequest` → 切至对话 Tab 并选中该 `requestId` |
| **证据（Evidence）** | `EvidenceExplorerView` | `ledger_get` 提取提交锚点 + `evidence_preview`；自托管 `viewerAssetBaseUrl: "/vendor"` | `onTablePageChange` → 重新调用 `evidence_preview(offset, limit)` |
| **执行（Execution）** | `ExecutionTraceView` | `ledger_get(profileId, conversationId)` 投影为 `ObservedRunRecord[]` | `onInspectSourceRef` → 调用 `source_read`（缺口时提示 `CLIENT_SOURCE_CLI`） |
| **能力（Capabilities）** | `CapabilitiesCatalogView` | `host_probe` / `ops_mod_exec(status)` | `onProbeLive` → 重新触发实时探测 |
| **右栏 Cell 检查器** | `CellInspectorView` | `cells_enter(profileId, root, cellId)` + `records_read` | 分别打开 `WriteRecordDialog`、`RecordViewerDialog`、编辑能力引用、`CreateCellDialog` |
| **对话顶部横幅** | `ResearchAlertBanners` | `conversationStore` 投影状态 | `onReconcile` → 调用 `requests_reconcile_link`；`onFocusComposer` → 聚焦输入框 |

### 3.3 桌面原生交互与快捷键规范

| 快捷键（macOS / Win·Linux） | 行为 | 约束 |
|---|---|---|
| `Cmd/Ctrl + Enter` | 发送当前输入框原话 | 若存在宿主级写安全锁，阻断发送并弹出 `ReconcileDialog` |
| `Cmd/Ctrl + .` | 中断当前运行中回合（`run_interrupt`） | 仅在活跃运行态生效；中断后 Request 保持 `OPEN` |
| `Cmd/Ctrl + 1..6` | 切换中间主区 6 个独立 Tab | 保留输入框草稿与滚动位置，零科学写副作用 |
| `Cmd/Ctrl + B` / `Cmd/Ctrl + J` | 折叠/展开左侧导航栏 / 右侧检查器 | 持久化至 `bioharness-desktop:ui-prefs:v1` |
| `Cmd/Ctrl + ,` | 打开/关闭 6-Tab 桌面设置视图 | — |
| `Esc` | 按单浮层规则关闭当前弹窗或浮层 | 不误触发远端中断 |

---

## 4. 跨平台构建、代码签名与发布流水线（CI/CD & Packaging）

### 4.1 目标平台与产物矩阵（GitHub Actions）

所有正式发布均通过 GitHub Actions 在干净的托管 Runner 上由不可变 Git Tag（`vX.Y.Z`）触发构建，禁止维护者手工上传未溯源二进制：

| 平台 | 构建 Runner | 产物格式 | 运行时要求 |
|---|---|---|---|
| **Windows (x64 / arm64)** | `windows-latest` | `.msi`（WiX）+ `.exe`（NSIS 安装包）+ 便携 `.zip` | 系统内置 WebView2（安装包自动引导静默补齐） + OpenSSH 客户端 |
| **macOS (Apple Silicon + Intel)** | `macos-latest` | Universal `.dmg` + `.app.tar.gz`（可选更新包） | macOS 13+ 系统 WKWebView + 内置 OpenSSH |
| **Linux (x64 / arm64)** | `ubuntu-22.04`（保证最大 glibc 兼容） | `.AppImage` + `.deb` | WebKitGTK 4.1 + OpenSSH（本机模式额外支持直连本地 CLI） |

### 4.2 签名、公证与完整性校验清单

1. **校验清单（必选）**：每次 Release 自动生成 `SHA256SUMS.txt`，覆盖全部平台安装包与归档压缩包，并附带 `source-provenance.json`（记录 Git Commit SHA、锁定版 `owner-contracts` 与 `shared-ui` 版本号）。
2. **代码签名与公证（正式版启用，签名凭据仅存于 GitHub Environments Secrets）**：
   * **macOS**：使用 Apple Developer ID Application 证书签名并提交 `notarytool` 公证 + `stapler` 装订；
   * **Windows**：使用 EV / Trusted Signing 证书对安装包与主可执行文件进行 Authenticode 签名与时间戳加签；
   * **预发布（Alpha / Beta）**：若未配置商业签名证书，Release 说明中**必须**显著标注 `UNSIGNED PRE-RELEASE`，绝不冒充已签名正式版。
3. **自动更新边界**：客户端默认**不开启**静默后台自动更新；仅在设置页「关于」提供手动检查 GitHub Releases 链接（严格遵循无未授权外连原则）。

---

## 5. 验收定义（Verification & Definition of Done）

1. **零 Web 耦合与纯净度静态检查**：
   * AST 检查确认 `BioHarness-Desktop/src/` 零 `BioHarness-Web` 导入、仅 `src/ipc/` 导入 `@tauri-apps/api/*`、零直接 `fetch`/`WebSocket`/`EventSource` 调用。
2. **前端单测与状态机回归（`npm test`）**：
   * 覆盖 `conversationStore` 的 SSE 乱序/去重、`assistant.message` 覆写、`request_open: null` 渲染 `UNKNOWN`、流异常 EOF 提示可续传；
   * 覆盖 5 大核心弹窗校验（含 `ContainsProject` 二次确认、CAS `OpConflict` 告警、`DamagedRecord` 红框与 `ReconcileDialog` 两步解锁）。
3. **桌面三平台构建与真机冒烟**：
   * GitHub Actions 成功产出 Windows / macOS / Linux 三平台安装包与 `SHA256SUMS.txt`；
   * 至少在 Windows 与 macOS 真机完成启动、导入 `SPEC-local-sandbox.md` 生成的本地 Docker `sshd` 档案、完成 `host_probe`、浏览课题画布/工作流/证据与执行完整对话回合的端到端验收，零未捕获异常。
