#!/bin/sh
# shellcheck disable=SC2016 # $SYS is a literal NATS subject prefix.
# Offline smoke fixtures. Reuse the same two accounts so repeated checks
# don't fill the broker's resolver with throwaway accounts.
set -eu
umask 077
cd /provisioning
nsc_local() { nsc --all-dirs /provisioning/nsc "$@" 2>/dev/null; }
out="$(mktemp -d)"
for account in blue green; do
  if [ ! -f "nsc/local/accounts/$account/$account.jwt" ]; then
    nsc_local add account --name "$account"
    nsc_local edit account --name "$account" --sk generate \
      --js-mem-storage 1M --js-disk-storage 2M --js-streams 1 --js-consumer 1
    nsc_local add user --account "$account" --name api --allow-pub 'wake.*.*' --allow-sub '_INBOX.>' --deny-pubsub '$SYS.>'
    nsc_local add user --account "$account" --name worker --allow-sub 'wake.*.*' --deny-pub '>' --deny-pubsub '$SYS.>'
  fi >/dev/null
  cp "nsc/local/accounts/$account/$account.jwt" "$out/$account.jwt"
  for user in api worker; do
    # A narrow allow list can mask a missing explicit denial in the live test.
    nsc_local describe user --account "$account" --name "$user" --json |
      jq -e '[.nats.pub, .nats.sub] | all(.deny | index("$SYS.>"))' >/dev/null || {
        echo "FAIL  nats: missing system denial for $account $user" >&2
        exit 1
      }
    cp "nsc/creds/local/$account/$user.creds" "$out/$account-$user.creds"
  done
done
cp sys.creds "$out/"
tar -C "$out" -cf - .
