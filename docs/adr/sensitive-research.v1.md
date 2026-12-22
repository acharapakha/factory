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

Source: the factory architecture review — final design for area A6 (§1.5, §7) and the review verdict (§5 preserved dissent).

## Context

A lead working on a private project is sensitive (S). Sometimes it needs web research. A web-mode researcher is untrusted (U) by role and holds discretionary egress. Presenting S content to it would break invariant I1 (ADR-0012): no context is U, S and holding egress at once. The question text itself is free text chosen by a model, so no deterministic check can prove it leaks nothing. Nothing declassifies automatically.

## Decision

An S-labelled ask that targets research follows a ladder, selected by `research.sensitive_web` (default `release`):

1. **Internal first.** The ask goes to a researcher in `code` mode: private repo, knowledge, installed dependency sources, no discretionary egress. It may hold S and U. Its answer returns with labels. Automatic.
2. **Question release.** If step 1 returns `not_found`, the lead proposes a release payload: the exact question as plain text, secret-scanned, size-capped (`research.release.max_bytes`, default 2000). It opens an `action` approval of class `release`, shown to the owner (default approver) with the question and its sensitive sources, batched with the owner's other questions. The approval names one researcher assignment that does not exist yet.
3. **Clean web researcher.** On approval, a **fresh** web-mode assignment is created for this receipt and receives only the released copy. It has no knowledge grant, workspace, artifact access or readable credential, and a new harness home (ADR-0008). It is not S; it becomes U as it reads.
4. **Findings back.** Findings return U. The lead becomes U and stays S; it never had discretionary egress.

- **Denied or expired:** the asker gets typed `release_denied` and proceeds with a test that fails clearly if its claim is wrong, the claim marked UNVERIFIED.

**Release receipt.** `ReleaseReceipt {payloadDigest, destination, audience, approver, policyRevision, sourceLabels}`. The copy is delivered as released only when digest, destination and audience match and the recipient still has no S source of its own. **A released copy is plain text and resolves nothing:** naming a private artifact gives the recipient no way to read it. The source keeps its labels. There is no release for U.

**Bookkeeping.** Steps 1 and 3 each spawn a researcher; spawn intents are keyed `(requestIdentity, ladderStep)` so step 3 is not deduplicated against step 1. The detour counts once against its edge cap, at step 1. The lead waits in `awaiting_input` with its slot released.

**Values of `research.sensitive_web`** (order, narrowest first: `deny` < `release` < `trusted_origins` < `deterministic_release`):

- `release` (default): the ladder above.
- `deny`: step 1 and denial only, for projects that want no release prompts.
- `trusted_origins`: recorded alternative, off (below).
- `deterministic_release`: recorded alternative, off (below).

## Alternatives considered

- **Deterministic release** (`deterministic_release`), the preserved dissent. For an S but not U sender, release by secret scan, size cap and receipt, with no reviewer. Its best argument: it keeps private research-assisted tickets flowing without prompts. Not the default because free text fails the deterministic-authorization condition that the caller supplies no free text (ADR-0013); deterministic checks cannot authorize free text. Kept as a value; enabling it needs an owner decision with a citation.
- **Trusted origins** (`trusted_origins`): an S researcher fetches only from listed origins, GET, no query string. Off until a spike shows it blocks the two-hop leak; a caller-chosen path is still an output channel to the listed origin.
- **Presenting the S question to a web researcher as is.** Rejected: breaks I1.

## Consequences

- At most one owner prompt per detour the internal researcher cannot answer; the verification spikes measure how often.
- A mistakenly provisioned web researcher (with a knowledge grant or workspace) is S by access, so `presentationCheck` strips its egress or refuses delivery. The receipt cannot repair wrong provisioning.
- Research never gains write tools in either mode.

## Seam or foundational

**Seam (split default).** Default `release`; alternatives selected per project through `research.sensitive_web`, a `restrict` key. Widening it is gated (`t3`; `t3_citation` for `deterministic_release`). I1 and the release-receipt binding are foundational and not settings.

## How it's enforced and tested

- The pure `policy` domain evaluates `presentationCheck` and receipt binding; the gateway delivers; spawn intents are unique per `(requestIdentity, ladderStep)`.
- Acceptance tests:
  - Two-hop: a U∧S lead asks a web researcher to fetch a URL carrying private text; no fetch occurs, and the ask is refused or routed to step 1.
  - A private research-assisted ticket reaches the ship gate with at most one release prompt.
  - A web researcher given private context by mistake: the released copy is not delivered while it holds egress.
  - A released question that names a private artifact: the reference does not resolve.
  - An injected instruction on a public page: the researcher becomes U, has no write tools, and its findings carry U.
- **UNVERIFIED:** that a trusted-origin, GET-only, query-less fetch blocks the leak. Settled by encoding a marker in a path to a controlled allow-listed origin and checking its access log; a hit keeps the mode off.
