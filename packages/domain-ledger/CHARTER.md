---
kind: domain
name: ledger
purpose: "The pure rules of the evidence ledger: entries, citations, quotes, authority, standing and lifecycle machines."
owner: core
imports: [kernel, contracts]
external: []
machines: [entry_standing, evidence_submission, ledger_entry_visibility, secret_remediation]
---

# domain-ledger (domain)

Decides what a ledger entry means, who may assert what basis, how verbatim citations and quotes are checked, and how an entry's current standing is derived from its birth basis and later follow-ups. It exists so append-only evidence never drifts by paraphrase, silent promotion, or non-owner override.

## Boundary

- **Owns:** entry write validation (`entry`), verbatim citation rules (`cite`, `quoteOccurs`), producer authority (`authorityOf`), authoritative standing derivation (`standing`), and the four ledger machines (`entry_standing`, `evidence_submission`, `ledger_entry_visibility`, `secret_remediation`) with their generated tables.
- **Does not own:** label joining (`domain-policy` owns `joinLabels`; domains never import each other, so joined labels arrive as input), cryptographic digests (`contracts/digest`; callers pass `textDigest`), storage, transactions, search, or journal I/O (`platform-db`, `feature-context`, `feature-recovery`, `feature-remediation`).
- **Source of truth for standing:** `domain-ledger`'s `standing` (backed by `entry_standing.machine.json`) is the authoritative source for deriving standing, follow-up effectiveness, and disputes. It enforces commit-ordered ledger positions (sorting by `position` and rejecting duplicate or out-of-range positions) and verifies resolved checks and citations even when they are not present on a read page. `contracts`'s `entry-standing` rule in `packages/contracts/src/rules.ts` is a wire-level consistency check over an already-derived `LedgerEntryView` page; `contracts` cannot import a domain, so it checks page-local consistency assuming `domain-ledger` already ordered follow-ups and proved off-page checks.
- **May import:** `kernel`, `contracts`. Pure: no I/O, no Temporal, no SQL, no clock, randomness, crypto, or locale (C4).

## Interface

Entry `.` only. `ActorRef`, `Citation`, `EntryStanding`, `EvidenceBasis`, `EvidenceBody`, `Labels` are the `contracts` types.

- `authorityOf(producer: ActorRef, citation?: Citation | null): Authority`: `"owner"` only for a human owner acting for themselves with an `owner_verbatim` citation from an authenticated owner channel (`OWNER_CHANNELS`), `"trusted"` for a direct `service`, `connector` or `instance` actor acting for itself, else `"agent"`.
- `quoteOccurs(citationText: string, quote: string): boolean`: exact non-empty substring match with no trimming, case folding, line-ending conversion, or Unicode normalization.
- `cite(input: CiteInput): Result<Citation, CiteRefusal>`: builds a contract-valid `Citation` from exact channel text; refuses unauthenticated owner channels, non-owner actors, empty text, U+0000, suspected secrets (naming only value-free locations/rules), and `quoted_third_party` citations without the `untrusted` label.
- `standing(target: StandingEntryInput, followUps?: readonly StandingFollowUpInput[]): Result<StandingResult, StandingError>`: folds birth basis and follow-ups in ascending ledger `position` order through `entry_standing`, returning `{ standing, disputed, followUps, finalizedBy }`. Facts have `standing: undefined`. Fails closed on invalid or duplicate positions, duplicate follow-up IDs, or invalid birth checks/citations.
- `entry(input: EntryInput, resolved: EntryResolved): Result<AcceptedEntry, EntryRejection>`: validates a new entry in rule order: writer permission (`basis_not_permitted`), basis completeness (`evidence_missing`, `verify_by_missing`), observed and bound check (`check_not_observed`, `check_not_bound`), owner citation (`citation_not_owner`, allowing `_instance` for machine-scope decisions), verbatim quotes (`quote_not_verbatim`), non-final follows target (`target_not_resolved`, `stale_revision` with `currentEntryId`), and valid labels (`invalid_labels`).
- `entryStandingTransition`, `evidenceSubmissionTransition`, `ledgerEntryVisibilityTransition`, `secretRemediationTransition`: pure transitions over the four generated machine tables.

## State

Machines `entry_standing`, `evidence_submission`, `ledger_entry_visibility` and `secret_remediation`: their files in `machines/` and the generated tables in `src/machines/*.generated.ts` (`sim gen`).

## Language

- **Standing**: the derived current status of a non-fact ledger entry, folded from its birth basis and follow-ups; never stored as a mutable column.
- **Citation**: an immutable verbatim text record (`owner_verbatim` or `quoted_third_party`) captured before interpretation.
- **Basis**: the evidential grounding an entry was recorded on (`unverified`, `reported`, `verified`, or `owner`).
- **Disputed**: a flag set when a weaker or non-owner contradiction is recorded against an entry whose standing remains intact.
