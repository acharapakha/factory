#!/bin/sh
# Creates an account and a user for project $1 and pushes the account to the running broker
# with a plain request on the system account (no nsc push). Prints only the broker's answer.
set -eu
umask 077
p="$1"
store=/provisioning/nsc
nsc --all-dirs "$store" describe account "$p" >/dev/null 2>&1 || nsc --all-dirs "$store" add account --name "$p" >/dev/null 2>&1
# The operator requires signing keys, so users are signed by an account signing key.
nsc --all-dirs "$store" edit account --name "$p" --sk generate \
  --js-mem-storage 64M --js-disk-storage 256M --js-streams 10 --js-consumer 100 >/dev/null 2>&1
[ -f "/provisioning/$p.creds" ] || nsc --all-dirs "$store" add user --account "$p" --name svc >/dev/null 2>&1
nsc --all-dirs "$store" generate creds --account "$p" --name svc 2>/dev/null > "/provisioning/$p.creds"
nsc --all-dirs "$store" describe account "$p" --raw 2>/dev/null | grep -v '^-' | tr -d '\n ' > "/tmp/$p.jwt"
nats --server nats:4222 --creds /provisioning/sys.creds request --raw '$SYS.REQ.CLAIMS.UPDATE' "$(cat "/tmp/$p.jwt")" 2>&1 |
  jq -c '{code: .data.code, message: .data.message, error}'
