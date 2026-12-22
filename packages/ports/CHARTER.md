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
---

# ports (module)

The typed contracts the factory uses for any product a user might swap: trackers, code hosts, chat, knowledge stores, agent runtimes, decision models, container runtimes, secret stores and the rest. Each port has a conformance suite every connector must pass. It exists so a feature's value never depends on which product a project uses.

## Boundary

- **Owns:** port interfaces, their capability declarations, their error unions, their conformance suites.
- **Does not own:** any implementation (connectors), the choice of connector (apps register, settings bind).
- **May import:** nothing at run time; no runtime dependencies (C2). Each port is its own entry point, with no barrel. A conformance suite may use Node's built-in test modules: it is dev-only and runs only inside a connector's tests.

## Interface

- `./secret-store`: the `SecretStore` port.
  - `get(name)` returns the whole value as a `Secret`.
  - `put(name, value)` replaces the value atomically: a reader or a crash sees the old value or the new one, and racing calls leave exactly one of theirs.
  - `list()` returns every name, sorted, never a value.
  - Each returns a result whose error is the `SecretStoreError` union: `invalid_name`, `not_found`, `insecure`, `io`, `unsupported`. No error carries a value.
  - Names follow `SECRET_NAME`: lower-case segments joined by `/`, none empty, hidden, `.` or `..`. Names are not secret.
  - A `Secret` gives its value only through `reveal()` (bytes) and `revealText()`; `toString`, `toJSON` and `util.inspect` print a placeholder.
- `./secret-store/conformance`: `secretStoreConformance(label, open)` registers the suite every secret-store connector must pass, given a factory for a fresh, empty store.
- Other ports join as entries when the parts that need them land.

## State

none
