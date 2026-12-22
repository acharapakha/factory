#!/bin/sh
# Registers the namespace once the server is healthy. A no-op when it exists.
set -eu

for _ in $(seq 1 30); do
  temporal operator cluster health >/dev/null 2>&1 && break
  sleep 2
done
temporal operator cluster health

if temporal operator namespace describe -n "$TEMPORAL_NAMESPACE" >/dev/null 2>&1; then
  echo "Namespace '$TEMPORAL_NAMESPACE' already exists."
else
  temporal operator namespace create -n "$TEMPORAL_NAMESPACE"
fi
