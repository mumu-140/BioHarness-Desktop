# SPEC-owner-contracts: 双端共享上游公开契约规格

| 文档属性 | 说明 |
|---|---|
| **模块 ID** | `owner-contracts`（对应 [`CAPABILITY-MAP.md`](CAPABILITY-MAP.md) 阶段 A 公共基线） |
| **文档版本** | v1.1（按 ADR-002 增补执行不确定态、Direct SSH 与混合路径绑定契约） |
| **当前状态** | Draft（Phase 1 模块级技术规格，待评审签核） |
| **消费方** | `shared-ui`、`local-sandbox`、`web-bff`、`web-ui`、`desktop-bridge`、`desktop-ui`、`client-verification` |
| **上游契约来源** | `BioHarness-Projects`、`BioHarness-Core`、`BioHarness-Modules`（`Hub` / `Manager` / `Receptor` / `Workspace Hub`） |
| **关联文档** | 总纲：[`PRD.md`](PRD.md) ｜ 桌面端 PRD：[`PRD-DESKTOP.md`](PRD-DESKTOP.md) ｜ Web 端 PRD：`PRD-WEB.md`（独立 Web 端规格，非本仓范围） ｜ 架构裁定：[`ADR-001`](../decisions/ADR-001-desktop-shell-selection.md) ｜ [`ADR-002`](../decisions/ADR-002-local-first-desktop-and-unified-runtime.md) |

---

## 1. 模块目标与边界（Objective & Boundaries）

### 1.1 目标

`owner-contracts` 是 `BioHarness-Web` 与 `BioHarness-Desktop` 共同消费的**唯一规范类型与契约真源包**（`@bioharness/owner-contracts`），用于消除双端在数据模型、事件流投影、错误码映射、幂等键派生与缺口占位上的语义分歧。

本模块定义并导出以下 6 类跨端无状态契约：
1. **基础身份原语与确定性 `uuid5 op_id` 派生规范**（保障 Python BFF、Rust Desktop Bridge 与 TypeScript 前端派生出逐字节一致的幂等键）；
2. **统一响应信封（`OwnerEnvelope<T>`）与 `UNAVAILABLE (Gap ID)` 诚实降级模型**；
3. **四大上游 Owner（`Projects`、`Core`、`Modules Hub/Manager`、`Receptor`）的公开只读与写操作数据结构**；
4. **Receptor SSE 实时事件信封、19 种事件负载联合类型与 `Last-Event-ID` 游标去重规约**；
5. **D-9 浏览器安全投影白名单类型与证据三元完整性校验结构**；
6. **统一错误码字典与跨端（HTTP 状态码 / Tauri IPC 错误变体 / UI 恢复动作）映射规范**。

### 1.2 工程边界（Three-Tier Boundaries）

*   **始终遵守（Always Do）**：
    *   所有导出类型与运行时校验器（Zod / JSON Schema）必须 100% 忠实映射上游 Owner 公开接口字段，保留原始字段名（`snake_case` 与上游 JSON 保持一致，避免双端转换丢字段）；
    *   所有未知或不确定的科学状态必须显式建模为 `null` / `"UNKNOWN"` / `UnavailableNotice`，禁止用默认值掩盖缺失；
    *   所有跨语言算法（`uuid5` 派生、SHA-256 规范化 JSON 摘要、SSE `seq` 去重）必须提供跨语言标准测试向量（Test Vectors）。
*   **需先审批（Ask First）**：
    *   修改已发布的字段类型或错误码语义；
    *   随上游 Owner 仓关闭某个 Gap ID（如 `G42`、`G20`、`G64`）而升级对应接口从 `UNAVAILABLE` 到正式结构。
*   **绝对禁止（Never Do）**：
    *   在 `owner-contracts` 中引入任何运行时 I/O、网络客户端或平台 SDK（严禁出现 `fetch`、`axios`、`@tauri-apps/*`、React、DOM API、Node `fs`/`child_process`）；
    *   定义上游 Owner 不存在的科学状态机、第二任务队列或私有文件（`.bioharness`、`project.db`、`user-overrides.toml`）内部格式；
    *   在类型定义、注释或测试夹具中写入任何真实服务器名、用户名、宿主机路径、IP、私有端口或凭据。

---

## 2. 包目录结构与构建命令（Package Layout & Commands）

```text
packages/owner-contracts/
├── package.json                 # 零运行时传输依赖（仅允许 zod 作为可选校验依赖）
├── tsconfig.json                # strict: true, noUncheckedIndexedAccess: true
├── schemas/                     # 导出的标准 JSON Schema（供 Rust / Python 交叉校验）
│   ├── common.schema.json
│   ├── projects.schema.json
│   ├── core.schema.json
│   ├── modules.schema.json
│   ├── receptor-events.schema.json
│   └── errors.schema.json
├── src/
│   ├── index.ts                 # 统一公共出口
│   ├── primitives.ts            # UUID、SHA-256、OpaqueId、OwnerEnvelope 与 uuid5 派生规则
│   ├── honesty.ts               # UNAVAILABLE (Gap ID)、八态生命周期、降级快照模型
│   ├── projects.ts              # BioHarness-Projects 公开结构与写操作载荷
│   ├── core.ts                  # BioHarness-Core science_now 主线/计划/评审/交付结构
│   ├── modules.ts               # Modules Hub / Manager / Model Routes 公开结构与 D-9 投影
│   ├── receptor.ts              # Receptor HTTP/SSE 事件联合类型、Ledger 与 Source 引用
│   ├── evidence.ts              # 证据锚点、三元完整性校验与有界预览响应结构
│   └── errors.ts                # 统一错误码字典与跨端恢复动作映射表
└── tests/
    ├── vectors.json             # 跨语言确定性 uuid5 与 SHA-256 标准测试向量
    ├── contracts.spec.ts        # Schema 校验、边界与负向输入测试
    └── sse-reducer.spec.ts      # SSE 事件去重、乱序、异常 EOF 与 UNKNOWN 投影测试
```

### 标准工程命令

```bash
# 类型检查（严格模式，零警告）
npm --workspace packages/owner-contracts run typecheck

# 导出 JSON Schema 供 Rust / Python 契约对齐
npm --workspace packages/owner-contracts run emit:schemas

# 运行单元测试与跨语言向量一致性校验
npm --workspace packages/owner-contracts test

# 构建产物
npm --workspace packages/owner-contracts run build
```

---

## 3. 基础身份原语、响应信封与确定性 `op_id` 规范

### 3.1 基础标量与安全路径原语（`src/primitives.ts`）

```typescript
/** 权威组件标识 */
export type OwnerName =
  | "bioharness-projects"
  | "bioharness-core"
  | "bioharness-receptor"
  | "modules-hub"
  | "modules-manager";

/** 规范小写连字符 RFC 4122 UUID 字符串 */
export type CanonicalUuid = string;

/** 64 位小写十六进制 SHA-256 摘要 */
export type Sha256Hex = string;

/**
 * 跨组件不透明标识（如 Core Request ID）。
 * 约束：非空、无首尾空白、不含 ASCII 控制字符（0x00-0x1F, 0x7F）。
 */
export type OpaqueId = string;

/** ISO-8601 UTC 时间戳（精确到秒或毫秒） */
export type IsoUtcTimestamp = string;

/** 统一 Owner 响应信封（Web BFF 与 Desktop Bridge 共享观测语义） */
export interface OwnerEnvelope<T> {
  /** 响应数据（保持 Owner 原始结构，或经标注的 D-9 安全投影） */
  data: T;
  /** 权威来源声明 */
  source: {
    owner: OwnerName;
    interface: string;
  };
  /** 客户端/BFF 观测到该快照的 UTC 时间 */
  observed_at: IsoUtcTimestamp;
  /**
   * 完整 Owner 原始响应的规范化 JSON SHA-256 摘要。
   * 语义：仅用于判断"相同或已变化"，绝不用于推断"更新或更旧"；
   * 若经过 D-9 安全投影，此哈希仍基于投影前的完整 Owner 响应计算。
   */
  content_sha256: Sha256Hex;
  /** 当响应经过浏览器安全脱敏投影时显式标注 */
  projection?: {
    kind: "browser_safe_metadata";
  };
}
```

### 3.2 跨端确定性 `uuid5 op_id` 派生规则

所有 `Projects` 写操作及需要幂等对账的调用必须传递规范 UUID 字符串 `op_id`。为保证 Web 前端、Web BFF 与 Desktop Rust Bridge 在断网重放或异常恢复时派生出**逐字节相同**的 `op_id`：

*   **固定命名空间 UUID（`BIOHARNESS_OP_NAMESPACE`）**：`6ba7b810-9dad-11d1-80b4-00c04fd430c8`（RFC 4122 DNS 命名空间常量，或仓库锁定的项目级命名空间 UUID，一旦发布永不更改）。
*   **规范输入字符串构造**：
    $$\text{name} = \text{join}(\texttt{":"}, [\text{client\_kind}, \text{session\_or\_profile\_id}, \text{turn\_or\_seq}, \text{action\_kind}, \text{target\_id}])$$
    *   `client_kind`：`"web"` 或 `"desktop"`；
    *   `session_or_profile_id`：当前会话 ID（无会话时使用稳定连接档案/操作批次 ID）；
    *   `turn_or_seq`：当前交互轮次序号或客户端单调动作计数；
    *   `action_kind`：枚举值，如 `"project.init"`、`"project.reroot"`、`"cell.create"`、`"record.save"`、`"record.link"`、`"cell.set_capabilities"`、`"request.link"`；
    *   `target_id`：目标规范路径或目标 `cell_id` / `request_id`。
*   **幂等与冲突语义**：
    *   相同 `op_id` + 相同规范载荷重放 → Owner 返回原已提交结果（幂等成功）；
    *   相同 `op_id` + 不同载荷 → Owner 返回 `OpConflict`（`409`）；
    *   写操作结果未知（进程被杀/SSH 断开）→ 先查询 `find_op(op_id)`，仅在确认 `ABSENT` 时使用**原 `op_id`** 补发，绝不生成新 `op_id` 重试。

---

## 4. 诚实性状态模型与 `UNAVAILABLE (Gap ID)` 契约（`src/honesty.ts`）

双端 UI 严禁对缺失能力、技术结束态或降级快照做乐观推断，必须直接绑定以下类型：

```typescript
/** 公开接口缺口编号（与跨仓 Gap Register 一一对应） */
export type KnownGapId =
  | "G09" // Cell ResearchIntent 创建后只读不可变（待裁定 O-3）
  | "G14" // bh begin 暂不支持调用方传入 --link-op-id
  | "G18" // Core now 不传 request_id 会隐式选取最新请求（客户端必须显式传参）
  | "G20" // 缺少单个 Request 完整历史（交付后/无 Scope）公开只读接口（待裁定 O-2）
  | "G23" // Hub tools/call 失败缺少结构化 _meta 错误码
  | "G27" // bh-mod install 失败缺少脱敏退出码与 stderr 尾部
  | "G31" // 受 Manager 托管工作区缺少 bh-mod core-config 公开写命令
  | "G33" // 非受管工作区 Core 配置缺少公开写入口（待裁定 O-5）
  | "G40" // RecordRef 缺少 saved_at / title / handoff 元数据
  | "G42" // Projects 暂未公开导出 Cell 间引用边（derived_edges）
  | "G47" // bh-mod 暂缺 model-route-list 脱敏列表命令
  | "G48" // 模型路由删除与 headers/fallback/options 写能力未开放（待裁定 O-8）
  | "G51" // Hub 缺少管理态 drain 接口（在线启停模块前需停 Hub）
  | "G63" // bh-mod configure 仅接受工作区外 0600 配置文件路径（不支持 stdin）
  | "G64" // 已在 BioHarness (Core) PR #143 (d5960cb) 修复；保留该 ID 供兼容旧版 Core 降级提示与 FI-08 只读回归测试
  | "CLIENT_SOURCE_CLI" // bh-receptor client 暂缺 source 子命令对接 /v1/sources
  | "O-4" // 远程管理员认证与传输安全方案待设计
  | "O-9"; // Receptor 附件落盘协议待定型

/** 标准缺口不可用声明（禁止前端自行计算或伪造替代数据） */
export interface UnavailableNotice {
  /** 受影响的视图或数据切片标识，如 "ref_edges" | "request_history" | "core_config_write" */
  part: string;
  /** 关联缺口编号 */
  gap: KnownGapId;
  /** 负责补齐该公开契约的权威组件 */
  owner: OwnerName;
  /** 面向研究者/管理员的诚实原因说明 */
  reason: string;
}

/** 能力与工具的严格生命周期状态（禁止合并） */
export type CapabilityLifecycleState =
  | "declared"    // 仅在 Cell capability_refs 或 Manifest 中声明，不代表已安装
  | "installed"   // 已在 Manager 安装记录中存在，不代表已绑定或可调用
  | "callable"    // 已绑定至当前 Hub 且探活可用
  | "unavailable"; // 不可用（须附带 Owner 返回的 unavailable-details 或 missing_external）

/** 记忆与证据的严格消费状态（禁止把检索命中等同于科学证实） */
export type EvidenceUsageState =
  | "retrieved" // 已检索召回
  | "selected"  // 已被模型/工具选中
  | "consumed"  // 已被纳入上下文处理
  | "verified"  // 哈希校验一致且经明确核验
  | "delivered"; // 已随 Core science_deliver 正式交付

/** 视图快照新鲜度与降级状态（503/断连时保留 last_confirmed_at，绝不置空） */
export type SnapshotFreshness =
  | { status: "fresh"; observed_at: IsoUtcTimestamp }
  | { status: "stale"; last_confirmed_at: IsoUtcTimestamp; reason: string }
  | { status: "unavailable"; reason: string; gap?: KnownGapId };
```

---

## 5. 四大上游 Owner 公开数据契约

### 5.1 Projects 公开契约（`src/projects.ts`）

严格映射 `bioharness_projects.__all__`（库 API 与 `bh-project` CLI 共享同一合同）：

```typescript
export interface ResearchIntent {
  question: string;
  purpose: string;
  scope: string;
  expected_delivery?: string | null;
}

export interface RecordRef {
  cell_id: CanonicalUuid;
  record_id: CanonicalUuid;
  sha256: Sha256Hex;
}

export interface SessionRef {
  host_kind: string;
  authority: string;
  session_id: string;
  launch_id?: string | null;
}

export interface ProjectManifest {
  schema_version: 1;
  project_id: CanonicalUuid;
  name: string;
  /** 规范化后的真实课题根目录（Web 浏览器端按需脱敏） */
  workspace_root: string;
  entry_cell_id: CanonicalUuid;
}

export interface CellManifest {
  schema_version: 1;
  cell_id: CanonicalUuid;
  project_id: CanonicalUuid;
  name: string;
  intent: ResearchIntent;
  /** 入口 Cell 为 null，子 Cell 指向父 Cell UUID */
  parent_cell_id: CanonicalUuid | null;
  workdir: string | null;
  /** 仅声明引用，不代表已安装或可调用 */
  capability_refs: OpaqueId[];
  /** 唯一归属于本 Cell 的 Core Request ID 列表 */
  request_ids: OpaqueId[];
  /** 历史兼容只读字段，非活跃会话注册表 */
  session_refs: SessionRef[];
  record_refs: RecordRef[];
  /** 若非 null，必须属于本 Cell 且存在于 record_refs 中 */
  last_handoff: RecordRef | null;
}

export interface ProjectGraphEdge {
  src: CanonicalUuid;
  dst: CanonicalUuid;
  /** G42 关闭前仅出现 "parent" 实线边 */
  kind: "parent" | "ref";
  source_field: string;
  record_id?: CanonicalUuid;
}

export interface ProjectGraph {
  nodes: CellManifest[];
  edges: ProjectGraphEdge[];
  entry_cell_id: CanonicalUuid;
  /** G42 未关闭前固定包含 { part: "ref_edges", gap: "G42", ... } */
  unavailable: UnavailableNotice[];
}

export interface EntryContext {
  project: ProjectManifest;
  cell: CellManifest;
  workdir: string | null;
  handoff_text: string | null;
  /** stat 可识别的损坏记录，UI 必须无条件显式展示 */
  damaged_records: RecordRef[];
  /** 无效 workdir 或交接读出告警，UI 必须无条件显式展示 */
  warnings: string[];
}

export interface RecordDocument {
  ref: RecordRef;
  text: string;
}

export interface ProjectCheckResult {
  damaged_t3: Record<string, string>;
  orphan_t3: string[];
  temp_files: string[];
  stale_exports: string[];
  unknown_cell_dirs: string[];
  scan_errors: Record<string, string>;
  deep_checked?: number;
}

export interface OperationLookupResult {
  status: "COMMITTED" | "ABSENT" | "UNKNOWN";
  op_id: CanonicalUuid;
  result?: unknown;
}

/** 可选纯展示分类（最多两级，严禁影响科学父子边或 Request 归属；对应 `bh-project category *`） */
export interface DisplayCategory {
  category_id: CanonicalUuid;
  name: string;
  parent_category_id: CanonicalUuid | null;
}

export interface DisplayAssignment {
  cell_id: CanonicalUuid;
  category_id: CanonicalUuid;
}

export interface ProjectDisplayState {
  schema_version: 1;
  project_id: CanonicalUuid;
  categories: DisplayCategory[];
  assignments: DisplayAssignment[];
}

/** `bh-project --root <R> file list [--path ""] [--limit N] [--offset 0]`（2026-12-26 PR #19 稳定接口） */
export interface WorkspaceDirEntry {
  name: string;
  kind: "dir" | "file";
  /** 目录为 null，普通文件为字节数；自动跳过隐藏条目（含 `.bioharness/`）及符号链接/junction */
  bytes: number | null;
}

export interface WorkspaceDirListing {
  path: string;
  entries: WorkspaceDirEntry[];
  offset: number;
  truncated: boolean;
  complete: boolean;
  next_offset: number | null;
}

/** `bh-project --root <R> file read --path <P> [--max-bytes N] [--offset 0]`（2026-12-26 PR #19 稳定接口） */
export interface WorkspaceFileRead {
  path: string;
  /** 无论是否分页截断，始终返回整文件 SHA-256 摘要 */
  sha256: Sha256Hex;
  bytes: number;
  offset: number;
  returned_bytes: number;
  truncated: boolean;
  complete: boolean;
  next_offset: number | null;
  /** 如 `"utf-8"` 或 `"binary"` */
  encoding: string;
  text: string | null;
  content_base64: string | null;
}
```

#### Projects 写操作载荷契约

```typescript
export interface InitProjectInput {
  root: string;
  /** force=true 提升单个既有课题时可省略，且即使传入也不会覆盖旧值 */
  name?: string;
  question?: string;
  purpose?: string;
  scope?: string;
  expected_delivery?: string | null;
  workspace_template?: "auto" | "none";
  force?: boolean;
  /** force=true 时调用方必须要求用户显式二次确认 */
  confirm_force?: boolean;
  op_id: CanonicalUuid;
}

export interface CreateCellInput {
  parent_cell_id: CanonicalUuid;
  name: string;
  question: string;
  purpose: string;
  scope: string;
  expected_delivery?: string | null;
  workdir?: string | null;
  capability_refs?: OpaqueId[];
  op_id: CanonicalUuid;
}

export interface SaveRecordInput {
  text: string;
  handoff: boolean;
  op_id: CanonicalUuid;
  /** 可选乐观锁 CAS：防止多会话并发覆盖最新 Handoff */
  check_expected_handoff?: boolean;
  expected_last_handoff?: RecordRef | null;
}

export interface LinkRecordInput {
  ref: RecordRef;
  op_id: CanonicalUuid;
}

export interface SetCapabilityRefsInput {
  refs: OpaqueId[];
  op_id: CanonicalUuid;
}

export interface LinkRequestInput {
  request_id: OpaqueId;
  /** LINK_PENDING 补登记时必须传入原 link_op_id */
  op_id: CanonicalUuid;
}
```

### 5.2 Core 科学主线契约（`src/core.ts`）

严格映射 `bioharness-host now --workspace <root> <request_id>` 只读输出（每次读取必须显式传入 `request_id`，遵循 `G18`）：

```typescript
export type CoreQuestionType = "EXPLAIN" | "EVALUATE" | "ANALYZE";

export type CorePhase =
  | "IDLE"
  | "FRAMING"
  | "PLANNING"
  | "EXECUTING"
  | "DELIVERING"
  | "DELIVERED"
  | "PARTIAL"
  | "ABANDONED";

/** 非阻塞科学评审结论（严格作为建议态展示，绝不渲染为审批拦截门禁） */
export type ReviewVerdict =
  | "SUPPORTED"
  | "SUPPORTED_WITH_LIMITATIONS"
  | "CONCERNS"
  | "NOT_SUPPORTED"
  | "UNCLASSIFIED"
  | "UNREVIEWED";

export type DeliveryKind =
  | "FINAL"
  | "PARTIAL"
  | "QUESTION_FOR_USER"
  | "ABANDONED";

export interface CoreMainlineAmendment {
  id: string; // 如 "A1"
  status: "PENDING" | "CONFIRMED" | "SUPERSEDED";
  reason: string;
  proposed_objective?: string;
  proposed_requirements?: Record<string, string>;
}

export interface CoreMainline {
  version: number;
  purpose: string;
  /** 锁定需求映射，如 { R1: "...", R2: "..." } */
  requirements: Record<string, string>;
  amendments?: CoreMainlineAmendment[];
}

export interface CoreStepReview {
  verdict: ReviewVerdict;
  summary?: string;
  concerns?: string[];
  suggestions?: string[];
  reviewer?: string;
}

export interface CorePlanStep {
  id: string;
  title?: string;
  kind?: "KNOWLEDGE" | "ANALYSIS" | "EXPLORE" | string;
  status?: "PENDING" | "IN_PROGRESS" | "SUBMITTED" | "COMPLETED" | "FAILED" | string;
  /** 关联的锁定需求 ID 列表（如 ["R1", "R2"]） */
  serves?: string[];
  why?: string;
  method?: string;
  parameters?: Record<string, unknown>;
  deliverable?: string;
  check?: string;
  /** 忠实绘制多前驱依赖边；前端严禁自行做依赖环校验 */
  depends_on?: string[];
  needs?: {
    use_resources?: string[];
    no_registered_module_for?: string[];
  };
  summary?: string;
  last_review?: CoreStepReview | null;
}

export interface CoreDelivery {
  kind: DeliveryKind;
  answer: string;
  limitations?: string[];
  review_summary?: string;
  /** Core 原文披露声明（必须完整透出，严禁删改或弱化） */
  disclosure: string;
  execution_verified: false;
  scientific_truth_verified: false;
}

export interface CoreNowSnapshot {
  ok: boolean;
  request_id: OpaqueId;
  phase: CorePhase | string;
  action: string;
  must_not_stop: boolean;
  instruction?: string;
  /** 原始科研问题原文 */
  question?: string;
  question_type?: CoreQuestionType;
  mainline?: CoreMainline;
  plan?: {
    version?: number;
    steps?: CorePlanStep[];
    plan_review?: CoreStepReview | null;
  };
  open_concerns?: string[];
  deviations?: unknown[];
  /** 提交后底层文件发生变更的警告列表 */
  evidence_changed_since_submission?: unknown[];
  delivery?: CoreDelivery | null;
  /** 下一合法调用提示 */
  call?: {
    tool: string;
    arguments: Record<string, unknown>;
  };
}
```

### 5.3 Modules Hub / Manager 与 D-9 安全投影契约（`src/modules.ts`）

```typescript
/** Hub tools/list _meta 中的工具发行身份 */
export interface HubToolIdentity {
  identity_schema_version: 1;
  workspace_id: string;
  generation: number;
  installation_id: string;
  module: string;
  instance_id?: string;
  version: string;
  revision: string;
  tree: string;
  authority_node?: string;
}

/** Hub tools/list _meta 中的不可用详情 */
export interface HubUnavailableDetail {
  tool: string;
  code: string; // 如 "UPSTREAM_UNAVAILABLE" | "MISSING_EXTERNAL"
  reason: string;
  module?: string;
}

export interface HubToolDescriptor {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  _meta?: {
    "bioharness/hub"?: HubToolIdentity;
    [key: string]: unknown;
  };
}

export interface HubCatalogPage {
  tools: HubToolDescriptor[];
  nextCursor?: string | null;
  _meta?: {
    "bioharness/tool-identities"?: Record<string, HubToolIdentity>;
    "bioharness/unavailable-details"?: HubUnavailableDetail[];
    [key: string]: unknown;
  };
}

/** D-9 浏览器安全投影：Hub core-config（严禁含宿主机 path） */
export interface SafeHubCoreConfig {
  schema_version: 1;
  workspace_id: string;
  generation: number;
  present: boolean;
  sha256: Sha256Hex;
}

/** D-9 浏览器安全投影：Hub cli-bindings 条目（严禁含 release_root / argv / entrypoint） */
export interface SafeHubCliBindingEntry {
  identity_schema_version: 1;
  workspace_id: string;
  generation: number;
  installation_id: string;
  module: string;
  instance_id?: string;
  revision: string;
  tree: string;
  authority_node?: string;
  version: string;
  uid?: number;
  contribution?: string;
  actions?: string[];
  sha256: Sha256Hex;
}

export interface SafeHubCliBindings {
  schema_version: 1;
  identity_schema_version: 1;
  workspace_id: string;
  generation: number;
  entries: SafeHubCliBindingEntry[];
}

/** 脱敏模型路由摘要（绝不含 base_url 或 API Key 明文） */
export interface ModelRouteSummary {
  name: string;
  kind?: "chat" | string;
  protocol?: string;
  model?: string;
  credential_status?: "AVAILABLE" | "MISSING" | "UNKNOWN";
  fallback?: string[];
  header_names?: string[];
  option_names?: string[];
  limits?: Record<string, unknown>;
}

/** 管理写操作单次直调结果（D-7：无队列、无重试） */
export interface ManagerWriteOutcome {
  status: "CONFIRMED" | "REFUSED" | "MANAGER_OUTCOME_UNKNOWN";
  generation?: number;
  config_drift?: boolean;
  binding_drift?: boolean;
  pending_recovery?: boolean;
  hub_current?: boolean;
  owner_payload?: unknown;
  refreshed_status?: unknown;
}
```

### 5.4 Receptor Headless HTTP / SSE 与 Ledger 契约（`src/receptor.ts`）

```typescript
export type ThinkingLevel =
  | "on"
  | "off"
  | "minimal"
  | "low"
  | "medium"
  | "high"
  | "xhigh"
  | "max";

export type RunMode = "research" | "chat";

export type RunEndReason =
  | "COMPLETED"
  | "DELIVERED"
  | "INTERRUPTED"
  | "NO_PROGRESS"
  | "HOOK_FAILED"
  | "ERROR";

/** D-9 安全投影后的 Receptor /v1/info 响应 */
export interface SafeReceptorInfo {
  version: string;
  service?: string;
  transport?: string;
  routes: {
    name: string;
    protocol?: string;
    model?: string;
  }[];
  tools?: {
    core?: string[];
    hub?: string;
    direct?: string;
  };
  capabilities: Record<string, boolean>;
  organization?: Record<string, string | number | boolean>;
}

export interface RunStartInput {
  mode: RunMode;
  /** Research 模式必填 */
  project_root?: string;
  cell_id?: CanonicalUuid;
  /** 指定已有 Request 则从 science_now 续接；省略则由 Receptor 执行 begin + link */
  request_id?: OpaqueId;
  /** 用户原始文本，原样透传（绝不改写或拼接至 Shell） */
  user_message: string;
  route: string;
  thinking?: ThinkingLevel;
  save_t3?: boolean;
}

export interface RunContinueInput {
  run_id?: OpaqueId;
  conversation_id?: OpaqueId;
  /** 用户新回合原话，经 Core prompt hook 传递（唯一合法主线修订确认路径） */
  user_message: string;
}

export interface RunStartResult {
  run_id: OpaqueId;
  conversation_id: OpaqueId;
}

/** 脱敏后的源载荷引用（严禁暴露宿主机私有目录） */
export interface SafeSourceRef {
  operation_id?: string;
  media_type?: string;
  capture?: string;
  sha256?: Sha256Hex;
  bytes?: number;
}
```

#### Receptor SSE 事件信封与 19 种事件负载（Discriminated Union）

所有 SSE 流订阅必须携带 `Last-Event-ID` 支持断线续传，消费端严格按 `event.run_id === activeRunId && event.seq > lastSeq` 去重：

```typescript
export interface ReceptorSseEnvelope<T extends ReceptorEventPayload = ReceptorEventPayload> {
  /** 单调递增事件序号，同时作为 SSE id 字段 */
  seq: number;
  ts: IsoUtcTimestamp;
  conversation_id: OpaqueId;
  run_id: OpaqueId;
  type: T["type"];
  data: T["data"];
}

export type ReceptorEventPayload =
  | { type: "run.started"; data: { cell_id?: CanonicalUuid; request_id?: OpaqueId; mode?: RunMode } }
  | { type: "request.bound"; data: { request_id: OpaqueId } }
  | { type: "user.message"; data: { text: string } }
  | { type: "model.request"; data: { route: string; model?: string } }
  | { type: "model.delta"; data: { text: string } }
  | { type: "model.response"; data: { usage?: Record<string, unknown> } }
  | { type: "assistant.message"; data: { text: string } }
  | { type: "tool.call"; data: { call_id: string; tool: string; server: "core" | "hub" | "direct" | string; args: unknown } }
  | {
      type: "tool.result";
      data: {
        call_id: string;
        tool: string;
        server: "core" | "hub" | "direct" | string;
        is_error: boolean;
        state?: "SUCCEEDED" | "FAILED" | "OUTCOME_UNKNOWN" | string;
        meta?: { "bioharness/hub"?: HubToolIdentity; [key: string]: unknown };
        result_ref?: SafeSourceRef | unknown;
      };
    }
  | {
      type: "delegate.status";
      data: {
        operation_id: string;
        role?: string;
        state: "QUEUED" | "RUNNING" | "WAITING_TOOL" | "FINISHED" | "FAILED" | string;
        tool?: string;
      };
    }
  | {
      type: "delegate.result";
      data: {
        operation_id: string;
        name?: string;
        state: string;
        source_ref?: SafeSourceRef;
        report_ref?: SafeSourceRef;
      };
    }
  | {
      type: "core.state";
      data: {
        request_id: OpaqueId;
        phase: CorePhase | string;
        action: string;
        must_not_stop: boolean;
        anchor?: string;
        plan_version?: number;
      };
    }
  | {
      type: "link.pending";
      data: {
        request_id: OpaqueId;
        link_op_id: CanonicalUuid;
        reason?: string;
      };
    }
  | {
      type: "hook.result";
      data: {
        event: "prompt" | "post-tool" | "stop" | string;
        outcome: "none" | "context" | "block" | "HOOK_FAILED";
        exit_code: number;
        message?: string;
      };
    }
  | { type: "stop.blocked"; data: { reason: string } }
  | { type: "stop.no_progress"; data: { since_seq?: number; evidence?: unknown } }
  | { type: "run.waiting_user"; data: { kind: "QUESTION_FOR_USER" | "MAINLINE_AMENDMENT" | "ask" | string; prompt?: string } }
  | {
      type: "run.ended";
      data: {
        reason: RunEndReason;
        detail?: string | null;
        /**
         * null 表示 Receptor 未持有 Core 关闭权威，UI 必须渲染为 "UNKNOWN"，
         * 严禁推断为已交付或已关闭。
         */
        request_open: boolean | null;
        request_authority?: "Core";
      };
    }
  | { type: "error"; data: { code: string; message: string; owner?: OwnerName | string } };
```

### 5.5 ADR-002 增补契约：执行不确定态、Direct SSH 与混合模式远端路径绑定（`src/execution.ts`）

依据 [`ADR-002`](../decisions/ADR-002-local-first-desktop-and-unified-runtime.md)，本节补充三类跨端强约束契约，用于闭合原生作业未决态误记漏洞、规范 Tier 0 纯 SSH 受控执行边界，并解决本机 Project 挂载远端 Linux Hub/计算节点时的跨平台路径语义冲突。

#### 5.5.1 三层状态解耦与 `NATIVE_OUTCOME_UNKNOWN` 契约

客户端与宿主必须严格区分三层独立状态，**严禁将 MCP/SSH 通信成功等同于原生作业成功或科研结论成立**：

```typescript
/** 三层状态投影模型（ADR-002 §6 / Track 0 P0 强制约束） */
export interface ThreeLayerExecutionStatus {
  /** 1. 通信层：MCP / HTTP / SSH 传输通道是否成功收到响应 */
  transport_status: "RETURNED" | "TIMEOUT" | "DISCONNECTED" | "PROTOCOL_ERROR";
  /** 2. 实际执行层：受控原生操作在目标宿主的确定性结果 */
  execution_status:
    | "SUCCEEDED"
    | "FAILED"
    | "REFUSED"
    | "NATIVE_OUTCOME_UNKNOWN"
    | "DIRECT_OUTCOME_UNKNOWN"
    | "UNKNOWN";
  /** 3. 科研层：仅由 BioHarness-Core 权威裁定，技术成功绝不推导出 DELIVERED */
  scientific_status: "OPEN" | "DELIVERED" | "PARTIAL" | "UNKNOWN";
}

/** Workspace Hub 捕获 JobOutcomeUnknown 后返回的结构化未决载荷 */
export interface NativeOutcomeUnknownPayload {
  schema: "workspace-hub.agent-operation.v1";
  status: "unknown";
  code: "NATIVE_OUTCOME_UNKNOWN";
  tool: "workspace_job_submit" | "workspace_schedule_submit" | string;
  operation_id: string | null;
  policy_revision: string;
  /** 明确引导通过只读状态接口核对远端真实状态，严禁自动重提交 */
  safe_next_action: "workspace_job_status" | "workspace_schedule_status" | "verify_native_state";
  automatically_retried: false;
}
```

*   **模块侧强制约束（`workspace_hub/mcp.py`）**：当 `agent_ops.execute(...)` 返回 `status === "unknown"` 或 `code === "NATIVE_OUTCOME_UNKNOWN"` 时，MCP `CallToolResult` **必须设置 `is_error = true`**，同时完整保留 `structured_content`（即上述 `NativeOutcomeUnknownPayload`），确保模型与 UI 仍可读取 `operation_id` 与 `safe_next_action`。
*   **Receptor 侧纵深防御（`receptor/owners.py`）**：即便上游模块遗漏 `is_error = true`，只要 `structured_content` 或文本 JSON 载荷包含 `status === "unknown"` 或 `code === "NATIVE_OUTCOME_UNKNOWN"`，`PinnedHub.call()` 与 `module_result_state()` **必须**将其分类为 `UNKNOWN`、置位 `PinnedHub._unknown = true` 并抛出 `HubOutcomeUnknown`，使 `Ledger` 落盘 `UNKNOWN` 并通过跨会话 `unresolved_mutations(project_root, cell_id, request_id)` 阻断后续存在依赖关系的写操作，直至人工/只读对账完成。

#### 5.5.2 Tier 0 远控：Receptor Direct 纯 SSH 受控执行契约

依据 `ADR-002 §5` 与 Modules 开发手册职责分工：**设备目录、文件校验传输与原生 Slurm/Pueue 作业归 `Workspace Hub`；普通脚本与受控命令执行归 `Receptor Direct`（`receptor/direct.py` 新增 `ssh` 传输适配）**，严禁在 `Workspace Hub` 中新增通用 Shell。

```typescript
export type DirectTransportKind = "nexus" | "agentdock_local" | "ssh";

/** Direct SSH 受控执行请求（复用 Workspace Hub W1 设备声明与 allowed_roots） */
export interface DirectSshExecutionRequest {
  operation_id: CanonicalUuid;
  transport: "ssh";
  /** 必须在已校验 W1 nodes.toml 中声明且 kind === "ssh" */
  device_id: string;
  /** 远端 POSIX 绝对工作目录，必须位于该设备 allowed_roots 内 */
  remote_workdir: string;
  /** 有界前台/短时脚本绝对路径（位于 remote_workdir 内）及其派发前 SHA-256 */
  script_path: string;
  script_sha256: Sha256Hex;
}

/** Direct SSH 执行回执或断连未决态 */
export interface DirectSshExecutionResult {
  operation_id: CanonicalUuid;
  device_id: string;
  transport: "ssh";
  state: "SUCCEEDED" | "FAILED" | "REFUSED" | "DIRECT_OUTCOME_UNKNOWN";
  exit_code: number | null;
  /** 仅在明确未派发时为 false；SSH 断连/超时一律记为 true（可能已执行，禁止静默重放） */
  may_have_executed: boolean;
  safe_next_action?: "inspect_remote_state" | "reconcile_required";
}
```

*   **无守护进程定位与命令约束**：`Direct SSH` 仅面向**有界前台/短时脚本执行**，使用固定 OpenSSH `argv`（`ssh -T -o BatchMode=yes -o StrictHostKeyChecking=yes -o ForwardAgent=no -- <ssh_host>`），不自研远端迷你守护进程；长时后台计算或断网关机续跑统一走 `Workspace Hub` W3 原生队列（`Slurm` / `Pueue`）或 Tier 1 远端完整 BH 宿主。
*   **写前落盘与隔离声明**：派发前必须落盘不可变意图标记；任意 SSH 断连或回执丢失一律进入 `DIRECT_OUTCOME_UNKNOWN` 并触发跨会话写阻断对账。工作目录校验仅作显式范围声明，**真实文件系统与进程隔离边界由远端操作系统账户权限及执行环境决定**。

#### 5.5.3 混合模式跨机路径绑定契约（`RemoteExecutionBinding`）与共享 Hub 槽位

当本机权威 `Project / Cell`（如 Windows 或 macOS 本地目录）调用远端 Linux 计算节点、远端 `Workspace Hub` 或远端共享 `bh-hub` 时，**严禁将本机非 POSIX 路径或本机绝对路径原样作为远端 `bioharness/execution.canonical_path` 透传**，必须经显式 `RemoteExecutionBinding` 建立双向锚定与 SHA-256 证据回收：

```typescript
/** 混合模式：本机权威 Cell 与远端 Linux 授权执行目录的显式绑定 */
export interface RemoteExecutionBinding {
  schema_version: 1;
  binding_id: CanonicalUuid;
  project_id: OpaqueId;
  cell_id: OpaqueId;
  /** 本机权威 Cell 目录（仅在本机消费，严禁原样转发给远端 Linux Hub） */
  local_cell_workdir: string;
  /** 远端目标节点标识（对应 W1 device_id 或远端授权连接档案 ID） */
  remote_device_id: string;
  /** 远端 Linux POSIX 绝对执行目录（以 "/" 开头、无 ".."、位于目标节点 allowed_roots 内） */
  remote_execution_root: string;
  /** 远端产出物拉回本机后的落点子目录（相对 local_cell_workdir，禁止逃逸） */
  local_evidence_subdir: string;
  /** 强制启用 SHA-256 逐文件核验，未通过校验的产物不得写入 Core 证据引用 */
  require_sha256_verification: true;
  created_at: IsoTimestamp;
}

/** 远端产物回收至本机 Cell 后的校验回执 */
export interface RemoteEvidencePullReceipt {
  binding_id: CanonicalUuid;
  remote_canonical_path: string;
  remote_sha256: Sha256Hex;
  local_relative_path: string;
  local_sha256: Sha256Hex;
  bytes: number;
  verified: boolean;
  pulled_at: IsoTimestamp;
}

/** 混合共享能力槽位（ADR-002 §5：本机私有课题按需挂载远端共享只读 Hub/MCP） */
export interface SharedHubOverlayBinding {
  overlay_id: CanonicalUuid;
  label: string;
  endpoint_kind: "bh_hub_ssh" | "unified_http_mcp";
  /** 共享槽位默认只读，不自动授予私有课题写权限或扩大本地执行范围 */
  access_mode: "read_only" | "scoped_explicit";
  /** 独立鉴权引用（如远端 0600 Token 文件路径引用），绝非明文凭据 */
  credential_ref: string;
  /** 远端共享槽位故障时独立降级，不得阻断本机私有 Project/Core 运行 */
  independent_degradation: true;
}
```

---

## 6. 证据三元完整性与有界预览契约（`src/evidence.ts`）

```typescript
/** 证据精确锚点（严格取自 Core 提交记录，严禁拼接任意客户端路径） */
export interface EvidenceAnchor {
  workspace_root: string;
  request_id: OpaqueId;
  submission_id: string;
  evidence_id: string;
  recorded_sha256: Sha256Hex;
}

/** 证据三元完整性核验条（必须独立报告三项事实，绝不以现行文件冒充历史快照） */
export interface EvidenceIntegrityBar {
  /** 1. 请求提交记录中登记的引用是否匹配 */
  recorded_reference_match: boolean;
  /** 2. Core 快照摘要是否完整可核验 */
  core_snapshot_integrity: "VERIFIED" | "UNAVAILABLE" | "MISMATCH";
  /** 3. 授权根下现行目标文件的实时哈希比对状态 */
  live_file_status: "MATCHES_RECORDED" | "DRIFTED" | "UNREADABLE" | "OUTSIDE_ROOTS";
  recorded_sha256: Sha256Hex;
  live_sha256?: Sha256Hex | null;
  bytes?: number | null;
}

export interface EvidenceTextPreview {
  kind: "text";
  integrity: EvidenceIntegrityBar;
  content: string;
  truncated: boolean;
  /** 直接哈希上限 64 MiB；超出时标注 */
  hash_limit_exceeded?: boolean;
}

export interface EvidenceTablePreview {
  kind: "table";
  integrity: EvidenceIntegrityBar;
  columns: string[];
  rows: Record<string, unknown>[];
  offset: number;
  limit: number;
  /** 截断时必须为 null，严禁伪造全表总行数 */
  total_rows: number | null;
  /** 明确披露排序仅作用于当前已加载页 */
  sort_scope: "loaded_rows_only" | "full_dataset";
}

export type EvidencePreviewResponse =
  | EvidenceTextPreview
  | EvidenceTablePreview
  | {
      kind: "binary" | "pdf" | "image" | "code" | "html_sandboxed";
      integrity: EvidenceIntegrityBar;
      mime_type: string;
      /** 当二进制不可文本预览时返回 "BINARY_PREVIEW_NOT_SUPPORTED" */
      unavailable_reason?: string;
    };
```

---

## 7. 统一错误码字典与跨端映射规范（`src/errors.ts`）

### 7.1 标准错误载荷结构

```typescript
export interface OwnerErrorDetail {
  /** 错误来源："web" | "desktop-bridge" | 或具体 OwnerName */
  origin: "web" | "desktop-bridge" | OwnerName;
  /** 规范机器可读错误码（见下表） */
  code: OwnerErrorCode;
  /** 面向用户/运维的脱敏可读描述（禁止含宿主机绝对路径或明文凭据） */
  message: string;
  /** 关联缺口编号（若由已知未闭环缺口引起） */
  gap_id?: KnownGapId;
  /** 是否允许对只读操作自动退避重试（具副作用写操作一律 false） */
  retryable: boolean;
  /** 是否要求锁定写入口并进入幂等对账流程 */
  requires_reconciliation: boolean;
  /** 脱敏后的原始 Owner 拒绝载荷 */
  owner?: {
    exception?: string;
    message?: string;
  };
}
```

### 7.2 全量错误码映射字典

| 错误码（`OwnerErrorCode`） | 归属来源 | HTTP 状态（Web） | Desktop Bridge 映射 | UI 展示与恢复动作 |
|---|---|---|---|---|
| `ProjectNotFound` | `bioharness-projects` | `404` | `NotFound` | 提示指定路径非有效课题，引导使用 `locate` 或新建课题 |
| `CellNotFound` | `bioharness-projects` | `404` | `NotFound` | 刷新课题树，提示目标研究分支不存在 |
| `ProjectExists` | `bioharness-projects` | `409` | `Conflict` | 表单内联提示目录已是课题（附 `project_id`），禁止覆盖 |
| `NestedProject` | `bioharness-projects` | `409` | `Conflict` | 提示目标路径位于另一课题内部，拒绝嵌套创建 |
| `ContainsProject` | `bioharness-projects` | `409` | `Conflict` | 若下方恰含 1 个课题，弹出显式二次确认（`force=true` 提升）；多个则拒绝 |
| `InvalidProject` | `bioharness-projects` | `409` | `Conflict` | 原文透出结构异常（如符号链接 `.bioharness` 或根绑定漂移） |
| `DamagedRecord` | `bioharness-projects` | `409` | `IntegrityError` | 红框警示记录文件损坏，绝不降级展示替代内容 |
| `RecordRefDigestMismatch` | `bioharness-projects` | `409` | `IntegrityError` | 提示登记的 `sha256` 与目标记录摘要不匹配 |
| `RecordRefNotRegistered` | `bioharness-projects` | `409` | `Conflict` | 提示引用的记录未在源 Cell 中登记 |
| `OpConflict` | `bioharness-projects` | `409` | `Conflict` | 提示 `op_id` 载荷冲突或 CAS `expected_last_handoff` 已过期，引导刷新后重审 |
| `RequestOwned` | `bioharness-projects` | `409` | `Conflict` | 提示该 Request 已归属其他 Cell，拒绝重复绑定 |
| `UnknownOperation` | `bioharness-projects` | `502` | `ReconcileRequired` | 提示写操作提交状态未知，引导调用 `find_op(op_id)` 对账 |
| `DisplayInvalid` | `bioharness-projects` | `422` | `ValidationError` | 提示展示分类规则违反（如超过 2 级或尝试分类入口 Cell） |
| `REQUEST_NOT_IN_PROJECT` | `web` / `desktop-bridge` | `404` | `ScopeMismatch` | 拦截 `Core now` 调用，提示该 Request 不属于当前课题任何 Cell |
| `REQUEST_UNREADABLE` | `bioharness-core` | `502` | `OwnerRefusal` | 原文展示 Core 不可读提示，保留状态文件，严禁自动重放 |
| `EVIDENCE_OUTSIDE_ROOTS` | `bioharness-core` / `web` | `403` | `PermissionDenied` | 拒绝越界文件读取，列出允许的 `evidence_roots` 边界提示 |
| `HOOK_FAILED` | `bioharness-core` | `502` | `HookFailed` | 置顶展示钩子失败横幅与原始错误，终止当前回合，严禁自动重试 |
| `HUB_UNCONFIGURED` / `MANAGER_UNCONFIGURED` | `web` / `desktop-bridge` | `503` | `Unavailable` | 面板呈现「未配置 Hub/Manager」诚实降级态 |
| `HUB_UNREACHABLE` / `RUNNER_UNREACHABLE` | `web` / `desktop-bridge` | `502` | `TransportError` | 保留上次已确认快照与时间戳，提示检查宿主回环服务 |
| `HUB_PRIVATE_PATH_IN_RESPONSE` | `web` | `502` | — | D-9 投影安全守卫触发 fail-closed，扣留含宿主机路径的响应 |
| `RUNNER_CREDENTIAL_REFLECTED` / `HUB_CREDENTIAL_REFLECTED` | `web` / `desktop-bridge` | `502` | `SecurityViolation` | 检测到原始响应体反射明文凭据，立即扣留并脱敏告警 |
| `MANAGER_OUTCOME_UNKNOWN` | `web` / `desktop-bridge` | `502` | `ReconcileRequired` | 管理子进程异常退出/超时，立即重读 `bh-mod status` 并如实展示未知态，绝不重试 |
| `UPSTREAM_UNAVAILABLE` | `modules-hub` | `503` | `Unavailable` | 原文展示外部依赖不可用原因（如离线文献库），标记能力为 `unavailable` |
| `RUN_ACTIVE` | `bioharness-receptor` | `409` | `Conflict` | 提示当前会话已有运行中回合，引导使用 `continue` 或 `interrupt` |
| `BINARY_PREVIEW_NOT_SUPPORTED` | `web` / `desktop-bridge` | `415` | `UnsupportedMedia` | 提示二进制文件不支持文本预览，引导使用对应多模态查看器 |
| `EVIDENCE_CONTENT_DRIFT` | `web` / `desktop-bridge` | `409` | `IntegrityError` | 现行文件哈希已偏离提交记录，展开原/现 SHA-256 对比告警 |
| `NATIVE_OUTCOME_UNKNOWN` | `workspace-hub` / `bioharness-receptor` | `502` | `ReconcileRequired` | 远端原生作业（Slurm/Pueue 等）已派发但回执丢失；强制 `is_error=true`、置位 `PinnedHub._unknown` 并阻断依赖写操作，引导只读查询 `safe_next_action` 对账，严禁自动重提 |
| `DIRECT_OUTCOME_UNKNOWN` | `bioharness-receptor` | `502` | `ReconcileRequired` | `Direct SSH` / `Direct` 脚本派发后断连或回执未知；锁定依赖写操作并提示核对远端实际状态，绝不静默重放 |
| `HYBRID_PATH_UNBOUND` / `NON_POSIX_EXECUTION_PATH` | `desktop-bridge` / `bioharness-receptor` | `422` | `ValidationError` | 拦截未绑定 `RemoteExecutionBinding` 或将本机非 POSIX 路径透传给远端 Linux Hub 的调用（fail-closed） |
| `LOCAL_HOST_UNSUPPORTED_PLATFORM` | `desktop-bridge` | — | `Unavailable` | C1 原生跨平台改造验收前，Windows/macOS 拒绝启用 `TransportMode::Local` 并提示连接远端宿主 |

---

## 8. 验收定义与测试向量规范（Verification & Test Vectors）

1.  **零传输与零平台依赖 AST 门禁**：
    *   自动化静态检查扫描 `packages/owner-contracts/src/`，确保零 `fetch`、`XMLHttpRequest`、`WebSocket`、`@tauri-apps/*`、`react`、`react-dom`、`fs`、`child_process` 导入；验证生成的 `schemas/*.schema.json` 与 TypeScript 类型 100% 同步。
2.  **跨语言确定性 `uuid5` 与 `content_sha256` 向量对齐**：
    *   `tests/vectors.json` 提供至少 10 组标准输入（含中文科研问题、特殊标点、嵌套键序不同的 JSON 对象），要求 TypeScript（`owner-contracts`）、Python（`bioharness_web.bff.common`）与 Rust（`desktop-bridge`）计算出的 `op_id` 与 `content_sha256` 逐字符一致。
3.  **SSE 投影、三层状态与混合路径边界单元测试**：
    *   覆盖乱序/重复 `seq` 丢弃、`model.delta` 后接 `assistant.message` 去重覆盖、`run.ended` 携带 `request_open: null` 时强制投影为 `"UNKNOWN"`、以及流提前 EOF 未收到 `run.ended` 时触发断线可续传态（绝不误判为成功）；
    *   覆盖 `NATIVE_OUTCOME_UNKNOWN` 与 `DIRECT_OUTCOME_UNKNOWN` 故障注入（包括模拟上游漏设 `is_error=true` 的纵深防御），断言结果绝不投影为 `SUCCEEDED` 且 `requires_reconciliation === true`；
    *   覆盖 `RemoteExecutionBinding` 负向向量：Windows 路径或含 `..` 路径直接透传给远端 Linux Hub 必须 fail-closed 返回 `NON_POSIX_EXECUTION_PATH` / `HYBRID_PATH_UNBOUND`。
4.  **去敏感化门禁**：
    *   CI 正则扫描全包源码、Schema 与测试向量，确保零真实服务器标识、用户名、绝对宿主机路径或凭据残留。
