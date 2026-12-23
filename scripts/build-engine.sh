#!/usr/bin/env bash
# Build the embedded engine payload (bh-project + bioharness-host) into
# src-tauri/engine/bh-engine, where the Tauri bundler picks it up as a resource.
#
# Deliberately trimmed: only the two owner CLIs the desktop shell actually spawns are
# bundled. The model clients, the asyncio accelerator, the Postgres driver and the Web
# package stay on the server side (see scripts/engine/bh-engine.spec for the exclusions
# and the measured savings).
#
# Usage:
#   BH_ENGINE_SRC=/path/to/repos scripts/build-engine.sh
# where the directory holds the BioHarness and BioHarness-Projects checkouts.
set -euo pipefail

cd "$(dirname "$0")/.."

SRC=${BH_ENGINE_SRC:-}
if [ -z "$SRC" ] || [ ! -d "$SRC/BioHarness" ] || [ ! -d "$SRC/BioHarness-Projects" ]; then
  echo "BH_ENGINE_SRC must point at a directory containing BioHarness/ and BioHarness-Projects/" >&2
  exit 1
fi

BUILD=${BH_ENGINE_BUILD:-/tmp/bh-engine-build}
DIST=$BUILD/dist
OUT=src-tauri/engine/bh-engine

if ! command -v uv >/dev/null 2>&1; then
  echo "uv is required (it pins the engine's Python to 3.12; the host python may differ)" >&2
  exit 1
fi

echo "== 1/4 python 3.12 build venv"
uv python install 3.12 >/dev/null
rm -rf "$BUILD"
uv venv -p 3.12 "$BUILD" >/dev/null

echo "== 2/4 install engine + pyinstaller"
VIRTUAL_ENV=$BUILD uv pip install -q pyinstaller "$SRC/BioHarness" "$SRC/BioHarness-Projects"
"$BUILD/bin/python" -c "import bioharness, bioharness_projects; print('engine imports ok')"

echo "== 3/4 freeze to a single shared onedir payload"
BH_BUILD_VENV=$BUILD "$BUILD/bin/pyinstaller" \
  --distpath "$DIST" --workpath "$BUILD/work" --clean --noconfirm \
  scripts/engine/bh-engine.spec >"$BUILD/pyinstaller.log" 2>&1

echo "== 4/4 stage into src-tauri/engine"
rm -rf src-tauri/engine
mkdir -p src-tauri/engine
cp -R "$DIST/bh-engine" "$OUT"

# Fail closed: a payload that cannot answer --help without the build venv is not
# a payload, and shipping it would only fail on the user's machine.
env -u PYTHONPATH -u VIRTUAL_ENV "$OUT/bioharness-host" --help >/dev/null
env -u PYTHONPATH -u VIRTUAL_ENV "$OUT/bh-project" --help >/dev/null

du -sh "$OUT"
echo "engine payload ready: $OUT"
