---
kind: testkit
name: testkit
purpose: "Test support: named fault points for crash fixtures and builders for lifecycle values."
imports:
  [
    connector-stepup-local,
    contracts,
    domain-effects,
    domain-releases,
    domain-settings,
    domain-work,
    platform-db,
    platform-fault-hook,
    ports,
  ]
domains: [domain-runs, domain-channel, domain-policy]
external:
  - { name: pg, verdict: direct, reason: Seed a project for the live storage proofs of a feature }
entries: [".", "./isolation-manifest", "./live-run", "./postgres"]
---

# testkit (testkit)

Test support for the run lifecycle: arming one fault point of `platform-fault-hook` so a crash fixture kills a worker at an exact place, and builders that give tests contract-valid lifecycle values. It exists so the code that can kill a process lives only in a dev-only unit, and tests start from values the contract accepts.

## Boundary

- **Owns:** the `FACTORY_FAULTS` start check, its refusal outside `NODE_ENV=test`, the armed handler and its `SIGKILL` default (`src/faults.ts`), the builders (`src/builders/`), the resource provider fake, and the isolation proof manifest (`src/isolation-manifest.ts`).
- **Does not own:** the point registry and the hook production code calls (`platform-fault-hook`), the wire shapes the builders fill (`contracts`), the crash fixtures and their expected outcomes (the suites that use this unit).
- **May import:** `contracts`, `domain-releases`, `platform-fault-hook`, and `ports` for test doubles, contract round-trip fixtures and conformance tests. Dev-only: never a runtime dependency of anything (C9), so no production artifact can arm a point or kill a process.

## Interface

- `.`:
  - `startFaults({ onTrigger? })`: called by test composition once, at process start; a second call throws. Reads `FACTORY_FAULTS`. Unset, nothing is armed. Set, it throws unless `NODE_ENV` is exactly `test` (unset, `production` and any other value refuse) and the value is exactly one registered point; then it installs a handler into `platform-fault-hook` that triggers that point once, the first time it is reached. A point reached while `NODE_ENV` is not `test` disarms it for good. `onTrigger` defaults to killing the process with `SIGKILL`.
  - `aFence`, `aLogicalTurn`, `aTurnCommit` (each `(overrides?) => value`): a default value with the named fields replaced; it throws unless the contract's generated validator and every cross-field rule accept the result, so a built ID is branded by the validator, never by a cast.
  - `aHookSpec`, `aLeaseStatus`, and `aResourceStatus` build and validate default hook, held lease, and active resource values with optional overrides.
  - `addWaitForEdge` supplies the work domain rule for storage tests.
  - `resolveTestSettings(layers)` uses the settings resolver with a supervised preset and disabled host providers.
  - `aRelease(options?)` builds a valid runtime release for the live proofs, with the profiles, image, skills and tools named.
  - `aProjectPair()` builds turns with matching local IDs, distinct project IDs, and distinct canaries for isolation tests.
  - `FakeResourceProvider` keeps test targets and live handles in memory. A test registers project targets, probes a live handle with `use()`, and can lose the reply to revocation or reset on either side of the effect.
- `./postgres` exports `liveProject(name, options?)`. It adds a project and a service identity to the database of the live proofs and returns both with the options for `openRepositories`. Run it only after the migrations.
- `./postgres` exports `liveProject(name, options?)`. It adds a project and a service identity to the database of the live proofs and returns both with the options for `openRepositories`. Run it only after the migrations.
- `./live-run` exports `openProject(t)` and `startRun(project, name, options?)`. They add a project and a run with an assembly, a bound token and an open turn to the database of the live proofs.
- `./isolation-manifest` exports `required`, the registered top-level PostgreSQL and NATS proof names, and `unverified`, the isolation cases still awaiting proof.
  - `FakeClientAuth(login, now)` binds a synthetic login to a request. Pass `undefined` for a missing login, `revoked: true` on a revoked record or `"unavailable"` for a store outage. The fake validates the stored client principal, uses millisecond expiry and reports a throwing or non-finite clock as `unavailable`.

## State

Whether `startFaults` has run, and whether its point is still armed, in module memory.

### Approval and effect storage proofs

The PostgreSQL tests use the local step-up connector with its port conformance suite and the policy and effects machines through the testkit entry. The fixture accepts the store from the test. It owns no database access.

The live storage proofs pass the domain functions in `testRunRules` and `testChannelRules` to the same repository seams as control.
