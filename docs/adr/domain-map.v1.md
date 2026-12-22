---
id: ADR-0001
feature: domain-map
version: 1
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: null
related: [ADR-0002, ADR-0003, ADR-0004]
knowledge_links: []
---

# ADR-0001: Fourteen pure domains, seventeen features, and a host/control split

Source: the factory architecture review — final design for area A1 (§2–4) and the review verdict.

## Context

The factory is one TypeScript monorepo that many agents change in parallel. Without fixed unit kinds and import rules, logic leaks across use cases, workflows pick up I/O, and the runner that executes agent turns ends up holding database credentials. The rules must be mechanical, so a tool can check them.

## Decision

**Unit kinds.** Every package has one kind, shown by its name prefix: `kernel`, `contracts`, `domain-<name>`, `ports`, `connector-<name>`, `platform-<name>`, `feature-<name>`, `pack-<name>`, `apps/<name>`, `tooling-<name>`, `testkit`. Each unit has a `CHARTER.md`; its front matter is the only source of the unit's boundary rules.

**Import matrix (the rules with their own checks).**

- No domain imports another domain, type-only imports included.
- No feature imports another feature, type-only included. Features coordinate only through contracts.
- No feature imports a connector. A feature receives a `ConnectorResolver<Port>` from its app.
- A workflow zone never imports activities, ports, connectors or platform modules.
- Apps never import a domain. Client apps import `contracts` only.
- `contracts` may hold runtime code (generated standalone validators, because every boundary validates at runtime). `ports` holds no runtime code: interfaces plus conformance suites.

**Fourteen domains**, all pure (no I/O, Temporal, SQL, clock or randomness except through `kernel`): `work`, `runs`, `channel`, `ledger`, `settings`, `policy`, `leases`, `capacity`, `decisions`, `handover`, `usage`, `releases`, `knowledge`, `effects`. `effects` holds the operation, step and receipt reducers, shared by several features; inside `work` it would teach `work` about external systems, inside `policy` it would mix authority with observation.

**Seventeen features**, one use case each: `intake`, `pipeline`, `session`, `scheduling`, `messaging`, `check-in`, `human-desk`, `ship`, `broker`, `resources`, `context`, `promotion`, `recovery`, `accounting`, `remediation`, `settings`, `gateway`.

- `broker` is the only effect executor. The supervisor's pre-approved recovery plan is the one exception.
- `decision-backend` is a port with no feature; `ship`, `check-in` and `intake` each resolve it.

**Four entry points per feature**, each its own lint zone:

| Entry                  | Runs in                                         | May not use                                                 |
| ---------------------- | ----------------------------------------------- | ----------------------------------------------------------- |
| `workflows`            | Temporal workflow sandbox                       | any I/O, port, connector, platform module                   |
| `activities` (control) | `apps/worker`                                   | — (declared domains, ports, platform modules)               |
| `activities/host`      | `apps/runner`                                   | `platform-db`: the runner holds **no database credentials** |
| `api`                  | a non-worker app (`api`, `proxy`, `supervisor`) | `platform-temporal`: no API handler holds a Temporal client |

**The one multi-feature write.** The turn checkpoint is a single control activity, `session.commitTurn.v1`. It is the only unit with a declared `tables.co_writes` exception, over five tables: `deliveries`, `messages`, `staged_messages`, `asks`, `spawn_intents`. A generated type confines that write to one module. Its turn reservation activity is `session.reserveTurn.v1`; the checkpoint itself is the planned ADR `turn-checkpoint`.

**Names.** Activities, signals and Updates are named `family.operation.v1`. The contracts area owns the final names. This ADR uses the resolved ones: `session.reserveTurn`, the plural `releases.*` family for release resolution, `session.recordAssembly`, and `messaging.present` in the `messaging` row. The outbox kind that only wakes a consumer is `wake`.

**Seven apps**: six server (`api`, `worker`, `runner`, `proxy`, `migrate`, `supervisor`) and one client (`cli`). Server apps register and bind only.

## Alternatives considered

- **A generic `operations` feature.** Rejected: promotion, recovery and accounting change for different reasons, have different callers, and two own a workflow. Split into three features.
- **`effects` inside `work` or `policy`.** Rejected, see above. A panel member argued for a separate domain from the effect lifecycle's own invariants; the review agreed.
- **`messaging` owns the checkpoint.** Rejected: it would move turn facts into `messaging`. `messaging` keeps staging, addressing, delivery and the mailbox scan; the checkpoint applies `domain-channel` transitions, not rules of its own.
- **A Temporal client in `apps/api` behind an authorizer.** Rejected: an `api` zone importing Temporal. Commands go through a receipt plus an outbox row instead (planned ADR `command-dispatch`).
- **A `projects` feature beside `settings`.** Renamed to `settings`; project onboarding stays inside it.
- **Port per concern (`SecretScanner`, `CredentialProbe`, `Renderer`, a message store, a quota probe).** Folded away; see ADR-0004.

## Consequences

- Each domain is testable as pure functions; each feature is a black box behind its entry points.
- Cross-feature coordination costs a contract. That is the intent.
- The checkpoint is a deliberate, single, checked exception, not a precedent.
- Counts are part of the design: adding a domain or feature is a charter change through owner review.

## Seam or foundational

Foundational. Unit kinds, the import matrix, the fourteen domains, the seventeen features, the four entry points and the single co-write are hard to reverse; everything else is built on them.

## How it's enforced and tested

- The eleven boundary checks of ADR-0002 enforce every rule above, each with a negative fixture: for example `fx-domain-to-domain`, `fx-type-only-feature`, `fx-host-activity-db`, `fx-api-imports-temporal`, `fx-second-cowrite`, `fx-cowrite-table-drift`, `fx-cowrite-type-elsewhere`.
- Charters are protected paths: agents may propose a boundary change, never merge one.
- UNVERIFIED: the pipeline workflow zone needs one domain (`work`), at most a second (`effects`), and zero ports. Settled by building the pipeline with reducer paths for five reference scenarios, recovery paths included, and running the boundary checks with the same declarations.
