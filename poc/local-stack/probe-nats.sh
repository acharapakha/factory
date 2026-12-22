#!/usr/bin/env bash
# Operator-mode NATS: bootstrap under hardening, live account push, restart, denials, export.
set -uo pipefail
. "$(dirname "$0")/lib.sh"
prov() { "${dc[@]}" exec -T provisioner "$@"; }
nc_() { prov nats --server nats:4222 --timeout 3s "$@" 2>&1; }
echo "== absolute include path"
"${dc[@]}" run --rm --no-deps -T -v "$here/nats/nats-absolute-include.conf:/etc/nats/nats.conf:ro" nats --config /etc/nats/nats.conf -t 2>&1 | grep -v "^$" | tail -1
echo "== relative include path"
"${dc[@]}" run --rm --no-deps -T nats --config /etc/nats/nats.conf -t 2>&1 | grep -v "^$" | tail -1
echo "== bootstrap"
"${dc[@]}" logs --no-log-prefix nats-bootstrap
say "second bootstrap run:" "$("${dc[@]}" run --rm --no-deps -T nats-bootstrap 2>&1 | tail -1)"
echo "== files the broker can see (mode owner path)"
"${dc[@]}" exec -T nats sh -c 'find /resolver /data /etc/nats -type f -exec stat -c "%a %u:%g %n" {} +' | sed -E 's/[A-Z2-7]{50,}/<PUBLIC_KEY>/g'
say "seed or creds files in broker:" "$("${dc[@]}" exec -T nats sh -c 'find / -xdev \( -name "*.nk" -o -name "*.creds" \) 2>/dev/null; grep -rlE "S[OAU][A-Z2-7]{56}" /resolver /data /etc/nats 2>/dev/null' | wc -l | tr -d ' ')"
say "same scan of provisioning volume (positive control):" "$(prov sh -c 'grep -rlE "S[OAU][A-Z2-7]{56}" /provisioning' | wc -l | tr -d ' ')"
echo "== unauthenticated client"
nc_ pub x y | tail -1
before="$("${dc[@]}" ps -q nats | xargs docker inspect -f '{{.State.StartedAt}}')"
echo "== live push of two project accounts"
prov sh /project.sh p1; prov sh /project.sh p2
after="$("${dc[@]}" ps -q nats | xargs docker inspect -f '{{.State.StartedAt}}')"
say "broker not restarted by the push:" "$([[ "$before" == "$after" ]] && echo yes || echo no)"
P1=(--creds /provisioning/p1.creds) P2=(--creds /provisioning/p2.creds) SYS=(--creds /provisioning/sys.creds)
say "p1 creates a JetStream stream and stores a message:" "$(yn nc_ "${P1[@]}" stream add S --subjects 's.>' --storage file --defaults) $(yn nc_ "${P1[@]}" pub --jetstream s.a hello)"
echo "== p2 subscribes to everything while p1 publishes; then p2 publishes (positive control)"
prov sh -c 'timeout 4 nats --server nats:4222 --creds /provisioning/p2.creds sub ">" >/tmp/p2.out 2>&1 & sleep 1; nats --server nats:4222 --creds /provisioning/p1.creds pub wake.item from-p1 >/dev/null 2>&1; nats --server nats:4222 --creds /provisioning/p2.creds pub wake.item from-p2 >/dev/null 2>&1; wait; echo "from-p1: $(grep -c from-p1 /tmp/p2.out)  from-p2: $(grep -c from-p2 /tmp/p2.out)"'
say "p2 sees p1's stream:" "$(yn nc_ "${P2[@]}" stream info S)"
echo "== system subjects: requests a project user must not be able to make"
for s in '$SYS.REQ.CLAIMS.LIST' '$SYS.REQ.SERVER.PING' '$SYS.REQ.ACCOUNT.PING.CONNZ' '$SYS.REQ.USER.INFO'; do
  say "p1 request $s:" "$(nc_ "${P1[@]}" request --raw "$s" '' | head -c 90 | tr '\n' ' ' | sed -E 's/[A-Z2-7]{50,}/<PUBLIC_KEY>/g')"
  say "SYS request $s:" "$(nc_ "${SYS[@]}" request --raw "$s" '' | head -c 90 | tr '\n' ' ' | sed -E 's/[A-Z2-7]{50,}/<PUBLIC_KEY>/g')"
done
echo "== what the account-scoped answers contain, and a user with \$SYS.> denied"
prov sh -c 'nats --server nats:4222 --creds /provisioning/p2.creds sub idle >/dev/null 2>&1 & s=$!; sleep 1
  q() { nats --server nats:4222 --timeout 3s --creds /provisioning/$1.creds request --raw "\$SYS.REQ.ACCOUNT.PING.CONNZ" "{\"auth\":true}" 2>/dev/null; }
  acc() { nsc --all-dirs /provisioning/nsc describe account $1 --json 2>/dev/null | jq -r .sub; }
  echo "p1 answer: connections of p1 $(q p1 | grep -c "$(acc p1)"), of p2 $(q p1 | grep -c "$(acc p2)"); p2 asks: of p2 $(q p2 | grep -c "$(acc p2)")"
  nats --server nats:4222 --timeout 3s --creds /provisioning/p1.creds request --raw "\$SYS.REQ.ACCOUNT.$(acc p2).CONNZ" "" 2>&1 | tail -1 | cut -c1-80 | sed "s/^/p1 asks for p2 by id: /"
  kill $s
  nsc --all-dirs /provisioning/nsc add user --account p1 --name strict --deny-pubsub "\$SYS.>" >/dev/null 2>&1
  nsc --all-dirs /provisioning/nsc generate creds --account p1 --name strict 2>/dev/null > /provisioning/strict.creds
  for r in ACCOUNT.PING.CONNZ USER.INFO; do echo "denied user, $r: $(nats --server nats:4222 --timeout 3s --creds /provisioning/strict.creds request --raw "\$SYS.REQ.$r" "" 2>&1 | tail -1 | cut -c1-110)"; done
  echo "denied user, ordinary publish: $(nats --server nats:4222 --creds /provisioning/strict.creds pub a b >/dev/null 2>&1 && echo yes || echo no)"'
echo "== p1 subscribes to \$SYS.> while p2 connects; SYS does the same (positive control)"
prov sh -c 'for c in p1 sys; do (timeout 4 nats --server nats:4222 --creds /provisioning/$c.creds sub "\$SYS.>" >/tmp/$c.sys 2>&1 &) ; done; sleep 1; nats --server nats:4222 --creds /provisioning/p2.creds pub a b >/dev/null 2>&1; sleep 4; for c in p1 sys; do echo "$c received: $(grep -c "Received on" /tmp/$c.sys)"; done'
echo "== p1 tries to replace its own account claims"
prov sh -c 'nats --server nats:4222 --timeout 3s --creds /provisioning/p1.creds request --raw "\$SYS.REQ.CLAIMS.UPDATE" "$(cat /tmp/p1.jwt)" 2>&1 | head -c 120; echo'
echo "== account signed by the operator identity key, and a delete request"
prov sh -c 'd=/provisioning/nsc; id=$(nsc --all-dirs $d describe operator --json 2>/dev/null | jq -r .sub); nsc --all-dirs $d add account --name rogue -K $id 2>&1 | sed -E "s/[A-Z2-7]{50,}/<PUBLIC_KEY>/g" | tail -2; nsc --all-dirs $d push -u nats://nats:4222 --account-removal p2 2>&1 | sed -E "s/[A-Z2-7]{50,}/<PUBLIC_KEY>/g" | grep -iE "delet|disab|error|fail|remov" | head -4'
echo "== restart"
"${dc[@]}" restart nats >/dev/null 2>&1; "${dc[@]}" up -d --wait nats >/dev/null 2>&1
say "after restart, p1 connects / reads its stream / p2 connects:" "$(yn nc_ "${P1[@]}" pub a b) $(yn nc_ "${P1[@]}" stream info S) $(yn nc_ "${P2[@]}" pub a b)"
"${dc[@]}" up -d --wait --force-recreate nats >/dev/null 2>&1
say "after container recreate, p1 connects / reads its stream:" "$(yn nc_ "${P1[@]}" pub a b) $(yn nc_ "${P1[@]}" stream info S)"
echo "== new operator, old broker data (provisioning and resolver volumes lost)"
"${dc[@]}" stop nats >/dev/null 2>&1
"${dc[@]}" run --rm --no-deps -T --entrypoint sh nats-bootstrap -c 'mkdir /provisioning/.old; mv /provisioning/nsc /provisioning/.complete /provisioning/*.creds /provisioning/*.nk /provisioning/.old/; mkdir /resolver/.old; mv /resolver/operator.jwt /resolver/resolver.conf /resolver/.old/; sh /bootstrap.sh'
"${dc[@]}" up -d --wait --no-deps nats >/dev/null 2>&1
say "broker healthy, new SYS connects, old p1 connects:" "$("${dc[@]}" ps --format '{{.Health}}' nats) $(yn nc_ "${SYS[@]}" request --raw '$SYS.REQ.SERVER.PING' '') $(yn nc_ --creds /provisioning/.old/p1.creds pub a b)"
"${dc[@]}" logs --no-log-prefix --since 20s nats 2>&1 | grep -E '\[(ERR|WRN|FTL)\]' | sed -E 's/[A-Z2-7]{50,}/<PUBLIC_KEY>/g; s/^.*\[(ERR|WRN|FTL)/[\1/' | sort -u | head -5
echo "== unauthenticated monitoring port, from a peer on the data network"
say "api-shape reads /accountz and /connz without credentials:" "$(yn "${dc[@]}" exec -T api-shape wget -qO- -T3 http://nats:8222/accountz) $(yn "${dc[@]}" exec -T api-shape wget -qO- -T3 http://nats:8222/connz)"
echo "== export to the host"
out="$here/.runtime/probe"; rm -rf "$here/.runtime"; mkdir -p "$here/.runtime"; chmod 700 "$here/.runtime"
say "host uid:gid" "$(id -u):$(id -g)"
echo "-- (a) bind mount, written as root with cap_drop ALL into a 0700 host dir"
mkdir -m 700 "$here/.runtime/bind"
"${dc[@]}" run --rm --no-deps -T -v "$here/.runtime/bind:/out" --entrypoint sh nats-bootstrap -c 'umask 077; cp /provisioning/operator-signing.nk /provisioning/sys.creds /out/' 2>&1 | tail -2
echo "-- (b) tar over stdout, unpacked by the host user"
(umask 077; mkdir -p "$out"; "${dc[@]}" run --rm --no-deps -T --entrypoint tar nats-bootstrap -C /provisioning -cf - operator-signing.nk sys.creds | tar -xpf - --no-same-owner -C "$out")
echo "-- (c) compose cp from the exited one-shot"
mkdir -m 700 "$here/.runtime/cp"; for f in operator-signing.nk sys.creds; do "${dc[@]}" cp "nats-bootstrap:/provisioning/$f" "$here/.runtime/cp/$f" >/dev/null 2>&1; done
st() { if stat -c '%a %u:%g' "$1" >/dev/null 2>&1; then stat -c '%a %u:%g' "$1"; else stat -f '%Lp %u:%g' "$1"; fi; }
for d in bind probe cp; do for f in operator-signing.nk sys.creds; do p="$here/.runtime/$d/$f"; [[ -e "$p" ]] && say "$d/$f mode owner readable:" "$(st "$p") $(yn cat "$p")" || say "$d/$f" "missing"; done; done
say "exported dir mode owner:" "$(st "$out")"
say "git check-ignore covers the export:" "$(cd "$here" && yn git check-ignore -q .runtime/probe/sys.creds)"
rm -rf "$here/.runtime" || say "cleanup needs elevated rights" yes
