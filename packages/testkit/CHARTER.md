---
kind: testkit
name: testkit
purpose: "Test support: named fault points for crash fixtures and builders for lifecycle values."
imports: [contracts]
external: []
---

# testkit (testkit)

Test support for the run lifecycle: named fault points that crash fixtures arm to kill a process at an exact place, and builders that give tests contract-valid lifecycle values. It exists so crash fixtures name their points from one registry and tests start from values the contract accepts.

## Boundary

- **Owns:** the fault-point registry (`src/faults.ts`), the `FACTORY_FAULTS` start check and its refusal outside `NODE_ENV=test`, the builders (`src/builders/`).
- **Does not own:** the wire shapes the builders fill (`contracts`), killing or restarting a worker from outside, the crash fixtures and their expected outcomes (the suites that use this unit).
- **May import:** `contracts`. Dev-only: never a runtime dependency of anything (C9).

## Interface

- `.`:
  - `FAULT_POINTS` and `FaultPointName`: every point production code may name.
  - `startFaults({ onTrigger? })`: reads `FACTORY_FAULTS` once, at process start. Unset, nothing is armed. Set, it throws unless `NODE_ENV` is exactly `test` (unset, `production` and any other value refuse) and the value is one registered name; then it arms that point. `onTrigger` defaults to killing the process with `SIGKILL`.
  - `faultPoint(name)`: a no-op unless start armed `name` and `NODE_ENV` is still `test`; then it triggers once, the first time it is reached.
  - `aFence`, `aLogicalTurn`, `aTurnCommit` (each `(overrides?) => value`): a default value with the named fields replaced; it throws unless the contract's generated validator and every cross-field rule accept the result, so a built ID is branded by the validator, never by a cast.

## State

The armed point, if any, in module memory: set by `startFaults`, cleared when it triggers or on the next start.
