# Preparing a ticket's environment

1. The owner starts a ticket with no environment and gets the usual sandbox.
   With commands alone the owner gets the base and the agents get the project's commands.
   The launcher validates the switch, refuses machine execution or bad input and leaves stored setup alone.
2. With a selection the owner waits for admission (`build pin`).
   Intake sends the fetched target to the local runner, which exports that commit, builds through the proxy, retires access and keeps the image and commands by item.
   A content hit inside the builder follows the same path.
3. On a repeated request (`reuse`) the worker gets the existing pin for the same target.
   Writers, checks, researchers, reviewers and reproductions use that item even when a checkout changes.
4. On `fail` or `build fail` the owner checks the runner log and starts again.
   A conflicting revision, unreadable pin, export, network, build or cleanup failure prevents admission.
   Diagnostics stay local since the repository controls their text.

Replay these paths with `statechart simulate environment.machine.json`.
Only the current operation can finish.
All other events are rejected, including `pin` before `build` and every event after a result.

The project parser tests cover selection and separation from setup.
Runner tests cover separation between projects.
Session tests cover the handoff, pin, cleanup and brief with substitute Git and Docker operations.
These seams do not exercise a live engine or workflow.

```mermaid
stateDiagram-v2
  [*] --> requested
  requested --> ready: reuse
  requested --> building: build
  requested --> refused: fail
  building --> ready: pin
  building --> refused: fail
  ready --> [*]
  refused --> [*]
```
