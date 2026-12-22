---
id: ADR-0002
feature: boundary-enforcement
version: 1
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: null
related: [ADR-0001, ADR-0003, ADR-0004]
knowledge_links: []
---

# ADR-0002: Eleven deterministic boundary checks in one CI job

Source: the factory architecture review — final design for area A1 (§1, §7, §8, §11) and the review verdict.

## Context

The domain map (ADR-0001) is only real if a machine refuses code that breaks it. Review by people or models is not deterministic. A check that silently stops matching is worse than no check, because it looks green.

## Decision

**Charters are the source.** `tooling-boundaries` reads every `CHARTER.md` and the contract schemas, and generates the rules: a dependency-cruiser config, Biome purity overrides, allowlists, a typed `calls.ts` per feature workflow zone, and per-feature database types. Generated files are committed.

**Eleven checks:**

| #   | Check                                                                                                                                                                                                       | Tool                                  |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| C1  | Every package has a valid charter; `kind` matches the prefix                                                                                                                                                | `tooling-boundaries`                  |
| C2  | Freshness and parity: regenerate and diff; workspace deps, third-party deps, `exports` and table ownership match the charter; exactly one `co_writes`                                                       | `tooling-boundaries`                  |
| C3  | The import matrix, every import form (type-only, dynamic, re-export, tests), no cycles, entry points only                                                                                                   | dependency-cruiser                    |
| C4  | Purity of domain and workflow zones: forbidden globals and imports                                                                                                                                          | Biome, in the existing `lint` job     |
| C5  | Workflows call activities and children only through the generated `calls.ts`; string or computed names fail                                                                                                 | TypeScript AST                        |
| C6  | Each activity, child workflow, signal and Update has exactly one implementer, and every caller is declared; activity inputs are closed; no generic dispatch envelope                                        | `tooling-boundaries` over the schemas |
| C7  | Real-bundle check: build the worker's workflow bundle with the Temporal bundler and walk its modules; `pg`, `node:*`, activity paths, connectors and platform packages are forbidden                        | Temporal bundler + module walk        |
| C8  | Server apps only register and bind (`main.ts` plus `bindings/*.ts`)                                                                                                                                         | `tooling-boundaries`                  |
| C9  | Dev-only kinds never appear in runtime `dependencies`                                                                                                                                                       | `tooling-boundaries`                  |
| C10 | Protected paths (charters, boundary tooling, lint config, contract schemas, CI config, evaluation fixtures) need owner review; agents may propose, never merge                                              | CODEOWNERS + the policy hook          |
| C11 | The gate bites: each negative fixture fails **its designated check alone** with exactly its rule; the combined gate fails on each; the clean tree passes; dependency-cruiser reports more than zero modules | fixture runner                        |

A fixture that only fails under another check does not count as proof for its own. A direct `pg` import caught by C3 proves nothing about C7.

**Purity per zone.** Domains may not touch `process`, `fetch`, `Date`, `Math.random`, timers, `console`, `globalThis`, `eval` and similar; time and randomness come through `kernel`. Workflow zones follow the same list, except that `Date` and `Math.random` are allowed because the sandbox replays them. Host activities may not import the database. `api` handlers may not import Temporal.

**CI wiring.** All checks except C4 run in one job, `boundaries`, after `prepare`. It restores the single frozen-install cache and runs `pnpm run boundaries` then `pnpm run boundaries:bundle`. `ci-ok` requires it. Per-package typecheck, test and build keep the existing package template.

**A boundary change is a small machine:** `proposed → regenerated → gated → enforced`, or `rejected` on any failed check or owner refusal.

**Python and Rust islands.** v1 has none. An island is a `connector` or `platform` unit, never a domain. Its gate is the language's equivalent (import-linter; crate visibility plus `cargo deny`), and it joins C11 with its own fixture.

## Alternatives considered

- **ESLint boundary rules instead of dependency-cruiser.** Kept only as a fallback if dependency-cruiser cannot parse TypeScript 7.
- **A TypeScript AST check instead of Biome for purity.** Kept as the fallback if Biome's per-path restricted-globals options do not fit.
- **One combined fixture run.** Rejected after review: it hid checks that had stopped matching. C11 now runs each fixture in isolation first.
- **Trusting the type checker alone.** Rejected: `nodenext` `exports` stop deep imports, but not type-only feature imports or transitive bundle leaks. Typecheck is the first layer, dependency-cruiser the second, the bundle walk the third.

## Consequences

- One extra CI job of about one to two minutes per run. UNVERIFIED; the PR that adds the job records the measured cost.
- Every new rule arrives with a fixture, or C11 cannot prove it.
- A hand-edited generated file fails C2. A charter edit that loosens a boundary shows its generated diff to the owner.

## Seam or foundational

Foundational: eleven checks in one job, each fixture failing its own check in isolation. The engines behind C3 and C4 are swappable, with the fallbacks above.

## How it's enforced and tested

- C11 is the test of the checks themselves.
- UNVERIFIED, each with its settling test:
  - dependency-cruiser analyses TypeScript 7 sources, type-only imports included: run it on the fixtures; modules > 0 and `fx-type-only-feature` fails.
  - Biome 2.6 supports per-path restricted globals and imports: generate the overrides and run `fx-domain-date-now` and `fx-workflow-fetch`; else use the AST fallback.
  - The Temporal bundler or the module walk rejects `pg`, directly and through a re-export: `fx-bundle-direct-pg` and `fx-bundle-reexported-pg` against C7 alone.
  - Which globals the workflow sandbox exposes, and whether `Date` and `Math.random` replay identically: a probe workflow plus a replay of a recorded history.
  - The generated co-write type plus C3 confine the checkpoint write to one module: `fx-cowrite-type-elsewhere`.
