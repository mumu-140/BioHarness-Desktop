#!/usr/bin/env bash
# Build the embedded engine payload into src-tauri/engine/bh-engine, where the
# Tauri bundler picks it up as a resource.
#
# The payload carries the four CLIs the desktop shell actually spawns: the two
# owner CLIs (bh-project, bioharness-host) and the two host CLIs a local
# scientific run and module management need (bh-receptor, bh-mod).
#
# Sources are staged into the build dir and put on PyInstaller's `pathex`; they are
# never installed. setuptools writes `*.egg-info` next to the sources, which fails
# outright on a read-only or foreign-owner checkout, and a packaging run has no
# business mutating an owner repo anyway. Only third-party dependencies -- wheels --
# are installed into the build venv.
#
# Usage:
#   BH_ENGINE_SRC=/path/to/dir-with/BioHarness+BioHarness-Projects \
#   BH_ENGINE_MODULES=/path/to/BioHarness-Modules \
#   scripts/build-engine.sh
set -euo pipefail

cd "$(dirname "$0")/.."

SRC=${BH_ENGINE_SRC:-}
if [ -z "$SRC" ] || [ ! -d "$SRC/BioHarness" ] || [ ! -d "$SRC/BioHarness-Projects" ]; then
  echo "BH_ENGINE_SRC must point at a directory containing BioHarness/ and BioHarness-Projects/" >&2
  exit 1
fi

MODULES=${BH_ENGINE_MODULES:-}
if [ -z "$MODULES" ] || [ ! -d "$MODULES/integration/receptor" ] || [ ! -d "$MODULES/shared/model-api" ]; then
  echo "BH_ENGINE_MODULES must point at the BioHarness-Modules checkout (integration/receptor + shared/model-api)" >&2
  exit 1
fi

BUILD=${BH_ENGINE_BUILD:-/tmp/bh-engine-build}
DIST=$BUILD/dist
OUT=src-tauri/engine/bh-engine

if ! command -v uv >/dev/null 2>&1; then
  echo "uv is required (it pins the engine's Python to 3.12; the host python may differ)" >&2
  exit 1
fi

echo "== 1/5 python 3.12 build venv"
uv python install 3.12 >/dev/null
rm -rf "$BUILD"
uv venv -p 3.12 "$BUILD" >/dev/null

echo "== 2/5 stage the five source trees"
COPY=(rsync -a --exclude .git --exclude '*.egg-info' --exclude __pycache__)
mkdir -p "$BUILD/src"
"${COPY[@]}" "$SRC/BioHarness" "$BUILD/src/"
"${COPY[@]}" "$SRC/BioHarness-Projects" "$BUILD/src/"
"${COPY[@]}" "$MODULES/shared/model-api" "$BUILD/src/"
"${COPY[@]}" --exclude receptor "$MODULES/integration" "$BUILD/src/"
"${COPY[@]}" "$MODULES/integration/receptor" "$BUILD/src/"
# The default scientific reviewer. Core loads it at runtime by the name in
# `[advisor] factory` (host.toml), so PyInstaller cannot discover it from an
# import; it has to be staged here or every local run stays UNREVIEWED.
"${COPY[@]}" "$MODULES/packages/bioharness-module-scientific-review" "$BUILD/src/"

STAGED=$BUILD/src

echo "== 2b/5 synthesise distribution metadata"
# The payload is not pip-installed, so `importlib.metadata.version()` inside the
# owner CLIs would raise PackageNotFoundError. Ship a minimal dist-info per staged
# package: name + version are the only fields any of them read.
META=$BUILD/dist-info
mkdir -p "$META"
"$BUILD/bin/python" - "$STAGED" "$META" <<'METAEOF'
import pathlib, sys, tomllib

staged, out = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
for pyproject in sorted(staged.glob("*/pyproject.toml")):
    data = tomllib.loads(pyproject.read_text())["project"]
    name, version = data["name"], data["version"]
    info = out / ("%s-%s.dist-info" % (name.replace("-", "_"), version))
    info.mkdir(parents=True, exist_ok=True)
    (info / "METADATA").write_text(
        "Metadata-Version: 2.1\nName: %s\nVersion: %s\n" % (name, version),
        encoding="utf-8",
    )
    print("  %s %s" % (name, version))
METAEOF
ENGINE_PATH="$STAGED/BioHarness/src:$STAGED/BioHarness-Projects/src:$STAGED/model-api/src:$STAGED/integration/src:$STAGED/receptor/src:$STAGED/bioharness-module-scientific-review/src"

echo "== 3/5 install third-party dependencies (wheels only)"
# The model SDKs are hard requirements: `bioharness_model_api._stainless` imports
# both openai and anthropic at module level, and `_replay.google_client` refuses
# any google-genai other than the validated 2.34.0. Leaving them out made every
# real call in the frozen payload die with ModuleNotFoundError (issue #22).
VIRTUAL_ENV=$BUILD uv pip install -q pyinstaller \
  "pydantic>=2.9,<3" \
  "mcp==2.3.0" \
  "SQLAlchemy>=2.0,<3" \
  "alembic>=1.13,<2" \
  "psycopg[binary]>=3.2,<4" \
  "typer>=0.12,<1" \
  "rfc8785>=0.1,<1" \
  "jsonschema>=4.23,<5" \
  "networkx>=3,<4" \
  "pydantic-ai-slim[openai,anthropic,google,retries]>=2.75,<3" \
  "google-genai==2.34.0" \
  "tomlkit>=0.13.3,<1" \
  "starlette>=0.47,<2" \
  "uvicorn>=0.38,<1" \
  "httpx>=0.28,<1" \
  "tenacity>=8.2.3,<10"

PYTHONPATH=$ENGINE_PATH "$BUILD/bin/python" - <<'PY'
import bioharness, bioharness_host, bioharness_projects
import bioharness_receptor.cli, bioharness_integration.manager, bioharness_model_api
import bioharness_modules.scientific_review
print("staged sources import ok")
PY

echo "== 4/5 freeze to a single shared onedir payload"
BH_BUILD_VENV=$BUILD BH_ENGINE_SRCROOT=$STAGED "$BUILD/bin/pyinstaller" \
  --distpath "$DIST" --workpath "$BUILD/work" --clean --noconfirm \
  scripts/engine/bh-engine.spec >"$BUILD/pyinstaller.log" 2>&1

echo "== 5/5 stage into src-tauri/engine"
rm -rf src-tauri/engine
mkdir -p src-tauri/engine
cp -R "$DIST/bh-engine" "$OUT"

# `importlib.metadata.version()` is called at import time by several bundled
# dependencies (`genai_prices`, `pydantic_graph`, the owner CLIs), and metadata
# discovery looks for `*.dist-info` on sys.path -- `_internal` in a onedir bundle.
# Copy every wheel's dist-info plus the synthesised ones for the staged packages.
cp -R "$META"/*.dist-info "$OUT/_internal/"
SITE="$BUILD/lib/python3.12/site-packages"
for info in "$SITE"/*.dist-info; do
  [ -d "$info" ] || continue
  name=$(basename "$info")
  [ -e "$OUT/_internal/$name" ] || cp -R "$info" "$OUT/_internal/"
done

# Fail closed: a payload that cannot answer --help without the build venv is not a
# payload, and shipping it would only fail on the user's machine.
for cli in bh-project bioharness-host bh-receptor bh-mod; do
  env -u PYTHONPATH -u VIRTUAL_ENV "$OUT/$cli" --help >/dev/null
done

for cli in bh-project bioharness-host bh-receptor bh-mod; do
  printf '  %-16s %s\n' "$cli" "$(env -u PYTHONPATH -u VIRTUAL_ENV "$OUT/$cli" --version 2>/dev/null | head -1)"
done

du -sh "$OUT"
echo "engine payload ready: $OUT"
