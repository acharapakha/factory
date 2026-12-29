---
id: ADR-0022
feature: turn-checkpoint
version: 2
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: turn-checkpoint.v1.md
superseded_by: null
related: [ADR-0001, ADR-0002, ADR-0005, ADR-0012, ADR-0021, ADR-0024, ADR-0032]
knowledge_links: []
---

# ADR-0022: Reserve each logical turn before it runs and commit it in one fenced control-plane transaction

Source: architecture review, 2026-12; core lifecycle design and a provider CLI resume probe, 2026-12.

## What changed from v1

- **Resumed sessions repeat tool calls.** v1 left open whether a natively resumed session repeats a tool call. A probe showed every supported CLI re-issues the in-flight call after resume. Same-call slot reuse inside an adopted turn is now mandatory.
- **Reservation and batch binding stay two activities.** v1 left this open. Merging them would add a second co-write.
- **One lock order** for every transaction on lifecycle rows, with a lock timeout.
- **Aggregate revisions** are one counter row per aggregate, advanced in the fact's transaction.

## Context

During a turn, an agent consumes messages, proposes outbound messages, asks questions and records evidence. A crash can land between any two of those steps, and a run can be replaced by a new attempt or by a successor run. The factory must never publish a message twice, lose a consumed message, or count one turn twice. The runner holds no database credential, so the commit cannot run where the model runs.

## Decision

- **Identities** (assignment-scoped; the fence is a condition on the write, never part of a key):
  - `LogicalTurn = (projectId, assignmentId, logicalTurnSeq)` is the unique key of `turns`. `runId`, `attemptId` and the generation are attributes of the row.
  - `RequestIdentity = (LogicalTurn, publicationSlot)`. The gateway allocates the slot at the tool call.
  - No key comes from a provider tool-call ID or a provider turn index.
- **The `turns` row is one machine** (`logical_turn`); `committed` and `abandoned` are final:

| From       | Event [guard]                                                                        | To                                                                         |
| ---------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| (none)     | `session.reserveTurn.v1` [the assignment has no `reserved` row]                      | `reserved`, seq = max + 1                                                  |
| `reserved` | `commit` [`fence_current_and_digest_new`]                                            | `committed`                                                                |
| `reserved` | `commit` (guard fails)                                                               | `reserved`; the caller gets `attempt_superseded` or `IDEMPOTENCY_CONFLICT` |
| `reserved` | `adopt_native_resume`, `adopt_completed_journal`, `transfer_to_successor_native`     | `reserved`                                                                 |
| `reserved` | `fresh_rehydration`, `failover_fresh_session`, `stop_or_cancel`, `nothing_presented` | `abandoned`                                                                |

- **Reserve.** Before presentation, `RunWorkflow` calls the control activity `session.reserveTurn.v1(assignmentId, fence)` under `assertFence`. A fresh reservation abandons an existing reservation of a terminal run before inserting the next sequence, and conflicts if a live run holds the assignment's reservation. The lookup is keyed on the assignment, never on the run. A successor run continues the sequence. The runner and the turn journal never allocate one.
- **Bind.** `messaging.bindBatch` then binds the mailbox batch to the reserved turn. It is a separate activity: `session` owns `turns` and `messaging` owns `deliveries`, and one activity writing both would be a second co-write. A crash between the two leaves a `reserved` row; the retry of `reserveTurn` returns that same row and the bind follows.
- **Stage.** When a tool call passes `gateway.admit`, `messaging` inserts a `staged_messages` row keyed by `RequestIdentity`, with its normalized-input digest and disposition. The fence guards the insert. A staged row is invisible to recipients. The row is the slot allocation journal; there is no second one. Allocation is `max(slot) + 1` for the logical turn, inside the staging transaction, after the fence check.
- **Slot reuse** (mandatory):
  - a transport retry carrying the gateway's durable request handle gets the stored disposition;
  - a call in the **same logical turn** (adopted after a native resume) with the same tool and the same normalized-input digest as an existing `staged` row gets that row's slot and disposition, not a new slot. This is exact equality of normalized bytes, never inferred semantic equality;
  - anything else is a new slot: a second, visible request.
- **Run.** The host activity `session.runTurn` presents the batch, runs the model, writes the journal, takes the WIP commit and returns references and digests only: the fence, journal reference and digest, WIP SHA, the consumed delivery IDs, the staged request IDs, a disposition and a usage reference. It runs with at most one attempt (ADR-0021).
- **Commit.** `RunWorkflow` passes that result as one command to the control activity `session.commitTurn.v1`. The command's digest covers every field.
  - Step 0, before the transaction: ingest the run's buffered evidence journal (ADR-0032). If ingestion cannot finish, the turn stays `reserved`.
  - Then one Postgres transaction:
    1. Run `assertFence` (ADR-0005).
    2. Move the `turns` row `reserved → committed`. Store the digest, WIP SHA, journal digest, usage, accepted evidence IDs and a snapshot of the context labels (ADR-0012). The same digest returns the stored disposition; a different digest returns `IDEMPOTENCY_CONFLICT`.
    3. Acknowledge the consumed deliveries. Bound deliveries that were not consumed return to `pending`, flagged `possibly_seen`.
    4. Promote only the listed staged rows to `posted`, and insert their messages, deliveries, `asks` and `spawn_intents`, keyed `(requestIdentity, ladderStep)`. Unlisted staged rows of the turn go `abandoned`. No row is deleted.
    5. Write ledger facts and outbox rows: `wake` per posted message, and `dispatch` where a signal target applies.
  - The workflow sees `turn.committed` only from this activity's result.
- **Abandon.** `session.abandonTurn.v1` moves a `reserved` row to `abandoned` and writes only `turns`. `messaging` marks that turn's staged rows `abandoned` in its own next write. Until then they read as abandoned through their turn, so they can never be promoted.
- **Lock order.** Every transaction that touches lifecycle rows takes only the locks it needs, in this order:
  1. the run's `run_fences` row (`FOR SHARE` in `assertFence`; the bump's `UPDATE` takes it exclusively);
  2. the `turns` row `FOR UPDATE` (staging inserts take it `FOR SHARE` to check `reserved`);
  3. the logical turn's `staged_messages`, ascending `publication_slot`, `FOR UPDATE`;
  4. the deliveries bound to the turn, ascending `delivery_id`, `FOR UPDATE`;
  5. inserts only: messages, asks, spawn intents, outbox rows and facts;
  6. aggregate revision rows, ascending `(aggregate_kind, aggregate_id)`.
  - Each transaction sets `lock_timeout` to 5 s. A lock timeout or a deadlock is a retryable activity error. A checkpoint never locks another run's rows: deliveries for recipients are inserted, not updated.
- **Aggregate revisions.** One counter row per aggregate `(project_id, aggregate_kind, aggregate_id) → revision`, advanced by an upsert that returns the new revision, in the fact's transaction and last in the lock order. A transition that emits several facts takes that many revisions and assigns them in emission order. The lifecycle aggregates are the item, the run, the assignment (for turn facts) and the effect operation.
- **The co-write exception.** `session` owns `turns` and `run_fences`; `messaging` owns `deliveries`, `messages`, `staged_messages`, `asks` and `spawn_intents`. Because the commit must be one transaction, `session.commitTurn.v1` is the one declared co-writer of those five tables (ADR-0001). Channel semantics stay with `messaging` and the `channel` domain.
- **Recovery reads the row first.** A `committed` row ends the question, and nothing runs twice. A `reserved` row with a `completed` journal is adopted and committed under the new fence, with no new model work. A fresh session abandons it and reserves the next sequence.
- **Moving a turn to a successor run** (`transfer_to_successor_native`) needs the adapter capability `nativeResumeAcrossRuns`. An adapter without it makes recovery choose `failover_fresh_session`.

## Alternatives considered

- **Commit on the runner.** Rejected. The runner would need a database credential, and a sandboxed process would hold write access to channel tables.
- **A generation inside the turn key.** Rejected. A retry from a new attempt would get a new key and publish twice.
- **Publish after the commit, in a second step.** Rejected. It leaves a window in which the turn is committed but its messages are not.
- **Run-scoped turn sequence.** Rejected. A successor run would collide with its predecessor, and staged rows could not be adopted across a native resume.
- **`session.abandonTurn.v1` also marks staged rows.** Rejected. It would add a second co-write.
- **One activity for reservation and batch binding.** Rejected. It would add a second co-write; both activities are idempotent, and a crash between them is covered by a fixture.
- **A new slot for every call after resume.** Rejected. Resumed sessions re-issue the in-flight call, so every resume would post a duplicate ask.
- **Slot reuse by semantic similarity.** Rejected. It guesses; only exact equality of normalized bytes is safe.

## Consequences

- When Postgres is down, a turn cannot commit. The run stays `in_turn` with a `commit_pending` obligation and retries under the same `LogicalTurn`. No attempt starts and no fence is bumped.
- Staged rows are retained for `channel.staging_retention`, at least the advertised retry horizon. `factory_app` has no `DELETE` on them.
- Bound deliveries may be presented again. Recipients see `possibly_seen` and must tolerate it.
- A genuinely repeated request with identical input in the same adopted turn is merged with the first. A second request must differ in input or come in a later turn.
- A lock timeout can delay a checkpoint, never corrupt it; the activity retries.

## Seam or foundational

Foundational. The turn identity, the single commit point, the lock order and the one co-write are what message custody (ADR-0024), evidence (ADR-0032) and recovery rely on.

## How it's enforced and tested

- C2 allows exactly one `co_writes` declaration, and a generated type confines the write to the one activity module (ADR-0002).
- Crash fixtures kill the worker process at named points and assert the outcome: before the journal completes (session resumable, and session gone), after it completes, after `session.runTurn` returns but before the commit, inside the transaction before `COMMIT`, after `COMMIT` before the activity completion, between reservation and binding, and with Postgres stopped during the commit. Each case must give one disposition, one committed turn, one publication per request, one spawn intent per `(requestIdentity, ladderStep)` and one edge increment.
- A resumed session re-issues the same staged ask: the gateway returns the existing slot's disposition, and one ask is posted.
- A successor run after four committed turns gets `logicalTurnSeq` 5. A late predecessor can neither acknowledge nor publish.
- A staged ask adopted across a native resume is posted once, with its `ask_deadline`. After a fresh rehydration it is `abandoned` and listed in the brief.
- The same command replayed with a different consumed-delivery set returns `IDEMPOTENCY_CONFLICT`.
- Checkpoint, staging, binding and fence bump run concurrently 1 000 times with zero deadlocks.
- The `logical_turn` and `staged_message` machine files pass `validate` and the scenario simulations.
- Verified by a probe of the supported provider CLIs: each re-issues the in-flight tool call after a native resume. Native resume across runs works for two of three; the third has no shared login, so its adapter declares `nativeResumeAcrossRuns: false`.
