---
kind: app
name: worker
purpose: Start control workers for project workflows and control activities.
imports: [contracts, platform-temporal]
external: []
---

# worker (app)

Purpose: Start control workers for project workflows and control activities.

## Boundary

Owns control-worker process startup, environment parsing, and binding the registered control activities and workflow bundle onto per-project `control` queues. Later slices append feature workflows, control activities, database bindings and the outbox relay.

## Interface

`pnpm start` reads `TEMPORAL_ADDRESS` (default `127.0.0.1:7233`), `FACTORY_PROJECTS` (comma-separated project IDs), optional `FACTORY_NAMESPACE_MODE` (default `per_project`; `shared` is refused at start), and optional `FACTORY_WORKFLOW_BUILD`. Shuts down workers on `SIGINT` and `SIGTERM`.

## State

none
