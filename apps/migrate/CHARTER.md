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

## State

none
