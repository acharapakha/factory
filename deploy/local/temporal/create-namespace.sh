#!/bin/sh
# Registers the namespace; compose starts this only once the server is healthy.
# A no-op when the namespace exists.
set -eu

if temporal operator namespace describe -n "$TEMPORAL_NAMESPACE" >/dev/null 2>&1; then
  echo "Namespace '$TEMPORAL_NAMESPACE' already exists."
else
  temporal operator namespace create -n "$TEMPORAL_NAMESPACE"
fi
