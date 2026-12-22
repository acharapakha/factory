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

id="$("${compose[@]}" ps -q nats)"
project="$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' "$id")"
[[ "$project" =~ ^[a-z0-9][a-z0-9_-]*$ ]] || fail "invalid Compose project"
# The filesystem scan cannot see arbitrary mounts. Match every live mount,
# including its source and write access, before inspecting any files.
mounts="$(docker inspect -f '{{range .Mounts}}{{.Destination}} {{.Type}} {{if eq .Type "volume"}}{{.Name}}{{else}}{{.Source}}{{end}} {{println .RW}}{{end}}' "$id" |
  sed '/^$/d' | LC_ALL=C sort)"
[[ "$mounts" == "/data volume ${project}_nats-data true
/etc/nats/nats.conf bind $here/nats.conf false
/resolver volume ${project}_nats-resolver false" ]] || fail "unexpected broker mounts"

# Send a tar stream from the offline bootstrap to a temporary network peer on the internal data network.
peer() {
  local image network
  image="$("${compose[@]}" config --images nats-bootstrap)"
  network="${project}_data"
  [[ "$(docker inspect -f "{{if index .NetworkSettings.Networks \"$network\"}}yes{{else}}no{{end}}" "$id")" == yes ]] ||
    fail "nats is not attached to $network"
  docker run --rm -i --network "$network" --cap-drop ALL --security-opt no-new-privileges:true \
    -v "$here/check-accounts.sh:/check-accounts.sh:ro" --entrypoint sh "$image" /check-accounts.sh "$mode"
}

# Reuse the original users. No fixture generation, claim updates or host exports.
if [[ "$mode" == reconnect ]]; then
  "${run[@]}" --entrypoint tar nats-bootstrap -C /provisioning/nsc/creds/local -cf - blue/api.creds green/api.creds | peer
  exit 0
fi

"${broker[@]}" wget -qO- 'http://127.0.0.1:8222/healthz?js-enabled-only=true' >/dev/null ||
  fail "JetStream health check failed"
jsz="$("${broker[@]}" wget -qO- http://127.0.0.1:8222/jsz)"
[[ "$jsz" == *'"store_dir"'* ]] || fail "missing JetStream config"
# Scan the broker's filesystem and its mounts separately. Never print key material.
# The container's shell expands this, not the host's.
# shellcheck disable=SC2016
"${broker[@]}" sh -ec '
  files="$(find / -xdev \( -name "*.nk" -o -name "*.creds" \))"
  mounted="$(find /resolver /data /etc/nats \( -name "*.nk" -o -name "*.creds" \))"
  test -z "$files$mounted"
  if grep -rqE "S[OAU][A-Z2-7]{56}" /resolver /data /etc/nats; then exit 1; else test "$?" = 1; fi
' || fail "secret in broker or scan failed"
"${run[@]}" nats-bootstrap verify

# Host tar owns the files even where a capability-free container can't
# enter a private bind mount. Refuse unsafe paths before extracting.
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

"${run[@]}" --entrypoint sh -v "$here/accounts.sh:/accounts.sh:ro" nats-bootstrap /accounts.sh | peer
