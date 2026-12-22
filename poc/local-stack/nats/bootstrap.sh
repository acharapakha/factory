#!/bin/sh
# One-shot: creates a throwaway operator, its signing key and the SYS account.
# Public material goes to /resolver (the broker mounts it read-only); every seed stays in
# /provisioning, which the broker never mounts. A no-op once both are complete.
set -eu
umask 077
store=/provisioning/nsc
n() { nsc --all-dirs "$store" "$@" >/dev/null 2>"$tmp/err" || { cat "$tmp/err" >&2; exit 1; }; }

if [ -f /provisioning/.complete ] && [ -f /resolver/resolver.conf ]; then
  echo "NATS operator already exists."
  exit 0
fi
tmp="$(mktemp -d)"
if [ ! -f /provisioning/.complete ]; then
  rm -rf "$store" /provisioning/operator-signing.nk /provisioning/sys.creds
  mkdir -p "$store"
  n add operator --name local --sys --generate-signing-key
  # Accounts may be signed only by the signing key, never by the operator identity key.
  n edit operator --require-signing-keys
  signer="$(nsc --all-dirs "$store" describe operator --json 2>/dev/null | jq -r '.nats.signing_keys[0]')"
  cp "$store/$(cd "$store" && find . -name "$signer.nk" | head -1)" /provisioning/operator-signing.nk
  cp "$(find "$store" -path '*creds*' -name 'sys.creds' | head -1)" /provisioning/sys.creds
  touch /provisioning/.complete
fi
sys_pub="$(nsc --all-dirs "$store" describe account SYS --json 2>/dev/null | jq -r .sub)"
nsc --all-dirs "$store" describe operator --raw 2>/dev/null | grep -v '^-' | tr -d '\n ' > "$tmp/operator.jwt"
sys_jwt="$(nsc --all-dirs "$store" describe account SYS --raw 2>/dev/null | grep -v '^-' | tr -d '\n ')"
printf 'operator: "/resolver/operator.jwt"\nsystem_account: %s\nresolver_preload: {\n  %s: %s\n}\n' \
  "$sys_pub" "$sys_pub" "$sys_jwt" > "$tmp/resolver.conf"
chmod 0644 "$tmp/operator.jwt" "$tmp/resolver.conf"
cp "$tmp/operator.jwt" /resolver/operator.jwt
cp "$tmp/resolver.conf" /resolver/.resolver.conf.new
mv /resolver/.resolver.conf.new /resolver/resolver.conf
chmod 0644 /resolver/operator.jwt /resolver/resolver.conf
echo "NATS operator created."
