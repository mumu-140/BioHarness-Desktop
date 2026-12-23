# -*- mode: python ; coding: utf-8 -*-
"""Bundle the two desktop-side owner CLIs into one onedir payload.

One COLLECT so both executables share a single lib/ tree: two separate PyInstaller
runs would ship the whole stdlib and every dependency twice.

Only what `bh-project` and `bioharness-host` import is pulled in; the model
clients, the asyncio accelerator, the Postgres driver and the Web package belong
to the server side and are excluded on purpose.
"""

import os
from PyInstaller.utils.hooks import collect_data_files

BLD = os.environ.get("BH_BUILD_VENV")
if not BLD:
    raise SystemExit("BH_BUILD_VENV must point at the build venv (see scripts/build-engine.sh)")
BIN = os.path.join(BLD, "Scripts" if os.name == "nt" else "bin")


def console_script(name):
    """Return a path PyInstaller can read as the entry script for `name`.

    On POSIX the venv writes each console script as a small Python file, which
    PyInstaller parses directly. On Windows it writes `.exe` launchers instead --
    opaque binaries -- so the same entry point is materialised as source in a
    scratch directory first. Both branches resolve to the identical callable, so
    the bundled payload stays the same shape on either platform.
    """
    path = os.path.join(BIN, name)
    if os.name != "nt":
        return path

    import importlib.metadata as metadata
    import tempfile

    for dist in metadata.distributions():
        for ep in dist.entry_points:
            if ep.group != "console_scripts" or ep.name != name:
                continue
            module, _, target = ep.value.partition(":")
            target = target.strip().split("[")[0].strip()
            scratch = os.path.join(tempfile.mkdtemp(prefix="bh-entry-"), name + ".py")
            with open(scratch, "w", encoding="utf-8") as fh:
                fh.write("import sys\n")
                fh.write("from %s import %s\n" % (module, target.split(".")[0]))
                fh.write("sys.exit(%s())\n" % target)
            return scratch
    raise SystemExit("the build venv has no console script named %r" % name)

EXCLUDES = [
    "anthropic",
    "openai",
    "pydantic_ai",
    "pydantic_ai_harness",
    "uvloop",
    "psycopg",
    "psycopg_binary",
    "bioharness_web",
    "bioharness_receptor",
    "bioharness_model_api",
    "tkinter",
    "test",
    "unittest",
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
)

a1 = Analysis(
    [console_script("bh-project")],
    pathex=[],
    binaries=[],
    datas=datas,
    hiddenimports=["bioharness_projects"],
    hookspath=[],
    runtime_hooks=[],
    excludes=EXCLUDES,
    noarchive=False,
)
a2 = Analysis(
    [console_script("bioharness-host")],
    pathex=[],
    binaries=[],
    datas=datas,
    hiddenimports=["bioharness_host", "bioharness"],
    hookspath=[],
    runtime_hooks=[],
    excludes=EXCLUDES,
    noarchive=False,
)

pyz1 = PYZ(a1.pure)
pyz2 = PYZ(a2.pure)

exe1 = EXE(pyz1, a1.scripts, a1.binaries, a1.datas, exclude_binaries=True,
           name="bh-project", console=True)
exe2 = EXE(pyz2, a2.scripts, a2.binaries, a2.datas, exclude_binaries=True,
           name="bioharness-host", console=True)

coll = COLLECT(
    exe1, a1.binaries, a1.datas,
    exe2, a2.binaries, a2.datas,
    strip=False,
    upx=False,
    name="bh-engine",
)
