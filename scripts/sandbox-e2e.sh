#!/usr/bin/env bash
# Run the bridge's SSH suite against a real OpenSSH server in Docker.
#
#     bash scripts/sandbox-e2e.sh            # everything
#     bash scripts/sandbox-e2e.sh --keep     # leave the container up for poking
#
# The container is throwaway: a fresh keypair each run, the host key pinned by
# `ssh-keyscan`, and both a correct and a deliberately wrong `known_hosts` so
# the refusal path is exercised rather than assumed. Nothing is written outside
# a temporary directory, and the container is removed on any exit.
set -euo pipefail

KEEP=0
[[ "${1:-}" == "--keep" ]] && KEEP=1

REPO_ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
IMAGE=bioharness-sshd:e2e
CONTAINER=bh-sshd-e2e
HOST_PORT=${BH_SANDBOX_PORT:-2222}

WORK=$(mktemp -d "${TMPDIR:-/tmp}/bh-sandbox.XXXXXX")

cleanup() {
    if [[ $KEEP -eq 1 ]]; then
        echo "sandbox-e2e: keeping $CONTAINER on 127.0.0.1:$HOST_PORT (work dir $WORK)"
        return
    fi
    docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
    rm -rf "$WORK"
}
trap cleanup EXIT

echo "==> building $IMAGE"
docker build -q -t "$IMAGE" "$REPO_ROOT/crates/desktop-bridge/sandbox" >/dev/null

echo "==> generating a throwaway keypair"
ssh-keygen -q -t ed25519 -N '' -C sandbox-e2e -f "$WORK/id" >/dev/null

echo "==> starting $CONTAINER on 127.0.0.1:$HOST_PORT"
docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
docker run -d --name "$CONTAINER" \
    -p "127.0.0.1:${HOST_PORT}:2222" \
    -e AUTHORIZED_KEY="$(cat "$WORK/id.pub")" \
    "$IMAGE" >/dev/null

for _ in $(seq 1 50); do
    if ssh-keyscan -p "$HOST_PORT" -t ed25519 127.0.0.1 2>/dev/null | grep -q .; then
        break
    fi
    sleep 0.2
done

ssh-keyscan -p "$HOST_PORT" -t ed25519 127.0.0.1 2>/dev/null > "$WORK/known_hosts"
if [[ ! -s "$WORK/known_hosts" ]]; then
    echo "sandbox-e2e: sshd never answered on 127.0.0.1:$HOST_PORT" >&2
    docker logs "$CONTAINER" >&2 || true
    exit 1
fi

# A syntactically valid key for the same host that is not the real one, so the
# host-key check has something to reject.
ssh-keygen -q -t ed25519 -N '' -C wrong -f "$WORK/wrong" >/dev/null
{ printf '[127.0.0.1]:%s ' "$HOST_PORT"; cut -d' ' -f1,2 "$WORK/wrong.pub"; } > "$WORK/wrong_known_hosts"

echo "==> running cargo test --features sandbox-e2e"
cd "$REPO_ROOT"
BH_SANDBOX_PORT="$HOST_PORT" \
BH_SANDBOX_USER=sandbox \
BH_SANDBOX_KEY="$WORK/id" \
BH_SANDBOX_KNOWN_HOSTS="$WORK/known_hosts" \
BH_SANDBOX_WRONG_KNOWN_HOSTS="$WORK/wrong_known_hosts" \
    cargo test -p desktop-bridge --features sandbox-e2e --test sandbox_e2e -- --test-threads=1
