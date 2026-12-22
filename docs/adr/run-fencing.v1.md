---
id: ADR-0005
feature: run-fencing
version: 1
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: null
related: [ADR-0001, ADR-0007, ADR-0017, ADR-0018]
knowledge_links: []
---

# ADR-0005: One fence row per run, checked under a share lock, bumped by a blocking update

Source: the factory architecture review — final designs for area A2 (§5.1) and area A8 (§2.8, §5.3), and the review verdict.

## Context

A run is one execution of an assignment. A run can have several attempts: a worker crashes, a heartbeat is lost, a process is replaced. An old attempt may still be alive when a new one starts. If both can write, the factory gets two committed turns, a doubled message, or a lease used by the wrong holder.

The review found three different fence storages and four names for the same error across the area designs. It also found a race under Postgres READ COMMITTED: a checkpoint reads generation 5, a bump commits 6, a new attempt starts, and the old checkpoint still commits.

## Decision

- **One authoritative row per run:** `run_fences(project_id, run_id) → generation, current_attempt_id, reason, terminal`. The generation is monotonic: never decremented, never reset.
- **Bump.** `session.fenceAttempt.v1` (control plane) is one transaction:
  - `UPDATE run_fences SET generation = generation + 1, … WHERE … AND NOT terminal RETURNING generation`. No caller computes the number.
  - Insert the attempt row (only for a new attempt) and mint the run token for that generation.
  - Only then does the process start.
- **Bump reasons:** a new attempt; a revoke or stop (no new attempt); a successor run. A successor bump sets `terminal = true`, so the predecessor can never commit again.
- **Check.** `tx.assertFence(fence)` is the first statement of every fenced write:
  - `SELECT generation, current_attempt_id, terminal FROM run_fences WHERE … FOR SHARE`, held until commit.
  - A different generation, a different attempt, or a terminal row aborts with `attempt_superseded`.
- **Why `FOR SHARE`.** The bump's `UPDATE` needs the row exclusively, so it waits for every open fenced write. A fenced write that starts after the bump waits for it and re-reads the new row. The race above cannot occur. Concurrent checkpoints of different turns do not block one another.
- **Fenced writes:** the turn checkpoint (`session.commitTurn.v1`), message staging inserts, lease and reservation writes, and gateway evidence acceptance.
- **What an old generation gets:**

| Holder of an old generation       | Outcome                                                                |
| --------------------------------- | ---------------------------------------------------------------------- |
| Gateway call                      | `rejected: attempt_superseded`                                         |
| Message staging                   | Insert aborts: `attempt_superseded`                                    |
| Checkpoint                        | `session.commitTurn.v1` aborts                                         |
| Lease renewal or use              | Refused                                                                |
| Mailbox batch                     | Unbound; deliveries return to `pending`, re-presented as possibly seen |
| Late `session.runTurn` completion | Dropped by the reducer, recorded as `late_completion`                  |

- **Successor runs.** Failover, redirect or revocation creates a new run. Its creation fences the predecessor with `reason = successor` in the same transaction that settles the predecessor's unfinished turn. A committed turn never moves. (Which reserved turn is moved and which is abandoned belongs to the planned ADR `turn-checkpoint`.)
- **The fence is a condition on the write, never part of a key.** Identities stay logical and attempt-independent.
- **One error name everywhere:** `attempt_superseded`. It is an attempt outcome, not a terminal run state; the run continues under the newer generation.

## Alternatives considered

- **A generation column on `runs`**, compared without a lock. Rejected: it is exposed to the READ COMMITTED race, and it scatters fence state across a row many writers touch.
- **`FOR UPDATE` on the run row in every write.** Rejected: it serializes concurrent checkpoints of different turns for no safety gain. The share lock plus a blocking bump gives the same ordering guarantee.
- **The fence inside idempotency keys.** Rejected: a retry from a new attempt would then look like a new request. Identities stay logical; the fence only guards the write.

## Consequences

- Any write a run causes must go through `assertFence` inside its own transaction. A write path that skips it is a bug.
- A bump can wait behind long checkpoints. Checkpoints stay short: one transaction, no external calls.
- A stale attempt fails cleanly and visibly. It never acknowledges a delivery or publishes a message.

## Seam or foundational

Foundational. Every write path of a run, the turn checkpoint and the recovery design depend on it. Changing it needs a new ADR version.

## How it's enforced and tested

- Attempt-fencing acceptance tests:
  - attempt 2 starts while attempt 1 lives; attempt 1 then calls the gateway, checkpoints and renews a lease: all three get `attempt_superseded`;
  - a late completion from generation n after n+1 committed is dropped, recorded as `late_completion`, and only one turn fact exists;
  - **the race:** a checkpoint holds `assertFence` while `fenceAttempt` runs, in both orders, under READ COMMITTED. Either the bump blocks until the checkpoint ends, or the checkpoint aborts. Never both;
  - a superseded attempt stages a message: rejected, no staged row.
- Isolation suite case: a fenced checkpoint racing recovery, run against real Postgres and Temporal in the `isolation` CI job.
- The fence-row machine must pass `validate` and `simulate` with the other machine files before implementation.
