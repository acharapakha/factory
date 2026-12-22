---
kind: app
name: runner
purpose: Start host-activity runner workers on a single host queue.
imports: [contracts, platform-temporal]
external: []
---

# runner (app)

Purpose: Start host-activity runner workers on a single host queue.

## Boundary

Owns host-runner process startup, strict environment isolation checks, and binding host activities onto `run.<hostId>` per project. Never imports or configures database, NATS, secret-store root, or general Temporal client credentials.

## Interface

`pnpm start` reads `FACTORY_HOST_ID`, `TEMPORAL_ADDRESS` (default `127.0.0.1:7233`), `FACTORY_PROJECTS` (comma-separated project IDs), optional `FACTORY_NAMESPACE_MODE` (default `per_project`; `shared` is refused at start), and optional `FACTORY_WORKFLOW_BUILD`. Refuses startup if any database, NATS, secret-store root, or general Temporal login variable is present. Shuts down workers on `SIGINT` and `SIGTERM`.

## State

none
