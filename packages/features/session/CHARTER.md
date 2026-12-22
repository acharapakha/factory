---
kind: feature
name: session
purpose: Run agent sessions, and check complete output and proposed pushes on the host before release.
owner: core
tables:
  owns:
    [
      attempts,
      run_fences,
      runs,
      turns,
      turn_reservations,
      session_assemblies,
      assembly_results,
      transcripts,
      change_summaries,
      run_tokens,
    ]
  co_writes:
    activity: session.commitTurn
    owner: messaging
    tables: [deliveries, messages, staged_messages, asks, spawn_intents]
    reason: A turn and its publications and acknowledgements must commit together.
external:
  - { name: "@temporalio/workflow", verdict: direct, reason: Temporal workflow runtime and generated calls }
  - { name: "@temporalio/testing", verdict: direct, dev: true, reason: Time-skipping workflow tests }
  - { name: "@temporalio/worker", verdict: direct, dev: true, reason: Test workers and history replay }
entries: ["./activities/host", "./workflows"]
workflow:
  imports: [contracts, domain-runs, kernel]
  types: [RunWorkflow]
  calls:
    activities:
      - checkIn.assess.v1
      - context.recordSummary.v1
      - messaging.bindBatch.v1
      - messaging.present.v1
      - messaging.redirect.v1
      - messaging.resolveWait.v1
      - messaging.scanMailbox.v1
      - recovery.ingestJournal.v1
      - releases.resolveRuntime.v1
      - scheduling.admit.v1
      - scheduling.chooseProfile.v1
      - scheduling.release.v1
      - session.abandonTurn.v1
      - session.bindRunToken.v1
      - session.commitTurn.v1
      - session.fenceAttempt.v1
      - session.pollQuota.v1
      - session.prepareCommit.v1
      - session.provision.v1
      - session.readJournal.v1
      - session.readTurn.v1
      - session.recordAssembly.v1
      - session.recordTransition.v1
      - session.reserveTurn.v1
      - session.runTurn.v1
      - session.teardown.v1
      - settings.snapshot.v1
      - usage.observe.v1
      - usage.quotaState.v1
    signals:
      - pipeline.checkInAdviceAccepted.v1
      - pipeline.checkInDue.v1
      - pipeline.checkInTurnClosed.v1
      - pipeline.spawnRequested.v1
      - pipeline.successorRequested.v1
  receives:
    signals:
      - session.checkInGate.v1
      - session.mailboxReady.v1
      - session.runCommand.v1
      - session.runFenced.v1
      - session.snapshotActivated.v1
      - session.spawnResolved.v1
      - session.successorStarted.v1
host_activities:
  imports: [contracts, domain-policy, kernel, platform-scan, ports/code-host, ports/secret-store, ports/worker-runtime]
---

# feature-session (feature)

The session host checks each complete output before any content leaves private staging.

The workflow interprets the run, turn and fence machines. It exchanges references with control and host activities and leaves storage and provider access to them.

## Boundary

- **Owns** buffering, exact scans, withholding, private quarantine and pre-push checks in a fresh bare mirror.
- **Uses** the worker runtime's validated events, the secret store's list and get operations, platform-scan, domain-policy path matching, the code-host ref grammar, the change summary contract and kernel results.
- **Relies on** trusted host composition to bind the project and run, provide current and rotated credentials, keep content under its original access controls and open a secret incident. The host has no database access.

## Interface

`./workflows` exports `RunWorkflow` under the child contract name `session.RunWorkflow.v1`. It takes a `RunStart` and returns a final `RunOutcome`. The `runState` query reports the current run state tag. A stopped run waits for a command or successor.

`./activities/host` exports `handleOutput(host, input)` and its host and input types.

- Supply one complete runtime stream for a transcript. Only assistant text contributes bytes. For a journal, artifact or log, supply the expected byte length and all writes for that payload. The exact scanner's input limit applies to the whole payload.
- The host reads only values under `contained/<projectId>/`. The project must fit one secret name segment. After these reads, `activeValues` supplies all current provider values, earlier values from the same interval and the run bearer. Every batch must pass `scanExact`.
- Only the bound content sink receives clean transcript, journal or artifact bytes. Log text stays private. The result carries only kind and byte count or a fixed failure code.
- A match, missing values, failed scan, overflow or incomplete input withholds release. The host quarantines the staged source privately, receiving only the bytes buffered so far, and requests containment with the reason even if quarantine fails. Sink errors are fixed codes.

`checkPush(host, input)` checks a proposed push without contacting a remote. The connector owns transport.

- Trusted composition supplies a frozen assignment clone, a new mirror path under private host storage, the repository, full base and head commit IDs, source and destination branch names, labels and a private diff reference. Git reads only the clone's object store. The host checks a fresh pack with strict fsck and refuses gitlinks, submodule declarations and incomplete history.
- Supply the pinned scanner, the compiled policy's protected paths, masked directory roots, contract test paths, exact paths amended for this item and head, and all prior PoC records for the repository. The host checks the combined diff and individual changes, including commit metadata and raw changed blobs. The exact scan limit applies to their aggregate. A scan failure or finding requests private quarantine and containment.
- For a `poc/*` destination, use the fork point as base and retain the returned commit and stable patch IDs, including the combined patch ID. A null ID means an empty diff. Ordinary pushes refuse PoC sources, ancestry and matching patches. Partial squashes and rewrites can have different patch IDs.
- Only after all four checks pass does `stage` receive the validated `ChangeSummary` and corresponding diff bytes. The result binds the verdict digests to the checked head. Errors carry fixed codes.

## State

The host keeps one bounded buffer per call. The caller owns the verified mirror on success and keeps it stable through push. On denial the host attempts to remove the private mirror. Temporal history carries the run state, effect sequence, check-in counters and pending signals across turns.
