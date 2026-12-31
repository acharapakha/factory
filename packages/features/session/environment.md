# Preparing a ticket's environment

1. The owner starts a ticket with no environment and gets the usual sandbox.
   With commands alone the owner gets the base and the agents get the project's commands.
   The launcher validates the switch, refuses machine execution or bad input and leaves stored setup alone.
2. With a selection the owner waits for admission (`build pin`).
   Intake sends the fetched target to the local runner, which exports that commit, builds through the proxy, retires access and keeps the image and commands by item.
   A content hit inside the builder follows the same path.
3. On a repeated request (`reuse`) the worker gets the existing pin for the same target.
   Writers, checks, researchers, reviewers and reproductions use that item even when a checkout changes.
4. On `fail` or `build fail` a ticket reader checks status and the owner can correct the project and start again.
   A conflicting revision, unreadable pin, export, network, build or cleanup failure prevents admission.
   1. For a failed build the runner checks the step and last lines for secrets before keeping a private report for that item.
      An unsafe or unavailable scan leaves only a withholding notice.
   2. A reader sees quoted output with the refusal through the authorized work reason read.
      The API checks the output again and omits it if unavailable or unsafe.
      Other refusals have no build report.
   3. If a failed step names an unlisted HTTPS host, the reader sees how the owner can edit the project file.
      Proxy logs combine projects, so the runner compares URLs with that build's grants and changes none.
   4. A new start has its own item, and a repeated build clears the old report before trying again.

Replay these paths with `statechart simulate environment.machine.json`.
Only the current operation can finish.
All other events are rejected, including `pin` before `build` and every event after a result.

The project parser tests cover selection and separation from setup.
Runner tests cover separation between projects.
The runner's environment service tests exercise the real builder with a substitute Docker command, including withholding and retry.
Terminal status tests use HTTP replies to check the SDK and quoting without running a worker.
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
