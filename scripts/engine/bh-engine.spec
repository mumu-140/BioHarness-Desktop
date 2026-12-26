# -*- mode: python ; coding: utf-8 -*-
"""Bundle the desktop-side CLIs into one onedir payload.

One COLLECT so every executable shares a single lib/ tree: separate PyInstaller
runs would ship the whole stdlib and every dependency once per binary.

Four CLIs ship: the two owner CLIs (`bh-project`, `bioharness-host`) and the two
host CLIs a local scientific run and module management need (`bh-receptor`,
`bh-mod`). Entries are the small wrappers in `scripts/engine/entry/`, not the build
venv's console scripts, so POSIX and Windows freeze the identical callable.

`pydantic_ai` is the model loop receptor runs on and stays in, together with the
OpenAI-compatible provider path (every chat route in `model-routes.toml` that talks
to an OpenAI-style endpoint needs it). `anthropic` / `google` provider SDKs, the
asyncio accelerator, the Postgres driver and the Web package stay on the server.
"""

import os
import sys

from PyInstaller.utils.hooks import collect_data_files, copy_metadata

BLD = os.environ.get("BH_BUILD_VENV")
if not BLD:
    raise SystemExit("BH_BUILD_VENV must point at the build venv (see scripts/build-engine.sh)")

# Sources are staged (never installed) so a packaging run cannot mutate an owner
# checkout: setuptools cannot write `*.egg-info` into a read-only or shared tree.
ROOT = os.environ.get("BH_ENGINE_SRCROOT", os.path.join(BLD, "src"))
ENTRY = os.path.join(SPECPATH, "entry")

PATHEX = [
    # The entry wrappers import their shared stdio guard from this directory.
    ENTRY,
    os.path.join(ROOT, "BioHarness", "src"),
    os.path.join(ROOT, "BioHarness-Projects", "src"),
    os.path.join(ROOT, "model-api", "src"),
    os.path.join(ROOT, "integration", "src"),
    os.path.join(ROOT, "receptor", "src"),
    os.path.join(ROOT, "bioharness-module-scientific-review", "src"),
]
for entry_path in reversed(PATHEX):
    if not os.path.isdir(entry_path):
        raise SystemExit("missing staged source tree: %s" % entry_path)
    sys.path.insert(0, entry_path)

EXCLUDES = [
    # `anthropic` used to be excluded here, which broke every real model call:
    # `bioharness_model_api._stainless` imports both SDKs at module level, so the
    # payload raised ModuleNotFoundError: No module named 'anthropic' the moment a
    # route opened an OpenAI client (issue #22). It is a hard dependency now.
    "pydantic_ai_harness",
    "uvloop",
    "psycopg",
    "psycopg_binary",
    "bioharness_web",
    "tkinter",
    "test",
    "idlelib",
    "lib2to3",
    "ensurepip",
    "pydoc_data",
    "pytest",
    "IPython",
    "matplotlib",
    "numpy",
    "pandas",
]

datas = (
    collect_data_files("bioharness")
    + collect_data_files("bioharness_projects")
    # The Host reads RESEARCH_RULES.md at runtime; without it `doctor` reports a
    # PROBLEM and the rules endpoint has nothing to serve.
    + collect_data_files("bioharness_host")
    # `pydantic_ai` asks importlib.metadata for the installed price catalogue
    # while it imports, so a frozen tree without this dist-info makes the first
    # model call die with PackageNotFoundError instead of reporting a price gap.
    + copy_metadata("genai-prices")
)

HIDDEN = [
    "bioharness",
    "bioharness_host",
    "bioharness_projects",
    "bioharness_receptor",
    "bioharness_model_api",
    "bioharness_integration",
    # The scientific reviewer is named by `[advisor] factory` in host.toml, not by
    # an import, so it must be listed or the payload ships without a reviewer.
    "bioharness_modules.scientific_review",
    "bioharness_modules.scientific_review.core_advisor",
    "bioharness_modules.scientific_review.transport",
    "bioharness_modules.scientific_review.method_fidelity",
    # Model routes resolve their provider lazily, so PyInstaller cannot see these.
    # `_stainless` subclasses both SDK clients at import time, and #20 lets the
    # owner pick any of the four protocols, so all providers ship (issue #22).
    "openai",
    "anthropic",
    "google.genai",
    "pydantic_ai.models.openai",
    "pydantic_ai.providers.openai",
    "pydantic_ai.models.anthropic",
    "pydantic_ai.providers.anthropic",
    "pydantic_ai.models.google",
    "pydantic_ai.providers.google",
    "pydantic_ai.retries",
]


def analysis(entry_name, extra_hidden=()):
    return Analysis(
        [os.path.join(ENTRY, entry_name + ".py")],
        pathex=PATHEX,
        binaries=[],
        datas=datas,
        hiddenimports=HIDDEN + list(extra_hidden),
        hookspath=[],
        runtime_hooks=[],
        excludes=EXCLUDES,
        noarchive=False,
    )


a1 = analysis("bh-project", ["bioharness_projects.cli"])
a2 = analysis("bioharness-host", ["bioharness_host.cli"])
a3 = analysis("bh-receptor", ["bioharness_receptor.cli"])
a4 = analysis("bh-mod", ["bioharness_integration.manager"])

pyz1 = PYZ(a1.pure)
pyz2 = PYZ(a2.pure)
pyz3 = PYZ(a3.pure)
pyz4 = PYZ(a4.pure)

exe1 = EXE(pyz1, a1.scripts, a1.binaries, a1.datas, exclude_binaries=True,
           name="bh-project", console=True)
exe2 = EXE(pyz2, a2.scripts, a2.binaries, a2.datas, exclude_binaries=True,
           name="bioharness-host", console=True)
exe3 = EXE(pyz3, a3.scripts, a3.binaries, a3.datas, exclude_binaries=True,
           name="bh-receptor", console=True)
exe4 = EXE(pyz4, a4.scripts, a4.binaries, a4.datas, exclude_binaries=True,
           name="bh-mod", console=True)

coll = COLLECT(
    exe1, a1.binaries, a1.datas,
    exe2, a2.binaries, a2.datas,
    exe3, a3.binaries, a3.datas,
    exe4, a4.binaries, a4.datas,
    strip=False,
    upx=False,
    name="bh-engine",
)
