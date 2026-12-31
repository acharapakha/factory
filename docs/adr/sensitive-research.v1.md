---
id: ADR-0014
feature: sensitive-research
version: 1
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: null
related: [ADR-0012, ADR-0013, ADR-0008]
knowledge_links: []
---

# ADR-0014: A sensitive question reaches the web only through internal research first, then a reviewed release to one fresh web researcher

Source: architecture review, 2026-12.

> **Amended 2026-12-31.** The owner chose open internet by default for agent sandboxes in new projects, including when a context holds both untrusted and sensitive content (see [ADR-0012](taint-labels.v1.md)).
> The internal search and reviewed release below still govern research requests through the gateway.
> A release still covers only the exact question, destination and audience, and findings still carry the untrusted label.
> Direct requests from a sandbox follow the project's internet setting and can bypass that review.
> The owner accepts that a lead or internal researcher with an open sandbox can send a sensitive question or private code to any public internet address, even under the influence of untrusted text.

## Context

A lead working on a private project is sensitive (S). Sometimes it needs web research. A web-mode researcher is untrusted (U) by role and holds discretionary egress. Presenting S content to it would create the toxic combination ADR-0012 forbids: a context that is U, S and holding egress. The question is free text chosen by a model, so no deterministic check can prove it leaks nothing. Nothing declassifies automatically.

## Decision

An S-labelled ask that targets research follows a ladder, selected by `research.sensitive_web` (default `release`):

1. **Internal first.** The ask goes to a researcher in `code` mode: private repo, knowledge, installed dependency sources, no discretionary egress. It may hold S and U. Its answer returns with labels. Automatic.
2. **Question release.** If step 1 returns `not_found`, the lead (or the internal researcher) proposes a release payload: the exact question as plain text, secret-scanned, size-capped (`research.release.max_bytes`, default 2000). It opens an `action` approval of class `release`, shown to the owner (default approver) with the question and its sensitive sources, batched with the owner's other questions. The approval names one researcher assignment that does not exist yet.
3. **Clean web researcher.** On approval, a **fresh** web-mode assignment is created for this receipt and receives only the released copy. It has no knowledge grant, workspace, artifact access or readable credential, and a new harness home (ADR-0008). It is not S; it becomes U as it reads.
4. **Findings back.** Findings return U. The lead becomes U and stays S; it never had discretionary egress.

- **Denied or expired:** the asker gets typed `release_denied` and proceeds with a test that fails clearly if its claim is wrong, the claim marked UNVERIFIED.

**Release receipt and propagation.** `ReleaseReceipt {payloadDigest, destination, audience, approver, policyRevision, sourceLabels}`. The gateway delivers the copy as released only when digest, destination and audience match and the recipient still has no S source of its own. Under the released-copy rule of ADR-0012, that copy then adds no S to the researcher; the receipt keeps the source's labels, and the lead's labels do not change. Any mismatch makes it ordinary S content, which `presentationCheck` refuses or strips egress for. **A released copy is plain text and resolves nothing:** naming a private artifact gives the recipient no way to read it. There is no release for U.

**Bookkeeping.** Steps 1 and 3 each spawn a researcher; spawn intents are keyed `(requestIdentity, ladderStep)` so step 3 is not deduplicated against step 1. The detour counts once against its edge cap, at step 1. The lead waits in `awaiting_input` with its slot released.

**Values of `research.sensitive_web`** (order, narrowest first: `deny` < `release` < `trusted_origins` < `deterministic_release`):

- `release` (default): the ladder above.
- `deny`: step 1 and denial only, for projects that want no release prompts.
- `trusted_origins`: recorded alternative, off until its spike passes (below).
- `deterministic_release`: recorded alternative, **proposal only** and off by default. It does not meet ADR-0013's no-free-text condition, so it stays off unless the owner accepts it as a recorded exception, by a new version of this ADR.

## Alternatives considered

- **Deterministic release** (`deterministic_release`), the preserved dissent. For an S but not U sender, release by secret scan, size cap and receipt, with no reviewer. Its best argument: private research-assisted tickets keep flowing without prompts. Not adopted: a free-text question fails the condition that the caller supplies no free text (ADR-0013). Turning it on needs an owner decision recording the exception, as a new ADR version.
- **Trusted origins** (`trusted_origins`): an S researcher fetches only from listed origins, GET, no query string. Off until a spike shows it blocks the two-hop leak; a caller-chosen path is still an output channel to the listed origin.
- **Presenting the S question to a web researcher as is.** Rejected: the toxic combination.

## Consequences

- At most one owner prompt per detour the internal researcher cannot answer; the verification spikes measure how often.
- A mistakenly provisioned web researcher (with a knowledge grant or workspace) is S by access, so `presentationCheck` strips its egress or refuses delivery. The receipt cannot repair wrong provisioning.
- Research never gains write tools in either mode.

## Seam or foundational

**Seam (split default).** Default `release`; alternatives selected per project through `research.sensitive_web`, a `restrict` key with one gate for the whole key: `widen_gate: t3` for every value, `deterministic_release` included, so any widening needs T3 step-up and no value carries a stricter gate of its own. The toxic-combination invariant and the release-receipt binding are foundational and not settings.

## How it's enforced and tested

- The pure `policy` domain evaluates `presentationCheck` and receipt binding; the gateway delivers; spawn intents are unique per `(requestIdentity, ladderStep)`.
- Acceptance tests:
  - Two-hop: a U∧S lead asks a web researcher to fetch a URL carrying private text; no fetch occurs, and the ask is refused or routed to step 1.
  - A private research-assisted ticket reaches the ship gate with at most one release prompt.
  - A web researcher given private context by mistake: the released copy is not delivered while it holds egress.
  - A released copy with a matching receipt leaves the researcher not S; the same copy with a changed digest or another destination makes it S.
  - A released question that names a private artifact: the reference does not resolve.
  - Writing `deterministic_release` at any layer is rejected with `SETTINGS_VALIDATION_FAILED`.
  - An injected instruction on a public page: the researcher becomes U, has no write tools, and its findings carry U.
- **UNVERIFIED:** that a trusted-origin, GET-only, query-less fetch blocks the leak. Settled by encoding a marker in a path to a controlled allow-listed origin and checking its access log; a hit keeps the mode off.
