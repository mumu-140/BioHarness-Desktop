# ADR-003: 分发合规口径——未签名出包、Intel 目标暂缓、WebView2 离线变体按需出、引擎再分发自有

## Status

Accepted（2026-12-25）

## Date

2026-12-25

## Context

`Track R / R4` 是「安装包能不能作为产品交出去」的最后一道门，逐项都卡在外部条件或书面口径上：

1. **macOS 签名与公证**：`package-macos.sh` 产出的是未签名 dmg。Apple 公证（notarization）要求 Developer ID Application 证书，证书要求已加入 Apple Developer Program 的账号与年费；本机没有任何签名身份（`security find-identity -p codesigning` 为空）。甲方 A5 是内网验收，不是公开分发。
2. **Intel `x86_64` 目标**：桌面壳（Tauri/Rust）可以交叉编译，但引擎载荷是 PyInstaller 产物，**不能在 arm64 上生成 x86_64 载荷**；载荷又必须与宿主架构一致，否则装上去 `doctor` 直接起不来。仓里没有 Intel 构建机。
3. **Windows WebView2**：甲方内网连不到 Microsoft CDN，默认 bootstrapper 会在安装期下载失败。`package-windows.ps1` 已有 `-OfflineWebView` 开关（`bundle.windows.webviewInstallMode = offlineInstaller`），实测把 NSIS 从 106 MB 推到 **387 MB**（405,557,394 B），远超预估的 +130 MB。本机无法造出「没有 WebView2 且无网」的干净环境去验证安装。
4. **引擎载荷的再分发授权**：安装包里冻着 BioHarness 五仓的代码与 67 个第三方组件。甲方私有化部署时，需要一份「带了谁的代码、能不能带」的书面回答。

## Decision

**1. macOS 现阶段出未签名包，并把首次启动绕过路径写成交付文档的一部分**（不由研发临时口述）。

- dmg 保持未签名；首次打开走「右键 → 打开」或 `xattr -dr com.apple.quarantine /Applications/BioHarness.app`。
- 这条口径只覆盖**内网验收**。进入公开分发或甲方安全审查要求签名时，先申请 Developer ID Application 证书，再在 `package-macos.sh` 里接 `codesign --deep --options runtime --timestamp` + `xcrun notarytool submit --wait` + `xcrun stapler staple`；脚本要能在缺证书时**显式拒绝**而不是静默出未签名包。

**2. Intel `x86_64` 暂不做，作为独立工单挂在「甲方明确要求 Intel 机器」这一条件下**。

- 需要的新增物：一台 Intel macOS 构建机（或 `macos-13` runner）、一份 Intel 引擎载荷（`BH_BUILD_VENV` 指向 Intel venv 重跑 `build-engine.sh`）、`--target x86_64-apple-darwin` 的 Tauri 构建，以及 dmg 内两份载荷的目录区分（`engine/bh-engine` vs `engine/bh-engine-x86_64`）。
- 不做「只在 arm64 上出 universal 壳」这类半成品：壳 universal 而载荷单架构，装到 Intel 机器上必然 `doctor` 失败，比明确不支持更糟。

**3. Windows 出两个变体，默认发 bootstrapper，内网件按需出离线版**。

- 默认产物：`BioHarness_0.1.0_x64-setup.exe`（约 107 MB，安装期拉 WebView2）。
- 内网产物：`.\scripts\package-windows.ps1 -OfflineWebView`，产出 `*-setup-offline-webview2.exe`（约 387 MB，运行时随包走）。
- **不得**把 387 MB 当唯一交付件：它把一个可保养的运行时（Windows Update 持续打补丁）换成了随包冻结的安装器，代价是体积与每次升级都要重出包。
- 未验证项保留为待办：在真正无 WebView2 的机器上安装（本机 WebView2 已装）。若甲方禁止离线安装器的整机提权，再改 `fixedRuntime` + 随包运行时目录。

**4. 引擎载荷再分发的书面口径**：载荷是**我方自有代码 + 宽松许可第三方**，可随安装包分发给甲方内网，不需要额外授权。

- 自有部分：`bioharness` 0.2.1、`bioharness-projects` 0.1.0、`bioharness-receptor` 0.1.0.dev18、`bioharness-model-api` 0.3.1、`bioharness-module-integration` 0.4.10、`bioharness-module-scientific-review` 0.9.2，均为 `mumu-140` 私有仓代码，著作权归我方，交付甲方的合同即构成分发许可。
- 第三方部分：67 个组件，全部为 MIT / BSD-2/3 / Apache-2.0 / ISC / PSF-2.0 / MIT-0 / MPL-2.0（MPL 仅 `certifi`，未改动，满足文件级要求）；**没有 copyleft 代码随包**。唯一的 GPL 条目是 PyInstaller 自身，其许可带「可用它构建并分发非自由程序（含商业程序）」的例外，只约束构建工具、不约束产物。
- 曾出现在载荷元数据里的 `psycopg` / `psycopg-binary`（**LGPL-3.0**）已在 `scripts/engine/bh-engine.spec` 的 `EXCLUDES` 中排除，不参与分析、代码不随包；残留的 `*.dist-info` 是构建脚本整目录复制 venv 元数据的结果，不含模块。
- 许可文本随包：载荷内 `*.dist-info/licenses/` 与 `LICENSE*` 共 13 份原样保留。
- 清单自动生成：`python3 scripts/gen-third-party-notices.py` 从**实际出包的载荷**读 `dist-info` 生成 [`docs/THIRD-PARTY-NOTICES.md`](../THIRD-PARTY-NOTICES.md)，并从 spec 解析 `EXCLUDES` 标注「已排除、代码不随包」。重打引擎后必须重跑，声明与产物不允许漂移。

## Alternatives Considered

### 方案 A：给 macOS 做 ad-hoc 签名（`codesign -s -`）就当"已签名"交付
- **缺点**：ad-hoc 签名不解决 Gatekeeper 的"未识别开发者"，反而让 `spctl` 的拒绝理由更含糊；公证仍然做不到。
- **结论**：**否决**，明确写未签名 + 绕过路径更诚实。

### 方案 B：为了让安装包体积可控，把引擎载荷改成运行时 pip 安装
- **缺点**：甲方内网无 PyPI；首次启动要联网装 130 MB 依赖，等于把"安装即用"退回"配置即用"，违背 `ADR-002` 的胖客户端口径。
- **结论**：**否决**。

### 方案 C：默认发 387 MB 离线 WebView2 安装包，"省得甲方装不上"
- **缺点**：每次产品升级都要重出 387 MB，且冻结的 WebView2 拿不到系统补丁；验收阶段还会掩盖"到底缺不缺运行时"这件事。
- **结论**：**否决**，改为按需开关。

### 方案 D：把 psycopg 的 LGPL 当作"随包也没事"
- **缺点**：LGPL-3.0 要求允许替换该库（重链接或以动态库形式提供），冻进 PyInstaller 载荷后无法满足；真被甲方安全审查问到，是硬伤。
- **结论**：**否决**。桌面引擎走本机 SQLite + Postgres 只在上游后台形态使用，构建期直接排除即可。

## Consequences

### 正向收益
- A5 交付不再卡在"等证书 / 等 Intel 机器 / 等甲方网络策略"上：每一项都变成了**有条件的书面口径 + 可执行的开关**，而不是口头承诺。
- 安装包"带了谁的代码"有了可复现的答案，且答案随载荷自动重算，不会因为换了依赖而失真。
- 排掉 LGPL 依赖后，甲方安全审查最容易被追问的一条已经不存在。

### 代价与必须管控的约束
- **未签名是显式风险**：甲方机器首次打开必须手动绕过，交付文档与群告知里要写清；一旦甲方要求签名，工单要按第 1 条落地，不能沿用绕过路径。
- **Intel 目标缺席**：若甲方现场是 Intel Mac，当前 dmg 装不上。交付前需确认机器架构，这是**阻断项**而非提醒项。
- **离线 WebView2 未实装验证**：`-OfflineWebView` 的产物只验证了"能出包、体积与 sha256 稳定"，没验证"在无 WebView2 机器上装得上"。给甲方离线包时必须同时给验证结论，否则等于把风险转给现场。
- **清单需重跑**：改依赖或重打引擎后忘了跑 `gen-third-party-notices.py`，声明就会与产物不符；`sanitize-check.sh` 之后可视情况把这条纳入闸门。
