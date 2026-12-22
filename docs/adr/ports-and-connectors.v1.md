---
id: ADR-0004
feature: ports-and-connectors
version: 1
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: null
related: [ADR-0001, ADR-0002, ADR-0007, ADR-0013, ADR-0015]
knowledge_links: []
---

# ADR-0004: One `ports` package with seventeen ports; connectors chosen per project

Source: architecture review, 2026-12.

## Context

The factory talks to trackers, code hosts, model CLIs, containers, secret stores and more. Each must be swappable by configuration, per project, without touching features. A seam with only one possible implementation is cost without benefit, so not every dependency gets a port.

## Decision

**One `ports` package**, one entry point per port, no runtime dependencies, no barrel; deep imports fail. Each port has a conformance suite under a dev-only `conformance` entry.

**Seventeen ports and their v1 connectors:**

| Port                    | v1 connector                                                     | Notes                                                    |
| ----------------------- | ---------------------------------------------------------------- | -------------------------------------------------------- |
| `work-source`           | `connector-linear`                                               | effect port                                              |
| `code-host`             | `connector-github`                                               | effect port                                              |
| `comms`                 | `connector-comms-cli`                                            | effect port                                              |
| `deployment`            | `connector-deploy-supervisor` (the factory's own target)         | effect port; project targets are separate connectors     |
| `knowledge`             | `connector-knowledge-git`                                        |                                                          |
| `worker-runtime`        | `connector-runtime-claude`, `-codex`, `-agy`                     | includes `probe()` and optional `pollQuota()` (ADR-0007) |
| `decision-backend`      | `connector-decision-local`; `connector-decision-openai` disabled | no feature                                               |
| `container-runtime`     | `connector-container-docker`                                     |                                                          |
| `secret-store`          | `connector-secrets-file`                                         |                                                          |
| `step-up`               | `connector-stepup-local`                                         | high-tier identity confirmation                          |
| `lease-store`           | `connector-lease-postgres`                                       |                                                          |
| `resource-provider`     | per resource kind, added with the first resource                 | reset hooks                                              |
| `workspace`             | `connector-workspace-clone`                                      |                                                          |
| `artifact-store`        | `connector-artifacts-fs`                                         | one root per project                                     |
| `evaluation`            | `connector-eval-isolated`                                        | runtime code; fixtures stay in protected `evals/`        |
| `artifact-distribution` | `connector-artifacts-oci`                                        |                                                          |
| `attach-view`           | `connector-attach-tmux`                                          |                                                          |

That is nineteen connectors.

**Effect ports, and only they, carry two more required operations**: `render(destination, body)` and `liveFacts(target)`. The four effect ports are `work-source`, `code-host`, `comms` and `deployment`. The broker uses the operations to render content for a destination and to check `reach` against live facts at dispatch (ADR-0013). No other port or connector implements them.

**Not ports:**

- Secret scanning is the `platform-scan` module: deterministic, one implementation, used at every scan point.
- The credential probe is `WorkerRuntime.probe()`.
- Rendering is the effect-port operation above.
- The message store is plain tables through `platform-db`: no connector could join the checkpoint transaction.
- There is no separate quota probe; adapters poll through `WorkerRuntime.pollQuota()`.

**Five platform modules** are used directly, not behind ports: `platform-db` (Postgres through Kysely), `platform-bus` (NATS, wake-ups only), `platform-temporal`, `platform-otel`, `platform-scan`.

**Choosing a connector.**

- Apps register the set of available connectors per port.
- A feature receives `ConnectorResolver<P>`: `resolve(project) → Result<P, "no_binding" | "connector_disabled">`.
- The project's settings choose the instance, so two projects can run the same ticket against different trackers.
- A new provider adapter is a new `connector-runtime-<x>` package plus one registration line.

## Alternatives considered

- **Separate `SecretScanner`, `CredentialProbe` and `Renderer` ports.** Rejected: a seam with no second connector. Each became a module, a `WorkerRuntime` method, or an effect-port operation.
- **A message-store port.** Rejected: messages are published inside the fenced checkpoint transaction, which no external connector could join.
- **A separate quota-probe port.** Folded into `WorkerRuntime.pollQuota()`.
- **No deployment port in v1.** Rejected: the promotion design needs a deployment target, so the factory's own target gets `connector-deploy-supervisor`.
- **Evaluation as dev-only tooling.** Rejected: evaluation runs at runtime during promotion, so it is a port with a connector.
- Recorded alternatives per port: a local tracker, local git, web, phone or chat comms, a Notion knowledge connector, OS keychain secrets, object storage, a lease workflow, and a worktree with equivalent metadata isolation.

## Consequences

- Features never see a vendor SDK; only connectors and platform modules do.
- A misconfigured project fails closed with `no_binding` or `connector_disabled`, not with a default connector.
- The decision-model fallback to a hosted provider exists in code but stays disabled.

## Seam or foundational

Each port is a seam: its default is the v1 connector above, and configuration swaps it per project. The rule that features reach outside systems only through ports, and the effect-port operations `render` and `liveFacts`, are foundational.

## How it's enforced and tested

- Boundary checks (ADR-0002): no feature imports a connector; a connector imports only its own port; deep imports into `ports` fail; `ports` has empty runtime `dependencies`.
- Every port has a conformance suite; each connector runs its port's suite. Only the four effect-port suites also check `render` and `liveFacts`.
