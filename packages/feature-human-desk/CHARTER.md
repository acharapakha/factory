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

- **Owns:** the conversation transition table, its clock arithmetic, the stored summary projection and validation of proposed claims and drafts.
- **Uses:** work status, ledger briefings, messages and the verbatim citation rules.
- **Relies on:** the consumer to serialize committed inputs, resolve eligible recipients, verify fresh disclosure grants, and preserve labels, provenance and source references. The consumer binds publication and notices, admission, fenced composition and release. A draft grants no authority.

## Interface

`./activities` exports `deskTransition`, `buildDeskSummary`, `validateInterpretation` and `validateDraft`. Inputs are authorized and scoped to one item and pipeline. Model output is untrusted. Transition effects are intents for the caller.

## State

State is carried through the pure transition, including the active deadline and the committed recipient outcomes. The consumer supplies trusted time and applies the transitions in order. It persists each new state and its effects together.
