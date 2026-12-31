---
id: ADR-0012
feature: taint-labels
version: 1
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: null
related: [ADR-0013, ADR-0014, ADR-0010, ADR-0018]
knowledge_links: []
---

# ADR-0012: Two monotonic labels, untrusted and sensitive, that never clear

Source: architecture review, 2026-12.

> **Amended 2026-12-31.** The owner chose open internet by default for agent sandboxes in new projects.
> This overrides the egress invariant and the revocation step in `presentationCheck` for the sandbox's network grant.
> A sandbox with both untrusted and sensitive content keeps the access its project file grants, including HTTP and HTTPS to any public internet address with `internet: open`.
> The owner accepts that an injected instruction or a dependency can send private code out without approval.
> Both labels still propagate and never clear, and the rules for released copies, shipping approvals and accepted revisions still apply.
> Existing files stay unchanged. An absent key still means `internet: listed`, which limits access to named hosts.

## Context

Agents read third-party text (tickets, web pages, CI logs) that may carry injected instructions, and they read private code. The dangerous state is a context steered by outside text that holds private data and can send data out. Trusted code cannot observe reads inside a sandbox, so labels attach to what a context _can_ read, not what it did read.

## Decision

**Two labels.**

| Label           | Question                                                                            | Set by                             | Cleared by                                                                               |
| --------------- | ----------------------------------------------------------------------------------- | ---------------------------------- | ---------------------------------------------------------------------------------------- |
| `untrusted` (U) | Could someone other than the owner or trusted factory code have chosen these bytes? | Provenance, never text inspection  | Nothing                                                                                  |
| `sensitive` (S) | Must these bytes stay inside the project's confidentiality boundary?                | Effective access, then propagation | Nothing. A release authorizes one payload for one destination and lowers no stored label |

Validation, summarization, translation, a model's judgment, a human reading, a merge and a gate approval clear neither label.

**Invariants.**

- **No toxic combination:** no context is ever U, S and holding discretionary egress at once. Discretionary egress is any capability whose destination or outgoing content the session chooses (web fetch or search, a new MCP connection or domain, an unpinned package fetch). The bound provider API, the gateway and a frozen lockfile install are not discretionary.
- **Untainted approval to ship:** a shipping effect with a U-derived payload dispatches only with a digest-bound approval from an untainted principal.

**What carries labels.** Content (messages, artifacts, evidence, ledger entries, summaries, knowledge, commits, approval requests, effect payloads), stored with the row and never updated; and contexts (sessions, and through them runs, assignments and items). Wire shape: `Labels {untrusted, sensitive, uSources[], sSources[]}`; the source lists explain, they never decide.

**Storage.** Context labels live in the insert-only table `context_label_events(context_ref, u, s, source_ref)`; current labels are the OR over its rows. Each committed turn snapshots its labels and stamps what it wrote. No mutable label column exists.

**Propagation.**

- **Ingest:** unknown provenance is U; unknown sensitivity inside the boundary is S. Commit author fields prove nothing.
- **Write:** content inherits the writing context's labels at commit.
- **Read:** when content becomes readable (presented, resolved, mounted, returned), the context joins its labels; the label event commits first. A reference contributes when resolved, not when named.
- **Released copy, the one receipt-validated exception:** a copy carrying `released: receiptId` adds no S to its reader only when its digest, destination and audience match the `ReleaseReceipt` and the reader holds no S source of its own. It still adds U if it was U. The receipt keeps the source's labels (`sourceLabels`); the source context is unchanged. Anywhere else, or with other bytes, the copy is ordinary S content. A released copy is plain text and resolves no reference, so it grants no further read. ADR-0014 is its only v1 use.
- **Monotone:** labels survive resume, rehydration, failover and attempt change; a successor inherits by reference. An item's change set is U if any contributing context was U.

**`presentationCheck`.** Every path by which stored content reaches a context goes through `presentationCheck(recipient, content) → present | strip | refuse`. Order: compute post-read labels; if the toxic combination would arise, revoke egress at the proxy; commit the label event; return the content. If revocation or the commit fails, refuse.

**Accepted revisions (unconditional, insert-only).** A gate approval writes `AcceptedRevision {target, approvalId, approver, changeSetLabels, parents, snapshotLabels}` for one revision, with `snapshotLabels = join(parents' snapshotLabels, changeSetLabels)`. It spares a second integrity decision when exactly that revision ships again (retry, tag, deploy, rollback) and labels mounted snapshots. It never clears U for a later reader, never excuses a new disclosure, and never covers another revision. A snapshot is U if its baseline or any accepted change set in its history was U.

## Alternatives considered

- **Protected-branch content reads as not U** (an earlier draft). Withdrawn: it clears a label, and an approval decides that a revision may ship, not who wrote every string in it. Concretely, an injected instruction quoted in an approved document would reach a later session that is S and may hold egress: the toxic combination. Preserved dissent: without it most private-project work stays tainted; the cost is measured and the monotonic options are listed below.
- **A release lowers the recipient's labels in general.** Rejected: only a receipt-bound copy at its named destination is exempt; anything wider clears S.
- **Per-file labels.** Not in v1 (least change); the lever if the cost is too high.
- **Labelling by what a context actually read.** Rejected: unobservable inside the sandbox.

## Consequences

- On an existing private repository most lead sessions are U∧S from provisioning (pinned dependencies default to untrusted; the baseline is U unless authorship is proven per revision). In the first milestone this costs only ship ordering, since the owner already holds every ship gate. Later, automatic shipping is limited to what the measurement supports.
- Options that keep labels monotonic, in order: restricted CI runners; owner widening of pinned dependencies to trusted (an ingest label); owner attestation of the repository baseline (default off); finer label granularity.
- Every read surface routes through one function; no other component restates the formula.

## Seam or foundational

**Foundational.** Both invariants, monotonicity, the released-copy rule and the accepted-revision record are not settings. `taint.pinned_dependencies` (default `untrusted`) sets labels at ingest; it clears nothing.

## How it's enforced and tested

- The pure `policy` domain owns the rules; the gateway and broker call it. The persistence writer registry makes `context_label_events` and `accepted_revisions` insert-only.
- Acceptance tests: a failover successor is U∧S before its first turn; a mid-turn stored-content read revokes egress and commits the label event before returning, or refuses; an injected instruction merged in an approved document leaves the later session U, with no stored label lowered; deploying an accepted revision needs no second integrity decision; a released copy delivered to another assignment, or with a changed digest, makes its reader S.
- Measurement: share of items reaching U, U∧S and U∧S with egress, by cause, from stored `uSources`.
- **UNVERIFIED:** that the tracker and code host expose per-revision authorship of issues and comments. Settled by editing an owner-authored issue from a second account and reading the API history; until then an edited object is U.
