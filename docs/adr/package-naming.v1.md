---
id: ADR-0033
feature: package-naming
version: 1
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: null
related: [ADR-0001, ADR-0002, ADR-0003]
knowledge_links: []
---

# ADR-0033: Workspace packages use the `@acharapakha/factory-<dir>` scope and stay private by default

Source: workspace layout and boundary tooling design, 2026-12.

## Context

The monorepo contains `apps/*` and `packages/*` across domains, features, platform modules, connectors, ports, packs, tooling and apps (ADR-0001). Every package needs an npm name so workspace dependencies resolve through `exports` and boundary checks can map imports back to units.

Using an npm scope the project does not own (such as `@factory`, where `@factory/cli` is already registered on the public npm registry) creates a dependency-confusion risk if a workspace package name is resolved against the public registry, and blocks publishing any client or SDK package under that scope later. At the same time, the project's own `@acharapakha` npm organization already holds unrelated packages, so factory packages need a clear namespace within it.

## Decision

- **Scope and naming:** every workspace package is named `@acharapakha/factory-<dir>`, where `<dir>` is its folder name under `packages/` or `apps/` (for example `@acharapakha/factory-contracts`, `@acharapakha/factory-domain`, `@acharapakha/factory-features`, `@acharapakha/factory-worker`, `@acharapakha/factory-cli`). A unit in a shared package is an entry of it: `@acharapakha/factory-domain/work` ([ADR-0001 v2](domain-map.v2.md)).
- **Unique folder names:** folder names are lowercase and unique across `apps/` and `packages/`, so package names and CI matrix identifiers never collide.
- **Charter references:** charters refer to workspace units by kind and name (for example `domain-work`, `ports/worker-runtime`); `tooling-boundaries` maps them to packages and their entries when generating rules and checking manifests.
- **Private by default:** every workspace package carries `"private": true` until it is explicitly chosen for publication.
- **Publication candidates:** only packages needed by a client outside the monorepo — `apps/cli` (`@acharapakha/factory-cli`) and `packages/contracts` (`@acharapakha/factory-contracts`, for its `./sdk` entry point) — are candidates for publication, and only when an external consumer needs them. The first publish of any package is a manual owner step.

## Alternatives considered

- **`@factory/<dir>` scope.** Rejected: the `@factory` scope is owned by a third party on npm (`@factory/cli` is already published), which risks dependency confusion and prevents publishing under that scope.
- **`@acharapakha/<dir>` without the `factory-` prefix.** Rejected: blurs or collides with other tools published under the `@acharapakha` scope.
- **Publishing internal packages to npm.** Rejected: domains, features, platform modules and connectors are consumed as workspace TypeScript sources inside the monorepo; publishing them adds release surface with no external consumer.

## Consequences

- No third-party npm scope collision and no accidental publication of internal units.
- Import specifiers are slightly longer (`@acharapakha/factory-...`), while charters stay concise by naming units and the scaffolder writes `package.json` automatically.
- Any package later chosen for publication keeps its existing name without a rename.

## Seam or foundational

Foundational: every workspace manifest, import specifier, charter mapping and generated boundary rule builds on the `@acharapakha/factory-<dir>` package name, and the scope is not swappable by configuration.

## How it's enforced and tested

- C1 (`folder-not-unique`) fails if two units share a name; case clashes are prevented because C1 (`charter-invalid`, `kind-mismatch`) requires charter names to be lowercase (`^[a-z][a-z0-9]*(-[a-z0-9]+)*$`) and match the unit's folder, and `boundaries new` also checks uniqueness case-insensitively.
- C2 (`undeclared-dep`, `missing-dep`) checks that every runtime workspace dependency matches the declared imports of the package's charters and resolves to its workspace unit.
- C7 (`unit-name-invalid`) verifies that every package name is a valid npm name before linking workflow bundles.
- `boundaries new <kind> <name>` adds a unit to the package of its kind, or scaffolds a package with `"name": "@acharapakha/factory-<folder>"` and `"private": true`.
