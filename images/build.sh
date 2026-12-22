#!/usr/bin/env bash
# Builds sandbox-base, then each CLI image on top of it, tagged <name>:local.
# Usage: images/build.sh [name...]   (default: all four). Nothing is pushed.
set -euo pipefail
cd "$(dirname "$0")"
names=("$@")
[ ${#names[@]} -gt 0 ] || names=(sandbox-agy sandbox-claude sandbox-codex)
docker buildx build --load -t sandbox-base:local sandbox-base
for name in "${names[@]}"; do
  [ "$name" = sandbox-base ] && continue
  docker buildx build --load --build-arg BASE=sandbox-base:local -t "$name:local" "$name"
done
