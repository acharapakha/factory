---
id: ADR-0023
feature: effect-operations
version: 1
status: superseded
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: effect-operations.v2.md
related: [ADR-0013, ADR-0029, ADR-0031, ADR-0001, ADR-0004, ADR-0005, ADR-0017]
knowledge_links: []
---

# ADR-0023: Every external effect is an operation of probed steps; a step is retried only after an authoritative absence, and consumed authority stays consumed

Source: architecture review, 2026-12.

## Context

An external effect (a push, a tag, a comment, a publish) cannot join a database transaction. A worker can die mid-call, and a timeout says nothing about whether the effect happened. A blind retry can tag twice or publish twice. A compound effect (tag, then release, then publish) can stop half done.

The review found four gaps. An observed effect that later proved absent would have been retried with authority already used. Every denied final check went to the owner, so a red CI result needed an owner step. A crash between the final check and `dispatch.started` left a step stuck in `authorized`. The operation contract had no state, so a partial result was not visible.

## Decision

- **Shape.** `EffectOperation` (in `contracts`) carries `operationKey`, `effectClass`, `inputDigest`, `onPartial: complete_forward | compensate`, `operationState`, `partialDisposition?` and `steps`. `operationKey` names the business intent, independent of the digest; a different `inputDigest` under the same key is `IDEMPOTENCY_CONFLICT`. Steps form a DAG through `dependsOn`; a single effect is a plan of one step.
- **`operationState`** has all nine states of the operation machine below. `partialDisposition {appliedStepIds, notAppliedStepIds, unresolvedStepIds, cause, evidenceRefs}` is required in `needs_owner`, `compensating`, `compensated`, `superseded_by_route` and `abandoned`, and absent in the other four. Nothing is ever silently half done.
- **Owners.** The reducers are pure, in `domain-effects`. `broker` is the only executor (propose, dispatch, probe, reconcile); `ship` only assesses gates. The supervisor's pre-approved recovery plan is the one exception (ADR-0017). Authorization and approvals belong to ADR-0029.
- **`authorized` covers one dispatch attempt.** It means the final check returned `allowed` for this attempt, and is never reused for a second.

**Step (receipt) machine** (`verified`, `denied` and `abandoned` are final; guards are tried in row order):

| From                      | Event [guard]                                                                                                | To                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------- |
| `proposed`                | `final_check_allowed`                                                                                        | `authorized`                                        |
| `proposed`                | `final_check_reassessment_required` (any approval for the step is voided)                                    | `proposed`                                          |
| `proposed`                | `final_check_condition_unmet` (`FinalCheck` denied, `conditionsSatisfied` its only false field)              | `denied`; the operation gets `step_condition_unmet` |
| `proposed`                | `final_check_denied` (any other denial) or `authorization_denied` (approval denied, expired or voided first) | `denied`; the operation gets `step_denied`          |
| `authorized`              | `dispatch_started` (fact committed before the call; reserves one invocation)                                 | `dispatching`                                       |
| `authorized`              | `dispatch_ended_without_effect` (under the step lock, no `dispatch.started` fact exists)                     | `proposed`                                          |
| `dispatching`             | `call_succeeded`                                                                                             | `observed`                                          |
| `dispatching`             | `call_failed_definitely` [`within_retry_budget`] / otherwise                                                 | `proposed` / `needs_owner`                          |
| `dispatching`             | `call_ambiguous` (timeout, crash, unclear error; never retried)                                              | `uncertain`                                         |
| `uncertain`               | `reconcile_started`                                                                                          | `reconciling`                                       |
| `observed`, `reconciling` | `probe_present_matching`                                                                                     | `verified`                                          |
| `observed`, `reconciling` | `probe_present_conflicting`                                                                                  | `needs_owner`                                       |
| `observed`                | `probe_absent_authoritative`, `probe_absent_nonauth_or_unavailable`                                          | `reconciling`                                       |
| `reconciling`             | `probe_absent_authoritative`                                                                                 | `proposed`                                          |
| `reconciling`             | `probe_absent_nonauth_or_unavailable` [`within_reconcile_budget`] / otherwise                                | `reconciling` / `needs_owner`                       |
| `needs_owner`             | `owner_adopt` / `owner_retry` / `owner_abandon` (a cited decision)                                           | `verified` / `proposed` / `abandoned`               |

- **One denial, one event.** The broker derives exactly one event from the `FinalCheck` fields. An unmet declared condition (such as "hosted CI green on this head") does not void the approval and ends the operation `superseded_by_route`, from `planned` too when the first step's condition is unmet before any dispatch. Any other denial is `step_denied`.
- **A crash before dispatch.** Recovery takes the step lock, finds no `dispatch.started` fact for the attempt and invalidates it, so a late `dispatch_started` from a worker presumed dead is rejected in `proposed`. Nothing was reserved, no retry budget is spent, and the next attempt runs a fresh final check under the same step key. If the fact exists, the step is `dispatching` and recovery takes `call_ambiguous`.
- **Authoritative absence.** `absent{authoritative: true}` needs a strongly consistent read **and** proof the earlier request can no longer complete: rejected, expired, or `absenceAuthoritativeAfter` (ADR-0013) elapsed since the last dispatch. A class that cannot prove it declares `never`. An unavailable probe (`ProbeFailure`) is never `absent`.
- **What absence does to authority** depends on the step's invocation row (ADR-0029). From `uncertain` (row `reserved`): the reservation is released and the authorization returns `authorized → allowed`. From `observed` (row `consumed`): consumption stands, the old authorization stays `consumed` (final), and the broker opens a new authorization request; a step scope at its limit (always, in v1) needs a fresh approval.

**Operation machine** (`complete`, `refused`, `compensated`, `superseded_by_route` and `abandoned` are final):

| From                           | Event [guard]                                                           | To                             |
| ------------------------------ | ----------------------------------------------------------------------- | ------------------------------ |
| `planned`                      | `dispatch_started` (the first step's) / `step_denied`, `item_cancelled` | `in_progress` / `refused`      |
| `planned`                      | `step_condition_unmet` (the first step's final check; nothing applied)  | `superseded_by_route`          |
| `in_progress`                  | `all_steps_verified`                                                    | `complete`                     |
| `in_progress`                  | `step_denied` or `item_cancelled` [`nothing_applied`] / otherwise       | `refused` / `needs_owner`      |
| `in_progress`                  | `step_needs_owner`                                                      | `needs_owner`                  |
| `in_progress`                  | `step_condition_unmet` (the pack's route decides; no owner step)        | `superseded_by_route`          |
| `needs_owner`                  | `owner_resolved` [`retry_or_adopt`] / otherwise (abandon)               | `in_progress` / `abandoned`    |
| `needs_owner` / `compensating` | `compensate_started` / `compensation_verified`                          | `compensating` / `compensated` |

**Operation rules.** A step dispatches only when all its dependencies are `verified`. `complete_forward` finishes missing additive steps. Compensation is its own operation with its own key, authority and receipts; for a non-reversible step it needs approval. A changed target under the same step key is `present_conflicting`. A step with no natural key embeds a marker its probe searches for, or passes a client key; an owner notification declares `duplicate_tolerated`.

## Alternatives considered

- **Retry on a timeout or any `absent`.** Rejected: an eventually consistent read or a request still in flight yields a duplicate.
- **Releasing the invocation when an observed effect later proves absent.** Rejected: the approval would then cover a second effect. Consumption at `observed` stands.
- **One denial event for every failed final check.** Rejected: a red CI result would reach the owner, adding an owner step to every failed ship.
- **An unguarded `dispatch_aborted` event back to `proposed`.** Rejected: a slow worker presumed dead could still commit `dispatch.started` and dispatch without a fresh final check, and the authorization machine would have a second name for one fact.
- **Operation state derived only from step states.** Rejected: a consumer could not see a partial outcome or its cause.

## Consequences

- Every effect class must declare `absenceAuthoritativeAfter`. A class with `never` sends every ambiguous call to the owner. An observed effect that vanishes can cost a second owner approval for one step. The approval still goes to the owner.
- The `dispatch.started` fact commits before every connector call, so each dispatch costs one transaction. Retry budgets, reconcile backoff and settle times are set per connector in detailed design.

## Seam or foundational

**Foundational:** both machines, the one-attempt meaning of `authorized`, the authoritative-absence rule and consumption at `observed`. **Seam:** `project.release.on_partial` (`complete_forward`, the default | `compensate`), and per-connector retry budgets and settle times in the manifest.

## How it's enforced and tested

- Both machine files pass `validate` and `simulate`; every transition fires. A contract test checks that `partialDisposition` is present in exactly its five states.
- Release scenario: the worker dies after `tag`; recovery reconciles `tag` to `verified` and runs `release` and `publish`. Variant: the tag points elsewhere, so the step is `needs_owner` and nothing force-moves it.
- Vanished-effect scenario: an observed push proves authoritatively absent. The old authorization rejects `dispatch_ended_without_effect` in `consumed`, and a new authorization starts from `received` with a fresh approval. In the denial scenario, a `FinalCheck` with only `conditionsSatisfied` false ends the operation `superseded_by_route`, both from `in_progress` and, for a first step checked before any dispatch, from `planned`; one with a revocation, after an earlier step applied, ends it `needs_owner`. Each step rejects the other denial event.
- Crash scenario, both windows: before `dispatch.started`, a late `dispatch_started` is rejected in `proposed`; after it, `dispatch_ended_without_effect` is rejected in `dispatching` and the step goes `uncertain → reconciling`.
- **UNVERIFIED:** an activity with maximum attempts 1 is never retried by the Temporal server after a worker crash. Settled by killing a worker mid-activity and reading the history; if it retries, the activity checks the `dispatching` fact first, as this design already does.
- **UNVERIFIED:** each connector can establish authoritative absence for each of its effect classes, and each tracker and code host accepts a client key or a searchable marker. Settled per connector by an API check of read consistency, request expiry and key support; a class that fails declares `never`.
