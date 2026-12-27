# BioHarness 工作台可交互 HTML 原型与 UI 设计基准

本目录存放 **BioHarness 客户端工作台**的零依赖单文件可交互原型（HTML）及配套 UI 设计定稿规格书。文件已完成脱敏处理，**无需启动后端、无需安装依赖，直接用现代浏览器打开 `.html` 文件即可交互预览**。

## 文件清单

| 文件 | 类型 | 说明与核心体验点 |
|---|---|---|
| [`bioharness-web-demo-v7-full.html`](bioharness-web-demo-v7-full.html) | 全量定稿原型（HTML，优先参考） | **完整目标态工作台**：三栏工作区 + 多项目切换与项目主体导航 + `对话工作台 / 分屏联动 / 研究画布` 三态切换 + 右侧四标签面板 + 右侧滑出式多模态证据预览抽屉（表格/代码/PDF/图片及 SHA-256 漂移对比）+ 全宽多标签设置中心 |
| [`FULL_UI_SPEC.md`](FULL_UI_SPEC.md) | 全量 UI 规格书 | 对应 `v7-full` 原型的三大界面模块划分、证据预览诚实边界与多标签设置中心规范 |
| [`bioharness-web-homepage-final.html`](bioharness-web-homepage-final.html) | 主页工作台原型（HTML） | **核心工作区体验**：StyleKit Notion 亮色 / Linear 暗色双主题切换、左栏课题/分类/分支/会话树、悬停快捷操作与快捷键、三态主区、5 能力输入框与右栏四标签面板 |
| [`HOMEPAGE_SPEC.md`](HOMEPAGE_SPEC.md) | 主页 UI 规格书 | 对应 `homepage-final` 原型的色彩 Token、信息架构正交映射表与快捷键规范 |

## Desktop 对齐说明（配合 [PROPOSAL-research-first-workbench.md](../specs/PROPOSAL-research-first-workbench.md) 阅读）

1. **视觉与信息架构共用基准**：两份原型文件名保留了设计定稿时的 `bioharness-web-*` 前缀，它们同时作为 Web 与 Desktop 共享展示层（[`SPEC-shared-ui.md`](../specs/SPEC-shared-ui.md)）的视觉与交互参考基线。
2. **重点对齐点**：
   * **多项目共存、以 Project 为主体**：左栏支持管理与切换多个科研项目（`Project`），右侧主工作台始终围绕当前选中的 Project 展示其研究任务、分支与资料，而非只支持单个项目。
   * **Cell 退居项目内部小单元**：对用户呈现为项目下的「研究分支」，保留其底层归属与组织能力，不再把「先手选 Cell」当成查看或进入研究的前置门槛。
   * **打开文件夹智能识别**：选择本地目录后，自动识别是否已是 Project / Cell；若不是，询问是否调用既有 CLI 初始化为 Project，选择「否」则按常规目录继续使用。
   * **整体页面骨架与视觉密度**：参照 Demo 的 StyleKit 亮/暗双主题、可拖拽三栏布局、中区三态切换与右栏上下文面板，避免把技术调试/接口原始字段直接铺满首页。
3. **Desktop 独立边界不变**：桌面端继续遵循 [`ADR-002`](../decisions/ADR-002-local-first-desktop-and-unified-runtime.md) 与 [`PRD-DESKTOP.md`](../specs/PRD-DESKTOP.md)——连接入口采用本地/SSH 配置而非 Web 登录页，数据通道走 Rust `desktop-bridge` 与各 Owner 公开契约，**不耦合 `BioHarness-Web` 代码或 BFF**；原型中涉及上游尚未开放的写路径或预览项，仍按三层状态诚实原则标注不可用/只读边界。
