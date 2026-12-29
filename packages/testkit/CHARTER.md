---
kind: testkit
name: testkit
purpose: "Test support: named fault points for crash fixtures and builders for lifecycle values."
imports:
  [
    connector-stepup-local,
    contracts,
    domain-effects,
    domain-settings,
    domain-work,
    platform-fault-hook,
    platform-temporal,
    ports,
  ]
domains: [domain-runs, domain-channel, domain-policy]
external:
  - { name: "@temporalio/worker", verdict: direct, reason: Keep what Temporal logs in a test process }
  - {
      name: "@temporalio/activity",
      verdict: direct,
      dev: true,
      reason: Check activity context in the in-memory Temporal suite,
    }
  - {
      name: "@temporalio/client",
      verdict: direct,
      dev: true,
      reason: Check client behavior in the in-memory Temporal suite,
    }
  - {
      name: "@temporalio/workflow",
      verdict: direct,
      dev: true,
      reason: Define workflows for the in-memory Temporal suite,
    }
  - { name: yaml, verdict: direct, dev: true, reason: Read contract schemas for the Temporal routing checks }
  - { name: pg, verdict: direct, reason: Seed a project for the live storage proofs of a feature }
entries: [".", "./isolation-manifest", "./leftovers", "./postgres", "./memory-temporal", "./replay", "./temporal-log"]
---

# testkit (testkit)

Test support for the run lifecycle: arming one fault point of `platform-fault-hook` so a crash fixture kills a worker at an exact place, and builders that give tests contract-valid lifecycle values. It exists so the code that can kill a process lives only in a dev-only unit, and tests start from values the contract accepts.

## Boundary

- **Owns:** the `FACTORY_FAULTS` start check, its refusal outside `NODE_ENV=test`, the armed handler and its `SIGKILL` default (`src/faults.ts`), the builders (`src/builders/`), and the isolation proof manifest (`src/isolation-manifest.ts`).
- **Does not own:** the point registry and the hook production code calls (`platform-fault-hook`), the wire shapes the builders fill (`contracts`), the crash fixtures and their expected outcomes (the suites that use this unit).
- **May import:** `contracts`, `platform-fault-hook`, and `ports` for test doubles and conformance tests. Dev-only: never a runtime dependency of anything (C9), so no production artifact can arm a point or kill a process.

The in-memory Temporal suite lives here and exercises the public `platform-temporal` interface through the in-memory server.

## Interface

- `.`:
  - `startFaults({ onTrigger? })`: called by test composition once, at process start; a second call throws. Reads `FACTORY_FAULTS`. Unset, nothing is armed. Set, it throws unless `NODE_ENV` is exactly `test` (unset, `production` and any other value refuse) and the value is exactly one registered point; then it installs a handler into `platform-fault-hook` that triggers that point once, the first time it is reached. A point reached while `NODE_ENV` is not `test` disarms it for good. `onTrigger` defaults to killing the process with `SIGKILL`.
  - `aFence`, `aLogicalTurn`, `aTurnCommit` (each `(overrides?) => value`): a default value with the named fields replaced; it throws unless the contract's generated validator and every cross-field rule accept the result, so a built ID is branded by the validator, never by a cast.
  - `aHookSpec`, `aLeaseStatus`, and `aResourceStatus` build and validate default hook, held lease, and active resource values with optional overrides.
  - `addWaitForEdge` supplies the work domain rule for storage tests.
  - `criticalFindings` evaluates the worker's shipping evidence with the gate's policy.
  - `resolveTestSettings(layers)` uses the settings resolver with a supervised preset and disabled host providers.
  - `aRelease(options?)` builds a valid runtime release for the live proofs, with the profiles, image, skills and tools named.
  - `aProjectPair()` builds turns with matching local IDs, distinct project IDs, and distinct canaries for isolation tests.
- `./leftovers`: import it in a test, or in a fixture that its tests share, that starts lasting programs. Whatever the test process starts then ends with it, even if the process or its runner is killed. A guard outside the process stops only what this process told it, by process ID. `endsWithTest` is a statement for a stand-in that something else starts, because the guard can't see that one. Not covered: a program started with `spawnSync`, and what a program leaves behind after the test saw it end.
- `./postgres` exports `liveProject(name, options?)`. It adds a project and a service identity to the database of the live proofs and returns both with the options for `openRepositories`. Run it only after the migrations. `operatorClient()` connects as the login that owns the schema, to inspect or prepare what a service can't.
- `./replay` exports `forReplay(bundle)`. Give its result to every replay that a suite repeats: a replay keeps the parsed source map, and some 70 whole ones end the process. An error of such a replay names no file or line.
- `./temporal-log` prints unexpected Temporal messages as they arrive. It saves known routine messages for failures and keeps them through test teardown. It sets the options of Temporal's runtime, so import it before anything starts a worker. `temporalLog` is the logger, for a call that takes its own.
- `./isolation-manifest` exports `required`, the registered top-level PostgreSQL and NATS proof names, and `unverified`, the isolation cases still awaiting proof.
  - `FakeClientAuth(login, now)` binds a synthetic login to a request. Pass `undefined` for a missing login, `revoked: true` on a revoked record or `"unavailable"` for a store outage. The fake validates the stored client principal, uses millisecond expiry and reports a throwing or non-finite clock as `unavailable`.

## State

Whether `startFaults` has run, and whether its point is still armed, in module memory.

### Approval and effect storage proofs

The PostgreSQL tests use the local step-up connector with its port conformance suite and the policy and effects machines through the testkit entry. The fixture accepts the store from the test. It owns no database access.

The live storage proofs pass the domain functions in `testRunRules` and `testChannelRules` to the same repository seams as control.
