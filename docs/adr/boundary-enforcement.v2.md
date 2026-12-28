---
id: ADR-0002
feature: boundary-enforcement
version: 2
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: boundary-enforcement.v1.md
superseded_by: null
related: [ADR-0001, ADR-0003, ADR-0004, ADR-0033]
knowledge_links: []
---

# ADR-0002: Eleven deterministic boundary checks: ten in `boundaries`, purity in both `lint` and `boundaries`

Source: architecture review, 2026-12; boundary tooling implementation and toolchain probes, 2026-12.

## What changed from v1

- **C4 purity runs in both `lint` and `boundaries`, with a GritQL plugin and an `@swc/core` AST pass.** v1 placed C4 solely in `lint` through Biome overrides. The implemented gate generates `biome.purity.json` plus a GritQL plugin (`no-math-random.grit`) for `Math.random` (extended by the root `biome.json` for fast feedback in `lint`), and also runs C4 inside `boundaries`: an `@swc/core` AST walk over every domain and workflow file (so `generated/` folders and `biome-ignore` comments cannot bypass purity) plus a Biome canary run proving `biome.json` still wires the generated config. The workflow-sandbox probe also added `SharedArrayBuffer` and `Atomics` to both zones and TC39 `Temporal` and `Intl` to domains.
- **C5, C7 (scan) and C8 use `@swc/core` AST instead of a TypeScript compiler API walk.** v1 specified TypeScript AST for C5. The implemented checks parse sources in-process with `@swc/core` for C4, C5, C7's `ignoreModules` scan and C8. C3 still uses dependency-cruiser (run twice, under Node 26 runtime conditions and `types` conditions), supplemented by a graph walk and TypeScript's `typescript/sync` AST for loaders, exports and path mappings.
- **C7 switched from a denylist to a webpack-hook allowlist plus an `ignoreModules` ban.** v1 described C7 as forbidding specific packages (`pg`, `node:*`, activity paths, connectors, platform modules) in the workflow bundle. Because Temporal's bundler rejects `pg` only indirectly (through the Node built-ins it pulls in) and `ignoreModules` turns that rejection off, C7 now collects every resolved module through a webpack `finishModules` hook inside `bundleWorkflowCode`, checks every module against a generated per-feature allowlist (zone files, declared `workflow.imports` units, and the `@temporalio/workflow` closure), and scans the repository with `@swc/core` to forbid `ignoreModules`.
- **Verification mostly settled.** Four of the five v1 UNVERIFIED items are now implemented and proved by C11 fixtures on `main` (dependency-cruiser on TypeScript 7.1, Biome + GritQL + `@swc/core` for C4, C7's bundle allowlist against direct and re-exported `pg`, and C3's `CommitTurnTx` confinement); whether the sandbox replays `Date` and `Math.random` identically remains UNVERIFIED pending a recorded-history replay test.
- **No generated per-feature database types.** v1 listed per-feature database types among `tooling-boundaries`'s generated outputs; `generate.ts` produces only `biome.purity.json`, `no-math-random.grit`, `allowlists/<feature>.json`, and each workflow zone's `calls.ts`.
- **C1, C6, C8 and C10 expanded and tightened.** C1 now also checks that `name` matches the folder, that folder names are unique, and that no required section is empty (Ajv + Markdown scan). C6 now checks declared receivers for signals and Updates and forbids provisional names (`(p)`) over contract YAML and JSON Schemas. C8 now specifies `src/main.ts` plus `src/bindings/*.ts` and uses `@swc/core` AST to enforce that server apps export nothing. C10 now verifies owned `.github/CODEOWNERS` entries in `tooling-boundaries` and prints changed protected paths and generated diffs in the CI job summary via `boundaries protected` (replacing v1's planned policy hook).

## Context

The domain map (ADR-0001) is only real if a machine refuses code that breaks it. Review by people or models is not deterministic. A check that silently stops matching is worse than none: it looks green.

## Decision

**Charters are the source.** `tooling-boundaries` reads every `CHARTER.md` (and `package.json` manifest) and builds the rules from them. The dependency-cruiser rules are built on every run and never committed. The committed files are the Biome purity overrides (`biome.purity.json` and `no-math-random.grit`), per-feature workflow bundle allowlists (`allowlists/<feature>.json`) and a typed `calls.ts` per workflow zone. No committed file lists every unit, because parallel changes that add units would conflict on it. C6 validates charter declarations against the contract YAML and JSON Schemas in `contracts`.

**Eleven checks.** C4 runs in both `lint` (through Biome) and `boundaries` (through `@swc/core` AST + Biome canary verification). In CI, the `boundaries` job runs C1–C6 and C8–C10 in `boundaries`, C7 in `boundaries:bundle`, and C10's diff summary in `boundaries:protected`. C11 runs with the tool's own tests.

| #   | Check                                                                                                                                                                                                                                                                                    | Tool                                                                                       |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| C1  | Every package has a valid charter; `kind` and `name` match the folder; folder names are unique; no empty section                                                                                                                                                                         | `tooling-boundaries` (Ajv + Markdown scan)                                                 |
| C2  | Freshness and parity: regenerate and diff; workspace deps, third-party deps, `exports` and table ownership match the charter; exactly one `co_writes`                                                                                                                                    | `tooling-boundaries`                                                                       |
| C3  | The import matrix, every import form (type-only, dynamic, re-export, tests), no cycles, entry points only, `CommitTurnTx` confinement, `kysely` only in `platform-db`                                                                                                                    | dependency-cruiser (Node 26 + `types`) + graph walk + TS AST                               |
| C4  | Purity of domain and workflow zones: forbidden globals, imports, `Math.random`, computed global access and `biome-ignore` suppressions                                                                                                                                                   | Biome (`biome.purity.json` + GritQL) in `lint`; `@swc/core` + Biome canary in `boundaries` |
| C5  | Workflows call and receive Temporal contracts only through the generated `calls.ts`; string or computed names fail                                                                                                                                                                       | `@swc/core` AST                                                                            |
| C6  | Each activity, child workflow, signal and Update has one implementer and declared callers/receivers; closed activity inputs; no generic dispatch envelope; no provisional names                                                                                                          | `tooling-boundaries` over contract YAML + JSON Schemas                                     |
| C7  | Real bundle: build each workflow zone with Temporal's bundler and check every module against the generated allowlist; ban `ignoreModules` across the repo                                                                                                                                | `@temporalio/worker` webpack hook + `@swc/core` scan                                       |
| C8  | Server apps only register and bind (`src/main.ts` plus `src/bindings/*.ts`), export nothing                                                                                                                                                                                              | `tooling-boundaries` + `@swc/core` AST                                                     |
| C9  | Dev-only kinds never appear in runtime `dependencies`                                                                                                                                                                                                                                    | `tooling-boundaries`                                                                       |
| C10 | Protected paths (charters, boundary tooling, lint/cruiser config, `pnpm-workspace.yaml`, contract schemas/published/settings keys, `scripts/public-text.ts`, CI, evaluation fixtures) have owned CODEOWNERS entries; changed protected paths and generated diffs print in the CI summary | `tooling-boundaries` + CODEOWNERS                                                          |
| C11 | The gate bites: each negative fixture fails **its own check alone** with exactly its rule; the combined gate fails on each; positive fixtures pass their own check; clean tree passes; dependency-cruiser sees > 0 modules                                                               | fixture runner                                                                             |

A fixture caught only by another check proves nothing for its own: a direct `pg` import caught by C3 says nothing about C7.

**Purity per zone.** Both domain and workflow zones forbid Node built-ins, I/O packages (`pg`, `kysely`, `nats`, `@opentelemetry/*`), global objects (`globalThis`, `global`, `self`, `window`), `.constructor`/`.prototype`/`__proto__`, `process`, `fetch`, `XMLHttpRequest`, `WebSocket`, `require`, `module`, `exports`, `Buffer`, `crypto`, `performance`, timers, `eval`, `Function`, `WeakRef`, `FinalizationRegistry`, `SharedArrayBuffer`, `Atomics` and `console`. Domains additionally forbid `Date`, TC39 `Temporal`, `Intl`, locale string methods, `@temporalio/*`, and `Math.random` (time and randomness enter through `kernel`). Workflow zones permit `Date`, `Temporal` and `Math.random` (relying on the Temporal sandbox for deterministic replay; identical replay of `Date` and `Math.random` is UNVERIFIED below) and forbid non-workflow Temporal SDKs (`@temporalio/activity`, `@temporalio/client`, `@temporalio/worker`). Host activities may not reach `platform-db`, `pg` or `kysely`; `api` handlers may not reach `platform-temporal` or `@temporalio/*`.

**CI wiring.** `boundaries` runs after `prepare`, restores the single frozen-install cache, and runs three boundary steps: `pnpm run boundaries` (C1–C6, C8–C10), `pnpm run boundaries:bundle` (C7), and `pnpm --silent run boundaries:protected --base HEAD^1` (C10 protected-paths and generated-diff summary appended to `$GITHUB_STEP_SUMMARY`). The fixtures (C11) are a test of the tool, `packages/tooling/boundaries/tests/fixtures.test.ts`: it runs when the tool, `contracts` or `platform-db/schema/tables.schema.json` changes, and in every full run. The job also runs `pnpm run sim:check` and `pnpm --silent run sim:scenarios` for machine files. `ci-ok` requires `boundaries`. `lint` extends `packages/tooling/boundaries/generated/biome.purity.json` from `biome.json`.

**A boundary change is a small machine:** `proposed → regenerated → gated → enforced`; `rejected` on any failed check or owner refusal; a new commit while `gated` returns it to `proposed`.

**Python and Rust islands.** None in v1. An island is a `connector` or `platform` unit, never a domain; its gate is the language's equivalent (import-linter; crate visibility plus `cargo deny`), with its own C11 fixture.

## Alternatives considered

- **ESLint boundary rules instead of dependency-cruiser.** Kept only as a fallback; dependency-cruiser 18.9.1 analyses TypeScript 7.1 sources directly (including type-only imports), so ESLint was not needed.
- **Biome alone for C4 purity.** Insufficient by itself: Biome does not catch `Math.random` through `noRestrictedGlobals` without a GritQL plugin, skips `generated/` directories, and allows inline `biome-ignore` comments. Adding the GritQL plugin plus the `@swc/core` AST and canary checks in `boundaries` closes those gaps while keeping fast Biome feedback in `lint`.
- **Denylist module walk for C7.** Replaced by an allowlist plus the `ignoreModules` ban: a denylist misses pure-JavaScript HTTP clients that call `fetch` without pulling in Node built-ins, and `ignoreModules` silently disables the bundler's built-in check.
- **One combined fixture run.** Rejected: it hides checks that have stopped matching.
- **Trusting the type checker alone.** Rejected: `nodenext` `exports` stop deep imports, not type-only feature imports or transitive bundle leaks. Typecheck, dependency-cruiser and the real-bundle allowlist are three layers.

## Consequences

- `boundaries` is one CI job alongside `lint` (measured 1m 49s on `main` in [run 51055149717](https://github.com/acharapakha/factory/actions/runs/51055149717/job/157638027808): ~4s for `boundaries`, ~2s for `boundaries:bundle`, ~1m 7s for C11 fixtures, ~12s for `sim:check`/`sim:scenarios`, <1s for `boundaries:protected`); every rule is proven by at least one fixture in C11.
- `@swc/core` is a direct runtime dependency of the dev-only `tooling-boundaries` unit (also required as a peer dependency of `swc-loader` in the Temporal bundler).
- A hand-edited generated file fails C2. A charter edit that loosens a boundary is listed in the CI summary as a protected path, with the diff of any committed generated file it changes (C10). Import rules have no such diff; the charter is what the owner reviews.

## Seam or foundational

Foundational: eleven checks (ten in `boundaries`, C11 in the tool's tests, C4 in both `lint` and `boundaries`), each fixture failing its own check in isolation, and an allowlist bundle check with `ignoreModules` banned. The underlying parser and linter engines remain swappable as long as the C11 fixture suite passes.

## How it's enforced and tested

- C11 (`boundaries fixtures`) runs every `fx-*` and `ok-*` fixture in isolation and combined, and proves every rule in `C1`–`C10` has a matching fixture.
- Verified on `main`:
  - dependency-cruiser 18.9.1 analyses TypeScript 7.1 sources including type-only imports (`modules > 0`, `fx-type-only-feature` fails C3 alone);
  - Biome 2.6 + GritQL plugin + `@swc/core` enforce C4 (`fx-domain-date-now`, `fx-domain-math-random`, `fx-workflow-process`, `fx-workflow-fetch`, `fx-domain-suppressed`, `fx-purity-not-wired` fail C4 alone);
  - C5 catches undeclared and dynamic Temporal calls via `@swc/core` (`fx-undeclared-call-string`, `fx-dynamic-call-name`, `fx-call-proxy-activities` fail C5 alone);
  - C7's webpack-hook allowlist and `ignoreModules` scan reject `pg` direct, re-exported, `fetch` clients, and `ignoreModules` (`fx-bundle-direct-pg`, `fx-bundle-reexported-pg`, `fx-bundle-fetch-client`, `fx-bundle-ignore-modules` fail C7 alone; `ok-bundle-type-only-pg` passes C7 alone);
  - C3 enforces `CommitTurnTx` confinement (`fx-cowrite-type-elsewhere` fails C3 alone).
- UNVERIFIED:
  - The sandbox replays `Date` and `Math.random` identically: run a probe workflow that reads `Date` and `Math.random`, record its event history, and replay that history asserting identical output with no non-determinism error.
