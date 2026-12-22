---
id: ADR-0001
feature: domain-map
version: 2
status: proposed
date: 2026-12-22
repos: [factory]
supersedes: domain-map.v1.md
superseded_by: null
related: [ADR-0002, ADR-0003, ADR-0004, ADR-0033]
knowledge_links: []
---

# ADR-0001: A unit is a folder with a charter, and ten packages hold them

## Context

[v1](domain-map.v1.md) gives every unit a package of its own. Most units are small: a domain is often a few hundred lines with the same two dependencies as every other domain. A package adds a manifest, a TypeScript config, an install folder and a CI job to each, and the count grows with every feature. What keeps agents apart is the charter and the check that reads it, not the package.

## Decision

Keep v1's unit kinds, import matrix, domains, features, entry points and single co-write. Change where a unit lives: a **unit is a folder with a `CHARTER.md`**, and a package holds one or more units.

| Package       | Units                                                            |
| ------------- | ---------------------------------------------------------------- |
| `contracts`   | `contracts`, and the kernel in `contracts/kernel`                |
| `domain`      | every domain, `domain/<name>`                                    |
| `ports`       | `ports`                                                          |
| `features`    | every feature, `features/<name>`, each with its own entry points |
| `connectors`  | every connector, `connectors/<name>`                             |
| `platform-db` | `platform-db`, alone                                             |
| `platform`    | every other platform module, `platform/<name>`                   |
| `packs`       | every pack, `packs/pack-<name>`                                  |
| `tooling`     | every development tool, `tooling/<name>`                         |
| `testkit`     | `testkit`                                                        |

Apps stay one package each.

- **Names.** A unit keeps its name in charters, registries and findings: `domain-work` is the folder `packages/domain/work`. Code imports it through its package's `exports`, as `@acharapakha/factory-domain/work`, also from another unit of the same package. The package names follow ADR-0033.
- **Reached only through entry points.** `exports` lists each unit's entries under its folder name. A path into another unit's files is an error.
- **Own dependencies.** The charter's `imports` and `external` stay the list of what a unit may use. `package.json` holds the union of its units' lists.
- **A pack keeps its full folder name,** because a pack is copied as a folder and its rules check that name against the pack's ID.
- **`platform-db` stays alone,** so a package that must not reach the database does not install its driver through another platform module.
- **The agents-layout check is a platform module,** because provisioning a session runs it. Development tools are never runtime dependencies.

## Alternatives considered

- **Keep one package per unit.** Node and TypeScript then refuse a private file or an undeclared dependency without any checker. Rejected: the cost grows with each unit, and the checker, a required CI job, can give the same guarantee.
- **Group only the domains.** Rejected: two layouts to explain, and the features have the same cost.
- **Move `contracts` into a folder beside the kernel.** Rejected: it moves thousands of generated files and gains nothing.

## Consequences

- Two guarantees move from the package manager to the checker: another unit's private files, and a third-party package a unit did not declare. Each has a rule and a failing fixture.
- A package installs its units' dependencies together. An app that needs one feature installs what all features need; what it may load is still checked per unit.
- CI selects by package, so a change in one domain runs every domain's tests. One unit's tests still run alone by path.
- A new domain or feature is a folder and a few lines in a shared manifest, still through owner review.

## Seam or foundational

Foundational, as v1. Where a unit's folder sits is easier to change than its boundary: charters and rules name units, not packages.

## How it's enforced and tested

- The boundary checks of ADR-0002 run per unit. In a shared package, C3 refuses a path into another unit (`entry-points-only`) and an import its charter does not declare (`undeclared-import`); C2 compares the manifest with the union of the charters and refuses an export that names no unit.
- Fixtures: `fx-shared-private-file`, `fx-shared-undeclared-external`, `fx-shared-dev-external`, `fx-shared-undeclared-unit` and `fx-shared-stray-export`.
- A file outside every unit folder, or a charter inside another unit, stops every check.
