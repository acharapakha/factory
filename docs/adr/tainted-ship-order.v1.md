---
id: ADR-0031
feature: tainted-ship-order
version: 1
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: null
related: [ADR-0012, ADR-0013, ADR-0023, ADR-0029, ADR-0009, ADR-0025]
knowledge_links: []
---

# ADR-0031: A tainted change pushes nothing that can run CI before the owner's gate; one decision covers push, PR and merge

Source: architecture review, 2026-12.

## Context

A tainted item is one whose change set is untrusted (ADR-0012). An untainted item pushes its task branch early and lets hosted CI run before the ship gate. For a tainted item that is unsafe: a push to a private repo can trigger a runner with open egress, so the push evaluates `project_active` (ADR-0013) and needs a confidentiality approval. Its merge also needs an untainted approval (the integrity floor). Labels never clear, so on an existing repository many items may be tainted, and the order must cost at most one owner decision per ship.

## Decision

**The ship stage is one effect operation (ADR-0023).** Its plan depends on whether the item is tainted and on `ci.tainted_mode`:

| #   | Untainted item                                                   | Tainted item, `after_approval` (default)                                                                                                  |
| --- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Implement: task-branch push and private PR early; hosted CI runs | Implement: local commits, fetched into the host mirror. A push happens early only if the broker proves it `project_inert` from live facts |
| 2   | Validate against the PR and CI results                           | Repo checks and the validator run in the sandbox, egress restricted. Evidence carries `tainted: true`                                     |
| 3   | Ship gate: the owner approves one `merge` step scope             | Ship gate: the owner makes **one** decision over three step scopes: `push`, `open_pr`, `merge`                                            |
| 4   | Final check, then `merge` at the expected head                   | `push` → `open_pr` → `await_ci` → `merge`; each step runs its own final check and consumes its own scope                                  |
| 5   | `deploy` → `verify` → `tracker_update` → `notify`                | the same                                                                                                                                  |

- **One decision is both floors.** The tainted gate is the integrity approval for the merge and the confidentiality approval for the push. Scope mechanics belong to ADR-0029.
- **What each scope binds.** `push`: the ref, its expected old revision, the new head and the commits it adds. `open_pr`: head, base, title and the rendered body. `merge`: the approved head and merge method, with two conditions: the base precondition holds, and hosted CI is green on that head.
- **The PR body is rendered before the approval.** Trusted code renders it deterministically from the host mirror at the approved head, through the code-host connector's `render`, so its digest is in the `open_pr` scope before the PR exists. A changed body, head or base forces reassessment at that step's final check and voids the approval.
- **Early push probe.** The connector's `workflow_triggers_for_ref` probe evaluates triggers at the pushed commit as well as the base. Workflow files are a protected path, so a change to them needs T3.
- **CI red.** `await_ci` finds the `merge` condition unmet; the final check is denied with `conditionsSatisfied` as its only false field. The operation ends `superseded_by_route` with `push` and `open_pr` listed as applied, and no owner step. The item routes back on the pack's `fix` edge, which is counted. A new commit voids the approval.
- **A re-ship is a new operation.** The operation's logical target is the head revision, so a re-ship after a fix has a new `operationKey`. If the PR exists, the plan has `update_pr` in place of `open_pr`, with the same scope shape. Each ship has exactly one owner decision.
- **The gate never expires by time.** A late answer is recorded and not applied. Docs-only and ADR changes take the same gate.
- **One notice per ship.** Push and PR events inside the operation are ledgered and visible in status, with no push notification; the `notify` step is the single "shipped" notice.

**The setting `ci.tainted_mode`** chooses how a tainted write that evaluates `project_active` proceeds:

| Value                      | Behaviour                                                                                                     |
| -------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `deny`                     | Refused with a typed denial; no approval is opened                                                            |
| `after_approval` (default) | The order above: nothing that can run CI before the gate                                                      |
| `restricted_runner`        | The tainted order equals the untainted one, on a runner declared in `project.ci.runners` and proven contained |

- The key merges `restrict` with the order `deny` < `after_approval` < `restricted_runner`, has the `project` layer as its ceiling and `widen_gate: t3` (ADR-0009, ADR-0025, ADR-0026). Tightening applies at the next tool call; loosening at the next session.
- `restricted_runner` needs at least one declared runner whose containment probe is current. The proof is still made per instance and per triggered path; one unproven path makes the write `project_active`, which then waits for the gate.

## Alternatives considered

- **"In-boundary goes ahead"** (`in_boundary_trusted`): tainted pushes inside the boundary proceed before approval. Recorded, not shipped. It is enabled only if hosted runners prove to have no open egress, or the owner accepts the exposure.
- **The untainted order with an approval per push.** Rejected: several owner decisions per ship instead of one.
- **Separate confidentiality and integrity approvals.** Rejected: two owner decisions over the same change.
- **Sending a red CI result to the owner.** Rejected: the route is the pack's, and the owner would decide something trusted code already knows.

## Consequences

- A tainted item gets hosted CI feedback only after the gate. A red result costs a fix loop and a new owner decision; `factory.approvals.voided{cause=ci_red_rework}` measures it.
- Durability does not depend on the code host: every work-in-progress commit is in the host mirror.
- If the measured cost is too high, the first lever is `restricted_runner`, then owner widenings that change labels at ingest (ADR-0012). Treating accepted history as trusted is not a lever.
- A proof-of-concept never enters this stage; its pack declares no shipping effect class.

## Seam or foundational

**Seam:** the setting `ci.tainted_mode`, default `after_approval`, with `project.ci.runners` as its companion. The integrity floor, the confidentiality floor and "unknown is restrictive" that this order serves are foundational and are not settings (ADR-0012, ADR-0013).

## How it's enforced and tested

- Acceptance: a tainted lead pushes to a private repo whose workflow runs on push. The push waits for the gate, or runs on a proven restricted runner; never on a hosted runner before approval.
- A workflow file added on the task branch is denied as a protected path.
- CI red on the approved head: the operation ends `superseded_by_route` with `push` and `open_pr` listed, no owner step, and one `fix` edge counted. The re-ship plans `update_pr` under one new decision.
- The PR body, head or base changes after approval: the approval is voided and the step is not dispatched.
- `deny`: the write gets a typed denial and no approval is opened. `restricted_runner` with a stale probe record: the write is `project_active`.
- **UNVERIFIED:** hosted runners allow open egress from a push-triggered job; a push runs the pushed commit's workflow files; a runner's containment is provable from live facts. Each is settled by a spike against a controlled external host (ADR-0013). Until then no runner counts as contained, so under `restricted_runner` a tainted write is `project_active` and waits for the gate.
- **UNVERIFIED:** the share of tainted items, and so the cost of this order. Settled by measuring `factory.labels.items{class, cause}` over the first milestone.
