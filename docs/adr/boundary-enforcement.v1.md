---
id: ADR-0002
feature: boundary-enforcement
version: 1
status: superseded
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: boundary-enforcement.v2.md
related: [ADR-0001, ADR-0003, ADR-0004]
knowledge_links: []
---

# ADR-0002: Eleven deterministic boundary checks: ten in the `boundaries` CI job, purity in `lint`

Source: architecture review, 2026-12.

## Context

The domain map (ADR-0001) is only real if a machine refuses code that breaks it. Review by people or models is not deterministic. A check that silently stops matching is worse than none: it looks green.

## Decision

**Charters are the source.** `tooling-boundaries` reads every `CHARTER.md` and the contract schemas and generates committed rules: a dependency-cruiser config, Biome purity overrides, allowlists, a typed `calls.ts` per workflow zone, and per-feature database types.

**Eleven checks.** C4 runs in the existing `lint` job; the other ten run in the `boundaries` job.

| #   | Check                                                                                                                                                                                             | Tool                                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| C1  | Every package has a valid charter; `kind` matches the prefix                                                                                                                                      | `tooling-boundaries`                  |
| C2  | Freshness and parity: regenerate and diff; workspace deps, third-party deps, `exports` and table ownership match the charter; exactly one `co_writes`                                             | `tooling-boundaries`                  |
| C3  | The import matrix, every import form (type-only, dynamic, re-export, tests), no cycles, entry points only                                                                                         | dependency-cruiser                    |
| C4  | Purity of domain and workflow zones: forbidden globals and imports                                                                                                                                | Biome, in the existing `lint` job     |
| C5  | Workflows call activities and children only through the generated `calls.ts`; string or computed names fail                                                                                       | TypeScript AST                        |
| C6  | Each activity, child workflow, signal and Update has one implementer and declared callers; closed activity inputs; no generic dispatch envelope                                                   | `tooling-boundaries` over the schemas |
| C7  | Real bundle: build the worker's workflow bundle and walk its modules; `pg`, `node:*`, activity paths, connectors and platform packages are forbidden                                              | Temporal bundler + module walk        |
| C8  | Server apps only register and bind (`main.ts` plus `bindings/*.ts`)                                                                                                                               | `tooling-boundaries`                  |
| C9  | Dev-only kinds never appear in runtime `dependencies`                                                                                                                                             | `tooling-boundaries`                  |
| C10 | Protected paths (charters, boundary tooling, lint config, contract schemas, CI, evaluation fixtures) need owner review                                                                            | CODEOWNERS + the policy hook          |
| C11 | The gate bites: each negative fixture fails **its own check alone** with exactly its rule; the combined gate fails on each; the clean tree passes; dependency-cruiser sees more than zero modules | fixture runner                        |

A fixture caught only by another check proves nothing for its own: a direct `pg` import caught by C3 says nothing about C7.

**Purity per zone.** Domains may not touch `process`, `fetch`, `Date`, `Math.random`, timers, `console`, `globalThis`, `eval` and similar; time and randomness come through `kernel`. Workflow zones: the same, except `Date` and `Math.random`, which the sandbox replays. Host activities may not import the database; `api` handlers may not import Temporal.

**CI wiring.** `boundaries` runs after `prepare`, restores the single frozen-install cache, and runs `pnpm run boundaries`, then `pnpm run boundaries:bundle` for C7. `ci-ok` requires `boundaries`. `lint` changes only in that `biome.json` extends the generated purity overrides (C4).

**A boundary change is a small machine:** `proposed → regenerated → gated → enforced`; `rejected` on any failed check or owner refusal; a new commit while `gated` returns it to `proposed`.

**Python and Rust islands.** None in v1. An island is a `connector` or `platform` unit, never a domain; its gate is the language's equivalent (import-linter; crate visibility plus `cargo deny`), with its own C11 fixture.

## Alternatives considered

- **ESLint boundary rules instead of dependency-cruiser.** Kept only as a fallback if dependency-cruiser (with its `swc` parser) cannot read TypeScript 7.
- **A TypeScript AST check instead of Biome for purity.** Kept as the fallback if Biome's per-path restricted-globals options do not fit.
- **One combined fixture run.** Rejected: it hid checks that had stopped matching.
- **Trusting the type checker alone.** Rejected: `nodenext` `exports` stop deep imports, not type-only feature imports or transitive bundle leaks. Typecheck, dependency-cruiser and the bundle walk are three layers.

## Consequences

- One extra CI job, about one to two minutes per run. UNVERIFIED; the PR that adds it records the measured cost.
- Every new rule arrives with a fixture, or C11 cannot prove it.
- A hand-edited generated file fails C2. A charter edit that loosens a boundary shows its generated diff to the owner.

## Seam or foundational

Foundational: eleven checks (ten in `boundaries`, C4 in `lint`), each fixture failing its own check in isolation. The engines behind C3 and C4 are swappable, with the fallbacks above.

## How it's enforced and tested

- C11 is the test of the checks themselves.
- UNVERIFIED, each with its settling test:
  - dependency-cruiser analyses TypeScript 7 sources, type-only imports included: run it on the fixtures; modules > 0 and `fx-type-only-feature` fails.
  - Biome 2.6 supports per-path restricted globals and imports: generate the overrides and run `fx-domain-date-now` and `fx-workflow-fetch`; else use the AST fallback.
  - The bundler or the module walk rejects `pg`, direct and re-exported: `fx-bundle-direct-pg`, `fx-bundle-reexported-pg` against C7 alone.
  - The sandbox's globals, and whether `Date` and `Math.random` replay identically: a probe workflow plus a recorded-history replay.
  - The generated co-write type plus C3 confine the checkpoint write to one module: `fx-cowrite-type-elsewhere`.
