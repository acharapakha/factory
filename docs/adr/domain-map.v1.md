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

Source: architecture review, 2026-12.

## Context

Many agents change one TypeScript monorepo in parallel. Without fixed unit kinds and import rules, logic leaks across use cases, workflows pick up I/O, and the runner that executes agent turns ends up holding database credentials. The rules must be mechanical, so a tool can check them.

## Decision

**Unit kinds.** Every package has one kind, shown by its name prefix: `kernel`, `contracts`, `domain-<name>`, `ports`, `connector-<name>`, `platform-<name>`, `feature-<name>`, `pack-<name>`, `apps/<name>`, `tooling-<name>`, `testkit`. Each unit has a `CHARTER.md`; its front matter is the only source of the unit's boundary rules.

**Import matrix (the rules with their own checks).**

- No domain imports another domain, type-only imports included.
- No feature imports another feature, type-only included. Features coordinate only through contracts.
- No feature imports a connector. A feature receives a `ConnectorResolver<Port>` from its app.
- A workflow zone never imports activities, ports, connectors or platform modules.
- Apps never import a domain. Client apps import `contracts` only.
- `contracts` may hold runtime code (generated standalone validators, because every boundary validates at runtime). `ports` holds no runtime code: interfaces plus conformance suites.

**Fourteen domains**, all pure (no I/O, Temporal, SQL, clock or randomness except through `kernel`): `work`, `runs`, `channel`, `ledger`, `settings`, `policy`, `leases`, `capacity`, `decisions`, `handover`, `usage`, `releases`, `knowledge`, `effects`. `effects` holds the operation, step and receipt reducers that several features share.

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

**The one multi-feature write.** The turn checkpoint is a single control activity, `session.commitTurn.v1`. It is the only unit with a declared `tables.co_writes` exception, over five tables: `deliveries`, `messages`, `staged_messages`, `asks`, `spawn_intents`. A generated type confines that write to one module. Turn reservation (`session.reserveTurn.v1`) and abandonment (`session.abandonTurn.v1`) write only `turns`, which `session` owns; `messaging` marks the staged rows of an abandoned turn in its own write. The checkpoint itself is the planned ADR `turn-checkpoint`.

**Names.** Activities, signals and Updates are named `family.operation.v1`; the contract catalogue (ADR-0010) owns the final names. Resolved ones used here: `session.reserveTurn`, `session.abandonTurn`, `session.recordAssembly`, `messaging.present`, `messaging.scanMailbox`, `humanDesk.observeStep` (the only emitter of `external.observed`), and the plural `releases.*` family for every release and promotion activity. The outbox kinds are `wake` and `dispatch`.

**Seven apps**: six server (`api`, `worker`, `runner`, `proxy`, `migrate`, `supervisor`) and one client (`cli`). Server apps register and bind only.

## Alternatives considered

- **A generic `operations` feature.** Rejected: promotion, recovery and accounting change for different reasons, have different callers, and two own a workflow. Split into three features.
- **`effects` inside `work` or `policy`.** Rejected: in `work` it would teach `work` about external systems; in `policy` it would mix authority with observation.
- **`messaging` owns the checkpoint.** Rejected: it would move turn facts into `messaging`. `messaging` keeps staging, addressing, delivery and the mailbox scan; the checkpoint applies `domain-channel` transitions, not rules of its own.
- **A Temporal client in `apps/api` behind an authorizer.** Rejected: an `api` zone importing Temporal. A handler commits a command receipt and an outbox `dispatch` row; the worker's relay issues the Update (planned ADR `command-dispatch`).
- **A port per concern** (secret scanner, credential probe, renderer, message store, quota probe). Folded away; see ADR-0004.

## Consequences

- Domains test as pure functions; features are black boxes behind their entry points; cross-feature coordination costs a contract, by intent.
- The checkpoint is a deliberate, single, checked exception, not a precedent.
- Counts are part of the design: adding a domain or feature is a charter change through owner review.

## Seam or foundational

Foundational. Unit kinds, the import matrix, the fourteen domains, the seventeen features, the four entry points and the single co-write are hard to reverse; everything else is built on them.

## How it's enforced and tested

- The boundary checks of ADR-0002 enforce every rule above, each with a negative fixture (for example `fx-domain-to-domain`, `fx-type-only-feature`, `fx-host-activity-db`, `fx-second-cowrite`).
- Charters are protected paths: agents may propose a boundary change, never merge one.
- UNVERIFIED: the pipeline workflow zone needs `domain-work`, at most `domain-effects` as a second domain, and zero ports. Settled by building the pipeline's reducer paths for five reference scenarios, recovery included, and running the boundary checks on the same declarations.
