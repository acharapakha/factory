---
kind: domain
name: runs
purpose: The rules of one agent run, its attempts and its turns, independent of any provider.
owner: core
imports: [kernel, contracts]
external: []
machines:
  [session_preparation, run, run_fence, logical_turn, turn_execution, attach_session, credential_probe, provider_health]
---

# domain-runs (domain)

Decides how a run of an assignment proceeds: provisioning, turns, waiting, attachment, recovery, failover, completion. Defines the provider-neutral event model every worker runtime maps onto, the logical-turn identity and the fencing rule. It exists so every provider behaves the same to the rest of the factory, and the workflow that runs a run only interprets decisions and never makes them.

## Boundary

- **Owns:** runs, attempts, the turn sub-machine, logical turns (`LogicalTurn = (projectId, assignmentId, logicalTurnSeq)`), fences (`Fence = (runId, attemptId, generation)`), turn slots as run state (which states hold one), session references and assemblies, runtime capabilities, the binding walk, check-in triggers, runtime error classes.
- **Does not own:** stages or work types (`work`), messages and deliveries (`channel`), allocation of sequence numbers or attempt IDs (the control plane allocates; this domain only validates), process start (adapters), executing its effects (the workflow and the control activities).
- **May import:** `kernel`, `contracts`. Pure: no I/O, no Temporal, no SQL, no clock, randomness or locale (C4). Generated run transitions use the kernel transition helper, including its hook for effects on state exit and entry.

## Interface

Entry `.` only.

- `assembleSession(input)`: resolves common, role, work-type, stage and project skills and tools against effective policy denials, audience, effect and count ceilings, and the released runtime manifest.
  The caller supplies versioned tool entries and can supply the build's shipped skill digests for the names in the release.
  It also supplies the user's own skills as components, because no release has them: each joins unless a deny names it.
  For a resume these are the ones of the first assembly.
  The result pins the component closure.
  A stored assembly with a readable-login exception stays valid but is never resumed.
  Native resume retains the original assembly and authority ceiling and refuses revoked pins or widened access.
  Validator tools require effect-free repeatable reads.
  Check-in validator admission will be added when its independence contract exists.
  Live authorization belongs to policy.
- `runTransition`, `turnExecutionTransition`, `logicalTurnTransition`, `runFenceTransition`, `attachSessionTransition`: kernel `Transition<State, Event, RunsEffect, "invalid_transition">`, one per machine file, each driven by its generated table (`src/machines/*.generated.ts`, `sim gen`) and typed builders. An event a state does not accept, or whose guards are all false, returns `rejected: "invalid_transition"` with the state and event.
- Guards are computed from the state and the event's data (`providerEligible`, `outcome`, `ownerInput`, the run fence read under its lock); a caller never passes a guard value.
- `RunsEffect` is data: release the turn slot or withdraw a pending slot request, forward an interrupt to the turn (from `in_turn` and `recovering`), release the attach view, close open waits, request a successor, run, commit or abandon a turn, record a refused delivery, a refused commit or a fence bump. The interpreter executes them and feeds results back as events.
- `holdsTurnSlot(tag)`: true for `provisioning`, `admitting`, `in_turn`, `recovering`, `stopping`. Every transition out of one of them into any other state emits `release_turn_slot`. `admitting` holds the slot only from the grant, so the interpreter answers a release with no granted slot as a no-op.
- `isCurrent(current: Fence, presented: Fence): boolean`: same run, attempt and generation.
- `recoveryPlan(journal, session, turnRow, caps)`: after a crash mid-turn, reads the stored row first and returns `committed` (the stored disposition answers, whatever the journal says), `return` (a new attempt of the same run adopts the completed journal and commits, no model work), `resume` (native resume in the same run, or a transfer to the linked successor only with the `nativeResumeAcrossRuns` capability) or `rehydrate` (abandon, fresh session), each with its `logical_turn` continuation. It refuses, with the reason, a journal of another turn, a completed journal whose turn a successor could only resume natively, and any run that is not recovering the turn.
- `continuation(row, recovery)`: the `logical_turn` event that applies a continuation. It refuses a final row. Like the plan, it lets only two runs keep a reserved turn, both under a live fence last bumped for a new attempt: a newer, different attempt of the same run, or the successor linked to that run.
- `createCredentialProbe`, `credentialProbeTransition`, `probeOutcomeEvent`, `sameProbeTuple`: the `credential_probe` machine per `(adapter, image, config)` tuple. Missing evidence, timeouts and inconclusive probe runs fail closed (`result_failed`), a material change resets any state to `unprobed` on the new tuple, and completions from an older tuple are rejected as `late_completion`.
- `createProviderHealth`, `providerHealthTransition`, `applyProviderHealthEvents`: the `provider_health` machine per provider and machine. Credential or promoted-image probe failures move every registered state to `disabled` (withdrawing selection and triggering containment once, and preserving outstanding self-test, behaviour, window and outage facts until their recovery proof arrives before re-enabling). A new tuple starts `unverified` and rejects completions from an older tuple as `late_completion`.
- `soleProviderForReview` names a provider that all writers used when it is the only one enabled in the pinned release and the binding permits sharing it.
  Temporary scheduling conditions do not affect that decision.
- `nextProfile`, `profileRetryDelayMs`, `parseWireInstant`: pure ordered walk over `binding.chain` with an injected `Clock`, checking stage snapshot alternatives, policy, role and quorum diversity, model class floor, required capabilities, configured capacity, health, credential evidence and shared-account `QuotaState` windows (failing closed on contradictory or malformed windows, returning `EMPTY_ACTIVE_BINDING` on an empty chain, and computing earliest clear-all reset and bounded retry delay). `chooseWorker` compares its first two choices from different providers by the quota they have left.
- `classifyRuntimeError`: maps a runtime or host failure report and submission phase onto `RuntimeErrorClass` (`transient`, `auth`, `adapter_incompatible`, `fatal`), `inputPossiblySent` (always true on timeouts and unknown phases), `retryable`, and the `turn_execution` loss events to reduce from `presenting`.
- Invariants: stop, cancel and `run_fenced` are accepted in every non-final run state and every non-final turn substate; an interrupted turn emits `abandon_turn` (`stop_or_cancel`); `logical_turn` has no edge out of `committed`; in `stopping` the pending disposition follows the precedence fence > cancel > stop (a stronger interrupt replaces it, a weaker or equal one never does); a new attempt that adopts a completed journal goes straight to the checkpoint and never runs the model again; a commit needs the run fence, the attempt and the reservation generation to match; a failover is a new run linked to its predecessor, never a reused run.
- Provisioned runs keep a reserved turn during quota suspension and carry it into admission after reset. Stop, cancel and fencing abandon a retained reservation, and failover abandons it before the successor takes over.
- Attach starts read-only after an authorized and audited open. Interactive control requires the resolved tier authorization. The run carries control through admission, execution and recovery and emits one `release_attach` on leaving that set. The caller serializes the run and attach events and executes the release.
- `createCheckInCounters` and `checkInDue` track committed work turns, active time and equal trusted failures per assignment. Observations arrive in durable order. The caller persists the returned counters, schedules the absolute active-time deadline, and hands off occurrences in the returned order.
- `createProgressWatch` starts one invocation. `observeProgress` takes monotonic milliseconds and a tick, `working`, text or a tool event. `working` resets silence and leaves the failure count and its warning alone. It reports silence after ten minutes with no open calls, five consecutive failures of the same tool with the same status, and recovery from each. It asks the host to end the turn once after twelve silent minutes, or the longer time given at the start, or after 20 failures in a row. When the call and error are known, all 20 must match. `hasProgressWarning` tells the host whether to announce the end.
- Still to come: runtime capabilities.

## State

`sessionPreparationStep` orders materialization, token binding, turn execution and cleanup for one host attempt.

Machines `session_preparation`, `run`, `run_fence`, `logical_turn`, `turn_execution`, `attach_session`, `credential_probe`, `provider_health` (files in `machines/`, tables generated into `src/machines/`).

## Language

- **Run**: one execution of an assignment on one provider, with one session assembly. _Avoid_: job, session.
- **Attempt**: one process of a run; starting one bumps the fence. _Avoid_: retry.
- **Fence**: the run's current `(runId, attemptId, generation)`; a write under any other is `attempt_superseded`.
- **Logical turn**: the identity of one turn of an assignment, reserved before presentation and kept across attempts and successor runs. _Avoid_: step.
- **Turn slot**: the scheduling capacity a run holds while it can run model work.
- **Interrupt**: an authorized stop, a cancel, or a fence bump that is not a recovery (`run_fenced`).
- **Successor**: a new run of the same assignment that replaces a stopped, fenced or failed-over run.
