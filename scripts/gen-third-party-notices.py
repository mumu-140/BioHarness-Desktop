#!/usr/bin/env python3
"""Regenerate `docs/THIRD-PARTY-NOTICES.md` from the engine payload we actually ship.

The notices must describe the artefact in the installer, not a hand-kept list, so the
input is `src-tauri/engine/bh-engine/_internal/*.dist-info` — the same tree `package-*.ps1`
/`package-macos.sh` copy into the bundle. Re-run this after building a new payload.

    python3 scripts/gen-third-party-notices.py [--engine <dir>] [--out <file>]
"""

from __future__ import annotations

import argparse
import collections
import glob
import os
import re
import sys

DEFAULT_ENGINE = os.path.join("src-tauri", "engine", "bh-engine")
DEFAULT_OUT = os.path.join("docs", "THIRD-PARTY-NOTICES.md")


def read_metadata(dist_info: str) -> tuple[str, str, str]:
    base = os.path.basename(dist_info)[: -len(".dist-info")]
    name, _, version = base.partition("-")
    license_ = ""
    classifiers: list[str] = []
    meta = os.path.join(dist_info, "METADATA")
    if os.path.exists(meta):
        with open(meta, encoding="utf-8", errors="replace") as handle:
            text = handle.read()

        def field(pattern: str) -> str:
            found = re.search(pattern, text, re.M)
            return found.group(1).strip() if found else ""

        name = field(r"^Name: (.+)$") or name
        version = field(r"^Version: (.+)$") or version
        license_ = field(r"^License-Expression: (.+)$")
        if not license_:
            declared = field(r"^License: (.+)$")
            if declared and declared.lower() not in {"unknown", "none", ""}:
                license_ = declared.splitlines()[0].strip()
        classifiers = [
            item.split("::")[-1].strip()
            for item in re.findall(r"^Classifier: License :: (.+)$", text, re.M)
        ]
        if not license_ and classifiers:
            license_ = classifiers[0]
    return name.lower(), version, license_ or "NOASSERTION"


def spec_excludes() -> set[str]:
    """Names the PyInstaller spec refuses to analyse — their code is not in the payload.

    Their `*.dist-info` can still land in `_internal` because the build scripts copy the
    whole venv's metadata, so a notices file that trusted `dist-info` alone would list a
    library the installer does not actually contain (`psycopg` is LGPL-3.0 — worth being
    exact about). Parsed from the spec so the two cannot drift.
    """

    spec = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                        "scripts", "engine", "bh-engine.spec")
    if not os.path.exists(spec):
        return set()
    with open(spec, encoding="utf-8") as handle:
        text = handle.read()
    block = re.search(r"^EXCLUDES = \[(.*?)^\]", text, re.M | re.S)
    if not block:
        return set()
    return {
        item.strip().strip('"').strip("'").lower().replace("_", "-")
        for item in re.findall(r'"([^"]+)"', block.group(1))
    }


def licence_files(engine: str) -> list[str]:
    patterns = [
        os.path.join(engine, "_internal", "*.dist-info", "licenses", "*"),
        os.path.join(engine, "_internal", "*.dist-info", "LICENSE*"),
    ]
    names = {
        os.path.basename(path)
        for pattern in patterns
        for path in glob.glob(pattern)
        if os.path.isfile(path)
    }
    return sorted(names)


def build(engine: str) -> str:
    dist_infos = sorted(glob.glob(os.path.join(engine, "_internal", "*.dist-info")))
    if not dist_infos:
        sys.exit(f"no *.dist-info under {engine}/_internal — build the payload first")

    rows = [read_metadata(path) for path in dist_infos]
    excluded = spec_excludes()
    dropped = [row for row in rows
               if not row[0].startswith("bioharness")
               and row[0].replace("_", "-") in excluded]
    rows = [row for row in rows if row not in dropped]
    own = [row for row in rows if row[0].startswith("bioharness")]
    third = [row for row in rows if not row[0].startswith("bioharness")]
    grouped: dict[str, list[str]] = collections.defaultdict(list)
    for name, version, license_ in third:
        grouped[license_].append(f"{name} {version}")
    unknown = sorted(name for name, _, license_ in third if license_ == "NOASSERTION")
    files = licence_files(engine)

    lines = [
        "# 引擎载荷第三方组件与许可声明",
        "",
        "本文件由 `scripts/gen-third-party-notices.py` 从**实际出包的引擎载荷**"
        "（`src-tauri/engine/bh-engine/_internal/*.dist-info`）读出，不是手写清单。"
        "重新打包引擎后重跑一次，声明与产物才不会漂移。",
        "",
        f"- 载荷：`{engine}`（即 dmg / NSIS 安装包内的 `engine/bh-engine`）",
        f"- 第三方组件：**{len(third)}** 个；自有组件：**{len(own)}** 个",
        f"- 随包许可文本：{len(files)} 个，保留在各 `*.dist-info` 内原样分发",
        "",
        "> 甲方内网私有化部署时，这份清单就是「安装包里带了谁的代码」的书面回答；"
        "自有引擎代码的再分发口径见 `docs/decisions/ADR-003-distribution-compliance.md`。",
        "",
        "## 自有组件",
        "",
        "| 组件 | 版本 |",
        "| --- | --- |",
    ]
    lines += [f"| {name} | {version} |" for name, version, _ in sorted(own)]
    lines += ["", "## 第三方组件（按许可分组）", ""]
    for license_ in sorted(grouped, key=lambda key: (-len(grouped[key]), key)):
        lines.append(f"### {license_}（{len(grouped[license_])}）")
        lines.append("")
        lines.append(", ".join(f"`{item}`" for item in sorted(grouped[license_])))
        lines.append("")
    if unknown:
        lines += ["## 需人工确认许可的组件", ""]
        lines += ["以下组件元数据未声明许可，发包前需核对源码树内的 `LICENSE`：", ""]
        lines += [f"- `{name}`" for name in unknown]
        lines.append("")
    if dropped:
        lines += ["## 打包时已排除的组件（其元数据可能残留在载荷内，代码不随包分发）", ""]
        lines += [f"- `{name} {version}`（{license_}）" for name, version, license_ in sorted(dropped)]
        lines += ["", "排除清单来自 `scripts/engine/bh-engine.spec` 的 `EXCLUDES`："
                      "这些库不参与 PyInstaller 分析，载荷里没有它们的模块代码。", ""]
    return "\n".join(lines) + "\n"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--engine", default=DEFAULT_ENGINE)
    parser.add_argument("--out", default=DEFAULT_OUT)
    args = parser.parse_args()
    body = build(args.engine)
    with open(args.out, "w", encoding="utf-8") as handle:
        handle.write(body)
    print(f"wrote {args.out} ({len(body.splitlines())} lines)")


if __name__ == "__main__":
    main()
