# Architecture decision records

Each ADR records one architecture decision for the factory: its context, the decision, the alternatives the review rejected and why, its consequences, and how it is enforced and tested.

## Conventions

- **File name:** `<feature-slug>.v<N>.md`. Each ADR is named after its feature. A change to a decision is a new version in a new file; the old file is marked `superseded` and links forward through `superseded_by`.
- **Front matter:** `id`, `feature`, `version`, `status`, `date`, `repos`, `supersedes`, `superseded_by`, `related`, `knowledge_links`.
- **IDs** (`ADR-NNNN`) are unique and never reused.
- **Seam or foundational:** every ADR says which it is. A _foundational_ decision is hard to reverse and other parts build on it. A _seam_ is a contract plus a default, swappable by configuration.

## Index

| ID       | Feature                                                              | Status   | Decision                                                                                                                                     |
| -------- | -------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| ADR-0001 | [domain-map](domain-map.v1.md)                                       | accepted | Fourteen pure domains, seventeen features, four entry points per feature, and one declared multi-feature write                               |
| ADR-0002 | [boundary-enforcement](boundary-enforcement.v1.md)                   | accepted | Eleven deterministic boundary checks: ten in the `boundaries` CI job, purity (C4) in `lint`; each negative fixture fails its own check alone |
| ADR-0003 | [workflow-packaging](workflow-packaging.v1.md)                       | accepted | Workflows live in a `workflows/` entry point of their owning feature; a sibling package is the fallback                                      |
| ADR-0004 | [ports-and-connectors](ports-and-connectors.v1.md)                   | accepted | One `ports` package with seventeen ports; connectors chosen per project; effect ports carry `render` and `liveFacts`                         |
| ADR-0005 | [run-fencing](run-fencing.v1.md)                                     | accepted | One fence row per run, checked under a share lock, bumped by a blocking update; stale writers get `attempt_superseded`                       |
| ADR-0006 | [runtime-pinning](runtime-pinning.v1.md)                             | accepted | Pin the item at admission and select the runtime once per stage traversal; per-session selection is the alternative                          |
| ADR-0007 | [worker-runtime](worker-runtime.v1.md)                               | accepted | Every provider CLI sits behind one capability-declared `WorkerRuntime` port and speaks its structured protocol                               |
| ADR-0008 | [harness-home-isolation](harness-home-isolation.v1.md)               | accepted | One harness home per assignment, mounted alone beside the workspace                                                                          |
| ADR-0009 | [settings-apply](settings-apply.v1.md)                               | accepted | Immutable settings snapshots; tightening applies live, loosening waits for a boundary                                                        |
| ADR-0010 | [contract-authoring](contract-authoring.v1.md)                       | accepted | JSON Schema 2020-12 authored directly, referenced by OpenAPI 3.1 and AsyncAPI 3; shared wire conventions                                     |
| ADR-0011 | [contract-versioning](contract-versioning.v1.md)                     | accepted | Semantic versioning with explicit major triggers, a consumer inventory and pure historical readers                                           |
| ADR-0012 | [taint-labels](taint-labels.v1.md)                                   | accepted | Two monotonic labels, untrusted and sensitive, that never clear; accepted revisions record integrity decisions                               |
| ADR-0013 | [reach-and-effects](reach-and-effects.v1.md)                         | accepted | Every effect class declares reach, shipping and caller-controlled fields; reach is computed from live facts                                  |
| ADR-0014 | [sensitive-research](sensitive-research.v1.md)                       | accepted | A sensitive question reaches the web only after internal research and a reviewed release to a fresh researcher                               |
| ADR-0015 | [credential-isolation](credential-isolation.v1.md)                   | accepted | Adapters are enabled only after a negative credential-access probe; any readable-token exception is off by default                           |
| ADR-0016 | [promotion-and-rollout](promotion-and-rollout.v1.md)                 | accepted | Each release is an immutable manifest promoted by one workflow, under one rollout rule; only promotion commits the selection                 |
| ADR-0017 | [revocation-and-recovery](revocation-and-recovery.v1.md)             | accepted | Revocation overrides every pin; rollback restores the recorded predecessor; the supervisor runs only a pre-approved plan                     |
| ADR-0018 | [project-isolation](project-isolation.v1.md)                         | accepted | Project scope is enforced at every layer, fail-closed, and proven by an isolation suite                                                      |
| ADR-0019 | [instance-tenant](instance-tenant.v1.md)                             | accepted | Content with no project lives in the reserved tenant `_instance`; global tables are content-free                                             |
| ADR-0020 | [observability-without-content](observability-without-content.v1.md) | accepted | Telemetry carries identities on every signal and never carries content                                                                       |

## Planned

These decisions are designed and will be recorded in a later batch: `temporal-lifecycle`, `turn-checkpoint`, `effect-operations`, `message-custody`, `settings-layers`, `privileged-settings`, `command-dispatch`, `mcp-catalogue`, `authorization-and-approvals`, `policy-outage-cache`, `tainted-ship-order`, `evidence-write-path`.
