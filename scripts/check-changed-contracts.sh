#!/bin/sh
exec node "$(dirname "$0")/check-changed-contracts.ts" "$@"
