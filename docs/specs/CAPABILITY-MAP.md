# Capability Map: BioHarness Clients (Web & Desktop)

> **文档状态**：Draft — 已同步 [`ADR-001`](../decisions/ADR-001-desktop-shell-selection.md) 桌面端技术路线，等待人工签核其余模块边界与构建顺序（Phase 0 门禁）。
> **定位**：双端客户端研发的能力拆分总索引。所有稳定模块 ID 一经评审通过不再中途更名；后续各模块的详细技术规格统一按 `SPEC-<module-id>.md` 命名并回链至此图。

## 1. 拆分依据

BioHarness 客户端研发同时覆盖 **Web 端（Browser UI + 轻 BFF）** 与 **Desktop 端（Tauri v2 壳 + Rust 原生 CLI/SSH 桥）** 两条独立产品线，并依据 [`ADR-001`](../decisions/ADR-001-desktop-shell-selection.md) 共享两层完全无状态的公共资产：**上游公开契约（`owner-contracts`）** 与 **纯展示科研组件库（`shared-ui`）**。各模块拥有独立的消费者、安全边界与验收标准，可独立开发、测试与替换，且双端传输层与认证层保持绝对解耦。

## 2. 稳定模块清单

| Module ID | 所属产品线 | 核心职责 | 边界约束（严禁越界） | Depends on |
|---|---|---|---|---|
| `owner-contracts` | 双端共享（契约层） | 定义上游 `Projects`、`Core`、`Receptor`、`Modules Hub/Manager` 的公开数据结构、错误码、事件信封（SSE Envelope）、`op_id` 派生规则与 `UNAVAILABLE (Gap ID)` 状态模型 | 仅映射公开接口契约；不定义第二科学状态机或私有文件 Schema | — |
| `shared-ui` | 双端共享（无状态展示层） | 基于 React 18 + Radix/Shadcn + Tailwind v4 + StyleKit Token 封装纯展示科研组件：Project/Plan DAG（`@xyflow/react` + `@dagrejs/dagre`）、Cell/T3 检查器、Core 主线/评审/交付卡片、证据完整性条与有界预览器（`AG Grid Community`、自托管 `PDF.js`、只读 `Monaco`、`react-markdown`/`KaTeX`/`DOMPurify`）、执行轨迹与能力目录检查器 | **绝对无状态、零传输/运行时依赖**：仅通过 `props` 与回调接收数据；严禁引入 `fetch`、`@tauri-apps/*`、路由控制、认证逻辑或任何后端 SDK | `owner-contracts` |
| `local-sandbox` | 双端共享（开发基础设施） | 提供无服务器本地隔离沙箱：版本锁定的公开 Owner 栈引导脚本、合成多 Cell 课题生成器、确定性 `FunctionModel` 模拟驱动、故障注入钩子（只读 DB / 进程异常退出 / SSE 提前 EOF）及 Desktop 专用本地 Docker `sshd` 环回测试容器 | 仅用于工程开发与 CI 验证；严禁包含私有科研数据、隐藏评测 Gold 或真实运维凭据 | `owner-contracts` |
| `web-bff` | BioHarness-Web | Python FastAPI 轻量后端：浏览器本地账号认证（scrypt + HttpOnly Cookie）、授权 `scan_roots` 校验、Projects 公开库适配、Core 只读封装、Hub/Receptor 代理、D-9 宿主机路径安全投影、有界安全证据预览、本地操作员 loopback 管理写通道与 SSE 失效广播 | 严禁内置模型循环、工具分发、子 Agent 调度、第二 Run Ledger、自定义操作队列或本地锁（D-7/D-8） | `owner-contracts` |
| `web-ui` | BioHarness-Web | Web 端应用壳与页面装配（Vite + React Router + React Query）：三模式工作区（Chat / Split / Canvas）、Web 登录与权限态适配、`web-bff` 数据/SSE 接入层、全宽 8-Tab 设置中心与既有 `bh-*` `data-testid` 承载 | 仅通过 `web-bff` 消费公开状态；严禁编造因果边、计算完成度百分比或展示私有思维链 | `owner-contracts`, `shared-ui`, `web-bff` |
| `desktop-bridge` | BioHarness-Desktop | Tauri v2 Rust 原生受控进程与 SSH 传输桥：Capability ACL 最小权限收口、固定白名单可执行文件（`ssh` / Linux 本机 Owner CLI）、预验证 `known_hosts`、结构化 `argv` + JSON `stdin` 传参、远端 `0600` Token 文件路径引用（零明文落地）、同宿主范围校验、SSE `Last-Event-ID` 续传、多宿主非秘密连接档案存储与幂等对账状态机 | **零 `web-bff` 依赖、后端零重构**；严禁拼接远端 Shell 字符串、直读 `.bioharness`/`project.db` 或缓存明文 Token | `owner-contracts` |
| `desktop-ui` | BioHarness-Desktop | Tauri v2 桌面端界面装配：通过 Tauri IPC 绑定 `desktop-bridge` 与 `shared-ui`，提供多宿主连接档案管理、三栏桌面科研工作区、原生快捷键、系统主题同步、`ReconcileDialog` 幂等对账弹窗及受控运维面板 | 仅通过 `desktop-bridge` 访问远端/本地 Owner；严禁导入 `BioHarness-Web` 业务代码或依赖 Web BFF/会话 | `owner-contracts`, `shared-ui`, `desktop-bridge` |
| `client-verification` | 双端共享（质量门禁） | 自动化静态审计与工程验收套件：GitHub Actions 脱敏/路径泄漏扫描、AST 公开接口与 `shared-ui` 零传输依赖审计、无循环依赖校验、故障注入回归、Tauri 能力清单校验及无头 UI / 键盘可达性测试 | 仅出具源码与隔离工程验证报告；严禁以合成沙箱通过冒充科学验证或生产部署验收 | `local-sandbox`, `web-ui`, `desktop-ui` |

## 3. 依赖拓扑与构建顺序

依赖方向严格无环（DAG）；**Web 传输/外壳支线**与 **Desktop 传输/外壳支线**在共享基线之后完全平行、互不阻塞：

```text
                       owner-contracts
                  /      |         |      \
                 v       v         v       v
         local-sandbox  web-bff  shared-ui  desktop-bridge
               |          |      /     \         |
               |          v     v       v        v
               |          web-ui        desktop-ui
                \           |               /
                 \          v              /
                  └─→ client-verification ←─┘
```

*   **构建顺序（Build Order）**：
    1. **阶段 A（公共基线，可并行）**：`owner-contracts` → (`local-sandbox` || `shared-ui`)
    2. **阶段 B（双端传输与外壳完全并行）**：
       * Web 支线：`web-bff` → `web-ui`（装配 `shared-ui`）
       * Desktop 支线：`desktop-bridge`（Tauri v2 Rust）→ `desktop-ui`（装配 `shared-ui`）
    3. **阶段 C（联合门禁）**：`client-verification`

## 4. 后续模块级规格拆分计划（待本图签核后启动）

在人工确认本能力映射图与 `PRD.md` 后，按构建顺序逐模块创建并签核独立规格：

1. `SPEC-owner-contracts.md`（TypeScript / JSON Schema 公开契约、事件信封与错误码字典）
2. `SPEC-shared-ui.md`（无状态科研展示组件 Props 契约、组件清单、StyleKit Token 与零传输依赖门禁）
3. `SPEC-local-sandbox.md`（无服务器本地沙箱、合成课题夹具、FunctionModel 脚本与 SSH 测试容器）
4. `SPEC-web-bff.md`（Web 轻 BFF 路由合同、D-9 投影白名单、证据流与本地操作员通道）
5. `SPEC-web-ui.md`（Web 信息架构、D-10 装配边界、W4–W7 页面行为与 `bh-*` `data-testid` 清单）
6. `SPEC-desktop-bridge.md`（Tauri v2 Rust 原生进程/SSH 传输协议、Capability ACL、连接档案与幂等对账机制）
7. `SPEC-desktop-ui.md`（Tauri v2 桌面工作区装配、IPC 适配、快捷键与跨平台打包签名规范）
8. `SPEC-client-verification.md`（GitHub Actions CI 门禁、故障注入用例矩阵与四层验收报告模板）
