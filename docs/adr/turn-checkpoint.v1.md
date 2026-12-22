---
id: ADR-0022
feature: turn-checkpoint
version: 1
status: superseded
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: turn-checkpoint.v2.md
related: [ADR-0001, ADR-0002, ADR-0005, ADR-0012, ADR-0021, ADR-0024, ADR-0032]
knowledge_links: []
---

# ADR-0022: Reserve each logical turn before it runs and commit it in one fenced control-plane transaction

Source: architecture review, 2026-12.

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

- **Reserve.** Before presentation, `RunWorkflow` calls the control activity `session.reserveTurn.v1(assignmentId, fence)` under `assertFence`. It returns the assignment's unfinished `reserved` row if one exists; otherwise it inserts the next sequence. The lookup is keyed on the assignment, never on the run. A successor run continues the sequence. The runner and the turn journal never allocate one.
- **Stage.** When a tool call passes `gateway.admit`, `messaging` inserts a `staged_messages` row keyed by `RequestIdentity`, with its input digest. The fence guards the insert. A staged row is invisible to recipients.
- **Run.** The host activity `session.runTurn` presents the batch, runs the model, writes the journal, takes the WIP commit and returns references and digests only: the fence, journal reference and digest, WIP SHA, the consumed delivery IDs, the staged request IDs, a disposition and a usage reference.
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
- **The co-write exception.** `session` owns `turns` and `run_fences`; `messaging` owns `deliveries`, `messages`, `staged_messages`, `asks` and `spawn_intents`. Because the commit must be one transaction, `session.commitTurn.v1` is the one declared co-writer of those five tables (ADR-0001). Channel semantics stay with `messaging` and the `channel` domain.
- **Recovery reads the row first.** A `committed` row ends the question, and nothing runs twice. A `reserved` row with a `completed` journal is adopted and committed under the new fence, with no new model work. A fresh session abandons it and reserves the next sequence.

## Alternatives considered

- **Commit on the runner.** Rejected. The runner would need a database credential, and a sandboxed process would hold write access to channel tables.
- **A generation inside the turn key.** Rejected. A retry from a new attempt would get a new key and publish twice.
- **Publish after the commit, in a second step.** Rejected. It leaves a window in which the turn is committed but its messages are not.
- **Run-scoped turn sequence.** Rejected. A successor run would collide with its predecessor, and staged rows could not be adopted across a native resume.
- **`session.abandonTurn.v1` also marks staged rows.** Rejected. It would add a second co-write.
- **One activity for reservation and batch binding.** Left open. They are two because they have two owners. Both are idempotent, and a crash between them leaves a reserved turn that the retry binds.

## Consequences

- When Postgres is down, a turn cannot commit. The run stays `in_turn` with a `commit_pending` obligation and retries under the same `LogicalTurn`. No attempt starts and no fence is bumped.
- Staged rows are retained for `channel.staging_retention`, at least the advertised retry horizon. `factory_app` has no `DELETE` on them.
- Bound deliveries may be presented again. Recipients see `possibly_seen` and must tolerate it.

## Seam or foundational

Foundational. The turn identity, the single commit point and the one co-write are what message custody (ADR-0024), evidence (ADR-0032) and recovery rely on.

## How it's enforced and tested

- C2 allows exactly one `co_writes` declaration, and a generated type confines the write to the one activity module (ADR-0002).
- Message-recovery acceptance tests crash before the journal completes, after it completes, after `session.runTurn` returns but before the commit, and after the commit but before the activity completion. Each case must give one disposition, one committed turn, one publication per request, one spawn intent per `(requestIdentity, ladderStep)` and one edge increment.
- A successor run after four committed turns gets `logicalTurnSeq` 5. A late predecessor can neither acknowledge nor publish.
- A staged ask adopted across a native resume is posted once, with its `ask_deadline`. After a fresh rehydration it is `abandoned` and listed in the brief.
- The same command replayed with a different consumed-delivery set returns `IDEMPOTENCY_CONFLICT`.
- The `logical_turn` and `staged_message` machine files pass `validate` and the scenario simulations.
- UNVERIFIED: a natively resumed session does not repeat a tool call whose result it already holds. This is settled by killing a run before the commit, resuming it and counting the asks. The design stays safe either way, because a repeated call is a second, visible ask.
