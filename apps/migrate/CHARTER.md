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

## State

none
