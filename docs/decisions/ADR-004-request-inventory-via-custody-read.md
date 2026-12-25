# ADR-004 · 请求登记靠读 Core 存档 + owner 侧 `request link`，不给 Core 加命令

- 状态：已采纳（2026-12-25）
- 关联：Desktop issue #16、`tasks/todo.md` 的 G18 待办、ADR-002（本地优先 + 统一运行时）

## 背景

面板「科学工作流」在 Cell 没有 `request_ids` 时只能显示 `UNAVAILABLE (G18)`，用户必须从别处手抄一个
`sci-YYYYMMDD-xxxxxx`。原因是 G18：不传 `request_id` 调 `now`，Core 会自行挑选最新 Request。所以
「让面板知道有哪些请求」是唯一能让登记变一个按钮的缺口 —— 而登记本身（`bh-project request link`）
早就存在，缺的只是**发现**。

## 勘察过的四条路（都不通）

1. **Core 加 `requests` 子命令** —— Core 仓 `AGENTS.md` 明写「权限仅允许修复和删除；禁止新增或扩展
   权限功能、字段、门禁、流程及开发计划」。这是硬约束，不是偏好。
2. **`kernel.py open_requests()`** —— 只返回 OPEN，且 `now(request_id=None)` 在无 id 时直接给
   `IDLE`/`BEGIN`，不列清单；拿它当列表会把 DELIVERED 的请求藏起来。
3. **`bioharness-host` / `bh-project` 现存子命令** —— 没有任何 list；`doctor` 只报 `N requests, M open`
   的计数。
4. **Projects 的 `file read --path`** —— `file list` 明确跳过以 `.` 开头的目录，而存档在 `.bioharness/`
   下；逐字节猜路径等于把这条路走成 `REQUEST_NOT_FOUND` 探测。

## 决定

- 桌面壳**只读**枚举 `<state>/requests/*.json`（`<state>` = `BIOHARNESS_STATE`，否则 `<root>/.bioharness`）。
- id 取记录内的 `id` 字段，**不取文件名**：Core 的 `_safe_name()` 会把超长/不安全 id 转义成
  `~<prefix><sha256>`，stem 与 id 不是一回事。
- 写入仍然只有一条：`bh-project request link <cell_id> <request_id>`，Core 与 Projects 保持唯一权威。
- 面板只提供「owner CLI 会接受」的 id（`^[A-Za-z0-9._-]{1,128}$`）；转义 stem 形状的 id 一律不列，
  否则就是一个永远失败的按钮。
- SSH profile 直接给明确拒绝文案（远端隐藏目录没有可用的只读命令面），面板保留手填输入框。

## 代价与边界

- 读的是 Core 的**存档布局**，不是公开契约。布局若变（`requests` 目录名、`id` 字段名），桌面端要跟着改。
  为此本模块只在两个常量与一个字段名上依赖 Core，并对每个不可解析/无 id/超 4 MiB/符号链接的记录
  **跳过而不是报错**：一条坏记录不能把整个面板打瞎。
- 远端（SSH）工作区仍然只能手填 id，本轮不假装能读。
- 不引入缓存：每次进面板读一次目录，最多 200 条，代价可忽略；缓存反而会让「刚创建的请求」迟一步出现。

## 顺带修掉的平台断层

`owner.rs::validate_root` 原先只认 `starts_with('/')`，即 **Windows 盘符根被判定为「必须是绝对路径」**，
`core_now`/`discover`/`cell list`/`cell show`/`record read`/`request link` 全部过它校验 —— Windows 上
owner 侧调用在 Rust 层即失败。现抽 `path_rules`（POSIX `/`、`C:\`、`C:/`、UNC `\\server\share`、
`\\?\` 前缀）统一判定，`receptor.rs::validate_token_file` 同步收口。

## 验收证据

- `cargo test --workspace`：143 通过（`desktop-bridge`），`cargo clippy --workspace --all-targets -D warnings` 干净。
- `pnpm typecheck / lint / test / gate`：契约 58、shared-ui 39、desktop ipc 10，全绿；`sanitize-check` 0 violation。
- 真机存档：`read_core_requests` 在 `/Users/lili/bh-gui/ws2` 读到未登记的 `sci-20261225-df3301 (OPEN)`，
  在 `ws` 读到已交付的 `sci-20261224-5352d1 (DELIVERED)`，在不存在的目录读到 `[]`。
- 写路径：新工作区 `ws3` 用 `science_begin` 造请求 → `request link` 后 `cell show` 的 `request_ids`
  出现该 id → 重复 `link` 仍是 no-op（不重复登记）。
