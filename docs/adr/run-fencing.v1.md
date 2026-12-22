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

Source: architecture review, 2026-12.

## Context

A run is one execution of an assignment and can have several attempts: a worker crashes, a heartbeat is lost, a process is replaced. An old attempt may still be alive when a new one starts. If both can write, the factory gets two committed turns, a doubled message, or a lease used by the wrong holder.

The review found three fence storages, four names for one error, and a race under Postgres READ COMMITTED: a checkpoint reads generation 5, a bump commits 6, a new attempt starts, and the old checkpoint still commits.

## Decision

- **One authoritative row per run:** `run_fences(project_id, run_id) → generation, current_attempt_id, reason, terminal`. The generation is monotonic: never decremented, never reset. The row's machine has two states, `live` and `terminal` (final).
- **Bump.** `session.fenceAttempt.v1` (control plane) is one transaction:
  - `UPDATE run_fences SET generation = generation + 1, current_attempt_id = …, reason = …, terminal = (reason = 'successor') WHERE … AND NOT terminal RETURNING generation`. No caller computes the number.
  - For a new attempt only: insert the attempt row and mint its run token. Only then does the process start.
- **Bump reasons:**
  - a new attempt (recovery);
  - an authorized stop (`stop.authorized`), no new attempt;
  - `run.fenced{reason}` (`revoked`, `contained`, `binding_removed`), a bump that is not a recovery. The run treats it like a stop (`in_turn → stopping`, other non-final states `→ stopped`), but its addressee is dead, so its deliveries and asks are redirected by role. It ends `superseded` on `successor.started`;
  - a successor run (`reason = successor`): the row becomes terminal and the predecessor can never commit again.
- **Check.** `tx.assertFence(fence)` is the first statement of every fenced write:
  - `SELECT generation, current_attempt_id, terminal FROM run_fences WHERE … FOR SHARE`, held until commit.
  - A different generation, a different attempt, or a terminal row aborts with `attempt_superseded`.
- **Why `FOR SHARE`.** The bump's `UPDATE` needs the row exclusively, so it waits for every open fenced write; a fenced write that starts after the bump waits and re-reads the new row. The race cannot occur, and checkpoints of different turns do not block one another.
- **Fenced writes:** the turn checkpoint (`session.commitTurn.v1`), turn reservation (`session.reserveTurn.v1`), message staging inserts, lease and reservation writes, and gateway evidence acceptance.
- **What an old generation gets:**

| Holder of an old generation       | Outcome                                                                 |
| --------------------------------- | ----------------------------------------------------------------------- |
| Gateway call                      | `rejected: attempt_superseded`                                          |
| Message staging                   | Insert aborts: `attempt_superseded`                                     |
| Checkpoint                        | `session.commitTurn.v1` aborts                                          |
| Lease renewal or use              | Refused; the lease follows its own machine                              |
| Mailbox batch                     | Unbound; deliveries return to `pending`, re-presented as possibly seen  |
| Late `session.runTurn` completion | Dropped by the reducer: the result carries its fence; `late_completion` |

- **Stop, cancel and `run.fenced` are one interrupt.** The turn sub-machine accepts it in every non-final substate (`binding_batch`, `presenting`, `executing`, `committing`, `limit_hit`, `recovering_handoff`) and ends in `stopping_handoff`, which abandons the reserved turn, returns bound deliveries to `pending` and releases the slot. It is **serialized against the checkpoint**: `RunWorkflow` never has `session.commitTurn.v1` and `session.abandonTurn.v1` in flight together, and applies the interrupt in `committing` only when no commit call is in flight. A commit that returned `committed` has ended the turn, which stays committed; the run takes the interrupt in its next state. A commit that aborted on `assertFence` because the interrupt's bump won takes the interrupt, not the `attempt_superseded` exit.
- **Unfinished turns.** A turn interrupted by a bump keeps its `reserved` row until its continuation is known. After a recovery bump, the new attempt adopts it (native resume, or a `completed` journal it commits under its own fence). After a stop, a cancel or `run.fenced`, `session.abandonTurn.v1` moves it to `abandoned`, writing only `turns`; its staged rows can never be promoted, and the next turn reserves a new sequence.
- **Successor runs** (failover, redirect, revocation, containment, binding removal) fence the predecessor with `reason = successor`. Its `reserved` turn moves to the successor only when recovery recorded a native-resume transfer; otherwise it is abandoned. A committed turn never moves.
- **The fence is a condition on the write, never part of a key.**
- **One error name everywhere:** `attempt_superseded`. It is an attempt outcome, not a terminal run state; the run continues under the newer generation.

## Alternatives considered

- **A generation column on `runs`**, compared without a lock. Rejected: it is exposed to the READ COMMITTED race, and it scatters fence state across a row many writers touch.
- **`FOR UPDATE` on the run row in every write.** Rejected: it serializes concurrent checkpoints of different turns for no safety gain. The share lock plus a blocking bump gives the same ordering guarantee.
- **The fence inside idempotency keys.** Rejected: a retry from a new attempt would look like a new request.

## Consequences

- Any write a run causes must go through `assertFence` inside its own transaction. A write path that skips it is a bug.
- A bump can wait behind long checkpoints. Checkpoints stay short: one transaction, no external calls.
- A checkpoint that cannot reach Postgres retries under the same logical turn (`commit.retry`): no new attempt, no bump. Only a lost turn leads to recovery.

## Seam or foundational

Foundational. Every write path of a run, the checkpoint and recovery depend on it.

## How it's enforced and tested

- Attempt-fencing acceptance tests:
  - attempt 2 starts while attempt 1 lives; attempt 1 then calls the gateway, checkpoints, renews a lease and stages a message: all get `attempt_superseded`, and no staged row exists;
  - a late completion from generation n after n+1 committed is recorded as `late_completion`; one turn fact exists;
  - **the race:** a checkpoint holds `assertFence` while `fenceAttempt` runs, in both orders, under READ COMMITTED. Either the bump blocks until the checkpoint ends, or the checkpoint aborts. Never both;
  - `run.fenced{revoked}` during a turn: the turn cannot commit, its row is `abandoned`, and the run ends `superseded` when its successor starts;
  - the interrupt in each turn substate, and in `committing` both orders: commit first (the turn stays `committed`, the interrupt lands in the run's next state) and bump first (the commit aborts and the turn is `abandoned`).
- Isolation suite: a fenced checkpoint racing recovery, on real Postgres and Temporal in the `isolation` CI job.
- The fence-row, run and logical-turn machine files pass `validate` and the scenario simulations; implementation keeps them passing.
