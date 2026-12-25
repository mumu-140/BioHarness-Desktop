#!/usr/bin/env bash
# Build the shippable macOS artifact from a clean checkout, in one documented
# place. Everything the installer needs is produced here: a fresh engine payload
# (the app is only as new as that payload), the .app, and a compressed dmg.
#
# Why not `tauri build --bundles dmg`: Tauri's dmg step hangs and then fails with
# -1712 on this machine, while `hdiutil create` from the same .app succeeds. The
# .app itself is unchanged, so the dmg is built directly.
#
# Usage:
#   BH_ENGINE_SRC=/path/with/BioHarness+BioHarness-Projects \
#   BH_ENGINE_MODULES=/path/to/BioHarness-Modules \
#   scripts/package-macos.sh [--skip-engine]
set -euo pipefail

cd "$(dirname "$0")/.."

SKIP_ENGINE=0
[ "${1:-}" = "--skip-engine" ] && SKIP_ENGINE=1

export PATH="/opt/homebrew/bin:$HOME/.cargo/bin:$PATH"

if [ "$SKIP_ENGINE" -eq 0 ]; then
  echo "== 1/3 engine payload"
  scripts/build-engine.sh
else
  echo "== 1/3 engine payload (reused: --skip-engine)"
fi

# A payload built for another platform or an older schema silently changes what
# the installer can do, so refuse to package against one that cannot even answer
# for itself.
for cli in bh-project bioharness-host bh-receptor bh-mod; do
  env -u PYTHONPATH -u VIRTUAL_ENV "src-tauri/engine/bh-engine/$cli" --help >/dev/null
done
echo "   payload answers --help for all four CLIs"

echo "== 2/3 .app"
pnpm tauri build --bundles app

APP=target/release/bundle/macos/BioHarness.app
[ -d "$APP" ] || { echo "missing $APP" >&2; exit 1; }

# The bundle copies the payload as a resource; package only if what landed there
# is the payload we just built.
diff -rq src-tauri/engine/bh-engine "$APP/Contents/Resources/engine/bh-engine" >/dev/null || {
  echo "bundled payload differs from src-tauri/engine — the app would ship a stale engine" >&2
  exit 1
}
echo "   bundled payload matches src-tauri/engine"

echo "== 3/3 dmg"
VERSION=$(node -p "require('./src-tauri/tauri.conf.json').version")
ARCH=$(uname -m)
OUT="target/release/bundle/dmg/BioHarness_${VERSION}_${ARCH}.dmg"
mkdir -p "$(dirname "$OUT")"
rm -f "$OUT"
hdiutil create -volname "BioHarness" -srcfolder "$APP" -ov -format UDZO "$OUT" >/dev/null

printf '\n%s\n  %s bytes\n  sha256 %s\n' "$OUT" \
  "$(stat -f%z "$OUT")" "$(shasum -a 256 "$OUT" | cut -d' ' -f1)"
