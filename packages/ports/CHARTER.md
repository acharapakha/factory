---
kind: ports
name: ports
purpose: The contracts in front of every replaceable external product, one entry point per port, with conformance suites.
owner: core
imports: []
external: []
entries:
  - ./attach-view
  - ./attach-view/conformance
  - ./step-up
  - ./step-up/conformance
  - ./secret-store
  - ./secret-store/conformance
  - ./container-runtime
  - ./container-runtime/conformance
  - ./worker-runtime
  - ./worker-runtime/conformance
---

# ports (module)

The typed contracts the factory uses for any product a user might swap: trackers, code hosts, chat, knowledge stores, agent runtimes, decision models, container runtimes, secret stores and the rest. Each port has a conformance suite every connector must pass. It exists so a feature's value never depends on which product a project uses.

## Boundary

- **Owns:** port interfaces, their capability declarations, their error unions, their conformance suites.
- **Does not own:** any implementation (connectors), the choice of connector (apps register, settings bind).
- **May import:** nothing at run time; no runtime dependencies (C2). Each port is its own entry point, with no barrel. A conformance suite may use Node's built-in test modules: it is dev-only and runs only inside a connector's tests.

## Interface

- `./attach-view` exposes `AttachView`. A host starts a private view, appends validated metadata and opens read-only terminals under a continuously verified grant. Handles are local. Close and stop are idempotent.
- `./attach-view/conformance` registers `attachViewConformance(label, open)` with synthetic grants and real terminals. It checks isolation, bounded display, input rejection, renewal and teardown.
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
- `./container-runtime`: the `ContainerRuntime` port for isolated agent sandboxes and project-scoped resource containers, plus pure lifecycle machines.
  - `capabilities()` declares the port, connector, isolation model (`oci_container` or `microvm`) and supported security controls (`isolatedGateway`, `selectivePathUnmask`, `seccomp`, `appArmor`, `exec`, `resourceContainers`); `health()` reports live engine and security readiness or `unavailable`.
  - Scoped operations require full `OwnershipScope` (`ContainerScope` for sandboxes and resources; `NetworkScope` for sandbox and resource networks) and safe identifiers (`SAFE_ID`), with operation-ID reconciliation (`reconcileNetwork`, `reconcileContainer`) and authoritative orphan cleanup (`listManaged`, `reapOrphans`).
  - `ContainerRuntime` covers image inspection, isolated network lifecycle (`createNetwork`, `inspectNetwork`, `connectNetwork`, `disconnectNetwork`, `removeNetwork`), separate `createSandbox` and `createResource` methods, `start`, streaming `exec` (with `OutputScanner` for exact secret blocking and confirmed `cancel`), `wait`, `stop`, `remove`, `inspect` and resource-only `logs`.
  - Every fallible call returns `ContainerRuntimeResult<T>` over the closed `ContainerRuntimeError` union; `ContainerExit` reports exit codes and sticky `oomKillSeen` without signal names, and `SCAN_UNAVAILABLE_REASON` provides the fixed text for `scan_unavailable.reason` so a scanner's raw unavailable reason never reaches an answer or error.
  - `transitionNetwork(state, event)` and `transitionContainer(state, event)` are pure state-transition functions for `NetworkState` and `ContainerState`, failing closed with `invalid_state`, `invalid_spec`, `policy_violation` or `not_found`.
- `./container-runtime/conformance`: `containerRuntimeConformance(label, open)` registers the black-box conformance suite every container-runtime connector must pass, given a factory for a fresh runtime fixture. It covers capabilities, live health and isolated-gateway readiness, isolated network lifecycle and in-use refusal (including stopped attachments), operation-ID reconciliation and duplicate-create refusal (including colliding joined-name scopes for networks and containers), sandbox and resource lifecycles with resource isolation, fixture-synchronized log readiness and hardening read-back (before and after start), fast stop right after start, immediate exit as `start_failed`, sandbox `logs` returning `unsupported`, exec out-of-memory attribution, harness config restoration across exec turns, confirmed exec cancellation, frame-driven sliding-window output scanning (every 2-frame split, 3-frame splits, stderr splits, secrets longer than fixed overlaps, over-window buffers, per-exec scanner overrides, and fixed-text `scan_unavailable` fail-closed), full ownership-scope refusal on every operation, authoritative orphan reaping (exact cutoff boundary and running protected containers staying running), lost-reply recovery (committed and uncommitted), and diagnostic canary redaction. What the suite does not prove:
  - Engine-specific kernel enforcement details (actual seccomp, AppArmor, cgroup or firewall rules beyond what the fixture's `verifyHardening` and `probeUpstreamDns` probes execute).
  - Live resource-limit enforcement under CPU, memory or PID pressure (only spec validation and OOM attribution via `triggerOom` are checked).
  - Concurrency races or daemon crash recovery beyond the injected single-operation faults.
  - Arbitrary live socket/pipe fragmentation, streaming backpressure, or incremental-flush latency (the suite verifies deterministic `emitFrames` boundaries and intact over-window delivery, not whether a connector streams incrementally vs buffering).
  - Secret redaction for encodings outside the checked canary forms, binary or non-UTF-8 byte splits across chunks, or leaks inside container images and persistent volumes.
  - Engine-specific name truncation or case-folding collisions outside the checked joined-name scope collisions.
  - Cross-instance or multi-host isolation (every case runs against a single connector instance).
- `./worker-runtime`: the `WorkerRuntime` port, one provider's agent run as a session, one turn at a time.
  - `RuntimeValues` names the wire values the port carries and does not define (project, assignment, fence, labels, references, request identity, account, quota, capability and probe projections, session reference). The feature and each connector bind them to the generated `contracts` types (`testkit` proves one binding); the port copies no schema.
  - `WorkerRuntime<V>`: `provider`, `capabilities()`, `health()` (`ready` or `unavailable` with a safe check ID), `probe(input)`, `start(spec)`, `resume(ref, spec)` and an optional `pollQuota(account)`. `start` and `resume` send nothing to the model.
  - `SessionHandle<V>`: `turn(input)` yields `RuntimeEvent`s, `interrupt(reason)` and `close()`. A handle takes one turn; a second `turn` fails closed; `interrupt` and `close` repeat harmlessly.
  - `RuntimeEvent`: `session.started` first, then `assistant.text`, paired `tool.requested` and `tool.completed`, `usage` (an unreported count is absent, never zero), `rate_limit_observed`, and exactly one terminal event last: `turn.completed`, `turn.limit` or `error`; a refusal before the session opens is a lone `turn.limit` or `error`. Details are fixed codes (`REASON_CODE`), never raw output.
  - `RuntimeFault(errorClass, reason)` is the only failure a method throws before streaming; classes are `transient`, `auth`, `adapter_incompatible` and `fatal`.
- `./worker-runtime/conformance`: `workerRuntimeConformance(label, open)` registers the suite every worker-runtime connector must pass, given a factory for a runtime over synthetic pipes (`ConformanceRuntime`: the runtime, a spec, a session reference, a turn input, `play(scenario)` to arm what the next launch delivers, `launches()`, `running()` for processes not yet stopped, `launchEntered()` so a case can act during a launch without sleeping). It covers event order and one terminal, frames split at every byte, a limit (before or after the session opens), a second result, a resume with another native ID, an unpaired tool result, denied and failed tool calls, deceptive text, an unknown frame, bytes that are not UTF-8, a truncated stream, a failed exit after a result, no launch on start or resume, a single-use handle, no turn after close, breaking out of the iteration, interrupt and close, cancel during launch, and provider, health and capabilities. `workerRuntimeCases(open)` gives the same cases one by one and `orderProblem(events)` the order check, so tests can show a faulty runtime fails. Size limits (a frame, a turn, standard error) are not covered here: their cases come with the first connector, which has the real decoder and pipes they measure.
- Other ports join as entries when the parts that need them land.

## State

none
