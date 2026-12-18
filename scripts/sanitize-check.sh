#!/usr/bin/env bash
# Sanitization & secret gate for BioHarness-Desktop (CONSTRAINTS.md).
# Usage:
#   ./scripts/sanitize-check.sh                 # scan all tracked and non-ignored files
#   ./scripts/sanitize-check.sh <file1> [...]   # scan explicit file paths (used for gate calibration)
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

RULE_SECRETS='BEGIN (RSA|OPENSSH|EC|DSA) PRIVATE KEY|sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AIza[0-9A-Za-z_-]{35}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}'
RULE_RFC1918='(^|[^0-9.])(192\.168\.[0-9]{1,3}\.[0-9]{1,3}|10\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}|172\.(1[6-9]|2[0-9]|3[01])\.[0-9]{1,3}\.[0-9]{1,3})([^0-9.]|$)'
RULE_PRIVATE_PATHS='(/data/user/[A-Za-z0-9._-]+|/home/[A-Za-z0-9._-]+|/Users/[A-Za-z0-9._-]+)'
PLACEHOLDER_PATH_RE='^/(home|Users)/(example|sandbox|runner|your_user|username|user)$'

declare -a TARGETS=()
if [ "$#" -gt 0 ]; then
  TARGETS=("$@")
else
  while IFS= read -r -d '' rel; do
    case "$rel" in
      scripts/sanitize-check.sh) continue ;;
    esac
    if [ -f "$REPO_ROOT/$rel" ]; then
      TARGETS+=("$REPO_ROOT/$rel")
    fi
  done < <(git -C "$REPO_ROOT" ls-files --cached --others --exclude-standard -z)
fi

violations=0

check_pattern() {
  local rule_name="$1"
  local pattern="$2"
  local file="$3"
  local match_lines
  match_lines="$(grep -nE "$pattern" "$file" 2>/dev/null || true)"
  if [ -n "$match_lines" ]; then
    while IFS= read -r line; do
      local lineno="${line%%:*}"
      if [ "$rule_name" = "private-path" ]; then
        local body="${line#*:}"
        local non_placeholder=0
        while IFS= read -r token; do
          if ! printf '%s\n' "$token" | grep -qE "$PLACEHOLDER_PATH_RE"; then
            non_placeholder=1
            break
          fi
        done < <(printf '%s\n' "$body" | grep -oE "$RULE_PRIVATE_PATHS" || true)
        if [ "$non_placeholder" -eq 0 ]; then
          continue
        fi
      fi
      printf 'FAIL [%s] %s:%s\n' "$rule_name" "$file" "$lineno" >&2
      violations=$((violations + 1))
    done <<< "$match_lines"
  fi
}

for file in "${TARGETS[@]}"; do
  [ -f "$file" ] || continue
  check_pattern "secret-or-key" "$RULE_SECRETS" "$file"
  check_pattern "rfc1918-ip" "$RULE_RFC1918" "$file"
  check_pattern "private-path" "$RULE_PRIVATE_PATHS" "$file"
done

if [ "$violations" -gt 0 ]; then
  printf 'sanitize-check: FAILED (%d violation(s) found; matched values redacted)\n' "$violations" >&2
  exit 1
fi

printf 'sanitize-check: OK (%d file(s) scanned, 0 violations)\n' "${#TARGETS[@]}"
