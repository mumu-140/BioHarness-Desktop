# 引擎载荷第三方组件与许可声明

本文件由 `scripts/gen-third-party-notices.py` 从**实际出包的引擎载荷**（`src-tauri/engine/bh-engine/_internal/*.dist-info`）读出，不是手写清单。重新打包引擎后重跑一次，声明与产物才不会漂移。

- 载荷：`src-tauri/engine/bh-engine`（即 dmg / NSIS 安装包内的 `engine/bh-engine`）
- 第三方组件：**65** 个；自有组件：**6** 个
- 随包许可文本：13 个，保留在各 `*.dist-info` 内原样分发

> 甲方内网私有化部署时，这份清单就是「安装包里带了谁的代码」的书面回答；自有引擎代码的再分发口径见 `docs/decisions/ADR-003-distribution-compliance.md`。

## 自有组件

| 组件 | 版本 |
| --- | --- |
| bioharness | 0.2.1 |
| bioharness-model-api | 0.3.1 |
| bioharness-module-integration | 0.4.10 |
| bioharness-module-scientific-review | 0.9.2 |
| bioharness-projects | 0.1.0 |
| bioharness-receptor | 0.1.0.dev18 |

## 第三方组件（按许可分组）

### MIT（32）

`alembic 1.20.1`, `altgraph 0.17.5`, `annotated-doc 0.0.7`, `annotated-types 0.8.0`, `anyio 4.16.0`, `attrs 26.1.0`, `charset-normalizer 3.5.3`, `genai-prices 0.4.1`, `h11 0.16.0`, `jiter 0.21.0`, `jsonschema 4.26.0`, `jsonschema-specifications 2025.9.1`, `logfire-api 6.3.0`, `macholib 1.16.4`, `mako 1.4.3`, `mcp 2.3.0`, `mcp-types 2.3.0`, `pydantic 2.14.4`, `pydantic-ai-slim 2.84.0`, `pydantic-graph 2.84.0`, `pydantic_core 2.50.5`, `pyjwt 2.15.1`, `referencing 0.37.0`, `rich 15.0.0`, `rpds-py 2026.9.1`, `setuptools 84.2.1`, `sqlalchemy 2.1.10`, `tomlkit 0.15.3`, `truststore 0.10.5`, `typer 0.29.5`, `typing-inspection 0.4.5`, `urllib3 2.8.1`

### BSD-3-Clause（12）

`click 8.5.1`, `httpcore 1.0.9`, `httpcore2 2.18.2`, `httpx 0.29.0`, `httpx2 2.18.2`, `idna 3.22`, `markupsafe 3.0.4`, `networkx 3.7`, `pycparser 3.12`, `sse-starlette 4.0.1`, `starlette 1.11.2`, `uvicorn 0.58.0`

### Apache-2.0（5）

`openai 3.76.1`, `opentelemetry-api 1.46.2`, `python-multipart 0.0.37`, `requests 2.34.2`, `tenacity 9.2.1`

### MIT License（3）

`markdown-it-py 4.4.0`, `mdurl 0.1.2`, `tiktoken 0.14.0`

### Apache Software License（2）

`pyinstaller-hooks-contrib 2026.11`, `rfc8785 0.1.4`

### Apache-2.0 AND CNRI-Python（1）

`regex 2026.12.23`

### Apache-2.0 OR BSD-2-Clause（1）

`packaging 26.4`

### Apache-2.0 OR BSD-3-Clause（1）

`cryptography 51.0.1`

### BSD-2-Clause（1）

`pygments 2.21.1`

### GPLv2-or-later with a special exception which allows to use PyInstaller to build and distribute non-free programs (including commercial ones)（1）

`pyinstaller 6.22.3`

### ISC（1）

`griffelib 2.5.0`

### ISC License（1）

`shellingham 1.5.4`

### MIT OR Apache-2.0（1）

`sniffio 1.3.1`

### MIT-0（1）

`cffi 2.1.1`

### MPL-2.0（1）

`certifi 2026.11.20`

### PSF-2.0（1）

`typing_extensions 4.16.0`

## 打包时已排除的组件（其元数据可能残留在载荷内，代码不随包分发）

- `psycopg 3.3.11`（LGPL-3.0-only）
- `psycopg-binary 3.3.11`（LGPL-3.0-only）

排除清单来自 `scripts/engine/bh-engine.spec` 的 `EXCLUDES`：这些库不参与 PyInstaller 分析，载荷里没有它们的模块代码。

