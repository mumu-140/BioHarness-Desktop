#!/usr/bin/env bash
# A5-2 混合模式的可复现验收（无界面，产出可供人工复核的 trace）
#
# 链条与打包桌面端启动混合模式的路径一致，只是把三件事拆开跑，便于逐段取证：
#   1) 从已保存的绑定派生 SSH Direct profile（授予范围抄自绑定，不额外扩权，0600）
#   2) 用该 profile 启动本地 Receptor（混合模式），并让它自己报告 direct 授权状态
#   3) 在同一 profile 上做一次真实远端派发，比对远端与落地的 SHA-256
#
# 用法：
#   scripts/accept-mixed.sh \
#     --bindings ~/bh-acc/bindings.json --binding-id <uuid> \
#     --target user@192.0.2.10 --port 2222 \
#     --identity ~/.ssh/deploy --known-hosts /tmp/bh-acc/known_hosts \
#     --cell-root ~/bh-acc/project \
#     --bin-dir /path/to/engine/bin --python /tmp/bh-verify/venv/bin/python \
#     --receptor-src /path/to/BioHarness-Modules/integration/receptor
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d "${TMPDIR:-/tmp}/bh-mixed-XXXXXX")"
trap 'rm -rf "$work"' EXIT

bindings="" binding_id="" target="" port="" identity="" known_hosts=""
cell_root="" bin_dir="" python="" receptor_src=""
while [ $# -gt 0 ]; do
  case "$1" in
    --bindings) bindings="$2"; shift 2 ;;
    --binding-id) binding_id="$2"; shift 2 ;;
    --target) target="$2"; shift 2 ;;
    --port) port="$2"; shift 2 ;;
    --identity) identity="$2"; shift 2 ;;
    --known-hosts) known_hosts="$2"; shift 2 ;;
    --cell-root) cell_root="$2"; shift 2 ;;
    --bin-dir) bin_dir="$2"; shift 2 ;;
    --python) python="$2"; shift 2 ;;
    --receptor-src) receptor_src="$2"; shift 2 ;;
    *) echo "未知参数 $1" >&2; exit 2 ;;
  esac
done
for required in bindings binding_id target port identity known_hosts cell_root bin_dir python; do
  [ -n "${!required}" ] || { echo "缺少 --${required//_/-}" >&2; exit 2; }
done

echo "== 1) 绑定 → Direct profile（授予范围来自绑定）"
cargo run -q --manifest-path "$here/Cargo.toml" -p desktop-bridge --example derive_profile -- \
  --binding "$bindings" --binding-id "$binding_id" \
  --target "$target" --port "$port" \
  --identity "$identity" --known-hosts "$known_hosts" \
  --out "$work/direct.json"
ls -l "$work/direct.json"
python3 - "$work/direct.json" "$cell_root" <<'PY'
import json, sys
profile = json.load(open(sys.argv[1]))
grants = profile.get("grants") or []
assert grants, "profile carries no grant"
print("grant:", grants[0])
assert sys.argv[2] in json.dumps(grants), "the profile grants a root the caller did not name"
PY

echo "== 2) 混合模式启动本地 Receptor，并读取它自己的 direct 授权状态"
printf 'schema_version = 1\n[routes.probe]\nprotocol = "openai"\nmodel = "probe"\nbase_url = "http://127.0.0.1:9/v1"\napi_key_file = "%s"\n' \
  "$work/key" > "$work/routes.toml"
printf 'not-a-real-key\n' > "$work/key"; chmod 600 "$work/key" "$work/routes.toml"
printf 'accept-only-token\n' > "$work/token"; chmod 600 "$work/token"
listen_port="$(python3 - <<'PYFREE'
import socket
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    print(sock.getsockname()[1])
PYFREE
)"
"$bin_dir/bh-receptor" serve --routes "$work/routes.toml" --ledger "$work/ledger.db" \
  --token-file "$work/token" --port "$listen_port" --direct-profile "$work/direct.json" \
  > "$work/serve.log" 2>&1 &
serve_pid=$!
trap 'kill "$serve_pid" 2>/dev/null || true; rm -rf "$work"' EXIT
for _ in $(seq 1 150); do
  if "$bin_dir/bh-receptor" client --url "http://127.0.0.1:$listen_port" \
      --token-file "$work/token" info > "$work/info.json" 2>/dev/null; then break; fi
  if ! kill -0 "$serve_pid" 2>/dev/null; then
    echo "混合模式 Receptor 启动失败：" >&2; tail -20 "$work/serve.log" >&2; exit 1
  fi
  sleep 0.1
done
[ -s "$work/info.json" ] || { echo "Receptor 未在 15 秒内应答：" >&2; tail -20 "$work/serve.log" >&2; exit 1; }
python3 - "$work/info.json" <<'PY'
import json, sys
info = json.load(open(sys.argv[1]))
tools = info.get("tools") or {}
# The grant is reported under tools.direct, not as a top-level field: printing the wrong
# key once made a correctly configured mixed mode look like "direct: null".
print("service:", info.get("service"), "| tools:", json.dumps(tools, ensure_ascii=False))
assert tools.get("direct") == "owner-granted per Project", \
    "mixed mode did not report a Direct grant"
PY

echo "== 3) 同一 profile 上的真实远端派发与 SHA-256 比对"
if [ -n "$receptor_src" ]; then
  ( cd "$receptor_src" && "$python" scripts/accept_direct_ssh.py --profile "$work/direct.json" )
else
  echo "（未给 --receptor-src，跳过远端派发；给上 BioHarness-Modules/integration/receptor 后本步会真跑）"
fi

echo "== 完成：绑定→profile→混合 serve→远端派发→摘要一致，全部在上面的输出里"
