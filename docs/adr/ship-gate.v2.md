---
id: ADR-0036
feature: ship-gate
version: 2
status: proposed
date: 2026-12-23
repos: [factory]
supersedes: ship-gate.v1.md
superseded_by: null
related: [ADR-0001, ADR-0010, ADR-0012, ADR-0023, ADR-0029, ADR-0031, ADR-0032]
knowledge_links: []
---

# ADR-0036: The ship gate marks critical changes, and a protected path asks instead of ending the work

Source: owner decision, 2026-12.

## Context

Version 1 asks the owner about every change in the same way. The owner wants to be asked about what a revert doesn't undo, and to leave the rest to a program (ADR-0029 v2). For that the gate has to say which change is which, without a model.

The step before the gate also refused every push that touches a protected path. That ended the work before anybody could be asked.

## Decision

Version 1 stays as it is, with these changes.

1. **A critical mark by fixed rules.** `assessGate` still ends in `failed` or `owner_required`. Beside the verdict the gate stores a mark with the reasons why a change is critical: stored data, a published contract that loses or changes something, a new package version to publish, a workflow job or a local action that can act outside, private text, an earlier no or an approval that was taken back, an open finding, the project's own paths, and a file that a rule needs and nobody can read. No model takes part. What can't be told counts as critical.
2. **The approval covers the mark.** The evidence bundle names the mark by its digest, so it can't be changed after the question.
3. **Critical means that a revert doesn't help.** A protected path alone is not critical. The one exception is the short list of files that work out the mark or refuse by it: a program could otherwise loosen its own limits. Larger files hold some of these limits, too. There only the loss or a rewrite of the named lines counts, and a test fails when such a line is no longer where the rule looks for it.
4. **A protected path asks.** A protected file in the final change goes on to the gate, which names it as `protected_path`. A push is still refused when the gate could not name the file: when only an earlier commit of the change touched it, or when a link has its name or leads to it. Push and gate use the same list of protected paths.
5. **Who decides.** `owner_required` means that somebody outside the gate must decide. For a change that is not critical this may be a named program, if the owner allows it (ADR-0029 v2). For a critical one it is always the owner.
6. **Taking back.** Point 6 of version 1 also holds for a program and its own approval. The next assessment then marks the change as critical.

## Alternatives considered

- **Call every protected path critical.** Rejected: a rule that marks nearly everything says nothing, and the owner would be asked about changes that a revert undoes.
- **Let a model judge whether a change is critical.** Rejected: its text comes from the change, so the change could steer it.
- **Keep refusing protected paths before the gate.** Rejected: work on a workflow or a charter could then never be shipped, not even by the owner.

## Consequences

- "Every shippable change requires an explicit `T3` owner decision" in version 1 no longer holds. Every change still needs an explicit decision over its digest.
- A rule that misses a kind of one-way door lets a program approve it. A new kind needs a new rule. The project can add paths of its own at any time.
- Pushing a change to a workflow file can need an extra right of the code host's login.

## Enforcement and tests

- Tests in `packages/domain/policy` prove each rule, and that unreadable input is critical.
- Tests of the push prove that a protected file in the final change goes on, and that one that only an earlier commit or a link reaches is refused.
- `scripts/critical-changes.ts` applies the same rules to any two commits.
