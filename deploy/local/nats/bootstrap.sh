#!/bin/sh
# Offline one-shot. Never replace a missing operator beneath existing accounts.
set -eu
umask 077
cd /provisioning

inconsistent() {
  echo "FAIL  nats: inconsistent provisioning or resolver; restore the matching volumes or reprovision all accounts" >&2
  exit 1
}

# Check the original store, both exports and both public files as a set.
# A check of a running broker must never initialize an empty volume.
store="$(ls -A .)" || inconsistent
resolver="$(ls -A /resolver)" || inconsistent
if [ "${1:-}" = verify ] || [ -n "$store$resolver" ]; then
  [ -s .complete ] || inconsistent
  sha256sum -c .complete >/dev/null 2>&1 || inconsistent
  [ "$resolver" = "$(printf 'operator.jwt\nresolver.conf')" ] || inconsistent
  exit 0
fi

# Older JetStream volumes have no account directory. Only initialize when
# we can establish that no account claims survived the operator.
[ -d /data ] && [ -x /data ] || inconsistent
if [ -e /data/jwt ] || [ -L /data/jwt ]; then
  accounts="$(ls -A /data/jwt)" || inconsistent
  [ -z "$accounts" ] || inconsistent
fi

nsc_local() { nsc --all-dirs /provisioning/nsc "$@" 2>/dev/null; }
nsc_local add operator --name local --sys --generate-signing-key >/dev/null
nsc_local edit operator --require-signing-keys >/dev/null
signer="$(nsc_local describe operator --json | jq -er '.nats.signing_keys[0]')"
sys="$(nsc_local describe account SYS --json | jq -er '.sub')"
cp nsc/keys/O/*/"$signer.nk" operator-signing.nk
cp nsc/creds/local/SYS/sys.creds sys.creds
chmod 600 operator-signing.nk sys.creds

cp nsc/local/local.jwt /resolver/operator.jwt
printf 'operator: "/resolver/operator.jwt"\nsystem_account: %s\nresolver_preload: { %s: %s }\n' \
  "$sys" "$sys" "$(cat nsc/local/accounts/SYS/SYS.jwt)" > /resolver/resolver.conf
chmod 644 /resolver/operator.jwt /resolver/resolver.conf
# Exclude nsc's mutable current-account settings.
sha256sum nsc/keys/*/*/*.nk nsc/local/local.jwt nsc/local/accounts/SYS/*.jwt \
  nsc/local/accounts/SYS/users/*.jwt operator-signing.nk sys.creds /resolver/* > .pending
mv .pending .complete
echo "NATS operator created."
