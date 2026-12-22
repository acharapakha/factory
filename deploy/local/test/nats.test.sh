#!/usr/bin/env bash
# Exercise destructive recovery cases only in a fresh, disposable project.
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
COMPOSE_PROJECT_NAME="nats-test-$(openssl rand -hex 8)"
export COMPOSE_PROJECT_NAME NATS_PORT=0
compose=(docker compose -f "$here/compose.yaml")
runtime="$here/.runtime/$COMPOSE_PROJECT_NAME"
cleanup() {
  "${compose[@]}" down --volumes
  rm -rf "$runtime"
}
trap cleanup EXIT
fail() { echo "FAIL  nats: $1" >&2; exit 1; }
check() { "$here/nats/check.sh" "$@" "${compose[@]}"; }
bootstrap() { "${compose[@]}" run --rm --no-deps -T nats-bootstrap; }
change() { "${compose[@]}" run --rm --no-deps -T --entrypoint sh nats-bootstrap -ec "$1"; }
rejected() {
  local error
  if error="$("${@:2}" 2>&1)" || [[ "$error" != *"$1"* ]]; then fail "expected $1"; fi
}

"${compose[@]}" up -d --wait nats
# Monitoring reveals other accounts, even without a login.
broker="$("${compose[@]}" ps -q nats)"
started="$(docker inspect -f '{{.State.StartedAt}}' "$broker")"
[[ "$(docker inspect -f '{{if index .NetworkSettings.Ports "8222/tcp"}}yes{{else}}no{{end}}' "$broker")" == no ]] ||
  fail "published monitoring port"
check push
[[ "$(docker inspect -f '{{.State.StartedAt}}' "$broker")" == "$started" ]] || fail "broker restarted during push"
out="$runtime/nats/provisioning"
[[ -s "$out/operator-signing.nk" && -s "$out/sys.creds" ]] || fail "missing host exports"
echo "ok    nats: live account isolation and credential export"

# No new claims or replacement keys should be needed after a recreate.
"${compose[@]}" up -d --wait --force-recreate nats
check reconnect
echo "ok    nats: both accounts survived recreate"

# Insecure paths must be rejected before credentials are written.
chmod 755 "$out"
rejected "unsafe" check push
chmod 700 "$out"
echo "ok    nats: refused unsafe export directory"

# Neither private material nor a different public operator belongs in the resolver.
change 'touch /resolver/leak.creds'
rejected "secret" check push
change 'rm /resolver/leak.creds; mv /resolver/operator.jwt /provisioning/saved; echo wrong > /resolver/operator.jwt'
rejected "inconsistent" bootstrap
echo "ok    nats: refused broker secrets and mismatched operator"

# A running broker can stay healthy even when its private store disappears.
change 'mv /provisioning/saved /resolver/operator.jwt; mv /provisioning/nsc /provisioning/lost'
[[ "$("${compose[@]}" ps --format '{{.Health}}' nats)" == healthy ]] || fail "expected healthy broker"
rejected "inconsistent" check push
rejected "inconsistent" bootstrap
echo "ok    nats: missing provisioning fails closed"
