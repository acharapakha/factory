---
kind: platform
name: fault-hook
purpose: The named fault points production code marks, inert unless a test process installs a handler.
imports: []
external: []
---

# platform-fault-hook (platform)

The typed list of fault points production code marks, and `faultPoint(name)`, which does nothing unless a handler was installed. It exists so production code can name the places a crash fixture kills a worker without depending on test code: arming, environment checks and the kill itself live in `testkit`, which never ships.

## Boundary

- **Owns:** the point registry (`FAULT_POINTS`), the one-handler slot, `faultPoint`.
- **Does not own:** reading `FACTORY_FAULTS` or `NODE_ENV`, deciding which point is armed, stopping a process (all `testkit`); the crash fixtures that use the points.
- **May import:** nothing. It reads no environment and holds no code that stops a process.

## Interface

- `.`:
  - `FAULT_POINTS`, `FaultPointName`: every point production code may name.
  - `faultPoint(name)`: calls the installed handler with `name`, or does nothing when none is installed. Production installs none.
  - `installFaultHandler(handler)`: installs the one handler of the process; a second call throws. Only test composition calls it (`testkit`'s `startFaults`).

Each point marks one place a crash fixture kills a worker:

| Point                                 | Where                                                                              |
| ------------------------------------- | ---------------------------------------------------------------------------------- |
| `run-turn.before-journal-completed`   | the runner, before the journal entry is `completed`                                |
| `run-turn.before-result-returned`     | after the journal entry is `completed`, before `runTurn` returns                   |
| `commit-turn.before-start`            | after `runTurn` returned, before `commitTurn` starts                               |
| `commit-turn.before-commit`           | in the checkpoint transaction, after the fence check, before COMMIT                |
| `commit-turn.after-commit`            | after the checkpoint COMMIT, before the activity completion is recorded            |
| `reserve-turn.before-bind-batch`      | between `reserveTurn` and binding the batch                                        |
| `fence-attempt.before-commit`         | in the fence bump's transaction, before COMMIT                                     |
| `fence-attempt.before-process-start`  | after the fence bump commits, before the run's process starts                      |
| `successor.before-commit`             | in the successor-creation transaction, before COMMIT                               |
| `effect-dispatch.before-started-fact` | in `effect.dispatch`, before the `dispatch.started` fact                           |
| `effect-dispatch.after-started-fact`  | in `effect.dispatch`, after the `dispatch.started` fact, before the connector call |

## State

The installed handler, if any, in module memory: set once by `installFaultHandler`, never cleared.
