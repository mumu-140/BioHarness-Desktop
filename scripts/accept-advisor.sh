#!/usr/bin/env bash
# Prove scientific review is live in a shipped build: one request, three verdicts.
#
# Every stage of a Core request consults the configured advisor. The desktop shell writes
# `<workspace>/.bioharness/config.toml` with `[advisor]` before it starts the Receptor; without it
# Core records `UNREVIEWED` and the delivery state is unreachable. This script drives one small
# EXPLAIN request through the *frozen payload's own* `bioharness-host call` — no dev venv, no GUI —
# and fails unless the plan and the delivery both come back REVIEWED and the request reaches
# DELIVERED.
#
# Usage:
#   scripts/accept-advisor.sh --workspace /path/to/workspace --routes-file /path/to/model-routes.toml
#   scripts/accept-advisor.sh --workspace … --routes-file … --bin-dir src-tauri/engine/bh-engine
#
# --routes-file is the model route config the shell uses for review (owner-private dir, 0600 file).
# A real model is called: expect a few round trips. Exit 0 = green.
set -euo pipefail
set -o pipefail

WORKSPACE=""
ROUTES_FILE=""
BIN_DIR=""
QUESTION="Explain in one line what a workspace reachability check proves."

while [ $# -gt 0 ]; do
  case "$1" in
    --workspace) WORKSPACE="${2:-}"; shift 2 ;;
    --routes-file) ROUTES_FILE="${2:-}"; shift 2 ;;
    --bin-dir) BIN_DIR="${2:-}"; shift 2 ;;
    -h|--help) sed -n '2,18p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
[ -n "$BIN_DIR" ] || BIN_DIR="$ROOT/src-tauri/engine/bh-engine"
[ -n "$WORKSPACE" ] || { echo "--workspace is required" >&2; exit 2; }
[ -n "$ROUTES_FILE" ] || { echo "--routes-file is required" >&2; exit 2; }

HOST="$BIN_DIR/bioharness-host"
[ -x "$HOST" ] || { echo "no payload at $HOST" >&2; exit 2; }
[ -f "$ROUTES_FILE" ] || { echo "no route config at $ROUTES_FILE" >&2; exit 2; }

WORKSPACE="$(cd "$WORKSPACE" && pwd)"
ROUTES_FILE="$(cd "$(dirname "$ROUTES_FILE")" && pwd)/$(basename "$ROUTES_FILE")"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# 1. The shell's own config, written the way `ensure_advisor` writes it.
mkdir -p "$WORKSPACE/.bioharness/review" "$WORKSPACE/notes"
chmod 700 "$WORKSPACE/.bioharness" "$WORKSPACE/.bioharness/review"
cat > "$WORKSPACE/.bioharness/config.toml" <<EOF
[advisor]
factory = "bioharness_modules.scientific_review:build_advisor"

[advisor.options]
route = "default"
routes_file = "$ROUTES_FILE"
trace_dir = "$WORKSPACE/.bioharness/review"
workspace = "$WORKSPACE"
EOF
chmod 600 "$WORKSPACE/.bioharness/config.toml"
cat > "$WORKSPACE/notes/reachability.md" <<'EOF'
# What a reachability check proves

A successful check means the process can read the workspace path and the expected entry files are present.
It does not establish that any data in it is correct, complete or scientifically adequate.
EOF

call() { # call <tool> <args-json> <out-file>
  if ! "$HOST" call "$1" "$2" --workspace "$WORKSPACE" > "$3" 2>&1; then
    echo "FAILED: $1" >&2
    cat "$3" >&2
    exit 1
  fi
}

json() { python3 -c "import json,sys;d=json.load(open(sys.argv[1]));print($2)" "$1"; }

# 2. begin
call science_begin "{\"question\": \"$QUESTION\", \"original_task_text\": \"$QUESTION\"}" "$TMP/begin.json"
REQUEST_ID="$(json "$TMP/begin.json" 'd["request_id"]')"

# 3. plan — the reviewer judges the plan
python3 - "$REQUEST_ID" "$TMP/plan.json" <<'PY'
import json, sys
request_id, path = sys.argv[1], sys.argv[2]
plan = {
    "question_type": "EXPLAIN",
    "objective": "Explain what a workspace reachability check proves, in one line.",
    "requirements": ["R1: explain in one line what the check proves"],
    "steps": [{
        "id": "explain", "kind": "KNOWLEDGE",
        "objective": "State what a successful reachability check does and does not prove.",
        "serves": ["R1"], "why": "the question asks for that single statement",
        "needs": ["knowledge"], "deliverable": "one-line explanation backed by a note",
    }],
}
json.dump({"request_id": request_id, "plan": plan}, open(path, "w"))
PY
call science_plan "@$TMP/plan.json" "$TMP/plan-out.json"

# 4. submit — one evidence-backed step
python3 - "$REQUEST_ID" "$TMP/submit.json" <<'PY'
import json, sys
json.dump({"request_id": sys.argv[1], "step_id": "explain", "status": "DONE",
           "summary": "Wrote down what the check does and does not prove.",
           "evidence": [{"path": "notes/reachability.md"}],
           "method_used": "direct filesystem read"}, open(sys.argv[2], "w"))
PY
call science_submit "@$TMP/submit.json" "$TMP/submit-out.json"

# 5. deliver — the reviewer judges the answer
python3 - "$REQUEST_ID" "$TMP/deliver.json" <<'PY'
import json, sys
json.dump({"request_id": sys.argv[1], "kind": "FINAL",
           "answer": "It proves the workspace is readable and its expected entry files exist; "
                     "it proves nothing about the scientific content."}, open(sys.argv[2], "w"))
PY
call science_deliver "@$TMP/deliver.json" "$TMP/deliver-out.json"

python3 - "$TMP/plan-out.json" "$TMP/submit-out.json" "$TMP/deliver-out.json" "$WORKSPACE" <<'PY'
import json, sys
plan, submit, deliver = (json.load(open(p)) for p in sys.argv[1:4])
workspace = sys.argv[4]
def review(doc, key):
    r = doc.get(key) or {}
    return {"state": r.get("state"), "verdict": r.get("verdict"), "advisor": r.get("advisor")}
report = {
    "workspace": workspace,
    "plan": review(plan, "plan_review"),
    "submit_phase": submit.get("phase"),
    "deliver": review(deliver, "delivery_review"),
    "deliver_summary": (deliver.get("delivery_review") or {}).get("summary"),
    "phase": deliver.get("phase"),
}
ok = (report["plan"]["state"] == "REVIEWED"
      and report["deliver"]["state"] == "REVIEWED"
      and report["phase"] == "DELIVERED")
report = {"ok": ok, **report}
print(json.dumps(report, ensure_ascii=False, indent=2))
sys.exit(0 if ok else 1)
PY
