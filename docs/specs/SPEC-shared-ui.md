# SPEC-shared-ui: 双端共享无状态科研展示组件库规格

| 文档属性 | 说明 |
|---|---|
| **模块 ID** | `shared-ui`（对应 [`CAPABILITY-MAP.md`](CAPABILITY-MAP.md) 阶段 A 公共基线） |
| **文档版本** | v1.0 |
| **当前状态** | Draft（Phase 1 模块级技术规格，待评审签核） |
| **上游依赖** | `@bioharness/owner-contracts`（[`SPEC-owner-contracts.md`](SPEC-owner-contracts.md)） |
| **消费方** | `web-ui`（`BioHarness-Web` 浏览器应用壳）、`desktop-ui`（`BioHarness-Desktop` Tauri v2 桌面壳）、`client-verification`（视觉与无障碍回归套件） |
| **关联文档** | 总纲：[`PRD.md`](PRD.md) ｜ 架构裁定：[`ADR-001`](../decisions/ADR-001-desktop-shell-selection.md) ｜ [`ADR-002`](../decisions/ADR-002-local-first-desktop-and-unified-runtime.md) ｜ Web 端 PRD：`PRD-WEB.md`（独立 Web 端规格，非本仓范围） ｜ 桌面端 PRD：[`PRD-DESKTOP.md`](PRD-DESKTOP.md) |

---

## 1. 模块目标与架构红线（Objective & Boundaries）

### 1.1 目标

`shared-ui`（包名 `@bioharness/shared-ui`）是 `BioHarness-Web` 与 `BioHarness-Desktop` 共同复用的**纯展示（Presentational / Stateless）科研组件库**。依据 [`ADR-001`](../decisions/ADR-001-desktop-shell-selection.md)，Web 端与 Desktop 端保持完全独立的传输层与安全边界（Web 经 FastAPI BFF + Cookie 认证，Desktop 经 Rust `desktop-bridge` + Tauri IPC），而将渲染成本最高、领域语义最严格的科研视图抽取为单一无状态共享组件包，实现：

1. **视觉与交互同源**：统一维护 StyleKit Notion Light / Linear Dark 原生 CSS Token、字体排版与单一 Radix UI 原语封装；
2. **科研可视化单点维护**：统一封装 Project 组织画布、Cell/T3 检查器、Core 科学工作流（主线 + Plan DAG + 非阻塞评审 + 交付披露）、多模态证据完整性预览器、执行轨迹观测器、Hub 能力目录及四大高优诚实告警横幅；
3. **测试锚点（`bh-*` `data-testid`）跨端一致**：内置既有 `bh-*` 测试标识符，保障两端端到端测试与无障碍回归复用同一套选择器契约。

### 1.2 三层工程边界（Three-Tier Boundaries）

*   **始终遵守（Always Do）**：
    *   所有业务组件严格采用 **Props-In / Callbacks-Out** 受控模式：外部数据全部通过 `@bioharness/owner-contracts` 定义的 Props 注入，用户操作意图仅通过 `onXxx` 回调函数向上冒泡给宿主壳层（`web-ui` 或 `desktop-ui`）；
    *   严格落实可视化诚实性契约：五图分离、八态严分（`declared / installed / callable / unavailable` 与 `retrieved / selected / consumed / verified / delivered`）、`Receptor FINISHED` 不等同于 `Core DELIVERED`、`request_open === null` 强制显示 `UNKNOWN`、原文透出 Core 披露声明与 `damaged_records` / `warnings`；
    *   所有自托管静态资产（PDF.js Worker、Monaco Editor Worker、KaTeX 字体）支持通过 Props 注入相对路径前缀，适配浏览器与 Tauri `asset:` / 本地协议。
*   **需先审批（Ask First）**：
    *   替换已锁定的重型可视化底座（`@xyflow/react`、`@dagrejs/dagre`、`ag-grid-community`、`PDF.js`、`Monaco`、`react-markdown`/`KaTeX`/`DOMPurify`）；
    *   新增全局 CSS 变量或修改现有 `bh-*` `data-testid` 命名。
*   **绝对禁止（Never Do）**：
    *   **严禁任何网络或传输调用**：禁止出现 `fetch`、`XMLHttpRequest`、`EventSource`、`WebSocket`、`axios`、`@tanstack/react-query` 请求钩子；
    *   **严禁任何平台与宿主耦合**：禁止导入 `@tauri-apps/*`、`react-router`、`react-router-dom`、Node `fs`/`path`/`child_process` 或任何 `BioHarness-Web` / `BioHarness-Desktop` 内部模块；
    *   **严禁私自读取或修改 `localStorage` / `sessionStorage` / IndexedDB**（主题、布局宽度等持久化状态由宿主壳层通过 Props 传入）；
    *   **严禁在前端自行计算或伪造科学状态**：禁止基于 `record_refs` 推导引用边（`G42`）、禁止计算 Plan 完成百分比、禁止执行依赖环校验、禁止展示或编造模型私有思维链（CoT）。

---

## 2. 包目录结构与构建命令（Package Layout & Commands）

```text
packages/shared-ui/
├── package.json                     # peerDependencies: react@^18.3, @bioharness/owner-contracts
├── tsconfig.json                    # strict: true
├── src/
│   ├── index.ts                     # 统一公共出口
│   ├── styles/
│   │   └── tokens.css               # StyleKit Notion Light (:root) + Linear Dark (.dark) 原生变量
│   ├── primitives/                  # 单一 @radix-ui/react-* 族薄封装原语 + 单浮层管理
│   │   ├── Button.tsx
│   │   ├── Badge.tsx
│   │   ├── Input.tsx
│   │   ├── Switch.tsx
│   │   ├── Spinner.tsx
│   │   ├── Dialog.tsx
│   │   ├── Sheet.tsx
│   │   ├── Popover.tsx
│   │   ├── DropdownMenu.tsx
│   │   ├── Tabs.tsx
│   │   └── Tooltip.tsx              # 支持模态遮罩与点击下抑制重开，确保单次 Esc 关闭
│   ├── honesty/                     # 诚实降级与高优告警横幅组件
│   │   ├── UnavailableGapBanner.tsx # 渲染 UnavailableNotice（显式标注 Gap ID 与责任 Owner）
│   │   ├── StaleSnapshotBanner.tsx  # 渲染 SnapshotFreshness（503/断连保留上次确认时间）
│   │   └── ResearchAlertBanners.tsx # LINK_PENDING / NO_PROGRESS / HOOK_FAILED / WAIT_FOR_USER 横幅
│   ├── canvas/                      # 视图 1：Project 组织画布（@xyflow/react + @dagrejs/dagre）
│   │   ├── ProjectCanvasView.tsx
│   │   ├── CellFlowNode.tsx
│   │   └── layout.ts                # 仅基于 parent_cell_id 实线边执行 Dagre 布局
│   ├── cell/                        # 视图 2：Cell 详情与 T3/Handoff 检查器
│   │   ├── CellInspectorView.tsx
│   │   ├── RecordPreviewCard.tsx
│   │   └── CategoryInspectorView.tsx
│   ├── workflow/                    # 视图 3：Core 科学工作流（主线 + Plan DAG + 评审与交付）
│   │   ├── ScientificWorkflowView.tsx
│   │   ├── MainlineCard.tsx
│   │   ├── PlanDagCanvas.tsx        # 忠实绘制 depends_on 多前驱有向图
│   │   ├── StepDetailDrawer.tsx
│   │   └── DeliveryCard.tsx
│   ├── evidence/                    # 视图 4：多模态证据溯源与有界预览器
│   │   ├── EvidenceExplorerView.tsx
│   │   ├── EvidenceIntegrityBar.tsx # 三元完整性核验条（记录引用 / Core 快照 / 现行文件 Drift）
│   │   ├── TableEvidenceGrid.tsx    # AG Grid Community 分页表格（披露 loaded_rows_only）
│   │   ├── PdfEvidenceViewer.tsx    # 自托管 PDF.js（禁用脚本与外部文件打开）
│   │   ├── CodeEvidenceViewer.tsx   # 只读 Monaco Editor（禁用编辑与执行）
│   │   └── SafeMarkdownView.tsx     # react-markdown + remark-gfm + remark-math + rehype-katex + DOMPurify
│   ├── execution/                   # 视图 5：Receptor 执行轨迹观测器
│   │   ├── ExecutionTraceView.tsx
│   │   ├── ToolCallCard.tsx
│   │   └── DelegateBatchCard.tsx
│   └── capabilities/                # 视图 6：Modules Hub 能力目录
│       └── CapabilitiesCatalogView.tsx
└── tests/
    ├── honesty.spec.tsx             # 八态徽章、UNKNOWN 投影、Drift 对比与损坏记录强制展示单测
    ├── canvas-workflow.spec.tsx     # 父子边布局、G42 占位、多前驱 Plan DAG 单测
    └── purity-audit.spec.ts         # AST 静态审计：零网络/Tauri/Router/Storage 依赖门禁
```

### 标准工程命令

```bash
# 类型检查
npm --workspace packages/shared-ui run typecheck

# 静态纯净度审计（拦截 fetch / @tauri-apps / react-router / localStorage）
npm --workspace packages/shared-ui run audit:purity

# 运行组件单元测试
npm --workspace packages/shared-ui test

# 构建库产物与 CSS Token
npm --workspace packages/shared-ui run build
```

---

## 3. StyleKit 双主题 Design Tokens 与视觉纪律（`src/styles/tokens.css`）

双端应用壳必须在根节点引入 `@bioharness/shared-ui/tokens.css`，通过切换 `<html>` 上的 `.dark` 类实现亮/暗主题无闪烁切换，禁止使用 `!important` 覆盖变量：

| Token 分类 | CSS 变量名 | Notion Light (`:root`) | Linear Dark (`.dark`) | 用途说明 |
|---|---|---|---|---|
| **表面层级** | `--bh-bg-app` | `#f7f6f3` | `#0a0a0b` | 应用底层底色与侧栏背景 |
| | `--bh-bg-panel` | `#ffffff` | `#111113` | 主工作区卡片与内容面板底色 |
| | `--bh-bg-elevated` | `#fbfbfa` | `#16161a` | 输入框、代码块与内嵌卡片底色 |
| | `--bh-bg-hover` | `#efedea` | `rgba(255, 255, 255, 0.05)` | 列表行与按钮悬停背景 |
| | `--bh-bg-active` | `#e3e1db` | `rgba(255, 255, 255, 0.09)` | 当前选中项激活背景 |
| **边框与分割** | `--bh-border` | `#e6e5e0` | `rgba(255, 255, 255, 0.09)` | 常规分割线与卡片描边 |
| | `--bh-border-strong` | `#d4d2cb` | `rgba(255, 255, 255, 0.16)` | 聚焦控件与弹窗外框描边 |
| **文字阶梯** | `--bh-text-primary` | `#37352f` | `#f4f4f5` | 主标题与正文文字 |
| | `--bh-text-secondary` | `#6b6860` | `#a1a1aa` | 次级说明与元信息文字 |
| | `--bh-text-muted` | `#8a867e` | `#71717a` | 占位符与辅助提示文字 |
| **语义强调色** | `--bh-accent` / `-soft` | `#0f7b6c` / `rgba(15,123,108,0.1)` | `#5e6ad2` / `rgba(94,106,210,0.18)` | 主操作按钮、选中节点边框、已就绪状态 |
| | `--bh-blue` / `-soft` | `#2383e2` / `rgba(35,131,226,0.1)` | `#60a5fa` / `rgba(96,165,250,0.16)` | 信息提示与运行中状态 |
| | `--bh-amber` / `-soft` | `#b45309` / `rgba(180,83,9,0.11)` | `#f2c94c` / `rgba(242,201,76,0.16)` | 告警、`stale` 快照、缺失缺口、非阻塞评审建议 |
| | `--bh-red` / `-soft` | `#d44c47` / `rgba(212,76,71,0.1)` | `#eb5757` / `rgba(235,87,87,0.16)` | 错误、`DamagedRecord`、文件哈希 Drift |
| | `--bh-purple` / `-soft` | `#6940a5` / `rgba(105,64,165,0.1)` | `#a78bfa` / `rgba(167,139,250,0.16)` | 科学主线锚点与模型路由标识 |
| | `--bh-teal` / `-soft` | `#0e7490` / `rgba(14,116,144,0.1)` | `#2dd4bf` / `rgba(45,212,191,0.16)` | 证据校验与已交付标签 |
| **形状与排版** | `--bh-radius-sm` / `-md` | `6px` / `8px` | `6px` / `8px` | 统一克制圆角，禁止大圆角胶囊堆砌 |
| | `--bh-menu-shadow` | `0 4px 16px rgba(15,15,15,0.08)` | `none` | 亮色轻阴影，暗色纯平面零阴影 |
| | `--bh-font-sans` / `-mono` | 系统无衬线 + 中文字体栈 / 等宽字体栈 | 同左 | 正文基准 `14px`，行高 `1.55` |

### 基础 UI 原语（`src/primitives/`）

仅封装单一 `@radix-ui/react-*` 原语族，禁止混入第二套组件库：
*   `Button`：`variant: "primary" | "outline" | "ghost" | "danger"`，`size: "sm" | "md" | "icon"`；
*   `Badge`：`tone: "accent" | "blue" | "amber" | "red" | "purple" | "muted"`；
*   `Input`、`Switch`、`Spinner`、`Dialog`、`Sheet`、`Popover`、`DropdownMenu`、`Tabs`、`Tooltip`；
*   **全局单活动浮层规则**：同一时刻最多允许一个弹出层（`Popover` / `DropdownMenu` / `Dialog` / `Sheet`）处于打开状态，按下 `Esc` 或点击遮罩空白处必须可靠关闭且不误触底层 Tooltip 重开。

---

## 4. 核心组件 Props 契约与行为规约

所有数据模型均直接引用 `@bioharness/owner-contracts` 导出的类型。

### 4.1 诚实降级与高优告警组件（`src/honesty/`）

```typescript
import type {
  CanonicalUuid,
  KnownGapId,
  OpaqueId,
  SnapshotFreshness,
  UnavailableNotice,
} from "@bioharness/owner-contracts";

/** 1. 公开接口缺口诚实提示条 */
export interface UnavailableGapBannerProps {
  notice: UnavailableNotice;
  compact?: boolean;
  testId?: string;
}

/** 2. 快照新鲜度与 503/断连降级状态条 */
export interface StaleSnapshotBannerProps {
  ownerLabel: string;
  freshness: SnapshotFreshness;
  onRetry?: () => void;
}

/** 3. 四大高优科研与执行告警横幅 */
export interface ResearchAlertBannersProps {
  /** LINK_PENDING：Receptor 已建 Request 但 Projects 尚未确认关联 */
  linkPending?: {
    request_id: OpaqueId;
    link_op_id: CanonicalUuid;
    reconciling?: boolean;
    onReconcile: (requestId: OpaqueId, linkOpId: CanonicalUuid) => void;
  } | null;

  /** Core R5-H：基于事实的无进展停止（Request 仍保持 OPEN） */
  noProgress?: {
    since_seq?: number;
    evidence?: unknown;
    onFocusComposer?: () => void;
  } | null;

  /** Core 钩子执行失败（exit 1）：原文透出，绝不提供一键重放 */
  hookFailed?: {
    event: string;
    message: string;
  } | null;

  /** 待确认主线修订（A#）或 WAIT_FOR_USER：仅引导用户发送真实原话 */
  waitingUser?: {
    kind: string;
    prompt?: string;
    onFocusComposer?: () => void;
  } | null;
}
```

### 4.2 视图 1：Project 组织画布（`src/canvas/ProjectCanvasView.tsx`）

```typescript
import type {
  CanonicalUuid,
  CellManifest,
  ProjectDisplayState,
  ProjectGraph,
  SnapshotFreshness,
} from "@bioharness/owner-contracts";

export interface ProjectCanvasViewProps {
  projectName: string;
  graph: ProjectGraph | null;
  freshness: SnapshotFreshness;
  selectedCellId: CanonicalUuid | null;
  /** 可选纯展示分类（仅用于分组标注，绝不参与 Dagre 科学父子排布） */
  displayState?: ProjectDisplayState | null;
  /** 分屏联动模式下，当前输入区 @mention 引用的 Cell ID 列表（实时高亮） */
  mentionedCellIds?: CanonicalUuid[];
  onSelectCell: (cellId: CanonicalUuid) => void;
  /** 双击节点请求进入该 Cell 的对话视图 */
  onOpenCellConversation?: (cellId: CanonicalUuid) => void;
  /** 顶部工具栏「+ 子分支」触发回调（画布本身严格只读，不支持拖拽连线） */
  onRequestCreateChildCell?: (parentCellId: CanonicalUuid) => void;
  onRefresh?: () => void;
}
```

*   **渲染与布局铁律**：
    1. Dagre 布局引擎**仅输入 `edges.filter(e => e.kind === "parent")`**（源自公开 `CellManifest.parent_cell_id`），从左向右（`rankdir: "LR"`）计算节点坐标；
    2. 只要 `graph.unavailable` 中包含 `gap === "G42"`，画布右上角必须渲染 `data-testid="bh-ref-edges-unavailable"` 的提示条（`引用边暂不可用（G42）`），严禁根据 `record_refs` 自行绘制虚线；
    3. `CellFlowNode` 必须挂载 `data-testid={`bh-cell-node-${cell.cell_id}`}`（及兼容标识 `bh-cell-node`），展示节点名称、`intent.question` 摘要、`request_ids.length` 徽章以及 `damaged_records` 警示图标。

### 4.3 视图 2：Cell 详情与 T3/Handoff 检查器（`src/cell/CellInspectorView.tsx`）

```typescript
import type {
  CanonicalUuid,
  EntryContext,
  OpaqueId,
  RecordDocument,
  RecordRef,
  SnapshotFreshness,
} from "@bioharness/owner-contracts";

export interface CellInspectorViewProps {
  entry: EntryContext | null;
  freshness: SnapshotFreshness;
  /** 当前正在查看原文的记录及其加载态 */
  activeRecord?: {
    ref: RecordRef;
    loading: boolean;
    document?: RecordDocument | null;
    error?: string | null;
  } | null;
  /** 回调契约（所有持久化写入均由宿主壳层执行） */
  onSelectRecord: (ref: RecordRef) => void;
  onCloseRecord: () => void;
  onOpenWriteRecord?: () => void;
  onOpenLinkRecord?: () => void;
  onOpenEditCapabilities?: () => void;
  onSelectRequest?: (requestId: OpaqueId) => void;
  onCreateChildCell?: (parentCellId: CanonicalUuid) => void;
  onRefresh?: () => void;
}
```

*   **渲染铁律**：
    1. `entry.damaged_records`（`data-testid="bh-cell-damaged"`）与 `entry.warnings`（`data-testid="bh-cell-warnings"`）只要长度 `> 0`，必须以 `role="alert"` 强制置顶展示，禁止折叠隐藏；
    2. `entry.cell.intent`（`data-testid="bh-cell-intent"`）严格只读展示，并标注 `G09` 只读属性；
    3. `entry.cell.capability_refs`（`data-testid="bh-cell-capabilities"`）必须附带说明文案「声明引用，非已安装或可调用证明」。

### 4.4 视图 3：Core 科学工作流（`src/workflow/ScientificWorkflowView.tsx`）

```typescript
import type {
  CoreNowSnapshot,
  OpaqueId,
  SnapshotFreshness,
  UnavailableNotice,
} from "@bioharness/owner-contracts";

export interface ScientificWorkflowViewProps {
  snapshot: CoreNowSnapshot | null;
  freshness: SnapshotFreshness;
  /** G20 未闭环前由宿主传入 { part: "request_history", gap: "G20", ... } */
  historyUnavailable?: UnavailableNotice | null;
  selectedStepId: string | null;
  onSelectStep: (stepId: string | null) => void;
  /** 跨会话一键续接该 Request */
  onResumeRequest?: (requestId: OpaqueId) => void;
  onRefresh?: () => void;
}
```

*   **渲染铁律**：
    1. **主线卡片**：展示 `question`、`mainline.version`、`mainline.purpose`、带锁定图标的 `requirements`（`R1..Rn`）及 `amendments`；
    2. **Plan DAG（`PlanDagCanvas`）**：按 `plan.steps` 的 `depends_on` 绘制有向无环图，完整渲染多前驱边；节点挂载 `data-testid={`bh-plan-node-${step.id}`}`；**严禁计算或显示“总进度百分比”**；
    3. **非阻塞评审与交付**：`last_review` 与 `open_concerns` 使用琥珀/中性**建议态（Advisory）**样式，绝不呈现为审批拦截门禁；`delivery` 卡片必须**原文逐字**渲染 `delivery.disclosure`，并显式展示 `execution_verified: false` 与 `scientific_truth_verified: false`；
    4. 若 `evidence_changed_since_submission` 非空，置顶展示「提交后底层证据文件已发生变更」告警。

### 4.5 视图 4：多模态证据溯源与有界预览器（`src/evidence/EvidenceExplorerView.tsx`）

```typescript
import type {
  EvidenceAnchor,
  EvidencePreviewResponse,
  SnapshotFreshness,
  UnavailableNotice,
} from "@bioharness/owner-contracts";

export interface EvidenceListItem {
  anchor: EvidenceAnchor;
  submission_id: string;
  submission_at?: string;
  kind: string;
  source_label: string;
  bytes?: number | null;
}

export interface EvidenceExplorerViewProps {
  items: EvidenceListItem[];
  freshness: SnapshotFreshness;
  historyUnavailable?: UnavailableNotice | null;
  selectedEvidenceId: string | null;
  previewLoading: boolean;
  preview: EvidencePreviewResponse | null;
  previewError?: string | null;
  /** 由宿主提供的认证内容流 URL（仅用于 PDF.js / 图片受控加载） */
  authenticatedContentUrl?: string | null;
  /** 自托管静态 Viewer 资源前缀（PDF.js / Monaco Workers） */
  viewerAssetBaseUrl?: string;
  /** 抽屉模式宽度切换（680px 标准 / 960px 宽屏） */
  drawerWide?: boolean;
  onToggleDrawerWidth?: () => void;
  onSelectEvidence: (anchor: EvidenceAnchor) => void;
  onTablePageChange?: (offset: number, limit: number) => void;
  onClose?: () => void;
}
```

*   **渲染铁律**：
    1. **三元完整性核验条（`EvidenceIntegrityBar`）**：预览区顶部固定展示三项独立状态：① 记录引用匹配（`recorded_reference_match`）；② Core 快照完整性（`core_snapshot_integrity`）；③ 现行文件哈希状态（`live_file_status`）。当 `live_file_status === "DRIFTED"` 时，自动展开 `recorded_sha256` 与 `live_sha256` 逐字对比，**严禁将漂移后的现行文件冒充历史提交版本**；
    2. **多模态安全渲染**：
       * 表格（`TableEvidenceGrid`）：使用 `ag-grid-community` 分页展示，当 `total_rows === null` 时明确提示「已抽样截断，总行数未知；排序仅作用于当前已加载页（`loaded_rows_only`）」；
       * 代码/JSON（`CodeEvidenceViewer`，`data-testid="bh-code-viewer"`）：只读模式 `Monaco`，禁用编辑、保存与代码执行；
       * PDF（`PdfEvidenceViewer`，`data-testid="bh-pdfjs-iframe"`）：自托管 `PDF.js`，禁用文档内嵌脚本与外部文件打开；
       * 文本/Markdown（`SafeMarkdownView`）：经 `DOMPurify` 清洗后渲染，禁用任意脚本与自定义可执行指令。

### 4.6 视图 5：Receptor 执行轨迹观测器（`src/execution/ExecutionTraceView.tsx`）

```typescript
import type {
  HubToolIdentity,
  OpaqueId,
  RunEndReason,
  SafeSourceRef,
  SnapshotFreshness,
} from "@bioharness/owner-contracts";

export interface ObservedToolCall {
  call_id: string;
  tool: string;
  server: string;
  state: "SUCCEEDED" | "FAILED" | "OUTCOME_UNKNOWN" | string;
  is_error: boolean;
  started_at?: string;
  ended_at?: string;
  hub_identity?: HubToolIdentity;
  result_ref?: SafeSourceRef;
  /** 关联的计划步骤（仅当存在可信宿主步骤链接且 plan_version 一致时填充） */
  verified_plan_step_id?: string | null;
  args_preview?: unknown;
  result_preview?: unknown;
}

export interface ObservedDelegateTask {
  operation_id: string;
  role: string;
  state: string;
  active_tool?: string;
  source_ref?: SafeSourceRef;
}

export interface ObservedRunRecord {
  run_id: OpaqueId;
  conversation_id: OpaqueId;
  request_id?: OpaqueId | null;
  route: string;
  started_at: string;
  ended_at?: string | null;
  end_reason?: RunEndReason | null;
  /** null 必须渲染为 "UNKNOWN"，绝不推断为已交付 */
  request_open: boolean | null;
  tool_calls: ObservedToolCall[];
  delegates: ObservedDelegateTask[];
}

export interface ExecutionTraceViewProps {
  runs: ObservedRunRecord[];
  freshness: SnapshotFreshness;
  onInspectSourceRef?: (conversationId: OpaqueId, ref: SafeSourceRef) => void;
  onLoadMore?: () => void;
  hasMore?: boolean;
}
```

*   **渲染铁律**：默认以通俗科学语言摘要展示调用过程，原始 ID 与 JSON 折叠在 `<details>`「技术详情」中；当状态为 `FAILED`、`OUTCOME_UNKNOWN`、`partial` 或 `is_error === true` 时自动展开。页面固定声明：「执行观测记录仅证明工具曾被调用，不代表独立科学验证」。

### 4.7 视图 6：Modules Hub 能力目录（`src/capabilities/CapabilitiesCatalogView.tsx`）

```typescript
import type {
  CapabilityLifecycleState,
  HubCatalogPage,
  SnapshotFreshness,
} from "@bioharness/owner-contracts";

export interface CapabilityCatalogEntry {
  name: string;
  module?: string;
  version?: string;
  installation_id?: string;
  description?: string;
  input_fields: string[];
  lifecycle: CapabilityLifecycleState;
  unavailable_code?: string;
  unavailable_reason?: string;
}

export interface CapabilitiesCatalogViewProps {
  entries: CapabilityCatalogEntry[];
  rawPages?: HubCatalogPage[];
  hubGeneration?: number | null;
  freshness: SnapshotFreshness;
  probing?: boolean;
  onProbeLive?: () => void;
}
```

*   **渲染铁律**：必须使用四组独立徽章区分 `declared`（已声明）、`installed`（已安装）、`callable`（可调用）与 `unavailable`（不可用），不可用条目原文展示 `unavailable_code` 与 `unavailable_reason`。

---

## 5. 验收定义与静态门禁（Verification & Purity Gates）

1. **零传输与零宿主依赖 AST 审计（`npm run audit:purity`）**：
   * 扫描 `packages/shared-ui/src/` 全部 `.ts`/`.tsx` 文件，若出现 `fetch(`、`XMLHttpRequest`、`EventSource`、`WebSocket`、`@tauri-apps/`、`react-router`、`localStorage`、`sessionStorage`、`indexedDB` 或 `process.env`，CI 直接失败。
2. **诚实性契约组件单测（`tests/honesty.spec.tsx`）**：
   * 验证 `request_open: null` 时渲染 `"UNKNOWN"` 且不显示“科研已完成”；
   * 验证 `damaged_records` 非空时 `role="alert"` 强制可见；
   * 验证 `live_file_status: "DRIFTED"` 时自动展示 `recorded_sha256` 与 `live_sha256` 双哈希对比；
   * 验证 `graph.unavailable` 含 `G42` 时渲染 `bh-ref-edges-unavailable` 且零虚线引用边。
3. **双主题与 `data-testid` 兼容性验证**：
   * 在 `:root`（Notion Light）与 `.dark`（Linear Dark）下验证所有核心 `bh-*` 测试锚点正常挂载，且在 `prefers-reduced-motion: reduce` 下动画时长降为 `0.01ms`。
4. **去敏感化门禁**：
   * 仓库扫描确保零真实服务器标识、用户名、绝对宿主机路径或凭据残留。
