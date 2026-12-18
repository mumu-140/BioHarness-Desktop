# ADR-001: 桌面端采用「后端零重构 + Tauri v2 原生桥薄壳 + 双端共享无状态科研展示组件」路线

## Status

Accepted（2026-12-16）

## Date

2026-12-16

## Context

`BioHarness-Desktop` 需要作为独立于 `BioHarness-Web` 的第一方跨平台桌面客户端（Windows / macOS / Linux），服务科研者直连本机或经 SSH 授权的远端 Linux 科研宿主，同时支持后续在 GitHub 开展开源协同开发。选型必须同时满足以下约束：

1. **后端零重构与单一权威**：`BioHarness-Core`、`BioHarness-Projects` 与 `BioHarness-Modules`（含无界面 `Receptor`、`Manager`、`Hub`）已构成完整的官方公开契约层；客户端严禁自建第二模型循环、第二状态机或第二运行账本，且重算力与大体积生信数据天然驻留于 Linux 科研宿主，不应打包重构进桌面端。
2. **双端独立、零 Web BFF 依赖**：Desktop 不得依赖 `BioHarness-Web` 的 FastAPI BFF、Web 会话认证或 Web 里程碑，必须通过受控本地进程或预授权 SSH 直连宿主官方 CLI 与 Loopback Receptor。
3. **复杂科研可视化刚需**：桌面工作台不仅需要对话流，还必须高质量承载 Project 组织画布（DAG 缩放与高亮）、Core Plan DAG（多前驱依赖图）、生信大表有界分页（AG Grid）、带 SHA-256 校验的文献/报告 PDF 预览（PDF.js）及只读代码/日志检视（Monaco）。
4. **安全最小权限与零凭据落地**：客户端仅保存远端 `0600` Token 文件路径引用，绝不在渲染层、本地存储或日志中接触明文 Token；SSH 必须使用固定白名单可执行文件、预验证 `known_hosts` 与结构化 `argv` + JSON `stdin`。
5. **开源协同与跨平台分发门槛**：需要成熟、协作者基数大、具备现成 GitHub Actions 跨平台打包与代码签名管线的技术栈，同时尽量避免 Web 与 Desktop 两端重复维护复杂的科研可视化组件。

## Decision

`BioHarness-Desktop` 正式采用 **「后端零重构 + Tauri v2 原生桥薄壳 + 双端共享无状态科研展示组件」** 路线：

1. **后端零重构**：完全复用现有 `BioHarness-Core`、`BioHarness-Projects` 与 `BioHarness-Modules / Receptor` 公开 CLI 与 Loopback HTTP/SSE 契约，不在桌面端重写、内嵌或二次封装任何 Python 科研后端。
2. **Tauri v2 原生桥薄壳（Rust `desktop-bridge`）**：
   * 使用 **Tauri v2** 作为跨平台桌面外壳与安全能力沙箱（Capability ACL），严格关闭未授权网络外连、任意文件读写与任意 Shell 执行。
   * Rust 后端层仅实现极薄的 `desktop-bridge`：通过固定白名单可执行文件（`ssh` 或 Linux 本地 Owner CLI）与结构化 `argv` + JSON `stdin` 直连宿主公开契约；管理多宿主连接档案（非秘密）、SSE `Last-Event-ID` 断线续传、同宿主范围校验与 `ReconcileDialog` 幂等对账状态。
   * **严禁调用 `BioHarness-Web` BFF 或复用 Web 认证会话**，双端传输层与安全模型保持完全独立。
3. **双端共享无状态科研展示层（`shared-ui`）**：
   * 在不耦合任何网络传输、认证或宿主路径逻辑的前提下，将**纯展示（Presentational / Stateless）科研组件**（Project/Plan DAG 画布、Cell/T3 只读检查器、Core 主线与评审/交付卡片、证据完整性条与有界预览器、执行轨迹与能力目录检查器、StyleKit 浅/深色设计 Token）抽离为独立共享包 `shared-ui`。
   * `shared-ui` 仅依赖 `owner-contracts` 类型定义并通过 `props` / 回调接收数据；Web 端通过 `web-bff` 适配器注入数据，Desktop 端通过 Tauri IPC 桥接 `desktop-bridge` 注入数据。

## Alternatives Considered

### 方案 A：将已有后端重构封装进成品 Agent 外壳（如 `pi`、`pi-gui`、Pilo 等）

* **优点**：初期可快速获得现成的对话流、侧边栏、快捷键与桌面打包骨架。
* **缺点**：成品 Agent 壳围绕“单层对话 + 本地终端/代码工具 + 自有会话/RPC 账本”深度耦合，与 BioHarness 的“Project/Cell 长期组织 + Core 科学主线 + 诚实未知态 + Receptor 权威 Ledger”第一性原理根本冲突。强行封装必然重蹈 Web 端剥离 LibreChat 外壳（D-10）的覆辙，陷入持续对抗上游假设与维护脆弱双态同步的泥潭。
* **结论**：**否决**。仅可借鉴其高密度交互、快捷键与视觉排版理念，不引入其代码、运行时或 RPC 架构。

### 方案 B：继续沿用纯原生控件方案（如早期 NSH 原型路线）

* **优点**：无 WebView 开销、启动快、内存占用低，前期已在隔离环境中验证了原生进程/SSH 桥接与基础合约测试。
* **缺点**：（1）复杂科研视图（可缩放多前驱 DAG、十万行生信表格分页、多页带校验 PDF 预览、只读代码检视）在纯原生控件体系下开发成本极高且体验天花板明显；（2）无法与 Web 端共享最昂贵的科研可视化组件，导致双端维护成本翻倍；（3）生态尚年轻，外部 GitHub 协作者上手门槛高，Windows/macOS 真机排版与打包签名问题需全部自研兜底。
* **结论**：**否决作为长期正式桌面壳**。前期原型已验证的**原生 CLI/SSH 传输语义、零明文凭据路径引用、最小权限清单与幂等对账模型**全部完整继承至 Tauri v2 的 Rust `desktop-bridge`。

### 方案 C：桌面端直接套壳封装 `BioHarness-Web`（Tauri/Electron 仅加载远程 Web URL）

* **优点**：研发成本最低，几乎零新增代码。
* **缺点**：违反双端独立原则，将 Desktop 强绑定于 Web BFF、Web 认证与 W6 进度；无法发挥桌面端直连本机/授权 SSH 宿主、零代理开销与原生多宿主档案管理的优势。
* **结论**：**否决**。

## Consequences

### 正向收益

* **可视化能力拉齐且单点维护**：Desktop 直接继承与 Web 一致的成熟科研可视化组件（`@xyflow/react` + `@dagrejs/dagre`、`AG Grid Community`、自托管 `PDF.js`、只读 `Monaco`、`react-markdown`/`KaTeX`/`DOMPurify`），避免双端重复造轮子。
* **架构纯净度与安全边界完整保留**：Rust `desktop-bridge` 具备静态类型安全、零 Shell 拼接注入防护与 Tauri v2 细粒度权限控制；后端零重构，不产生第二运行时或第二账本。
* **开源协同门槛大幅降低**：`Rust + TypeScript + React` 是 GitHub 社区普及度最高的跨平台桌面组合，具备开箱即用的 Windows（MSI/NSIS）、macOS（DMG/Universal）与 Linux（AppImage/DEB）CI 构建与签名生态。

### 代价与约束（必须主动管控）

* **WebView 运行时与包体权衡**：相比纯原生控件存在一定系统 WebView 内存占用（仍显著低于 Electron 打包 Chromium），须通过虚拟滚动与有界数据分页管控渲染内存。
* **共享层边界纪律**：必须通过 CI 静态检查强制守住 `shared-ui` 的**绝对无状态与零传输依赖**红线（严禁在 `shared-ui` 中引入 `fetch`、`@tauri-apps/*`、Web 路由或任何后端 SDK），防止双端在展示层重新发生隐式耦合。
* **前序原型资产迁移**：早期原生原型中的合同测试、SSH 参数转义规范、SSE 断线恢复与 `ReconcileDialog` 状态机需按契约等价迁移至 `desktop-bridge` 与 `shared-ui`，不得遗失已验证的负向边界用例。
