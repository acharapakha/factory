#!/bin/sh
# shellcheck disable=SC2016 # $SYS is a literal NATS subject prefix.
# A peer gets only the smoke users and system credentials, never the operator store.
set -eu
umask 077
cd "$(mktemp -d)"
tar -xf -

fail() {
  echo "FAIL  nats: $1" >&2
  exit 1
}
client() { nats --server nats:4222 --timeout 2s "$@"; }
denied() {
  reason="$1"
  shift
  # A raw request can exit zero even when the server refused the publish.
  out="$(timeout 4 nats --server nats:4222 --timeout 2s "$@" 2>&1)" || true
  case "$out" in
    *"$reason"*) ;;
    *) fail "expected $reason: $*" ;;
  esac
}

# After recreation, authenticate with the original users without pushing claims.
if [ "$1" = reconnect ]; then
  for account in blue green; do
    client --creds "$account/api.creds" pub wake.check.event reconnect >/dev/null 2>&1 || fail "$account could not reconnect"
  done
  exit 0
fi

# A broken network must never pass as an access control.
denied 'Authorization Violation' pub wake.check.event anonymous
nc -z -w 2 nats 4222 || fail "peer cannot reach the client port"
if nc -z -w 2 nats 8222; then fail "monitor reachable from a peer"; fi

for account in blue green; do
  reply="$(client --creds sys.creds request --raw '$SYS.REQ.CLAIMS.UPDATE' "$(cat "$account.jwt")")"
  echo "$reply" | jq -e '.data.code == 200' >/dev/null || fail "claim update refused for $account"
  # The server normally answers these even for non-system users in their own account.
  for subject in '$SYS.REQ.ACCOUNT.PING.CONNZ' '$SYS.REQ.USER.INFO'; do
    denied "Permissions Violation for Publish to \"$subject\"" --creds "$account-api.creds" request --raw "$subject" ''
  done
  denied 'Permissions Violation for Subscription to "$SYS.>"' --creds "$account-worker.creds" sub '$SYS.>'
done

# Bracket the foreign message with two local messages. Seeing the first one
# before the foreign publish proves the subscription was already active.
publish() { client --creds "$1-api.creds" pub wake.check.event "$2" >/dev/null 2>&1; }
for account in blue green; do
  other=green
  if [ "$account" = green ]; then other=blue; fi
  timeout 8 nats --server nats:4222 --creds "$account-worker.creds" sub --raw --count 2 wake.check.event >received &
  sub=$!
  sleep 1
  publish "$account" first
  for _ in $(seq 1 30); do
    if grep -q first received; then break; fi
    sleep 0.1
  done
  grep -q first received || fail "$account worker missed its wake"
  publish "$other" foreign
  publish "$account" last
  wait "$sub" || fail "$account subscription failed"
  [ "$(cat received)" = "$(printf 'first\nlast')" ] || fail "$account received another account's wake"
done
