---
kind: app
name: migrate
purpose: Bind the database credentials and run schema migrations.
imports: [platform-db/migrate, connector-secrets-file]
external: []
---

# migrate (app)

Purpose: Bind the database credentials and run schema migrations.

## Boundary

Binds the file secret store and starts the migration runner. Only platform-db owns SQL and admission checks.

## Interface

`pnpm start` reads `PGHOST`, `PGDATABASE`, optional `PGPORT` and the absolute `FACTORY_SECRETS_ROOT`. Supply each database password as `postgres/<role>` through the secret store. The process exits unsuccessfully on any binding, migration or service check failure.

While a ticket is open, a new step of the schema is refused, and the message names the build that can end the ticket. That build refuses a newer schema, so without this the ticket could never end. Without a new step nothing is in the way.

A database that has all steps of this version and more was updated by a newer one. This version then changes nothing, and the message says so and what to do.

`pnpm start verify` checks the installed schema and history without changing them. Run `pnpm start inventory` with the installed build before checking out an update. It verifies the database and prints one JSON object with `state` and `projects`. A `complete` report exits 0. An `incomplete` report exits 1 and adds `unread` entries with `projectId` and reason `invalid_row` or `read_failed`. If inspection stops before it can list the projects, it exits 1 with a message on standard error and no JSON. The message distinguishes an older schema from a newer one.

`pnpm start check` runs in the candidate checkout with the installed database's settings. It prints `ready` for an exact match or `expand` for a compatible expansion and exits 0. A missing installation, an unfinished copy, a rollback or a failed check exits 1 with no result. It uses only the migrator login and never applies a step or checks for open work.

`pnpm start directory` runs the same check and returns JSON with the schema state and the UUID and lifecycle of each standard project. It reads no work records.

## State

none
