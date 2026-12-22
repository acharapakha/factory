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

High-risk approvals (ADR-0029) and privileged settings writes (ADR-0009, ADR-0026) require T3 step-up on a headless host with no interactive prompt or hardware token. Step-up must bind each confirmation to one digest in the owner's session, prevent replay and brute force, and allow interactive authenticators later.

## Decision

**Port.** Confirmation sits behind the [`step-up` port](../../packages/ports/src/step-up/index.ts) (ADR-0004): `challenge(approvalId, aggregateDigest)` opens a digest-bound challenge and `verify(challengeId, code, expectedDigest)` returns a `StepUpRef` (`totp` with `timeStep`, or `recovery`) or `StepUpError`. On a pending challenge with attempts remaining, wrong digests, replayed credentials and wrong codes return `invalid_code` (the fifth failure returns `locked`; a closed challenge returns `challenge_closed`).

**Authority and domain state.** The connector is the only authority for attempts, spent codes, lockout and the lock notice. [`domain-policy`](../../packages/domain-policy/src/step-up.ts) owns [`step_up_challenge`](../../packages/domain-policy/machines/step_up_challenge.machine.json), which records the connector's committed outcome, binds the method-tagged proof (`totp` or `recovery`) to its `approvalId` and `aggregateDigest`, and rejects codes in any final state as `challenge_closed`.

**v1 headless connector.** [`connector-stepup-local`](../../packages/connector-stepup-local/src/index.ts) verifies one-time codes locally with no local user presence:

- **TOTP (RFC 6238):** six ASCII digits, HMAC-SHA-1, 30-second step, checking previous, current and next steps using `timingSafeEqual` per comparison. Ambiguous multi-step matches fail. Each matched step is spent across all challenges for that owner.
- **Recovery codes:** non-6-digit answers are SHA-256 hashed and checked against stored lower-case hex hashes using `timingSafeEqual` per comparison; each hash is single-use.
- **Clocks, lockout and atomicity:** challenges expire after 5 minutes on wall or monotonic time. Five consecutive failures across challenges clear pending challenges and lock issue and verification for 15 monotonic minutes (`notifyOwner: true` only on the locking call). Wall-clock regression clears pending challenges and rebases wall time while keeping failures, lock state and spent credentials. Invalid clocks, monotonic regression and storage failures fail closed. Every call runs in one serialized per-owner `StepUpStore.transact` that also commits failed attempts.
- **Boundary and confidentiality:** a code alone authorizes nothing; callers must authenticate the owner session, verify the subject is open and supply the expected digest (`scopeDigest` or `writeDigest`). Agents hold no owner session and never receive codes. No call logs or returns a seed, code or recovery hash.

## Alternatives considered

- **OS biometric or local-presence prompt.** Rejected for v1: unusable on a headless host.
- **Unbound TOTP code without a challenge digest.** Rejected: replayable against another approval or modified payload.
- **Wall-clock-only lockout.** Rejected: NTP or clock shifts could shorten or extend the 15-minute lockout.

## Consequences

- Headless CLI and API deployments can enforce T3 step-up without extra client infrastructure.
- Pending work (not yet wired in `main`): aligning `domain-policy` (which does not yet record committed, method-tagged connector outcomes); late-answer evidence recording; caller wiring for session and subject checks, challenge cancellation and default connector selection; persistent `StepUpStore` with a restart-stable monotonic clock; `human-desk` persistence and lockout notices; CLI enrollment (`factory stepup enroll`); and typed subject discrimination beyond `approvalId`.

## Seam or foundational

**Foundational:** digest-bound single-use challenges, replay protection, monotonic lockout, fail-closed clocks/store, and owner-session binding. **Seam:** the `step-up` port (ADR-0004), with `connector-stepup-local` as the v1 default (selection pending) and WebAuthn swappable later without changing callers.

## How it's enforced and tested

- [Port conformance](../../packages/ports/src/step-up/conformance.ts) and [conformance tests](../../packages/connector-stepup-local/tests/conformance.test.ts) check digest binding, racing calls, shared failure budgets, expiry, lockout and defective connectors.
- [Connector tests](../../packages/connector-stepup-local/tests/step-up.test.ts) cover the six RFC 6238 SHA-1 vectors, ±1 step window, cross-connector replay, single-use recovery hashes, clock anomalies, commit-failure rollback and secret-free output.
- [Domain machine tests](../../packages/domain-policy/tests/step-up.test.ts) and [settings-write tests](../../packages/domain-policy/tests/settings-write.test.ts) cover current `step_up_challenge` transitions and write proof binding.
