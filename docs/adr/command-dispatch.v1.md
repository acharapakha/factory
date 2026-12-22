---
id: ADR-0027
feature: command-dispatch
version: 1
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: null
related: [ADR-0001, ADR-0002, ADR-0005, ADR-0010, ADR-0011, ADR-0018, ADR-0019, ADR-0021, ADR-0024, ADR-0029]
knowledge_links: []
---

# ADR-0027: A command is a scoped identity with a receipt; the API commits it with an outbox `dispatch` row and never calls Temporal

Source: architecture review, 2026-12.

## Context

A command is one logical intent from an owner or a client: pause, stop, steer, a settings write, a project creation. Transports retry, clients reconnect and workers are replaced, so the same intent can arrive many times. It must take effect once, and the caller must be able to learn its outcome later.

The review found two problems. API handlers held a Temporal client and waited on Updates, so a lost Update response left the caller with no answer and no durable record. And a database acknowledgement and a Temporal acknowledgement were treated as one event, so recovery could repeat or lose the intent.

## Decision

- **Command identity.** `Command<T> = {commandId, schemaId, expectedRevision?, supersedesCommandId?, payload}`. A machine-scoped command has the same shape.
- **Receipt keys.** A project receipt is keyed `(instanceId, projectId, principalScopeId, commandId)`, unique in the database on `(project_id, principal_scope_id, command_id)`. A machine receipt is keyed `(instanceId, principalScopeId, commandId)` in a separate global namespace, holds only content-free metadata, and references protected content in an authorized tenant (ADR-0019).
- **Delivery identity.** The `commandKey` is a UUIDv5 over the full receipt key, project or machine. It identifies an accepted command outside the receipt table: it is the outbox `dedupeKey` and the Temporal Update ID. A bare `commandId` is never a delivery identity, because two principals may choose the same one; keyed by `commandId` alone, their two accepted commands would collapse into one delivery.
- **Principal scope.** A stable authenticated scope survives token renewal and a change of client channel for the same principal. No agent or connector can claim another principal's key.
- **Digest.** `normalizedInputDigest` covers the operation, the resolved target, preconditions and normalized semantic inputs, after schema defaults and canonical serialization. Transport details, credentials, tracing headers and retry counters are excluded.
- **Receipt machine** (`command_receipt`), one request at a time:

| From       | Event and guard                                                     | To                                                          |
| ---------- | ------------------------------------------------------------------- | ----------------------------------------------------------- |
| `received` | `validated`, invalid identity or request                            | `rejected` (no mutation)                                    |
| `received` | `validated`, valid                                                  | `checking`                                                  |
| `checking` | `looked_up`, same key, other digest                                 | `conflict` (`IDEMPOTENCY_CONFLICT`; original unchanged)     |
| `checking` | `looked_up`, same key and digest, disclosure allowed                | `replayed` (stored disposition returned)                    |
| `checking` | `looked_up`, disclosure denied, or new key and authorization denied | `rejected`                                                  |
| `checking` | `looked_up`, new key, authorized                                    | `accepted` (receipt and dispatch intent committed together) |
| `accepted` | `consumer_accepted`                                                 | `applied`                                                   |
| `accepted` | `consumer_declined` (the relay's `target_rejected`)                 | `declined`                                                  |
| `accepted` | `dispatch_ack_lost`                                                 | `accepted` (redelivered under the same identity)            |

- `rejected`, `conflict`, `replayed`, `applied` and `declined` are final. A durably accepted command has one disposition. To correct it, the caller sends a new command naming `supersedesCommandId`.
- **No API handler holds a Temporal client.** The `api` zone cannot import `platform-temporal`. A command handler bound in `apps/api` runs one `withProjectTx`: resolve the scope (same `not_found` for unknown and forbidden), evaluate policy, `tx.recordCommand(receipt)`, apply the feature's own state change, then `tx.enqueueOutbox({kind: dispatch, contract, target, payload, dedupeKey: commandKey})`. It answers `202 accepted` with the receipt.
- **The outbox `dispatch` row.** The relay in `apps/worker` validates `payload` against the named contract's schema and delivers it as the declared Update, signal or signal-with-start. The Update ID is the `commandKey`, so a redelivery is a no-op, and two principals' commands with the same `commandId` stay two deliveries. Row outcomes:

| Relay observation                                      | Row                                   | Receipt                             |
| ------------------------------------------------------ | ------------------------------------- | ----------------------------------- |
| Target accepts                                         | `delivered`                           | `applied`, with the Update result   |
| Target rejects as a duplicate (same `dedupeKey`)       | `delivered`                           | unchanged                           |
| Typed rejection or closed workflow (`target_rejected`) | `delivered{declined}`, not retried    | `declined`, in the same transaction |
| Contract validation fails                              | `dead`, alarm, never retried silently | stays `accepted`                    |
| Older than `outbox.stale_after`                        | stays `pending`, alarm, never dropped | unchanged                           |

- **Owner Updates.** Owner controls are one Update, `pipeline.ownerCommand.v1`, whose input `OwnerCommand` is a closed union of declared controls. Its result names acceptance or rejection and the durable operation reference. Delivery deduplicates on the `commandKey`, also after continue-as-new. Stop and cancel take their immediate path (ADR-0021).
- **Reading the outcome.** The client reads `command_receipts` through `GET /commands/{commandId}` or follows the event stream. No client waits on a Temporal Update. Client reads come from Postgres projections, never from Temporal history.
- **Declared signals and Updates.** Each is declared once in `contracts` (ADR-0010) and listed under the workflow's `calls:` and `receives:`:

| Declaration                    | Kind                                                               | Sender                           | Receiver                       |
| ------------------------------ | ------------------------------------------------------------------ | -------------------------------- | ------------------------------ |
| `pipeline.ownerCommand.v1`     | Update                                                             | authenticated command dispatcher | `WorkItemWorkflow`             |
| `pipeline.intakeReceived.v1`   | Signal                                                             | bound ingress dispatcher         | `WorkItemWorkflow`             |
| `session.mailboxReady.v1`      | Signal                                                             | messaging outbox dispatcher      | `RunWorkflow`                  |
| `humanDesk.reportReceived.v1`  | Signal                                                             | human desk dispatcher            | `human-desk` workflow          |
| `session.runFenced.v1`         | Signal `RunFence{reason: revoked \| contained \| binding_removed}` | `WorkItemWorkflow`               | `RunWorkflow` (ADR-0005)       |
| `releases.approvalResolved.v1` | Signal                                                             | declared approval dispatcher     | `PromotionWorkflow` (ADR-0016) |

- `RunWorkflow` declares `messaging.scanMailbox.v1` and `settings.snapshot.v1` among its called activities. The dispatchers above are the declared callers; each delivery is made by the relay from a `dispatch` row.

## Alternatives considered

- **The API handler issues the Update and waits.** Rejected: a lost response leaves no durable outcome, and the `api` app would need Temporal credentials.
- **One receipt namespace for project and machine commands.** Rejected: machine receipts must stay content-free and global (ADR-0019); project receipts are scoped (ADR-0018).
- **A generic dispatch envelope with a free-form target name.** Rejected: arbitrary string dispatch escapes the call-graph check. Every `dispatch` names a declared contract.
- **Retrying a declined dispatch.** Rejected: a typed rejection is an answer, not a transport fault.

## Consequences

- Every retry re-authenticates the caller. Reading an existing receipt needs current disclosure rights. A matching retry never spends an approval, calls a connector or uses mutation authority a second time.
- A still-pending action passes the current authority check before it runs (ADR-0029).
- Identity and digest are kept for the advertised retry lifetime and as long as any durable producer can retry. If an original disposition cannot be recovered safely, the command fails closed and needs reconciliation.

## Seam or foundational

Foundational. Owner controls, settings writes, intake binding and releases all depend on it. The relay timing keys (`outbox.relay_interval`, `outbox.stale_after`) are tuning, not a seam.

## How it's enforced and tested

- C6 (ADR-0002) checks each Update and signal: declaration, handler registration, `receives:`, and the caller allowlist; each `dispatch` contract name must be a declared signal or Update.
- The `api` zone import rule rejects `platform-temporal`.
- Acceptance tests: concurrent duplicate submissions give one intent; two principals submitting the same `commandId` to one workflow give two receipts and two applied Updates; a changed body under one key gives `IDEMPOTENCY_CONFLICT`; a retried machine command has one disposition and its receipt has no content; authority withdrawn during a retry blocks disclosure; a lost Update response and continue-as-new keep the original disposition, and a replayed owner control causes one transition.
- Outbox tests: `target_rejected` sets the receipt to `declined` in the same transaction; a payload that fails its schema goes `dead` with an alarm.
- **UNVERIFIED:** that the selected Temporal versioning serves recorded owner Updates and queued signals across releases. Settled by replaying a waiting workflow through two releases, with queued signals, owner Updates and continue-as-new.
- **UNVERIFIED:** that the workflow charters' signal and Update lists match this table. Some charters list signals and per-control Updates that `contracts` does not declare yet. Settled when C6 passes on the real charters; until then a name without a declaration fails C6.
