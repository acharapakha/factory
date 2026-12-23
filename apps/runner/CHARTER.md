---
kind: app
name: runner
purpose: Start host-activity runner workers on a single host queue.
imports: [contracts, platform-temporal]
external:
  - { name: yaml, verdict: direct, dev: true, reason: Reads the calls that the workflows' charters declare }
---

# runner (app)

Purpose: Start host-activity runner workers on a single host queue.

## Boundary

Owns host-runner process startup, the check of its environment, and binding host activities onto `run.<hostId>` per project. Never imports or configures a database, NATS, the secret store or a Temporal client.

## Interface

`node src/main.ts` reads `FACTORY_HOST_ID`, `TEMPORAL_ADDRESS` (default `127.0.0.1:7233`), `FACTORY_PROJECTS` (comma-separated project IDs) and optional `FACTORY_NAMESPACE_MODE` (default `per_project`; `shared` is refused at start). The process stops its workers on `SIGINT` and `SIGTERM`, and stops all of them when one fails.

- **Environment:** the runner starts only when every variable is on its allowlist: the settings above and what a plain login shell sets. Any other name is refused and named, never its value. Start it with a clean environment (`env -i`). A package-manager script adds variables of its own, so there is no `start` script.
- **Activities:** `src/bindings/activities.ts` lists the host activities, and every activity the workflows call on a host's queue. A feature adds its own to the first list. **While a called activity has no entry, the runner refuses to start** and names each one. None is registered today.
- When every worker is connected, the process prints `Runner ready for <project IDs> on host <host ID>`.
- **Limit:** activities get no Temporal client, which guards against mistakes and is no security boundary. The runner's process holds a connection to Temporal. A Temporal server without authorization, such as the local one, lets any process that reaches it use every namespace. Only authorization at the server can close that.

## State

none
