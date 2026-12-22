---
kind: domain
name: handover
purpose: "The rules for steps only a human can do: instructions, reports, reminders and verification."
owner: core
imports: [kernel, contracts]
external: []
machines: [human_step]
---

# domain-handover (domain)

Runs the human-only step machine and its pure helpers: the factory validates parameters and renders self-contained instructions from connector recipes, waits for the report, reminds on a schedule, and verifies the result in the external system rather than trusting the report. It exists so work that needs a human never stalls silently, never asks the person to run agent-written commands, and is never assumed done.

## Boundary

- **Owns:** human steps, step reports (`done`, `failed`, `unsure`), verification re-check decisions (`nextCheck`), reminder schedules, parameter validation patterns, instruction rendering (`renderInstructions`, `instructionsText`, `describeDiagnosis`), and the `human_step` machine file with its generated table.
- **Does not own:** approvals (`policy`), blocked work in general (`work`), connector setup guides (connectors), secret scanning (`platform-scan`), or storing rows, sending messages and running the verification check (`human-desk` acts on this domain's effects).
- **May import:** `kernel`, `contracts`. Pure: no clock, randomness, I/O or locale; time arrives as an `Instant` in the event or argument.

## Interface

- `openStep(step: HumanStep): HumanStepState`: opens a step in `preparing`, validating a contract-valid `stepId` and a dense non-empty positive `remindAfterMs` schedule.
- `stepTransition: Transition<HumanStepState, HumanStepEvent, HandoverEffect, HumanStepRejection>`, driven by the generated table. Effects: `send_instructions` on hand-over, `send_reminder` on a reminder, `verify` on entering or rechecking `verifying` (including `external_observed` from `preparing` when the check is already met before hand-over), `send_diagnosis` on `verify_not_ok`, and `send_outcome` on `verify_ok` or `cancel`. `verify_ok` requires a validated `StepObservationRef` with `result: "met"` whose `stepId` matches the current step; resolving that reference in storage stays the caller's (`human-desk`'s) job.
- A rejection is `late_report` for a report arriving in `done` or `cancelled`, `report_while_checking` for a report arriving in `reported` or `verifying` (both kept as evidence without disturbing state), else `invalid_transition`.
- `reminderDue(state: HumanStepState, now: Instant): boolean`: true only in `with_human`, once `step.remindAfterMs[state.reminderIndex]` has passed since `remindFrom`. Advancing `reminder_due` steps through `remindAfterMs` and repeats the last interval; `verify_not_ok` restarts the schedule from index `0`.
- `nextCheck(input: NextCheckInput): NextCheckDecision`: decides the next verification action (`verify_ok`, `recheck`, or `verify_not_ok`) from a validated `ExternalObservation` matching `input.stepId`, a dense `recheckAfterMs` schedule, `reconcileIntervalMs`, `checkIndex`, and `delayedNoticeSent`. Carries `StepObservationRef` on `verify_ok` and `verify_not_ok`, throws on unknown variants or another step's observation, and never turns `unavailable` into failure (triggering `sendDelayedNotice` once after the scheduled re-checks are exhausted).
- `BINDING_NAME_PATTERN`, `HTTPS_HOST_PATTERN`, and `validateBindingParameters(binding)`: strict fail-closed validation on top of contract validators, refusing shell-unsafe binding IDs without echoing rejected values. The caller validates `binding` with `validateBindingParameters` before asking a connector's guide for recipe text.
- `renderInstructions(preparation, binding, recipeText, options?): Result<Instructions, InstructionRejection>`: requires validated `binding` facts matching `preparation.recipe.bindingRef`, validates `preparation`, `recipeText`, diagnosis targets, well-formed Unicode, UTF-8 byte limits, and connector-declared HTTPS host allowlists for `visit` links, returning structured `Instructions` or a closed rejection without echoing untrusted text.
- `instructionsText(instructions: Instructions): string` and `describeDiagnosis(diagnosis: ObservationDiagnosis): string`: render one self-contained plain-text message with copy-ready command lines (no prompt character), trusted local diagnosis prose (accepting only per-code identifier-shaped targets and refusing URLs or bare domain/paths), and agent text isolated under `From the agent`.
- Once a step is handed over, the factory does not perform it; an external observation is the only evidence that verifies it. No timer leaves `with_human`: a reminder stays there.

## State

Machine `human_step` (`machines/human_step.machine.json`): `preparing → with_human → reported → verifying → done` (or `preparing → verifying` on `external_observed`), back to `with_human` on `verify_not_ok`, `cancelled` from any open state.

## Language

- **Human step**: an action only a person can take (an account setup, a credential rotation). _Avoid_: task, approval.
- **Report**: the person's statement that a step is `done`, `failed`, or `unsure`. It never decides the outcome. _Avoid_: confirmation.
- **Verification**: the factory's own deterministic check of the external result.
- **Late report**: a report for a step that is already closed.
