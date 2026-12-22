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

- **Owns** the command receipt, outbox dispatch, and outbox wake machines and their generated transition tables.
- **Does not own** business writes, authorization decisions, or workflow execution.
- **May import** nothing.

## Interface

- `.` is the package entry and has no exports yet.

## State

The machine definitions live in `machines/` and their generated tables live in `src/machines/`. The package stores no runtime state.
