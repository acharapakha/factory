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

Source: the factory architecture review — final design for area A6 (§0–1, §3) and the review verdict.

## Context

Agents read third-party text (tickets, web pages, CI logs) that may carry injected instructions, and they read private code. The dangerous state is a context that is steered by outside text, holds private data, and can send data out. Reads inside a sandbox are not observable by trusted code, so labels must attach to what a context _can_ read, not what it did read.

## Decision

**Two labels.**

| Label           | Question                                                                            | Set by                             | Cleared by                                                                         |
| --------------- | ----------------------------------------------------------------------------------- | ---------------------------------- | ---------------------------------------------------------------------------------- |
| `untrusted` (U) | Could someone other than the owner or trusted factory code have chosen these bytes? | Provenance, never text inspection  | Nothing                                                                            |
| `sensitive` (S) | Must these bytes stay inside the project's confidentiality boundary?                | Effective access, then propagation | Nothing. A release authorizes one payload for one destination and changes no label |

Validation, summarization, translation, a model's judgment, a human reading it, a merge and a gate approval clear neither label.

**Invariants.**

- **I1:** no context is ever U, S and holding discretionary egress at the same time.
- **I2:** a shipping effect whose payload is U-derived dispatches only with a digest-bound approval from an untainted principal.

**What carries labels.** Content (messages, artifacts, evidence, ledger entries, summaries, knowledge, commits, approval requests, effect payloads), stored with the row and never updated. Contexts (sessions, and through them runs, assignments and items). Wire shape: `Labels {untrusted, sensitive, uSources[], sSources[]}`; the source lists explain, they never decide.

**Storage.** The authority for context labels is an insert-only table `context_label_events(context_ref, u, s, source_ref)`; current labels are the OR over its rows. Each committed turn snapshots its labels and stamps what it wrote. There is no mutable label column anywhere.

**Propagation.**

- **Ingest:** unknown provenance is U; unknown sensitivity inside the boundary is S. Commit author fields prove nothing.
- **Write:** content inherits the writing context's labels at commit.
- **Read:** when content becomes readable (presented, resolved, mounted, returned), the context joins its labels; the label event commits first.
- **Monotone:** labels survive resume, rehydration, failover and attempt change; a successor inherits by reference. A reference contributes labels when resolved, not when named. An item's change set is U if any contributing context was U.

**`presentationCheck`.** Every path by which stored content reaches a context goes through `presentationCheck(recipient, content) → present | strip | refuse`. Order: compute post-read labels; if I1 would break, revoke egress at the proxy; commit the label event; then return the content. If revocation or the commit fails, refuse.

**Accepted revisions (unconditional, insert-only).** A gate approval writes `AcceptedRevision {target, approvalId, approver, changeSetLabels, parents, snapshotLabels}`, digest-bound to one revision. `snapshotLabels = join(parents' snapshotLabels, changeSetLabels)`. It spares a second integrity decision when exactly that revision ships again (retry, tag, deploy, rollback), and it labels mounted snapshots. It never clears U for a later reader, never excuses a new disclosure, and never covers a different revision. A snapshot is U if its baseline or any accepted change set in its history was U.

## Alternatives considered

- **Protected-branch content reads as not U** (an earlier rule, "L6"). Withdrawn: it clears a label, and an approval decides that a revision may ship, not who wrote every string in it. In the concrete failing case, an injected instruction quoted in an approved document would reach a later session that is S and may hold egress, which is exactly what I1 forbids. Preserved dissent: without it most private-project work stays tainted; that cost is measured (below) and the options that keep labels monotonic are listed.
- **Per-file labels.** Not adopted for v1 (least change); the lever to revisit if the cost is too high.
- **Labelling by what a context actually read.** Rejected: unobservable inside the sandbox.

## Consequences

- On an existing private repository, most lead sessions are U∧S from provisioning (pinned dependencies default to untrusted; the baseline is U unless authorship is proven per revision). In the first milestone this costs only ship ordering, since the owner already holds every ship gate. After it, automatic shipping is limited to what the measurement supports.
- Options that keep labels monotonic, in order: restricted CI runners; owner widening of pinned dependencies to trusted (a label set at ingest); owner attestation of the repository baseline (a conditional owner decision, default off); finer label granularity.
- Every read surface must route through one function; no other component restates the formula.

## Seam or foundational

**Foundational.** I1, I2, label monotonicity and the accepted-revision record are not settings. `taint.pinned_dependencies` (default `untrusted`) sets labels at ingest; it clears nothing.

## How it's enforced and tested

- Pure `policy` domain owns the rules; the gateway and broker call it. The persistence writer registry makes `context_label_events` and `accepted_revisions` insert-only.
- Acceptance tests: a failover successor is U∧S before its first turn; mid-turn stored-content reads revoke egress and commit the label event before returning, or refuse; an injected instruction merged in an approved document leaves the later session U, with no label lowered in storage; deploying an accepted revision needs no second integrity decision.
- Measurement: share of items reaching U, U∧S and U∧S with egress, by cause, from stored `uSources`.
- **UNVERIFIED:** that the tracker and code host expose per-revision authorship for issues and comments. Settled by editing an owner-authored issue from a second account and reading the API history; until then an edited object is U.
