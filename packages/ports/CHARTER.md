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
  - ./code-host
  - ./code-host/conformance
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
- `./code-host`: the `CodeHost` effect port.
  - `capabilities()` declares the port, the connector, non-human service authentication, SHA-256 repository support, branch-protection verification support, and whether per-revision edit authorship is proven; `manifest()` returns the four effect declarations (`git_push`, `open_pr`, `update_pr`, and `merge` with `reach_floor: "project_active"`, `shipping: true`, and `absenceAuthoritativeAfter: "never"`); `health(repo?)` reports `ok` or `unavailable` naming no secret.
  - `render(req)` deterministically renders a pull request payload against a strict `Destination` and mandatory `proposerLabels`, rejects spoofed factory markers, strips remote images, raw HTML and external links for untrusted-and-sensitive content, and returns a canonical SHA-256 representation digest.
  - `liveFacts(target)` returns uncached `repo_visibility`, `audience`, `triggers_executor`, `integrations`, `ref_state`, `branch_protection`, `checks_on_head` and `pr_state`, failing closed to `unknown` whenever enumeration or access verification is incomplete.
  - `pushBranch(req)`, `openPr(req)`, `updatePr(req)` and `mergePr(req)` perform atomic compare-and-swap pushes (40-hex SHA-1 and 64-hex SHA-256), idempotent pull request creation keyed by `operationId`, precondition-checked pull request updates (`expectedPreviousRepresentationDigest`), and pre-checked merges (refusing co-author trailers and exploratory `poc/*` merges or protected-branch pull requests); `probeRef`, `probePr` and `probeMerge` return `CodeHostProbeOutcome` (`CodeHostProbeObservation` or `CodeHostProbeFailure { code, retryable, reason }`).
  - `getChecks`, `getPr`, `listPrReviews` and `listPrComments` read commit check summaries and pull request provenance with explicit `RevisionAuthorship` (`proven` or `unknown`); `verifyPocBranchProtection` audits required status-check protection for exploratory `poc/*` branches; `verifyWebhook` verifies host webhook authenticity in constant time and normalizes events without mutating state.
  - Errors belong to the `CodeHostError` union (`invalid_spec`, `policy_violation`, `auth_failed`, `permission_denied`, `not_found`, `conflict`, `precondition_failed`, `rate_limited`, `ambiguous`, `unavailable`, `webhook_invalid`, `unsupported`) and carry no secret value.
- `./code-host/conformance`: `codeHostConformance(label, open)` registers the black-box conformance suite every code-host connector must pass: capabilities and health, manifest floors and reach facts, deterministic `render` and untrusted-and-sensitive sanitization, atomic ref push (including stale non-null leases) and `probeRef`, exploratory `poc/*` refusal and protection audit, pull request lifecycle (stable `operationId` replay reconciliation, ambiguous historical match rejection, and `expectedPreviousRepresentationDigest` enforcement), pre-merge live-head/integrity checks, single-mutation merge replay and post-merge drift probes, fault-injected probe failures and lost write responses, uncached `liveFacts` and fail-closed authorship, host-neutral webhook verification, and zero secret leakage across output, every write/receipt, probes and errors.
- Other ports join as entries when the parts that need them land.

## State

none
