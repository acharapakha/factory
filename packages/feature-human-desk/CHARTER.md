---
kind: feature
name: human-desk
purpose: Decide desk conversation transitions and validate interpretations.
owner: core
external: []
entries: ["./activities"]
activities:
  imports: [contracts, domain-ledger, kernel]
---

# feature-human-desk (feature)

The desk decides how an admitted interpretation proceeds and what can be recovered from authorized facts.

## Boundary

- **Owns:** conversation transitions, clock arithmetic, the stored summary projection and validation of proposed claims and drafts.
- **Uses:** work status, ledger briefings, messages and the verbatim citation rules.
- **Relies on:** the consumer to serialize committed inputs, resolve eligible recipients, verify fresh disclosure grants, and preserve labels, provenance and source references. The consumer binds publication and notices, admission, fenced composition and release. A draft grants no authority.

## Interface

`./activities` exports `deskTransition`, `buildDeskSummary`, `validateInterpretation` and `validateDraft`. Inputs are authorized and scoped to one item and pipeline. Model output is untrusted. The validators reject malformed Unicode in proposed text. Transition effects are intents for the caller.

Summaries report each omission with its count and flag sections the ledger did not load at the requested depth. Unloaded lists are absent. Partial decisions and open human steps remain visible. Spend must be complete, directly measured and limited to the item. Known zero spend is a fact. A briefing with only unknowns and metadata is unavailable.

## State

While waiting for replies, the desk replaces `budgetDue` with `liveDue` and the remaining active time. It restores the active deadline when composition resumes. A redirect to the current assignment and run returns `invalid_transition` and leaves the recipient open. The consumer supplies trusted time, applies transitions in order and persists each new state and its effects together.
