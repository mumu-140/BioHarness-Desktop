#!/usr/bin/env bash
# Floor guard (CONSTRAINTS.md §质量底线): a set of invariants that must never be silently
# dropped. Each check fails closed with a readable reason.
set -euo pipefail

cd "$(dirname "$0")/.."
fail() { echo "底线检查未通过：$*" >&2; exit 1; }

CONF=src-tauri/tauri.conf.json
CAP=src-tauri/capabilities/default.json
BRIDGE=crates/desktop-bridge/Cargo.toml

# 1. WebView 不得直连外网：CSP 必须是 self + ipc，且不含通配 http(s)。
[ -f "$CONF" ] || fail "缺少 $CONF"
python3 - "$CONF" <<'PY' || exit 1
import json, sys
conf = json.load(open(sys.argv[1]))
csp = conf["app"]["security"]["csp"]
assert "default-src 'self'" in csp, "CSP 缺少 default-src 'self'"
assert "connect-src 'self' ipc: http://ipc.localhost" in csp, "connect-src 必须只允许 self 与 ipc"
for bad in ("http://*", "https://*", "*", "unsafe-eval"):
    assert bad not in csp, f"CSP 含危险条目 {bad}"
assert conf["build"]["devUrl"].startswith("http://localhost:"), "devUrl 必须是本地开发地址"
print("CSP 底线 OK")
PY

# 2. capability 不得声明任何远端 URL。
python3 - "$CAP" <<'PY' || exit 1
import json, sys
cap = json.load(open(sys.argv[1]))
urls = cap.get("remote", {}).get("urls", [])
assert urls == [], f"capability 声明了远端 URL：{urls}"
assert "core:default" in cap["permissions"], "缺少最小 core:default 权限"
print("capability 底线 OK")
PY

# 3. bridge 必须保持 GUI-free（否则 headless CI 就跑不了）。
grep -qE '^\s*tauri\s*=' "$BRIDGE" && fail "desktop-bridge 不得依赖 tauri"
# 只查真正的依赖行，注释里写「不依赖 GTK」不算。
if grep -vE '^\s*#' "$BRIDGE" | grep -qiE '\b(webkit|gtk)'; then
  fail "desktop-bridge 不得依赖 GTK/WebKit"
fi
echo "bridge 无 GUI 依赖 OK"

# 4. 单测数量下限：删测试比写测试容易，所以设地板。
BRIDGE_TESTS=$(grep -rho '#\[test\]' crates/desktop-bridge/src | wc -l | tr -d ' ')
[ "$BRIDGE_TESTS" -ge 15 ] || fail "desktop-bridge 单测只剩 $BRIDGE_TESTS 个（地板 15）"
echo "Rust 单测地板 OK（${BRIDGE_TESTS}）"

TS_TESTS=$(grep -rlE '\b(it|test)\(' --include='*.test.ts' --include='*.test.tsx' apps packages | wc -l | tr -d ' ')
[ "$TS_TESTS" -ge 2 ] || fail "前端测试文件只剩 $TS_TESTS 个（地板 2）"
echo "前端测试文件地板 OK（${TS_TESTS}）"

# 5. 密钥与内网地址不得入库（sanitize-check 之外的兜底）。
if grep -rInE '(BEGIN [A-Z ]*PRIVATE KEY|10\.[0-9]+\.[0-9]+\.[0-9]+|192\.168\.[0-9]+\.[0-9]+)' \
  --include='*.rs' --include='*.ts' --include='*.tsx' --include='*.json' --include='*.sh' \
  --include='*.yml' --include='*.toml' crates src-tauri apps packages scripts .github 2>/dev/null; then
  fail "发现疑似私钥或 RFC1918 地址"
fi
echo "密钥/内网地址扫描 OK"

echo "全部底线检查通过。"
