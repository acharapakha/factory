---
kind: ports
name: ports
purpose: The contracts in front of every replaceable external product, one entry point per port, with conformance suites.
owner: core
imports: []
external: []
entries:
  - ./step-up
  - ./step-up/conformance
  - ./secret-store
  - ./secret-store/conformance
---

# ports (module)

The typed contracts the factory uses for any product a user might swap: trackers, code hosts, chat, knowledge stores, agent runtimes, decision models, container runtimes, secret stores and the rest. Each port has a conformance suite every connector must pass. It exists so a feature's value never depends on which product a project uses.

## Boundary

- **Owns:** port interfaces, their capability declarations, their error unions, their conformance suites.
- **Does not own:** any implementation (connectors), the choice of connector (apps register, settings bind).
- **May import:** nothing at run time; no runtime dependencies (C2). Each port is its own entry point, with no barrel. A conformance suite may use Node's built-in test modules: it is dev-only and runs only inside a connector's tests.

## Interface

- `./step-up` exposes the `StepUp` port for one authenticated owner. `capabilities()` identifies the connector and `health()` checks readiness without changing owner state.
  - `challenge(approvalId, aggregateDigest)` returns a challenge ID on success. `verify(challengeId, code, expectedDigest)` returns a `StepUpRef` bound to that challenge, approval and digest. Both use `StepUpResult`. No answer or seed leaves the port.
  - Wrong answers, replays and digest mismatches count across all challenges. `attemptsLeft` reports the owner's remaining attempts. The fifth consecutive failure closes all challenges and locks the owner for fifteen minutes. Only that call signals an owner notice. Success or lock expiry resets the count.
  - Challenges expire after five minutes. Opening a challenge closes all expired challenges. A wall clock correction cannot extend a challenge or alter the lock duration. Issue and verification serialize across the owner. Only the winning answer spends a credential.
- `./step-up/conformance` exposes `stepUpConformance(label, open, { validCode, otherCode, seed })`. Each case gets a fresh binding with a controlled clock and two distinct valid answers. The suite checks races, read-only health and disclosure of either answer or the fixture seed in results, errors and output.
- `./secret-store`: the `SecretStore` port.
  - `capabilities()` declares the port, the connector and `atomicPut: true`; `health()` reports `ok` or `unavailable` with a reason that names no value.
  - `get(name)` returns the whole value as a `Secret`.
  - `put(name, value)` replaces the value atomically: a reader or a crash sees the old value or the new one, and racing calls leave exactly one of theirs.
  - `list()` returns every name, sorted, never a value.
  - Each returns a result whose error is the `SecretStoreError` union: `invalid_name`, `not_found`, `insecure`, `io`, `unsupported`. No error carries a value.
  - Names follow `SECRET_NAME`: lower-case segments joined by `/`, none empty, hidden, `.` or `..`. Names are not secret.
  - A `Secret` gives its value only through `reveal()` (bytes) and `revealText()`; `String()`, template literals and `util.inspect` print exactly `SECRET_PLACEHOLDER`, and `JSON.stringify` prints it as a JSON string.
  - The result type repeats kernel's `Result` shape, since ports have no runtime dependencies; a shared port result type is a later change.
- `./secret-store/conformance`: `secretStoreConformance(label, open)` registers the suite every secret-store connector must pass, given a factory for a fresh, empty store. It covers round trips, replacement, `not_found`, sorted name-only listing, the name grammar (including NUL, backslash and over-long names), racing puts, a get racing puts, exact placeholders, capabilities, health, and that no value leaks as text, hex, base64 or bytes into output, results or errors.
- Other ports join as entries when the parts that need them land.

## State

none
