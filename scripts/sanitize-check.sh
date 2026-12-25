#!/usr/bin/env bash
# Sanitization & secret gate for BioHarness-Desktop (CONSTRAINTS.md).
# Usage:
#   ./scripts/sanitize-check.sh                 # scan all tracked and non-ignored files
#   ./scripts/sanitize-check.sh <file1> [...]   # scan explicit file paths (used for gate calibration)
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

RULE_SECRETS='BEGIN (RSA|OPENSSH|EC|DSA) PRIVATE KEY|sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AIza[0-9A-Za-z_-]{35}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}'
RULE_RFC1918='(^|[^0-9.])(192\.168\.[0-9]{1,3}\.[0-9]{1,3}|10\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}|172\.(1[6-9]|2[0-9]|3[01])\.[0-9]{1,3}\.[0-9]{1,3})([^0-9.]|$)'
OCTET='(25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])'
IPV4_EXACT_RE="${OCTET}\.${OCTET}\.${OCTET}\.${OCTET}"
RULE_PUBLIC_IPV4="(^|[^0-9.])(${IPV4_EXACT_RE})([^0-9.]|$)"
# Allowlist for public-ip rule: loopback, unspecified, RFC 5737 documentation ranges,
# plus RFC 1918 ranges (already reported by rfc1918-ip above so each hit is reported once).
ALLOWED_IPV4_RE='^(0\.0\.0\.0|127\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}|192\.0\.2\.[0-9]{1,3}|198\.51\.100\.[0-9]{1,3}|203\.0\.113\.[0-9]{1,3}|10\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}|192\.168\.[0-9]{1,3}\.[0-9]{1,3}|172\.(1[6-9]|2[0-9]|3[01])\.[0-9]{1,3}\.[0-9]{1,3})$'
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
  match_lines="$(grep -InE "$pattern" "$file" 2>/dev/null || true)"
  if [ -n "$match_lines" ]; then
    while IFS= read -r line; do
      local lineno="${line%%:*}"
      local body="${line#*:}"
      if [ "$rule_name" = "private-path" ]; then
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
      elif [ "$rule_name" = "public-ip" ]; then
        local disallowed_ip=0
        while IFS= read -r ip; do
          if ! printf '%s\n' "$ip" | grep -qE "$ALLOWED_IPV4_RE"; then
            disallowed_ip=1
            break
          fi
        done < <(printf '%s\n' "$body" | tr -cs '0-9.' '\n' | sed 's/^\.*//; s/\.*$//' | grep -xE "$IPV4_EXACT_RE" || true)
        if [ "$disallowed_ip" -eq 0 ]; then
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
  check_pattern "public-ip" "$RULE_PUBLIC_IPV4" "$file"
  check_pattern "private-path" "$RULE_PRIVATE_PATHS" "$file"
done

if [ "$violations" -gt 0 ]; then
  printf 'sanitize-check: FAILED (%d violation(s) found; matched values redacted)\n' "$violations" >&2
  exit 1
fi

printf 'sanitize-check: OK (%d file(s) scanned, 0 violations)\n' "${#TARGETS[@]}"
