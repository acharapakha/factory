#!/usr/bin/env bash
# Run against the same Compose project as the caller.
set -euo pipefail
umask 077
here="$(cd "$(dirname "$0")" && pwd)"
mode="$1"
shift
compose=("$@")
run=("${compose[@]}" --progress quiet run --rm --no-deps -T)
broker=("${compose[@]}" exec -T nats)
fail() { echo "FAIL  nats: $1" >&2; exit 1; }
[[ "$mode" == push || "$mode" == reconnect ]] || fail "invalid account check"

"${broker[@]}" wget -qO- 'http://127.0.0.1:8222/healthz?js-enabled-only=true' >/dev/null ||
  fail "JetStream health check failed"
jsz="$("${broker[@]}" wget -qO- http://127.0.0.1:8222/jsz)"
[[ "$jsz" == *'"store_dir"'* ]] || fail "missing JetStream config"
# Scan the broker's filesystem and its mounts separately. Never print key material.
"${broker[@]}" sh -ec '
  files="$(find / -xdev \( -name "*.nk" -o -name "*.creds" \))"
  mounted="$(find /resolver /data /etc/nats \( -name "*.nk" -o -name "*.creds" \))"
  test -z "$files$mounted"
  if grep -rqE "S[OAU][A-Z2-7]{56}" /resolver /data /etc/nats; then exit 1; else test "$?" = 1; fi
' || fail "secret in broker or scan failed"
"${run[@]}" nats-bootstrap verify

# Host tar owns the files even where a capability-free container can't
# enter a private bind mount. Refuse unsafe paths before extracting.
id="$("${compose[@]}" ps -q nats)"
project="$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' "$id")"
[[ "$project" =~ ^[a-z0-9][a-z0-9_-]*$ ]] || fail "invalid Compose project"
runtime="$here/../.runtime"
out="$runtime/$project/nats/provisioning"
files=(operator-signing.nk sys.creds)
for file in "${files[@]}"; do
  git -C "$here/.." check-ignore -q ".runtime/$project/nats/provisioning/$file" || fail "$file is not ignored"
done
private() {
  local mode
  mode="$(stat -c %a "$1" 2>/dev/null || stat -f %Lp "$1")"
  [[ ! -L "$1" && -O "$1" && "$mode" == "$2" ]] || fail "unsafe permissions on $1"
}
for dir in "$runtime" "$runtime/$project" "$runtime/$project/nats" "$out"; do
  mkdir -p "$dir"
  private "$dir" 700
done
for file in "${files[@]}"; do
  if [[ -e "$out/$file" || -L "$out/$file" ]]; then
    [[ -f "$out/$file" ]] || fail "unsafe export path at $file"
    private "$out/$file" 600
  fi
done
"${run[@]}" --entrypoint tar nats-bootstrap -C /provisioning -cf - "${files[@]}" |
  tar -xpf - --no-same-owner -C "$out"
for file in "${files[@]}"; do
  [[ -f "$out/$file" && -s "$out/$file" ]] || fail "missing $file"
  private "$out/$file" 600
done

# The bootstrap has no network. Send only the smoke credentials and public
# account JWTs to a temporary peer on the broker's network.
image="$("${compose[@]}" config --images nats-bootstrap)"
network="$(docker inspect -f '{{.HostConfig.NetworkMode}}' "$id")"
"${run[@]}" --entrypoint sh -v "$here/accounts.sh:/accounts.sh:ro" nats-bootstrap /accounts.sh |
  docker run --rm -i --network "$network" --cap-drop ALL --security-opt no-new-privileges:true \
    -v "$here/check-accounts.sh:/check-accounts.sh:ro" --entrypoint sh "$image" /check-accounts.sh "$mode"
