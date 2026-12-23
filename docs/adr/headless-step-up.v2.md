---
id: ADR-0037
feature: headless-step-up
version: 2
status: proposed
date: 2026-12-22
repos: [factory]
supersedes: headless-step-up.v1.md
superseded_by: null
related: [ADR-0004, ADR-0009, ADR-0026, ADR-0029]
knowledge_links: []
---

# ADR-0037: A T3 approval answers a digest-bound challenge, with a local one-time code or, if the owner wants none, with a yes

Source: security design and implementation, 2026-12.

## What changed from v1

The owner may switch the code off for merges. The challenge stays, and its answer is then the word yes. The gaps that v1 listed as pending and that are closed since are no longer listed.

## Context

High-risk approvals (ADR-0029) and privileged settings writes (ADR-0009, ADR-0026) require T3 step-up on a headless host with no interactive prompt or hardware token. Step-up must bind each confirmation to one digest in the owner's session, prevent replay and brute force, and allow interactive authenticators later.

A factory that runs on its owner's own machine, for one person, gains little from a code: the owner confirms each merge a moment after reading it. The owner decided that a plain yes is enough there and that any program with their login may give it.

## Decision

**Port.** Confirmation sits behind the [`step-up` port](../../packages/ports/src/step-up/index.ts) (ADR-0004): `challenge(approvalId, aggregateDigest)` opens a digest-bound challenge and `verify(challengeId, code, expectedDigest)` returns a `StepUpRef` (`totp` with `timeStep`, `recovery` or `yes`) or `StepUpError`. On a pending challenge with attempts remaining, wrong digests, replayed credentials and wrong codes return `invalid_code` (the fifth failure returns `locked`; a closed challenge returns `challenge_closed`).

**Authority and domain state.** The connector is the only authority for attempts, spent codes, lockout and the lock notice. [`domain-policy`](../../packages/domain/policy/src/step-up.ts) owns [`step_up_challenge`](../../packages/domain/policy/machines/step_up_challenge.machine.json), which records the connector's committed outcome, binds the method-tagged proof (`totp`, `recovery` or `yes`) to its `approvalId` and `aggregateDigest`, and rejects codes in any final state as `challenge_closed`.

**One line decides.** `approvalCode: true | false` in the project file says whether approving a merge needs a code.

- Only an explicit `false` switches the code off. Without the line a code is needed, because an existing factory must not get weaker without its owner's word. The example file states `false`, so a new factory needs no authenticator.
- A missing, deleted or unreadable secret never switches it off. If the line asks for a code that isn't ready, the start fails and says what to do.
- Each start passes the value to the API as `FACTORY_APPROVAL_CODE`. The project stores nothing of it, so the owner can change it at any start, also while a ticket is open.
- Anything but a merge gate still needs a code: another approval, or a protected setting. The domain refuses a `yes` unless its caller names a gate.

**A yes in place of a code.** The same connector issues the same challenge, bound to the approval, its digest and the session, for one use within five minutes. The answer is exactly `yes`.

- A wrong answer isn't counted, as there is nothing to guess. A lock from earlier wrong codes neither stops a yes nor ends with one.
- The checks around it don't change: the owner's own login, not a delegated one; the digest that was shown; an approval that is still pending. A run's token is no login of this service, so an agent of the factory can't approve.
- The proof is stored as `yes`, and the ledger says `confirmed by a yes without a code`. That is what is known: a program with the owner's login can have given it.
- `GetApprovalQuestion` tells a client how the open challenge is answered. The published `GetApprovalChallenge` can only name a code, so it refuses here.
- The terminal program asks for a typed yes under the card. Without a terminal, `--yes <digest>` names what it approves, so a script can't approve a change it has not seen.
- The API then starts only on `127.0.0.1` or `::1`. It takes no name, because a name can lead to any address. It can't see a tunnel or a proxy that forwards to that address. Whoever sets one up opens approvals to everybody who has the login.

**Headless connector.** [`connector-stepup-local`](../../packages/connectors/stepup-local/src/index.ts) verifies one-time codes locally with no local user presence:

- **TOTP (RFC 6238):** six ASCII digits, HMAC-SHA-1, 30-second step, checking previous, current and next steps using `timingSafeEqual` per comparison. Ambiguous multi-step matches fail. Each matched step is spent across all challenges for that owner.
- **Recovery codes:** non-6-digit answers are SHA-256 hashed and checked against stored lower-case hex hashes using `timingSafeEqual` per comparison; each hash is single-use.
- **Clocks, lockout and atomicity:** challenges expire after 5 minutes on wall or monotonic time. Five consecutive failures across challenges clear pending challenges and lock issue and verification for 15 monotonic minutes (`notifyOwner: true` only on the locking call). Wall-clock regression clears pending challenges and rebases wall time while keeping failures, lock state and spent credentials. Invalid clocks, monotonic regression and storage failures fail closed. Every call runs in one serialized per-owner `StepUpStore.transact` that also commits failed attempts.
- **Boundary and confidentiality:** a code alone authorizes nothing; callers must authenticate the owner session, verify the subject is open and supply the expected digest (`scopeDigest` or `writeDigest`). Agents hold no owner session and never receive codes. No call logs or returns a seed, code or recovery hash.

## Alternatives considered

- **OS biometric or local-presence prompt.** Rejected for v1: unusable on a headless host.
- **Unbound TOTP code without a challenge digest.** Rejected: replayable against another approval or modified payload.
- **Wall-clock-only lockout.** Rejected: NTP or clock shifts could shorten or extend the 15-minute lockout.

- **No challenge when the code is off.** Rejected: the digest, the single use and the expiry would need a second implementation.
- **No code when none is set up.** Rejected: whoever deletes a file would then weaken the approval, and nobody would notice.
- **A bare `--yes`.** Rejected: it approves whatever waits at that moment.

## Consequences

- With the code off, whoever can use the owner's login can merge. The login and the machine are then the only protection.

- Headless CLI and API deployments can enforce T3 step-up without extra client infrastructure.
- Pending work: evidence of late answers, the notice to the owner after a lock, and proofs for anything but an approval.

## Seam or foundational

**Foundational:** digest-bound single-use challenges, replay protection, monotonic lockout, fail-closed clocks/store, and owner-session binding. **Seam:** the `step-up` port (ADR-0004), with `connector-stepup-local` as the default and WebAuthn swappable later without changing callers.

## How it's enforced and tested

- [Port conformance](../../packages/ports/src/step-up/conformance.ts) and [conformance tests](../../packages/connectors/stepup-local/tests/conformance.test.ts) check digest binding, racing calls, shared failure budgets, expiry, lockout and defective connectors.
- [Connector tests](../../packages/connectors/stepup-local/tests/step-up.test.ts) cover the six RFC 6238 SHA-1 vectors, ±1 step window, cross-connector replay, single-use recovery hashes, clock anomalies, commit-failure rollback, secret-free output, and a yes that answers its own challenge once, also during a lock.
- [Domain machine tests](../../packages/domain/policy/tests/step-up.test.ts) and [settings-write tests](../../packages/domain/policy/tests/settings-write.test.ts) cover current `step_up_challenge` transitions and write proof binding.
- [API proofs on PostgreSQL](../../apps/api/tests/approvals.postgres.ts) approve with a code and with a yes. With the code off they refuse a run's own token, a delegated login, another digest, a second use and an expired challenge.
- [Start tests](../../apps/api/tests/mcp.test.ts) and [launcher tests](../../deploy/local/test/factory.test.ts) check what each value of the line does.
