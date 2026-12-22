---
kind: platform
name: db
purpose: Database migrations, service readiness, command receipts and outbox delivery.
imports: []
entries: [".", "./migrate"]
external:
  - { name: pg, verdict: direct, reason: PostgreSQL sessions and catalog queries }
  - { name: yaml, verdict: direct, reason: Read the table registry }
---

# platform-db (platform)

Defines the state machines for command acceptance and replay, dispatch delivery, and wake publication.

## Boundary

- **Owns** the command receipt, outbox dispatch, and outbox wake machines and their generated transition tables. It owns the table registry, migrations, role and catalog checks, and service admission on a checked connection.
- **Does not own** business writes, authorization decisions, or workflow execution.
- **May import** the PostgreSQL driver and YAML parser.

## Interface

- `readiness(role)` at `.` starts closed. `selfCheck(login)` closes the old connection before verifying the new one. Check `open` before admission and call `close()` on shutdown. Losing the connection closes admission.
- `./migrate` is reserved for migration composition. `migrationPlan(expansions)` takes reviewed code only. It validates the registry and keys, generates forced project policies and checksums, and exposes history inspection, readiness and `run`. Only compatible expansions and resumable copies are supported. Old readers keep their tables. An unsupported rollback returns `RECOVERY_PLAN_REQUIRED`. Other failures stop migration without publishing driver errors.

### Table registry

`schema/tables.yaml` contains a `tables` map keyed by unique table name. An empty map grants nothing.
`schema/tables.schema.json` defines the closed format and the limits on delegation. Each table has these fields.

- `scope` is `tenant` for one project, `installation` for the reserved project, or `global` for machine data.
- `owner` is the writing feature's charter name or `platform`. A feature declares every table it owns in `tables.owns`.
- `columns` and `key` describe physical fields and ordered primary keys for migrated tables. A digest is exactly 32 bytes.
- `readers` lists features that may request SELECT through `tables.reads`.
- `appends` maps each named platform function to the features allowed to call it. A feature lists the table in `tables.appends` and receives only its named functions.
- `grants` lists tenant operations delegated by a feature. Each grant names the `connector` by charter name, its implemented `port`, the `feature` and `operations`. The feature must hold each operation. For example, `{ connector: comms-cli, port: comms, feature: messaging, operations: [read] }` permits a read of an authorized message or delivery projection. The lease store may receive `fenced_write` on resource, lease and queue tables and `append:<function>` on the ledger and outbox.

Omitting `readers`, `appends` or `grants` gives no corresponding access.
The only permitted top-level `co_writes` entry belongs to the `session.commitTurn.v1` activity.
Add it when the features and their tenant tables exist, with the same exception in the session charter.

```yaml
co_writes:
  activity: session.commitTurn
  owner: messaging
  tables: [deliveries, messages, staged_messages, asks, spawn_intents]
```

## State

The machine definitions live in `machines/` and their generated tables live in `src/machines/`. The database stores ordered checksums, phase, reader range and status in `schema_migrations`. Copies checkpoint each scoped batch in `migration_progress` when needed. A session advisory lock serializes changes.
