---
kind: ports
name: ports
purpose: The contracts in front of every replaceable external product, one entry point per port, with conformance suites.
owner: core
imports: []
external: []
entries:
  - ./secret-store
  - ./secret-store/conformance
  - ./container-runtime
  - ./container-runtime/conformance
---

# ports (module)

The typed contracts the factory uses for any product a user might swap: trackers, code hosts, chat, knowledge stores, agent runtimes, decision models, container runtimes, secret stores and the rest. Each port has a conformance suite every connector must pass. It exists so a feature's value never depends on which product a project uses.

## Boundary

- **Owns:** port interfaces, their capability declarations, their error unions, their conformance suites.
- **Does not own:** any implementation (connectors), the choice of connector (apps register, settings bind).
- **May import:** nothing at run time; no runtime dependencies (C2). Each port is its own entry point, with no barrel. A conformance suite may use Node's built-in test modules: it is dev-only and runs only inside a connector's tests.

## Interface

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
  - Every fallible call returns `ContainerRuntimeResult<T>` over the closed `ContainerRuntimeError` union; `ContainerExit` reports exit codes and sticky `oomKillSeen` without signal names.
  - `transitionNetwork(state, event)` and `transitionContainer(state, event)` are pure state-transition functions for `NetworkState` and `ContainerState`, failing closed with `invalid_state`, `invalid_spec`, `policy_violation` or `not_found`.
- `./container-runtime/conformance`: `containerRuntimeConformance(label, open)` registers the black-box conformance suite every container-runtime connector must pass, given a factory for a fresh runtime fixture. It covers capabilities, live health and isolated-gateway readiness, isolated network lifecycle and in-use refusal (including stopped attachments), operation-ID reconciliation and duplicate-create refusal, sandbox and resource lifecycles with resource isolation and hardening read-back, fast stop right after start, immediate exit as `start_failed`, sandbox `logs` returning `unsupported`, exec out-of-memory attribution, harness config restoration across exec turns, confirmed exec cancellation, sliding-window output scanning (including split chunks and unavailable scan fail-closed), full ownership-scope refusal on every operation, authoritative orphan reaping, and diagnostic canary redaction.
- Other ports join as entries when the parts that need them land.

## State

none
