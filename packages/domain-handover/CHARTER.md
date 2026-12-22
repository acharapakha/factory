---
kind: domain
name: handover
purpose: "The rules for steps only a human can do: instructions, reports, reminders and verification."
owner: core
imports: [kernel]
external: []
machines: [human_step]
---

# domain-handover (domain)

Runs the human-only step machine: the factory gives exact instructions, waits for the report, reminds, and verifies the result in the external system rather than trusting the report. It exists so work that needs a human never stalls silently and is never assumed done.

## Boundary

- **Owns:** human steps, step reports, verification results, reminder timing, the `human_step` machine file with its generated table.
- **Does not own:** approvals (`policy`), blocked work in general (`work`), sending messages or running the verification check (`human-desk` acts on this domain's effects), instruction rendering (arrives with the part that renders instructions).
- **May import:** `kernel`. Pure: no clock, randomness, I/O or locale; time arrives as an `Instant` in the event or argument.

## Interface

- `openStep(step: HumanStep): HumanStepState`: a step in `preparing`.
- `stepTransition: Transition<HumanStepState, HumanStepEvent, HandoverEffect, HumanStepRejection>`, driven by the generated table. Effects: `send_instructions` on hand-over, `send_reminder` on a reminder, `verify` on entering or rechecking `verifying`.
- A rejection is `late_report` for a report that arrives after the step is `done` or `cancelled` (the caller records it as evidence and applies it to nothing), else `invalid_transition`.
- `reminderDue(state: HumanStepState, now: Instant): boolean`: true only in `with_human`, once `step.reminderEveryMs` has passed since `remindFrom` (the hand-over, the last reminder or the last failed verification).
- Once a step is handed over, the factory does not perform it; an external observation is the only evidence that verifies it. No timer leaves `with_human`: a reminder stays there.

## State

Machine `human_step` (`machines/human_step.machine.json`): `preparing → with_human → reported → verifying → done`, back to `with_human` on `verify_not_ok`, `cancelled` from any open state.

## Language

- **Human step**: an action only a person can take (an account setup, a signature). _Avoid_: task, approval.
- **Report**: the person's statement that a step is done or failed. It never decides the outcome. _Avoid_: confirmation.
- **Verification**: the factory's own check of the external result.
- **Late report**: a report for a step that is already closed.
