---
id: ADR-0037
feature: headless-step-up
version: 1
status: proposed
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: null
related: [ADR-0004, ADR-0009, ADR-0026, ADR-0029]
knowledge_links: []
---

# ADR-0037: Headless T3 step-up uses digest-bound local TOTP and single-use recovery codes behind the `step-up` port

Source: security design and implementation, 2026-12.

## Context

High-risk approvals (ADR-0029) and privileged settings writes (ADR-0009, ADR-0026) require T3 step-up confirmation. The factory runs on a headless host where no interactive OS prompt or hardware authenticator is attached to the server. Step-up must still bind each confirmation to one exact approval or write digest inside the owner's authenticated session, prevent replay and brute force, and leave room for interactive authenticators later.

## Decision

**Port.** Confirmation sits behind the [`step-up` port](../../packages/ports/src/step-up/index.ts) (ADR-0004): `challenge(approvalId, aggregateDigest)` opens a digest-bound challenge and `verify(challengeId, code, expectedDigest)` returns a typed `StepUpRef` (`totp` with `timeStep`, or `recovery`) or a typed `StepUpError`. Wrong digests, replayed credentials and wrong codes all return `invalid_code`.

**Challenge state machine.** [`domain-policy`](../../packages/domain-policy/src/step-up.ts) owns [`step_up_challenge`](../../packages/domain-policy/machines/step_up_challenge.machine.json): `issued → verified | issued | locked | expired | cancelled`. Each challenge carries a 5-minute TTL, binds to one `approvalId` and `aggregateDigest`, and locks on the fifth failure for 15 minutes with one owner notice. Any code submitted to a final state is rejected as `challenge_closed` and recorded as late-answer evidence.

**v1 headless connector.** [`connector-stepup-local`](../../packages/connector-stepup-local/src/index.ts) verifies one-time codes locally on the host with no local user presence:

- **TOTP (RFC 6238):** six ASCII digits, HMAC-SHA-1, 30-second step, checking the previous, current and next steps in constant time. Ambiguous multi-step matches are rejected. Each matched time step is recorded as spent across all challenges for that owner.
- **Recovery codes:** non-6-digit answers are hashed with SHA-256 and checked in constant time against stored lower-case hex hashes; each recovery hash is single-use.
- **Clocks, lockout and atomicity:** a challenge expires after 5 minutes on either wall or monotonic time. Five consecutive failures across challenges close all pending challenges and lock issue and verification for 15 monotonic minutes (`notifyOwner: true` only on the locking call). A wall-clock regression closes pending challenges and rebases wall time while keeping failures, lock state and spent credentials. Invalid clocks, monotonic regression and storage failures fail closed. Every call runs inside one serialized per-owner `StepUpStore.transact` that commits failed attempts too.
- **Boundary and confidentiality:** a code alone authorizes nothing; the caller authenticates the owner session, verifies the subject is open and supplies the expected digest (the approval `scopeDigest` or settings `writeDigest`). Agents hold no owner session and never receive codes. No call logs or returns a seed, code or recovery hash.

## Alternatives considered

- **OS biometric or local-presence prompt.** Rejected for v1: unusable on a headless host.
- **Unbound TOTP code without a challenge digest.** Rejected: a code could be replayed against a different approval or modified payload.
- **Wall-clock-only lockout.** Rejected: NTP or clock adjustments could shorten or extend the 15-minute lockout.

## Consequences

- Headless CLI and API deployments can enforce T3 step-up without extra client infrastructure.
- Pending integration work (not yet wired in `main`): a persistent `StepUpStore` with a restart-stable monotonic clock, `human-desk` persistence and lockout notices, human-only CLI enrollment (`factory stepup enroll`), and typed subject discrimination beyond `approvalId` for settings writes and privileged grants.

## Seam or foundational

**Foundational:** digest-bound single-use challenges, replay protection, monotonic lockout, fail-closed clock and store handling, and owner-session binding. **Seam:** the `step-up` port (ADR-0004), defaulting to `connector-stepup-local` (RFC 6238 TOTP + recovery codes) in v1 and swappable for WebAuthn connectors in later interactive clients without changing callers.

## How it's enforced and tested

- [Port conformance](../../packages/ports/src/step-up/conformance.ts) and [conformance tests](../../packages/connector-stepup-local/tests/conformance.test.ts) verify digest binding, racing calls, shared failure budgets, expiry and lockout, and reject defective connectors.
- [Connector tests](../../packages/connector-stepup-local/tests/step-up.test.ts) cover all six RFC 6238 SHA-1 vectors, the ±1 step window, cross-connector step replay, single-use recovery hashes, wall/monotonic clock anomalies, commit-failure rollback and secret-free output.
- [Domain machine tests](../../packages/domain-policy/tests/step-up.test.ts) and [settings-write tests](../../packages/domain-policy/tests/settings-write.test.ts) cover every `step_up_challenge` transition and proof binding to writes.
