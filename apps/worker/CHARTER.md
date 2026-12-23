---
kind: app
name: worker
purpose: Start control workers for project workflows and control activities.
imports:
  - connector-github
  - contracts
  - feature-accounting
  - feature-check-in
  - feature-context
  - feature-broker
  - feature-human-desk
  - feature-intake
  - feature-pipeline
  - feature-recovery
  - feature-resources
  - feature-session
  - feature-ship
  - platform-bus
  - platform-db
  - platform-temporal
  - ports/code-host
external:
  - { name: "@temporalio/workflow", verdict: direct, reason: Temporal's bundler resolves it from the bundle's entry }
  - { name: "@temporalio/testing", verdict: direct, dev: true, reason: Time-skipping server for the whole-path test }
  - { name: yaml, verdict: direct, dev: true, reason: Reads the shipped work type in the whole-path test }
---

# worker (app)

Purpose: Start control workers for project workflows and control activities.

## Boundary

Owns control-worker process startup, environment parsing, and binding the features' workflows and control activities onto per-project `control` queues. The workflows and activities themselves belong to the features.

## Interface

`pnpm start` reads `TEMPORAL_ADDRESS` (default `127.0.0.1:7233`), `FACTORY_PROJECTS` (comma-separated project IDs), optional `FACTORY_NAMESPACE_MODE` (default `per_project`; `shared` is refused at start), and optional `FACTORY_WORKFLOW_BUILD`, which pins workflows to that build. The process stops its workers on `SIGINT` and `SIGTERM`, and stops all of them when one fails.

- `src/bindings/workflows.ts` lists the feature workflows and is the entry of the one workflow bundle.
- `tests/ship-storage/` proves the ship gate and the broker together on PostgreSQL. `packages/platform-db/tests/postgres.sh` runs it on the database it has just migrated.
- `tests/item-start.live.ts` takes one item from its stored start to a cancel, through the relay and a real Temporal server. The same script runs it when `TEMPORAL_ADDRESS` names one.
- `src/bindings/activities.ts` lists the control activities, and every activity the workflows call on this queue. A feature adds its own to the first list. **While a called activity has no entry, the worker refuses to start** and names each one, because its caller would wait for ever. Most are missing today; `tests/activities.test.ts` names them.
- When every worker is connected, the process prints `Worker ready for <project IDs>`.

## State

none

## Project delivery

`src/bindings/relay.ts` exports `runRelay({ context, client, busFor, signal, report })` for worker composition. Supply a resolved service context, its project client, a bus resolver keyed by project, an abort signal and a result reporter. Four independent pollers check the database every second when idle. Report dead dispatches and stale rows to the operator. Abort stops new polls and waits for active deliveries. The startup shell does not supply these bindings yet.
