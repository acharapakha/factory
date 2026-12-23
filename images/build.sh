#!/usr/bin/env bash
# Builds the sandbox image, tagged sandbox-base:local. Nothing is pushed.
# Usage: images/build.sh [sandbox-base]
set -euo pipefail
cd "$(dirname "$0")"
[ "${*:-sandbox-base}" = sandbox-base ] || { echo "the only image is sandbox-base" >&2; exit 2; }
docker buildx build --load -t sandbox-base:local sandbox-base
