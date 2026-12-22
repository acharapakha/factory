---
kind: platform
name: db
purpose: Persistence mechanisms for command receipts and outbox delivery.
imports: []
external: []
---

# platform-db (platform)

Defines the state machines for command acceptance and replay, dispatch delivery, and wake publication.

## Boundary

- **Owns** the command receipt, outbox dispatch, and outbox wake machines and their generated transition tables. It owns the table registry and its format.
- **Does not own** business writes, authorization decisions, or workflow execution.
- **May import** nothing.

## Interface

- `.` is the package entry and has no exports yet.

### Table registry

`schema/tables.yaml` contains a `tables` map keyed by unique table name. An empty map grants nothing.
`schema/tables.schema.json` defines the closed format and the limits on delegation. Each table has these fields.

- `scope` is `tenant` for one project, `installation` for the reserved project, or `global` for machine data.
- `owner` is the writing feature's charter name or `platform`. A feature declares every table it owns in `tables.owns`.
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

The machine definitions live in `machines/` and their generated tables live in `src/machines/`. The package stores no runtime state.
