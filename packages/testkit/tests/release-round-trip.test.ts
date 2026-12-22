// Round-trip tests of the generated release Temporal declarations and signals against domain-releases.

import assert from "node:assert/strict";
import { test } from "node:test";
import { ActivityContractError, checkSignal, SignalContractError } from "@acharapakha/factory-contracts";
import { signals } from "@acharapakha/factory-contracts/temporal";
import {
  ACCEPTS_TRANSFER,
  admitItem,
  readTransfer,
  resolveRuntime,
  selectionTransition,
} from "@acharapakha/factory-domain-releases";
import {
  aCompatibilityEvidence,
  aComponent,
  aMigrationCommandKey,
  aMigrationRequest,
  anAdmissionScope,
  aResolutionScope,
  aRuntimeManifest,
  createReleaseHarness,
  ReleaseConflictError,
  sha,
  toDomainCohort,
  toDomainFollowPolicy,
  toDomainMigrationDisposition,
  toDomainRuntimeChoice,
} from "./fixtures/release-round-trip.ts";

// Why: admission pins an item once under (projectId, itemId, admissionId, workType, riskRef), replays
// the saved ItemManifest even after pointers move, conflicts on a mutated request identity, and maps
// cohort variant and pinnedRuntimeRef back into domain-releases without losing experiment or pin.
test("releases.resolveItemManifest.v1 round-trips stable and canary pins, replays exact retries and conflicts on drift", async () => {
  const canaryRuntime = aRuntimeManifest({
    manifestId: "rm-canary-1",
    cohort: { variant: "canary", experimentId: "exp-alpha" },
    skillHex: "5",
    cliHex: "6",
    compatibilityEvidenceRefs: ["ce-canary-1"],
  });
  const canaryEvidence = aCompatibilityEvidence({
    evidenceId: "ce-canary-1",
    subjectManifestRefs: ["rm-canary-1"],
  });
  const harness = createReleaseHarness();
  harness.state.promotedRuntimes.unshift(canaryRuntime);
  harness.state.compatibilityEvidence.set(canaryEvidence.evidenceId, canaryEvidence);

  const stableScope = anAdmissionScope({
    projectId: "proj-1",
    itemId: "item-stable",
    admissionId: "adm-stable-1",
    workType: "ticket",
    riskRef: "risk-low",
  });
  const firstManifest = await harness.activities["releases.resolveItemManifest.v1"](stableScope);
  assert.equal(firstManifest.projectId, "proj-1");
  assert.equal(firstManifest.itemId, "item-stable");
  assert.deepEqual(firstManifest.cohort, { variant: "stable" });
  assert.equal(firstManifest.pinnedRuntimeRef, undefined);
  assert.deepEqual(toDomainCohort(firstManifest.cohort), { channel: "stable" });
  assert.deepEqual(toDomainFollowPolicy(firstManifest), { kind: "promoted" });

  const admitted = selectionTransition(admitItem(), {
    type: "eligible_release_selected",
    itemManifestRef: firstManifest.manifestId,
  });
  assert.deepEqual(admitted, {
    ok: true,
    value: { state: { tag: "admitted", itemManifestRef: firstManifest.manifestId }, effects: [] },
  });

  // Promote a newer release pointer; retrying the exact AdmissionScope must replay the original pin and instant.
  harness.state.promotedReleases.unshift({
    releaseId: "rel-2",
    workflowBuild: aComponent("workflow_build", "factory-worker", "1.1.0", "7"),
    pack: aComponent("work_type_pack", "ticket", "1.1.0", "8"),
    effectiveWorkDefinitionRef: "wd-ticket-2",
    cohort: { variant: "stable" },
    followPolicy: "promoted",
    runtimeManifestId: "rm-1",
    admittedAt: "2026-12-22T11:00:00.000Z",
  });
  const replayedManifest = await harness.activities["releases.resolveItemManifest.v1"](stableScope);
  assert.deepEqual(replayedManifest, firstManifest);

  // Changing admissionId, workType or riskRef on an already-pinned item fails closed as a conflict.
  const drifts = [{ admissionId: "adm-stable-2" }, { workType: "feature" }, { riskRef: "risk-high" }];
  for (const drift of drifts) {
    await assert.rejects(
      () =>
        harness.activities["releases.resolveItemManifest.v1"](
          anAdmissionScope({
            projectId: "proj-1",
            itemId: "item-stable",
            admissionId: "adm-stable-1",
            workType: "ticket",
            riskRef: "risk-low",
            ...drift,
          }),
        ),
      ReleaseConflictError,
    );
  }

  // Canary pinned admission preserves experimentId and pinnedRuntimeRef across domain-releases resolveRuntime.
  harness.state.promotedReleases.unshift({
    releaseId: "rel-canary-1",
    workflowBuild: aComponent("workflow_build", "factory-worker", "1.2.0", "9"),
    pack: aComponent("work_type_pack", "ticket", "1.2.0", "e"),
    effectiveWorkDefinitionRef: "wd-ticket-canary",
    cohort: { variant: "canary", experimentId: "exp-alpha" },
    followPolicy: "pinned",
    runtimeManifestId: "rm-canary-1",
    admittedAt: "2026-12-22T12:00:00.000Z",
  });
  const canaryManifest = await harness.activities["releases.resolveItemManifest.v1"](
    anAdmissionScope({
      projectId: "proj-1",
      itemId: "item-canary",
      admissionId: "adm-canary-1",
      workType: "ticket",
      riskRef: "risk-canary",
    }),
  );
  assert.deepEqual(canaryManifest.cohort, { variant: "canary", experimentId: "exp-alpha" });
  assert.equal(canaryManifest.pinnedRuntimeRef, "rm-canary-1");
  const choice = resolveRuntime({
    cohort: toDomainCohort(canaryManifest.cohort),
    follow: toDomainFollowPolicy(canaryManifest),
    candidates: harness.state.promotedRuntimes.map((rm) => ({
      runtimeManifestRef: rm.manifestId,
      cohort: toDomainCohort(rm.cohort),
      digests: rm.components.map((c) => c.digest),
      ...(rm.compatibilityEvidenceRefs[0] === undefined
        ? {}
        : { compatibilityEvidenceRef: rm.compatibilityEvidenceRefs[0] }),
    })),
    revokedDigests: [],
  });
  assert.deepEqual(choice, {
    ok: true,
    value: { runtimeManifestRef: "rm-canary-1", compatibilityEvidenceRef: "ce-canary-1" },
  });
});

// Why: stage entry must ignore unverified/failed compatibility evidence, record revision 0 on resolved,
// and keep no_eligible_runtime waiting in unavailable separately from runtime_revoked and MIGRATION_REQUIRED parks.
test("releases.resolveRuntime.v1 at stage_entered requires passing evidence and distinguishes unavailable from both parked reasons", async () => {
  const harness = createReleaseHarness();
  const manifest = await harness.activities["releases.resolveItemManifest.v1"](anAdmissionScope());

  // Add newer runtime candidates whose evidence failed or is incomplete: neither may authorize launch.
  const failedEv = aCompatibilityEvidence({
    evidenceId: "ce-failed",
    subjectManifestRefs: ["rm-failed"],
    outcome: "fail",
  });
  const incompleteEv = aCompatibilityEvidence({
    evidenceId: "ce-incomplete",
    subjectManifestRefs: ["rm-incomplete"],
    outcome: "incomplete",
  });
  harness.state.compatibilityEvidence.set(failedEv.evidenceId, failedEv);
  harness.state.compatibilityEvidence.set(incompleteEv.evidenceId, incompleteEv);
  harness.state.promotedRuntimes.unshift(
    aRuntimeManifest({
      manifestId: "rm-failed",
      skillHex: "5",
      cliHex: "6",
      compatibilityEvidenceRefs: ["ce-failed"],
    }),
    aRuntimeManifest({
      manifestId: "rm-incomplete",
      skillHex: "7",
      cliHex: "8",
      compatibilityEvidenceRefs: ["ce-incomplete"],
    }),
  );

  const resolved = await harness.activities["releases.resolveRuntime.v1"](
    aResolutionScope({
      projectId: "proj-1",
      itemId: "item-1",
      itemManifestRef: manifest.manifestId,
      workflowId: "wi/item-1",
      effectSeq: 1,
      traversalId: "trav-1",
      trigger: { variant: "stage_entered" },
    }),
  );
  assert.equal(resolved.variant, "resolved");
  assert.equal(resolved.runtimeManifestRef, "rm-1");
  assert.equal(resolved.compatibilityEvidenceRef, "ce-rm-1");
  assert.equal(resolved.selectionRevision, 0);
  assert.equal(harness.state.stageRuntimes.length, 1);
  assert.equal(harness.state.stageRuntimes[0]?.selectionRevision, 0);

  const admitted = selectionTransition(admitItem(), {
    type: "eligible_release_selected",
    itemManifestRef: manifest.manifestId,
  });
  assert.ok(admitted.ok);
  const entered = selectionTransition(admitted.value.state, {
    type: "stage_entered",
    traversalId: "trav-1",
    runtime: toDomainRuntimeChoice(resolved),
  });
  assert.deepEqual(entered, {
    ok: true,
    value: {
      state: {
        tag: "stage_active",
        itemManifestRef: manifest.manifestId,
        traversalId: "trav-1",
        runtime: { runtimeManifestRef: "rm-1", compatibilityEvidenceRef: "ce-rm-1" },
      },
      effects: [],
    },
  });

  // No passing candidate for cohort -> unavailable(no_eligible_runtime), no launch row recorded.
  harness.state.compatibilityEvidence.delete("ce-rm-1");
  const unavailable = await harness.activities["releases.resolveRuntime.v1"](
    aResolutionScope({
      projectId: "proj-1",
      itemId: "item-1",
      itemManifestRef: manifest.manifestId,
      workflowId: "wi/item-1",
      effectSeq: 2,
      traversalId: "trav-2",
      trigger: { variant: "stage_entered" },
    }),
  );
  assert.deepEqual(unavailable, {
    variant: "unavailable",
    reason: "no_eligible_runtime",
    evidenceRef: "ev-no-eligible-trav-2-0",
  });
  assert.equal(harness.state.stageRuntimes.length, 1);

  // Restore passing evidence, then revoke a component of rm-1 -> parked(runtime_revoked).
  const ceRm1 = aCompatibilityEvidence({ evidenceId: "ce-rm-1", subjectManifestRefs: ["rm-1"] });
  harness.state.compatibilityEvidence.set(ceRm1.evidenceId, ceRm1);
  harness.state.revokedDigests.add(sha("3"));
  const parkedRevoked = await harness.activities["releases.resolveRuntime.v1"](
    aResolutionScope({
      projectId: "proj-1",
      itemId: "item-1",
      itemManifestRef: manifest.manifestId,
      workflowId: "wi/item-1",
      effectSeq: 3,
      traversalId: "trav-3",
      trigger: { variant: "stage_entered" },
    }),
  );
  assert.deepEqual(parkedRevoked, {
    variant: "parked",
    reason: "runtime_revoked",
    evidenceRef: "ev-runtime-revoked-trav-3-0",
  });

  // Revoking the pinned item manifest itself -> parked(MIGRATION_REQUIRED).
  harness.state.revokedItemManifests.add(manifest.manifestId);
  const parkedMigration = await harness.activities["releases.resolveRuntime.v1"](
    aResolutionScope({
      projectId: "proj-1",
      itemId: "item-1",
      itemManifestRef: manifest.manifestId,
      workflowId: "wi/item-1",
      effectSeq: 4,
      traversalId: "trav-4",
      trigger: { variant: "stage_entered" },
    }),
  );
  assert.deepEqual(parkedMigration, {
    variant: "parked",
    reason: "MIGRATION_REQUIRED",
    evidenceRef: `ev-migration-required-${manifest.manifestId}`,
  });
});

// Why: revocation and post-park availability signals must round-trip unaffected no-ops, monotonic
// substitute revisions with VersionSetAdvanced, runtime-revoked parking, post-park resumption, and rework re-entry.
test("releases.resolveRuntime.v1 round-trips revocation signals, substitution, parking, post-park promotion and rework re-entry", async () => {
  const harness = createReleaseHarness();
  const rm2 = aRuntimeManifest({
    manifestId: "rm-2",
    skillHex: "5",
    cliHex: "4",
    compatibilityEvidenceRefs: ["ce-rm-2"],
  });
  const ce2 = aCompatibilityEvidence({ evidenceId: "ce-rm-2", subjectManifestRefs: ["rm-2"] });
  harness.state.promotedRuntimes.unshift(rm2);
  harness.state.compatibilityEvidence.set(ce2.evidenceId, ce2);

  const manifest = await harness.activities["releases.resolveItemManifest.v1"](anAdmissionScope());
  const initial = await harness.activities["releases.resolveRuntime.v1"](
    aResolutionScope({
      itemManifestRef: manifest.manifestId,
      effectSeq: 1,
      traversalId: "trav-1",
      trigger: { variant: "stage_entered" },
    }),
  );
  assert.equal(initial.variant, "resolved");
  assert.equal(initial.runtimeManifestRef, "rm-2");
  assert.equal(initial.selectionRevision, 0);

  let sel = selectionTransition(admitItem(), {
    type: "eligible_release_selected",
    itemManifestRef: manifest.manifestId,
  });
  assert.ok(sel.ok);
  sel = selectionTransition(sel.value.state, {
    type: "stage_entered",
    traversalId: "trav-1",
    runtime: toDomainRuntimeChoice(initial),
  });
  assert.ok(sel.ok);

  // 1. Revocation signal for an unrelated digest -> revocation_not_affecting (no new revision, no fence).
  const unrelatedSignal = checkSignal(signals["pipeline.runtimeRevoked.v1"], {
    revocationId: "rev-unrelated",
    componentDigest: sha("f"),
    scope: { projectId: "proj-1", itemId: "item-1" },
    effectiveAt: "2026-12-22T12:00:00.000Z",
    affectedManifestRefs: [],
  });
  checkSignal(signals["releases.revoked.v1"], unrelatedSignal);
  harness.state.revokedDigests.add(unrelatedSignal.componentDigest);

  const unaffected = await harness.activities["releases.resolveRuntime.v1"](
    aResolutionScope({
      itemManifestRef: manifest.manifestId,
      effectSeq: 2,
      traversalId: "trav-1",
      trigger: {
        variant: "runtime_revoked",
        revocationId: unrelatedSignal.revocationId,
        revokedDigest: unrelatedSignal.componentDigest,
      },
    }),
  );
  assert.deepEqual(unaffected, {
    variant: "revocation_not_affecting",
    evidenceRef: "ev-unaffected-rev-unrelated",
  });
  assert.equal(harness.state.stageRuntimes.length, 1);
  assert.equal(harness.state.versionAdvances.length, 0);

  // 2. Revocation of rm-2's skill digest -> substitute rm-1 at selectionRevision 1, VersionSetAdvanced + fence.
  const subSignal = checkSignal(signals["pipeline.runtimeRevoked.v1"], {
    revocationId: "rev-skill-5",
    componentDigest: sha("5"),
    scope: { projectId: "proj-1", itemId: "item-1" },
    effectiveAt: "2026-12-22T12:05:00.000Z",
    affectedManifestRefs: ["rm-2"],
  });
  harness.state.revokedDigests.add(subSignal.componentDigest);

  const substituted = await harness.activities["releases.resolveRuntime.v1"](
    aResolutionScope({
      itemManifestRef: manifest.manifestId,
      effectSeq: 3,
      traversalId: "trav-1",
      trigger: {
        variant: "runtime_revoked",
        revocationId: subSignal.revocationId,
        revokedDigest: subSignal.componentDigest,
      },
    }),
  );
  assert.equal(substituted.variant, "resolved");
  assert.equal(substituted.runtimeManifestRef, "rm-1");
  assert.equal(substituted.selectionRevision, 1);
  assert.equal(harness.state.versionAdvances.length, 1);
  assert.equal(harness.state.versionAdvances[0]?.reason, "safe_substitution");
  assert.equal(harness.state.versionAdvances[0]?.effectiveBoundary, "stage");

  sel = selectionTransition(sel.value.state, {
    type: "runtime_revoked",
    revokedDigest: subSignal.componentDigest,
    substitute: { ok: true, value: toDomainRuntimeChoice(substituted) },
  });
  assert.ok(sel.ok);
  assert.equal(sel.value.state.tag, "stage_active");
  assert.deepEqual(sel.value.effects, [
    { kind: "fence_traversal", traversalId: "trav-1", revokedDigest: subSignal.componentDigest },
  ]);

  // 3. Revocation of shared CLI digest -> no substitute left -> parked(runtime_revoked) + fence.
  const cliSignal = checkSignal(signals["pipeline.runtimeRevoked.v1"], {
    revocationId: "rev-cli-4",
    componentDigest: sha("4"),
    scope: { projectId: "proj-1", itemId: "item-1" },
    effectiveAt: "2026-12-22T12:10:00.000Z",
    affectedManifestRefs: ["rm-1", "rm-2"],
  });
  harness.state.revokedDigests.add(cliSignal.componentDigest);

  const parked = await harness.activities["releases.resolveRuntime.v1"](
    aResolutionScope({
      itemManifestRef: manifest.manifestId,
      effectSeq: 4,
      traversalId: "trav-1",
      trigger: {
        variant: "runtime_revoked",
        revocationId: cliSignal.revocationId,
        revokedDigest: cliSignal.componentDigest,
      },
    }),
  );
  assert.deepEqual(parked, {
    variant: "parked",
    reason: "runtime_revoked",
    evidenceRef: "ev-runtime-revoked-trav-1-2",
  });

  sel = selectionTransition(sel.value.state, {
    type: "runtime_revoked",
    revokedDigest: cliSignal.componentDigest,
    substitute: { ok: false, error: { reason: "runtime_revoked" } },
  });
  assert.ok(sel.ok);
  assert.equal(sel.value.state.tag, "parked_runtime_revoked");

  // 4. Promote rm-3 with clean components -> new_eligible_set_promoted resolves at revision 2 and unparks traversal.
  const rm3 = aRuntimeManifest({
    manifestId: "rm-3",
    skillHex: "7",
    cliHex: "8",
    compatibilityEvidenceRefs: ["ce-rm-3"],
  });
  const ce3 = aCompatibilityEvidence({ evidenceId: "ce-rm-3", subjectManifestRefs: ["rm-3"] });
  harness.state.promotedRuntimes.unshift(rm3);
  harness.state.compatibilityEvidence.set(ce3.evidenceId, ce3);

  const unparked = await harness.activities["releases.resolveRuntime.v1"](
    aResolutionScope({
      itemManifestRef: manifest.manifestId,
      effectSeq: 5,
      traversalId: "trav-1",
      trigger: { variant: "new_eligible_set_promoted", promotionId: "prom-3" },
    }),
  );
  assert.equal(unparked.variant, "resolved");
  assert.equal(unparked.runtimeManifestRef, "rm-3");
  assert.equal(unparked.selectionRevision, 2);
  assert.equal(harness.state.versionAdvances.at(-1)?.reason, "promotion");

  sel = selectionTransition(sel.value.state, {
    type: "new_eligible_set_promoted",
    runtime: toDomainRuntimeChoice(unparked),
  });
  assert.ok(sel.ok);
  assert.deepEqual(sel.value.state, {
    tag: "stage_active",
    itemManifestRef: manifest.manifestId,
    traversalId: "trav-1",
    runtime: { runtimeManifestRef: "rm-3", compatibilityEvidenceRef: "ce-rm-3" },
  });

  // 5. Rework re-entry starts a fresh traversal at selectionRevision 0.
  sel = selectionTransition(sel.value.state, { type: "rework_edge" });
  assert.ok(sel.ok);
  const reentry = await harness.activities["releases.resolveRuntime.v1"](
    aResolutionScope({
      itemManifestRef: manifest.manifestId,
      effectSeq: 6,
      traversalId: "trav-2",
      trigger: { variant: "stage_entered" },
    }),
  );
  assert.equal(reentry.variant, "resolved");
  assert.equal(reentry.selectionRevision, 0);
});

// Why: session-mode resolution on run/<runId> requires bidirectional session compatibility evidence
// covering active peers before advancing, falls back to the active stage set otherwise, and keeps sessionId unique.
test("releases.resolveRuntime.v1 at provision_session enforces bidirectional peer compatibility and unique session reservations", async () => {
  const harness = createReleaseHarness();
  const manifest = await harness.activities["releases.resolveItemManifest.v1"](anAdmissionScope());

  const stageEntry = await harness.activities["releases.resolveRuntime.v1"](
    aResolutionScope({
      itemManifestRef: manifest.manifestId,
      workflowId: "wi/item-1",
      effectSeq: 1,
      traversalId: "trav-1",
      trigger: { variant: "stage_entered" },
    }),
  );
  assert.equal(stageEntry.variant, "resolved");
  assert.equal(stageEntry.runtimeManifestRef, "rm-1");

  // Promote rm-2 with only stage-level evidence (no bidirectional session exchanges with rm-1).
  const rm2StageOnly = aRuntimeManifest({
    manifestId: "rm-2",
    skillHex: "5",
    cliHex: "6",
    compatibilityEvidenceRefs: ["ce-rm-2-stage", "ce-rm-2-session"],
  });
  const ceStageOnly = aCompatibilityEvidence({
    evidenceId: "ce-rm-2-stage",
    subjectManifestRefs: ["rm-2"],
    mode: "stage",
  });
  harness.state.promotedRuntimes.unshift(rm2StageOnly);
  harness.state.compatibilityEvidence.set(ceStageOnly.evidenceId, ceStageOnly);

  const fallbackSession = await harness.activities["releases.resolveRuntime.v1"](
    aResolutionScope({
      itemManifestRef: manifest.manifestId,
      workflowId: "run/run-1",
      effectSeq: 1,
      traversalId: "trav-1",
      trigger: { variant: "provision_session", assignmentId: "asg-1", sessionId: "sess-1" },
    }),
  );
  assert.equal(fallbackSession.variant, "resolved");
  assert.equal(fallbackSession.runtimeManifestRef, "rm-1");
  assert.equal(fallbackSession.selectionRevision, 1);
  assert.equal(harness.state.versionAdvances.length, 0);

  // Add bidirectional session-mode CompatibilityEvidence between rm-1 and rm-2 -> fresh session advances.
  const ceSession = aCompatibilityEvidence({
    evidenceId: "ce-rm-2-session",
    subjectManifestRefs: ["rm-2"],
    testedManifestIds: ["rm-1", "rm-2"],
    mode: "session",
    exchanges: [
      { producer: "rm-1", consumer: "rm-2", direction: "forward_handoff" },
      { producer: "rm-2", consumer: "rm-1", direction: "reverse_feedback" },
    ],
  });
  harness.state.compatibilityEvidence.set(ceSession.evidenceId, ceSession);

  const advancedSession = await harness.activities["releases.resolveRuntime.v1"](
    aResolutionScope({
      itemManifestRef: manifest.manifestId,
      workflowId: "run/run-2",
      effectSeq: 1,
      traversalId: "trav-1",
      trigger: { variant: "provision_session", assignmentId: "asg-2", sessionId: "sess-2" },
    }),
  );
  assert.equal(advancedSession.variant, "resolved");
  assert.equal(advancedSession.runtimeManifestRef, "rm-2");
  assert.equal(advancedSession.compatibilityEvidenceRef, "ce-rm-2-session");
  assert.equal(advancedSession.selectionRevision, 2);
  assert.equal(harness.state.versionAdvances.length, 1);
  assert.equal(harness.state.versionAdvances[0]?.effectiveBoundary, "session");
  assert.equal(harness.state.versionAdvances[0]?.reason, "promotion");

  let sel = selectionTransition(admitItem(), {
    type: "eligible_release_selected",
    itemManifestRef: manifest.manifestId,
  });
  assert.ok(sel.ok);
  sel = selectionTransition(sel.value.state, {
    type: "stage_entered",
    traversalId: "trav-1",
    runtime: toDomainRuntimeChoice(stageEntry),
  });
  assert.ok(sel.ok);
  sel = selectionTransition(sel.value.state, { type: "provision_session" });
  assert.ok(sel.ok);
  assert.equal(sel.value.state.tag, "stage_active");

  // Reusing an already-reserved sessionId under a new effect key fails closed.
  await assert.rejects(
    () =>
      harness.activities["releases.resolveRuntime.v1"](
        aResolutionScope({
          itemManifestRef: manifest.manifestId,
          workflowId: "run/run-3",
          effectSeq: 1,
          traversalId: "trav-1",
          trigger: { variant: "provision_session", assignmentId: "asg-2", sessionId: "sess-2" },
        }),
      ),
    ReleaseConflictError,
  );
});

// Why: migration checks must preserve every checkKey trigger, planned/unplanned target, rule or owner
// authority, all five unavailable reasons, selection parking/migration, and serialized ItemTransfer handoff.
test("releases.checkMigration.v1 round-trips all checkKey triggers, targets, migration dispositions, selection transitions and ItemTransfer", async () => {
  const harness = createReleaseHarness();
  const manifest = await harness.activities["releases.resolveItemManifest.v1"](anAdmissionScope());
  const stageResolved = await harness.activities["releases.resolveRuntime.v1"](
    aResolutionScope({
      itemManifestRef: manifest.manifestId,
      effectSeq: 1,
      traversalId: "trav-1",
      trigger: { variant: "stage_entered" },
    }),
  );

  // Configure planned targets: same-build plan-same, incompatible-transfer plan-v2, and build-b plan-b.
  harness.state.migrationPlans.set("im-same:plan-same", {
    targetManifestRef: "im-same",
    planRef: "plan-same",
    buildId: "1.0.0",
    acceptsTransfer: ACCEPTS_TRANSFER,
    evidenceObligationRefs: ["obl-same"],
  });
  harness.state.migrationPlans.set("im-v2:plan-v2", {
    targetManifestRef: "im-v2",
    planRef: "plan-v2",
    buildId: "build-v2",
    acceptsTransfer: [2],
    evidenceObligationRefs: ["obl-v2"],
  });
  harness.state.migrationPlans.set("im-b:plan-b", {
    targetManifestRef: "im-b",
    planRef: "plan-b",
    buildId: "build-b",
    acceptsTransfer: ACCEPTS_TRANSFER,
    evidenceObligationRefs: ["obl-audit-1", "obl-gate-2"],
  });

  // 1. Same build -> not_needed (command checkKey).
  const notNeeded = await harness.activities["releases.checkMigration.v1"](
    aMigrationRequest({
      itemManifestRef: manifest.manifestId,
      effectSeq: 10,
      boundaryTraversalId: "trav-1",
      checkKey: { variant: "command", commandKey: aMigrationCommandKey("cmd-same") },
      target: { variant: "planned", targetManifestRef: "im-same", planRef: "plan-same" },
    }),
  );
  assert.deepEqual(notNeeded, { variant: "not_needed" });
  assert.deepEqual(toDomainMigrationDisposition(notNeeded), { kind: "not_needed" });

  // 2. Target build does not accept transferMajor 1 -> unavailable(transfer_not_accepted).
  const badMajor = await harness.activities["releases.checkMigration.v1"](
    aMigrationRequest({
      itemManifestRef: manifest.manifestId,
      effectSeq: 11,
      boundaryTraversalId: "trav-1",
      checkKey: { variant: "command", commandKey: aMigrationCommandKey("cmd-major") },
      target: { variant: "planned", targetManifestRef: "im-v2", planRef: "plan-v2" },
    }),
  );
  assert.deepEqual(toDomainMigrationDisposition(badMajor), {
    kind: "unavailable",
    reason: "transfer_not_accepted",
  });

  // 3. Policy `never` -> unavailable(policy_never), even if tested evidence is added later.
  const policyNever = await harness.activities["releases.checkMigration.v1"](
    aMigrationRequest({
      itemManifestRef: manifest.manifestId,
      effectSeq: 12,
      boundaryTraversalId: "trav-1",
      checkKey: { variant: "command", commandKey: aMigrationCommandKey("cmd-never") },
      target: { variant: "planned", targetManifestRef: "im-b", planRef: "plan-b" },
    }),
  );
  assert.deepEqual(toDomainMigrationDisposition(policyNever), {
    kind: "unavailable",
    reason: "policy_never",
  });

  // 4. Policy `at_stage_boundary`, unplanned retirement trigger or planned without passing evidence -> untested.
  harness.state.migrationPolicy = "at_stage_boundary";
  harness.state.currentBuild = { buildId: "build-b", acceptsTransfer: ACCEPTS_TRANSFER };
  const unplannedRetirement = await harness.activities["releases.checkMigration.v1"](
    aMigrationRequest({
      itemManifestRef: manifest.manifestId,
      effectSeq: 13,
      boundaryTraversalId: "trav-1",
      checkKey: { variant: "trigger", triggerRef: "retire-build-1" },
      target: { variant: "unplanned" },
    }),
  );
  assert.deepEqual(toDomainMigrationDisposition(unplannedRetirement), {
    kind: "unavailable",
    reason: "untested",
  });

  const plannedUntested = await harness.activities["releases.checkMigration.v1"](
    aMigrationRequest({
      itemManifestRef: manifest.manifestId,
      effectSeq: 14,
      boundaryTraversalId: "trav-1",
      checkKey: { variant: "trigger", triggerRef: "deploy-build-b-untested" },
      target: { variant: "planned", targetManifestRef: "im-b", planRef: "plan-b" },
    }),
  );
  assert.deepEqual(toDomainMigrationDisposition(plannedUntested), {
    kind: "unavailable",
    reason: "untested",
  });

  // 5. Add passing migration CompatibilityEvidence covering source and target manifests -> rule-authorized!
  const migEvidence = aCompatibilityEvidence({
    evidenceId: "ce-mig-b",
    subjectManifestRefs: [manifest.manifestId, "im-b"],
    servingBuilds: [aComponent("workflow_build", "factory-worker", "2.0.0", "e")],
  });
  harness.state.compatibilityEvidence.set(migEvidence.evidenceId, migEvidence);

  const ruleAuthorized = await harness.activities["releases.checkMigration.v1"](
    aMigrationRequest({
      itemManifestRef: manifest.manifestId,
      effectSeq: 15,
      boundaryTraversalId: "trav-1",
      checkKey: { variant: "trigger", triggerRef: "deploy-build-b-tested" },
      target: { variant: "planned", targetManifestRef: "im-b", planRef: "plan-b" },
    }),
  );
  assert.deepEqual(ruleAuthorized, {
    variant: "authorized",
    toBuild: "build-b",
    compatibilityEvidenceRef: "ce-mig-b",
    authorization: { variant: "rule", ruleRef: "rule-mig-boundary" },
    evidenceObligationRefs: ["obl-audit-1", "obl-gate-2"],
  });
  assert.deepEqual(toDomainMigrationDisposition(ruleAuthorized), {
    kind: "authorized",
    toBuild: "build-b",
  });

  // A second distinct trigger at the same source manifest and boundary cannot authorize another move.
  await assert.rejects(
    () =>
      harness.activities["releases.checkMigration.v1"](
        aMigrationRequest({
          itemManifestRef: manifest.manifestId,
          effectSeq: 19,
          boundaryTraversalId: "trav-1",
          checkKey: { variant: "trigger", triggerRef: "deploy-duplicate-at-boundary" },
          target: { variant: "planned", targetManifestRef: "im-b", planRef: "plan-b" },
        }),
      ),
    ReleaseConflictError,
  );

  // 6. Under `ask` policy on a new boundary traversal: decision_required, declined, then owner-approved via signal.
  harness.state.migrationPolicy = "ask";
  const askPending = await harness.activities["releases.checkMigration.v1"](
    aMigrationRequest({
      itemManifestRef: manifest.manifestId,
      effectSeq: 16,
      boundaryTraversalId: "trav-2",
      checkKey: { variant: "manifest_revoked", triggerRef: "rev-manifest-1", revokedDigest: sha("1") },
      target: { variant: "planned", targetManifestRef: "im-b", planRef: "plan-b" },
    }),
  );
  assert.deepEqual(toDomainMigrationDisposition(askPending), {
    kind: "unavailable",
    reason: "decision_required",
  });

  // Drive selectionTransition on manifest_revoked from stage_active (fences) and between_stages (no fence).
  let activeSel = selectionTransition(admitItem(), {
    type: "eligible_release_selected",
    itemManifestRef: manifest.manifestId,
  });
  assert.ok(activeSel.ok);
  activeSel = selectionTransition(activeSel.value.state, {
    type: "stage_entered",
    traversalId: "trav-2",
    runtime: toDomainRuntimeChoice(stageResolved),
  });
  assert.ok(activeSel.ok);
  const activeRevoked = selectionTransition(activeSel.value.state, {
    type: "manifest_revoked",
    revokedDigest: sha("1"),
    migration: toDomainMigrationDisposition(askPending),
  });
  assert.ok(activeRevoked.ok);
  assert.equal(activeRevoked.value.state.tag, "parked_migration_required");
  assert.deepEqual(activeRevoked.value.effects, [
    { kind: "fence_traversal", traversalId: "trav-2", revokedDigest: sha("1") },
  ]);

  const betweenSel = selectionTransition(activeSel.value.state, { type: "stage_exited" });
  assert.ok(betweenSel.ok);
  const betweenParked = selectionTransition(betweenSel.value.state, {
    type: "manifest_revoked",
    revokedDigest: sha("1"),
    migration: toDomainMigrationDisposition(askPending),
  });
  assert.ok(betweenParked.ok);
  assert.equal(betweenParked.value.state.tag, "parked_migration_required");
  assert.deepEqual(betweenParked.value.effects, []);

  // Declined owner decision -> unavailable(declined).
  const deniedSignal = checkSignal(signals["releases.approvalResolved.v1"], {
    approvalId: "appr-mig-deny",
    scopeDigest: sha("a"),
    state: "denied",
  });
  assert.equal(deniedSignal.state, "denied");
  harness.state.ownerDecisions.set(`proj-1:${manifest.manifestId}`, {
    decision: "declined",
    approvalRef: deniedSignal.approvalId,
  });
  const declined = await harness.activities["releases.checkMigration.v1"](
    aMigrationRequest({
      itemManifestRef: manifest.manifestId,
      effectSeq: 17,
      boundaryTraversalId: "trav-2",
      checkKey: { variant: "command", commandKey: aMigrationCommandKey("cmd-ask-declined") },
      target: { variant: "planned", targetManifestRef: "im-b", planRef: "plan-b" },
    }),
  );
  assert.deepEqual(toDomainMigrationDisposition(declined), {
    kind: "unavailable",
    reason: "declined",
  });

  // Approved owner decision -> authorized(owner) -> selectionTransition migrated + ItemTransfer readTransfer.
  const approvedSignal = checkSignal(signals["releases.approvalResolved.v1"], {
    approvalId: "appr-mig-ok",
    scopeDigest: sha("b"),
    state: "approved",
  });
  harness.state.ownerDecisions.set(`proj-1:${manifest.manifestId}`, {
    decision: "approved",
    approvalRef: approvedSignal.approvalId,
  });
  const ownerAuthorized = await harness.activities["releases.checkMigration.v1"](
    aMigrationRequest({
      itemManifestRef: manifest.manifestId,
      effectSeq: 18,
      boundaryTraversalId: "trav-2",
      checkKey: { variant: "command", commandKey: aMigrationCommandKey("cmd-ask-approved") },
      target: { variant: "planned", targetManifestRef: "im-b", planRef: "plan-b" },
    }),
  );
  assert.deepEqual(ownerAuthorized, {
    variant: "authorized",
    toBuild: "build-b",
    compatibilityEvidenceRef: "ce-mig-b",
    authorization: { variant: "owner", ownerAuthorizationRef: "appr-mig-ok" },
    evidenceObligationRefs: ["obl-audit-1", "obl-gate-2"],
  });

  const domainAuthorized = toDomainMigrationDisposition(ownerAuthorized);
  assert.equal(domainAuthorized.kind, "authorized");
  const migrated = selectionTransition(betweenParked.value.state, {
    type: "migration_authorized",
    toBuild: domainAuthorized.toBuild,
  });
  assert.deepEqual(migrated, {
    ok: true,
    value: { state: { tag: "migrated", itemManifestRef: manifest.manifestId, toBuild: "build-b" }, effects: [] },
  });

  const rawTransfer: unknown = {
    transferMajor: 1,
    item: { tag: "between_stages", boundaryTraversalId: "trav-2" },
    intakeRecordRef: "intake-1",
    itemManifestRef: "im-b",
    edgeCounters: { "implement->validate": 1 },
    extensions: [{ pack: "ticket" }],
    openObligations: [{ kind: "approval", ref: approvedSignal.approvalId }],
    deadlines: [{ kind: "sla", at: 1_767_323_045_006 }],
    assignmentLineage: ["asg-1"],
    lineageDepth: 1,
    effectSeq: 18,
    committedEffects: ["wi/item-1:1", "wi/item-1:18"],
    evidenceRefs: ["ce-mig-b", "obl-audit-1", "obl-gate-2"],
    linkedWaits: [],
  };
  const initialTransfer = readTransfer(rawTransfer);
  assert.ok(initialTransfer.ok);
  const wireTransfer: unknown = JSON.parse(JSON.stringify(initialTransfer.value));
  assert.deepEqual(readTransfer(wireTransfer), initialTransfer);
});

// Why: durable workflow effect keys replay stored parks/dispositions across pointer changes and conflict
// on mutated inputs, while generated declarations reject cross-item workflow bindings and malformed signals before running handlers.
test("release declarations replay exact workflow effect envelopes, conflict on altered inputs and fail closed on invalid wire payloads", async () => {
  const harness = createReleaseHarness();
  const manifest = await harness.activities["releases.resolveItemManifest.v1"](anAdmissionScope());

  // 1. Replay an unavailable runtime result even after passing evidence is restored; conflict on changed trigger.
  harness.state.compatibilityEvidence.delete("ce-rm-1");
  const unavailableReq = aResolutionScope({
    itemManifestRef: manifest.manifestId,
    workflowId: "wi/item-1",
    effectSeq: 7,
    traversalId: "trav-replay",
    trigger: { variant: "stage_entered" },
  });
  const firstUnavailable = await harness.activities["releases.resolveRuntime.v1"](unavailableReq);
  assert.equal(firstUnavailable.variant, "unavailable");

  const restoredEv = aCompatibilityEvidence({ evidenceId: "ce-rm-1", subjectManifestRefs: ["rm-1"] });
  harness.state.compatibilityEvidence.set(restoredEv.evidenceId, restoredEv);
  const replayedUnavailable = await harness.activities["releases.resolveRuntime.v1"](unavailableReq);
  assert.deepEqual(replayedUnavailable, firstUnavailable);
  assert.equal(harness.state.stageRuntimes.length, 0);

  // Identical local IDs in proj-2 isolate effect and pin state; referencing a proj-2-only pin from proj-1 fails closed.
  const p2Manifest = await harness.activities["releases.resolveItemManifest.v1"](
    anAdmissionScope({ projectId: "proj-2", itemId: "item-1", admissionId: "adm-1" }),
  );
  const p2OnlyManifest = await harness.activities["releases.resolveItemManifest.v1"](
    anAdmissionScope({ projectId: "proj-2", itemId: "item-p2-only", admissionId: "adm-p2-only" }),
  );
  const p2Resolved = await harness.activities["releases.resolveRuntime.v1"](
    aResolutionScope({
      projectId: "proj-2",
      itemId: "item-1",
      itemManifestRef: p2Manifest.manifestId,
      workflowId: "wi/item-1",
      effectSeq: 7,
      traversalId: "trav-replay",
      trigger: { variant: "stage_entered" },
    }),
  );
  assert.equal(p2Resolved.variant, "resolved");
  assert.equal(harness.state.stageRuntimes.length, 1);

  await assert.rejects(
    () =>
      harness.activities["releases.resolveRuntime.v1"](
        aResolutionScope({
          projectId: "proj-1",
          itemId: "item-p2-only",
          itemManifestRef: p2OnlyManifest.manifestId,
          workflowId: "wi/item-p2-only",
          effectSeq: 1,
          traversalId: "trav-foreign",
          trigger: { variant: "stage_entered" },
        }),
      ),
    ReleaseConflictError,
  );
  assert.equal(harness.state.stageRuntimes.length, 1);

  await assert.rejects(
    () =>
      harness.activities["releases.resolveRuntime.v1"](
        aResolutionScope({
          ...unavailableReq,
          traversalId: "trav-different",
        }),
      ),
    ReleaseConflictError,
  );

  // 2. Replay a migration check across later policy change; conflict on mutated checkKey under same effectSeq.
  harness.state.migrationPlans.set("im-b:plan-b", {
    targetManifestRef: "im-b",
    planRef: "plan-b",
    buildId: "build-b",
    acceptsTransfer: ACCEPTS_TRANSFER,
    evidenceObligationRefs: ["obl-1"],
  });
  const migEv = aCompatibilityEvidence({
    evidenceId: "ce-mig-replay",
    subjectManifestRefs: [manifest.manifestId, "im-b"],
  });
  harness.state.compatibilityEvidence.set(migEv.evidenceId, migEv);
  harness.state.migrationPolicy = "never";

  const migReq = aMigrationRequest({
    itemManifestRef: manifest.manifestId,
    workflowId: "wi/item-1",
    effectSeq: 8,
    boundaryTraversalId: "trav-1",
    checkKey: { variant: "trigger", triggerRef: "trig-1" },
    target: { variant: "planned", targetManifestRef: "im-b", planRef: "plan-b" },
  });
  const firstDisposition = await harness.activities["releases.checkMigration.v1"](migReq);
  assert.deepEqual(toDomainMigrationDisposition(firstDisposition), {
    kind: "unavailable",
    reason: "policy_never",
  });

  harness.state.migrationPolicy = "at_stage_boundary";
  const replayedDisposition = await harness.activities["releases.checkMigration.v1"](migReq);
  assert.deepEqual(replayedDisposition, firstDisposition);

  await assert.rejects(
    () =>
      harness.activities["releases.checkMigration.v1"](
        aMigrationRequest({
          ...migReq,
          checkKey: { variant: "trigger", triggerRef: "trig-2" },
        }),
      ),
    ReleaseConflictError,
  );

  // 3. Generated activity and signal wrappers fail closed before running handlers on invalid wire payloads.
  await assert.rejects(
    () =>
      harness.activities["releases.resolveRuntime.v1"]({
        ...unavailableReq,
        workflowId: "wi/other-item",
        effectSeq: 99,
      }),
    (err: unknown) =>
      err instanceof ActivityContractError &&
      err.code === "invalid_request" &&
      err.nonRetryable &&
      err.details.some((d) => d.includes("release-workflow-bound")),
  );

  await assert.rejects(
    () =>
      harness.activities["releases.checkMigration.v1"]({
        ...migReq,
        workflowId: "wi/other-item",
        effectSeq: 100,
      }),
    (err: unknown) =>
      err instanceof ActivityContractError &&
      err.code === "invalid_request" &&
      err.nonRetryable &&
      err.details.some((d) => d.includes("release-workflow-bound")),
  );

  await assert.rejects(
    () =>
      harness.activities["releases.resolveItemManifest.v1"]({
        ...anAdmissionScope(),
        workType: "BAD UPPER",
      }),
    (err: unknown) => err instanceof ActivityContractError && err.code === "invalid_request" && err.nonRetryable,
  );

  assert.throws(
    () =>
      checkSignal(signals["pipeline.runtimeRevoked.v1"], {
        revocationId: "rev-bad",
        componentDigest: "not-a-digest",
        scope: { projectId: "proj-1", itemId: "item-1" },
        effectiveAt: "2026-12-22T12:00:00.000Z",
        affectedManifestRefs: [],
      }),
    SignalContractError,
  );
});
