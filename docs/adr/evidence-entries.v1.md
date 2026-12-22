---
id: ADR-0035
feature: evidence-entries
version: 1
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: null
related: [ADR-0001, ADR-0010, ADR-0012, ADR-0018, ADR-0019, ADR-0032]
knowledge_links: []
---

# ADR-0035: Append-only ledger entries with derived standing, verbatim citations, and owner-protected confirmations

Source: ledger design, 2026-12.

## Context

The evidence write path (ADR-0032) establishes how observations are allocated, journalled, and appended once. It does not decide what an entry means, who may claim which basis, how an entry's status changes without mutating append-only rows, or how derived interpretations stay faithful to an owner's words.

Without explicit rules, an agent could assert `verified` or `owner` authority from inside its sandbox, rephrase an owner's prompt until requirements drift, or overwrite an owner-confirmed decision with a later conflicting claim.

## Decision

- **Six entry variants and four bases.** A ledger entry body is one of `fact` (trusted machine observations, no standing), `claim`, `decision`, `suggestion`, `interpretation`, or `correction`. Non-fact, non-suggestion entries record their birth basis: `unverified` (naming `verifyBy`), `reported` (at least one supporting evidence item), `verified` (naming an observed trusted check fact in the same project), or `owner` (naming an `owner_verbatim` citation from an authenticated owner channel).
- **Writer permissions.** Runs may write only `claim`, `decision`, `suggestion`, `interpretation`, and `correction` with basis `unverified` or `reported`. Human owners on authenticated owner channels write `claim`, `decision`, and `correction` with basis `owner`. Direct trusted machine actors (`service`, `connector`, `instance`, with neither `onBehalfOf` nor `via`) write `fact`, `claim`, `decision`, and `correction` with any basis except `owner`.
- **Derived standing, never a mutable column.** Standing is computed by folding an entry's birth basis and its follow-ups in ascending commit-ordered ledger `position` through the `entry_standing` machine (10 states, 34 transitions):
  - Birth transitions from `unrecorded`: `unverified`, `reported`, `verified`, `user_confirmed`, or `pending` (for suggestions).
  - Final states: `accepted`, `rejected`, `refuted`, `superseded`.
  - Authority (`owner`, `trusted`, `agent`) comes from the stored producer and citation, never from text. An `owner` citation counts only when it is an authenticated `owner_verbatim` record matching the entry's actor (`actorId`) and factory instance (`instanceId`) and within scope for the entry's own kind and machine scope.
  - `user_confirmed` accepts only owner events (`owner_rejects`, `owner_replaces`) and `disputed`. Any weaker contradiction leaves the standing intact and sets `disputed` via the `flag_dispute` effect.
  - Replacement requires the replacing entry's own valid basis rank (`unverified`/`pending` 0, `reported` 1, `verified` 2, `owner` 3) to be at least the target's current standing rank; an invalid or unbound check has no eligible rank and always disputes (never superseding `unverified` or `pending`). An agent may replace only an agent-authored entry.
  - An event the current state does not accept leaves the state unchanged and marks that follow-up ineffective, so racing corrections resolve identically everywhere: the first in ledger order wins.
- **Source of truth for standing.** `domain-ledger` (`standing`, backed by `entry_standing.machine.json`) is the authoritative source: it enforces commit-ordered ledger positions and verifies checks and citations even when they are absent from a read page. Each evaluated follow-up records `disputed: true` when it flagged a dispute without changing standing, so `contracts`'s `entry-standing` cross-field rule verifies wire-level consistency on already-derived `LedgerEntryView` and `EvidenceView` pages without guessing replacement rank or importing a domain.
- **Verbatim citations and quotes.** `cite` stores exact channel text with no trimming, line-ending conversion, or Unicode normalization, refusing empty text, U+0000 bytes, unauthenticated owner channels, non-owner actors, and suspected secrets (reporting only value-free locations and rule IDs, never the value). Pasted and third-party text is `quoted_third_party` and must carry the `untrusted` label (ADR-0012). `quoteOccurs` requires well-formed Unicode and an exact non-empty substring match. URL evidence items carrying a quote require resolved source text matching that retrieval snapshot and verbatim matching, or are refused with `quote_not_verbatim`.
- **Entry validation order.** Before append, `entry` checks in order: writer permission (`basis_not_permitted`), basis completeness (`evidence_missing`, `verify_by_missing`), observed and bound check (`check_not_observed`, `check_not_bound`), owner citation in project or `_instance` for machine-scope decisions (`citation_not_owner`), verbatim quotes (`quote_not_verbatim`), non-final follows target (`target_not_resolved`, `stale_revision` naming the finalizing entry ID), and valid labels (`invalid_labels`).

## Alternatives considered

- **Mutable `status` column on `ledger_entries`.** Rejected: mutates an append-only audit record and loses who changed the status and on what basis.
- **Letting agents assert `verified` when attaching command output.** Rejected: sandbox output is still the agent's own report; only a direct trusted machine check proves `verified`.
- **Last-writer-wins on contradictions.** Rejected: an injected or mistaken run could overturn an owner decision. Recording the contradiction as `disputed` preserves both views without weakening standing.
- **Storing messages that look like secrets as quarantined citations.** Rejected: refusing suspected secrets before storage prevents credentials from entering the database and its backups.

## Consequences

- `domain-ledger` owns `entry_standing`, `evidence_submission`, `ledger_entry_visibility`, and `secret_remediation` as pure machines with generated tables.
- Callers (`feature-context`, `feature-recovery`, `human-desk`) resolve references, join labels through `domain-policy`, and compute digests through `contracts/digest` before invoking `domain-ledger`.
- Filtering by standing at read time requires folding follow-ups rather than reading a stored column.

## Seam or foundational

Foundational. Context briefings, ledger reads, recovery re-admission, and gate assessments all rely on derived standing and verbatim citations.

## How it's enforced and tested

- `packages/domain-ledger/machines/entry_standing.machine.json` and the three moved ledger machines pass `pnpm run sim:check` and `pnpm run sim:scenarios` (including the `entry-standing-lifecycle` scenario).
- `packages/domain-ledger/tests/` covers `authorityOf`, `quoteOccurs` (including well-formed Unicode), `cite`, `entry` (each rule failing alone in order, including URL quotes and actor/instance/scope citation checks), `standing` (a generated full matrix over every target standing/author, relation, authority, basis, and check validity, verifying `contracts` `checkRules` agreement on every resulting `LedgerEntryView` and `EvidenceView`, plus multi-step owner protection, racing corrections, and follow-up scope checks), and all four machine transitions.
- `pnpm run boundaries` enforces `domain-ledger`'s charter and purity (no I/O, clock, randomness, crypto, or cross-domain imports).
