---
id: ADR-0038
feature: work-context
version: 1
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: null
related: [ADR-0001, ADR-0010, ADR-0012, ADR-0018, ADR-0032, ADR-0035]
knowledge_links: []
---

# ADR-0038: Depth-tiered work-context briefings with bounded inline evidence, rolling run summaries, and owner-protected omissions

Source: ledger design, 2026-12.

## Context

Runs, communicators, and human readers need a single read call (`get_work_context`) that restores a work item's state, decisions, rationale, exact owner words, approvals, and open obligations, including months after delivery when raw session transcripts have expired and no workflow is running.

A reference-only `WorkContext` forces a caller reading forty decisions to make forty-one separate calls, each incurring its own presentation check. Inlining every entry without bounds lets a long-running item with thousands of timeline observations overflow tool and context budgets. At the same time, shrinking a briefing to fit a byte budget must never hide an owner-confirmed decision, an unresolved dispute, or an open human obligation, and `domain-ledger` cannot import `domain-policy` to join taint and sensitivity labels across kept entries (ADR-0001, ADR-0012).

## Decision

- **Three named depths and UTF-8 byte budgets.** `BRIEFING_BUDGET_BYTES` sets the maximum serialized UTF-8 JSON byte size of a briefing (measured before attaching top-level `labels`):
  - `summary` (`16 KiB`): item status, `latestSummary` (plus `entriesSince` and every item entry recorded after `latestSummary.coversThrough`), owner-confirmed decisions, `openThreads`, `openSteers`, open `humanSteps`, `approvals`, unresolved disputes (both the disputed target entry and active disputing follow-ups, including off-item follow-ups), `linkedItems`, and `spend` when measured.
  - `decisions` (`64 KiB`): everything in `summary`, plus every current (`unverified`, `reported`, `verified`, `user_confirmed`) `decision`, `correction`, and `interpretation` inline in `entries` (carrying rationale or reason, quoted words, citation ID, and `confirmedBy` naming the confirming human owner entry, timestamp, citation ID, and verbatim quote), current decision references in `decisions`, closed `humanSteps`, and `adrRefs`, `knowledgeRefs`, `pullRequestRefs`, and `artifactRefs`.
  - `full` (`256 KiB`): everything in `decisions`, plus timeline entries (`fact`, `claim`, `suggestion`), `timelineRefs`, `checkIns` (`check_in.*` facts), `superseded`, `refuted`, and `rejected` entries, `sessionRefs`, all `summaryRefs`, and `transcriptAvailability` (with `expiredAt` required when and only when `status` is `expired`, distinct from `quarantined` and `redacted`).
- **Rolling run summaries without model generation.** `latestSummary` chooses the newest visible `lead` run summary on the item (ordered by commit-ordered `coversThrough` feed position, then `createdAt`, breaking ties by reference identity), or the newest visible summary of any role if no `lead` summary exists. Every item entry with `position > coversThrough` is counted in `entriesSince` and included inline at every depth so entries recorded after a run's last turn commit never fall between summaries.
- **Fixed four-step omission order and protected obligations.** When the serialized briefing exceeds its depth's budget, `selectBriefing` shrinks in strict order and records each cut count in `omitted`:
  1. drop the oldest timeline entries (`section: "timeline"`, removing their references from `timelineRefs` and derived `checkIns`);
  2. drop `superseded`, `refuted`, and `rejected` entries, oldest first (`section: "superseded"`);
  3. cut trailing paragraphs from `latestSummary.text` at blank-line paragraph boundaries, and if the summary still does not fit (including a single-paragraph summary with no boundary that fits), omit `latestSummary` entirely (`section: "latestSummary"`);
  4. turn the oldest non-owner-confirmed, non-disputed `decision`, `correction`, and `interpretation` entries into references in `decisions` without inline text (`section: "decisions"`).
     Open threads, open human steps, approvals, unresolved disputes (including active off-item disputing follow-ups), and `user_confirmed` decisions (whether authored directly by the owner or authored by a run and later confirmed by the owner; ADR-0035) are protected at every depth and are never cut. If protected items alone exceed the byte budget, the briefing exceeds the budget rather than hiding an owner decision.
- **Two-step pure assembly across domain isolation.** `selectBriefing` folds standings through `standing`, verifies resolved citations, project/`_instance` scope, and verbatim quotes, applies depth and budget selection, and returns `selectedLabels` covering only the kept references, confirming follow-ups, and cited citations (so omitted entries do not taint the briefing). The calling feature joins `selectedLabels` with `domain-policy.joinLabels` and calls `assembleBriefing(selected, labels)`, which verifies label retention (`labels_not_retained`), `validateWorkContext`, and `checkRules`.

## Alternatives considered

- **Reference-only `WorkContext`.** Rejected: forces N+1 reads and presentation checks to inspect decisions and rationales.
- **Unbounded inline entries.** Rejected: items with thousands of check-ins and facts blow agent context windows without bounds or omission visibility.
- **Model-written rolling summaries per stage.** Rejected: requires model bindings, spend accounting, and taint-propagation paths before M2; reusing committed run results and deterministic outlines is zero-cost, auditable, and outlives expired transcripts when paired with `coversThrough`.
- **Dropping owner-confirmed decisions under tight byte caps.** Rejected: hiding an owner's decision from a later run or audit is more dangerous than exceeding a soft byte target.

## Consequences

- `domain-ledger` exports `BRIEFING_BUDGET_BYTES`, `selectBriefing`, and `assembleBriefing` with zero cross-domain imports.
- `feature-context` reads a single repeatable-read database snapshot from protected views, passes it to `selectBriefing`, joins `selectedLabels` through `domain-policy.joinLabels`, and validates the final payload with `assembleBriefing` before `presentationCheck`.
- Readers see explicit `omitted` counts whenever budget shrinking occurred and explicit `expiredAt` timestamps whenever a session transcript aged out.

## Seam or foundational

Foundational. Agent context rehydration, post-delivery audit queries, and presentation-checked context reads all depend on the depth tiers, omission invariants, and `WorkContext` contract rules.

## How it's enforced and tested

- `packages/domain/ledger/tests/briefing.test.ts` tests `selectBriefing` and `assembleBriefing` across `summary`, `decisions`, and `full` depths, all four budget-shrinking steps in order, survival of owner-confirmed decisions and protected items past the smallest `16 KiB` budget, `lead` vs non-lead summary selection and `entriesSince`, label isolation of omitted entries, and fail-closed rejection of invalid quotes, out-of-scope `_instance` citations, cross-project references, instance mismatches, and dropped labels.
- Every assembled briefing passes `validateWorkContext` and `checkRules` from `@acharapakha/factory-contracts`.
- `pnpm run boundaries` enforces `domain-ledger` purity and confirms it imports no other domain.
