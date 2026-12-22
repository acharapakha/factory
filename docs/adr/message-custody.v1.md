---
id: ADR-0024
feature: message-custody
version: 1
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: null
related: [ADR-0005, ADR-0010, ADR-0012, ADR-0014, ADR-0021, ADR-0022, ADR-0025, ADR-0027]
knowledge_links: []
---

# ADR-0024: Messages are per-recipient deliveries delivered at turn boundaries, kept apart from asks and steers

Source: architecture review, 2026-12.

## Context

Agents on different provider CLIs, the communicator and the owner exchange questions, answers, steers and findings. Recipients crash, get replaced or fail over to another provider; NATS or a signal can drop a wake-up; a steer can be acknowledged and not followed. If one status field means "received", "answered" and "complied", none of the three can be trusted.

## Decision

- **Envelope** (`factory.channel.message.v1`; ADR-0010 owns the schema; `messaging` is the owner):
  - Fields: identity, project, item, `pipelineSeq`, sender, `address.original`, `kind`, `correlationId`, `replyTo`, `askDeadline`, `labels` with sources (ADR-0012), an optional `released` receipt (ADR-0014), and a body with artifact references.
  - The gateway derives `sender` from the authenticated caller. No tool accepts a `from` override.
  - Payloads carry git refs, ledger IDs and artifact IDs. They never carry provider transcripts.
  - Identity is a turn's `RequestIdentity` (ADR-0022). An owner steer uses `(principalScope, commandId)`, and a system message uses its cause, for example `(askId, no_answer)`.
- **Per-recipient routing lives on the delivery,** not on the envelope, because a broadcast has many recipients. Those fields are `resolvedRunId`, `successorChain` and `redirectDisposition`. Broadcasts leave out any assignment whose independence rules forbid seeing the sender's content.
- **Five separate machines:** staged submission (ADR-0022), delivery, ask, steer publication and steer compliance. Acknowledgement records that a message was processed. Resolution records what happened to it.
- **Delivery** (`delivery` machine; `acknowledged`, `redirected`, `bounced`, `refused` and `timed_out` are final):

| From                           | Event [guard]                                                                       | To                                                               |
| ------------------------------ | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `posted`                       | `resolve_recipients`                                                                | `pending`, one record per recipient                              |
| `pending`                      | `bind_batch` [`recipient_authority_ok`: `presentationCheck` gives present or strip] | `presented`                                                      |
| `pending`                      | `bind_batch` (refuse)                                                               | `refused`; the sender sees the disposition and the run continues |
| `presented`                    | `turn_committed` [listed as consumed]                                               | `acknowledged`                                                   |
| `presented`                    | `processing_interrupted`                                                            | `pending`, `possibly_seen`                                       |
| `presented`                    | `uncertain_recovery`                                                                | `presented`, re-presented `possibly_seen`                        |
| `pending`, `presented`         | `addressee_dead` [`redirect_role`] / [`redirect_hold`] / otherwise                  | `redirected` / `held` / `bounced`                                |
| `pending`, `presented`, `held` | `policy_refuses`                                                                    | `refused`                                                        |
| `held`                         | `recipient_available`                                                               | `pending`                                                        |
| `held`                         | `ask_deadline_expired`                                                              | `timed_out`                                                      |

- **Delivery happens only at turn boundaries** (`channel.delivery: turn_boundary`). Only an authorized stop, a cancel or `run.fenced` interrupts a turn (ADR-0005). A message that begins with "Stop" is an ordinary steer.
- **Dead versus stopped.** A run stopped by the owner is treated as `held`. A run fenced for revocation, containment or binding removal ends `superseded`, so it counts as dead. Its deliveries and asks follow `redirect_on_dead_addressee`, as in failover. A `role` redirect stays within the same assignment and records the `V1 → V2` successor link.
- **Ask** (`ask` machine; `answered`, `timed_out`, `bounced` and `cancelled` are final):
  - `open → answered` on a correlated answer.
  - For an agent-addressed ask: `open → timed_out` at the mandatory absolute `ask_deadline`. The asker gets a `no_answer` message and a check-in assessment runs. Only that assessment may notify the owner.
  - A human-addressed ask never times out; `reminder_due` keeps it `open`.
  - `open → held` or `bounced` per the redirect disposition; `held → open` when a successor starts or the run resumes; `held → timed_out` at the original deadline; `open` or `held` → `cancelled` when the run or the item is cancelled.
- **Steer:**
  - Publication: `drafted → confirmed → posted`, or `abandoned`. `drafted → held_stale` marks a communicator relay that a newer posted steer overtook; only the owner leaves `held_stale`. A direct owner steer enters at `confirmed` after authentication and review checks. Every direct and relayed steer carries the reviewed revision and the pipeline sequence through which the owner reviewed. Under the publication lock compare both against the latest posted confirmed steer, including relays, or the initial item revision before the first steer. Missing or unknown review proof refuses publication. An overtaken direct steer is stale. An overtaken relay requires explicit review of intervening steers and confirmation of the current text and target before publication. Keep the original and confirming citations.
  - Compliance: `open → satisfied | disputed | superseded`. Acknowledgement never counts as compliance. A newer confirmed steer that contradicts an older one supersedes it; both stay in the ledger. Open steers and their outcomes always reach the ship gate.
- **Wake-up and repair.**
  - The checkpoint writes `wake` outbox rows (ADR-0022). NATS and signals are only hints: `RunWorkflow` calls `messaging.scanMailbox.v1` at every turn start, and a periodic repair runs it too. The scan reads `pending` deliveries straight from Postgres and marks the staged rows of abandoned turns.
  - `session.runFenced.v1` is the signal that carries `run.fenced` from `WorkItemWorkflow` to `RunWorkflow`.

## Alternatives considered

- **Routing fields on the envelope.** Rejected. A broadcast has one envelope and many recipients.
- **Mid-turn delivery.** Rejected. It breaks the turn's consumed set and the checkpoint. Interrupts use the control channel instead.
- **Bounce or hold as the default for a dead addressee.** Kept as configured values. `role` is the default because a successor of the same assignment can usually answer.
- **Treating a fenced run like an owner stop.** Rejected. Its addressee will never resume, so holding its asks would strand them.
- **Relying on NATS for delivery.** Rejected. Postgres is the record, and the scan makes a lost wake-up harmless.

## Consequences

- Recipients must tolerate re-presentation flagged `possibly_seen`.
- Agent asks cannot be open-ended. Every agent ask carries a finite deadline, `channel.ask_deadline` (default `30m`).
- Communicator steers can wait on the owner, by `user.communication.steer_confirm` or a stale relay.

## Seam or foundational

Foundational for the five machines and turn-boundary delivery. These are seams, swappable through settings (ADR-0025):

- `redirect_on_dead_addressee`: `role` (default), `hold` or `bounce`.
- `channel.ask_deadline`.
- `project.steer.verify`: `off` (default) checks steers at gates; `on` checks each turn's diff. `project.steer.on_violation` sets what a violation does.
- `user.communication.steer_confirm`.
- `channel.spawn_on_ask` and `project.channel.steer_from_roles`: adding a role is a widen.

## How it's enforced and tested

- The `delivery`, `ask`, `steer_publication` and `steer_compliance` machine files pass `validate` and the scenario simulations.
- Message-recovery tests cover each crash window (ADR-0022): one publication per request, and the `ask_deadline` always armed.
- Successor tests: V1 dies with pending deliveries and an open ask. Under `role`, both move to V2 with the successor link and the original deadline; under `hold`, they wait and then time out. A run fenced by binding removal redirects; an owner-stopped run holds.
- With NATS down, a message is still presented at the next turn start through `messaging.scanMailbox.v1`.
- Steer tests: a stale communicator relay goes to `held_stale`; a contradicting steer supersedes the older one; an acknowledged but violated steer is `disputed` and reaches the ship gate.
- A broadcast during a sealed ballot reaches no independent assignment.
