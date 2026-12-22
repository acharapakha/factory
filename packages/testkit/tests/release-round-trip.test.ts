// Round-trip tests of the generated release Temporal declarations and signals against domain-releases.

import assert from "node:assert/strict";
import { test } from "node:test";
import { checkSignal } from "@acharapakha/factory-contracts";
import { signals } from "@acharapakha/factory-contracts/temporal";
import { ACCEPTS_TRANSFER, admitItem, resolveRuntime, selectionTransition } from "@acharapakha/factory-domain-releases";
import {
  aCommandKey,
  aMigration,
  anAdmission,
  aResolution,
  createReleaseHarness,
  isIdempotencyConflict,
  sha,
  toDomainCohort,
  toDomainFollowPolicy,
  toDomainMigrationDisposition,
  toDomainRuntimeChoice,
} from "./fixtures/release-round-trip.ts";

// Why: admission pins stable and canary manifests once, replays retries after pointer movement, and conflicts on drift.
test("releases.resolveItemManifest.v1 round-trips stable and canary pins, replays retries and conflicts on drift", async () => {
  const { state, activities } = createReleaseHarness();
  const resolveItem = activities["releases.resolveItemManifest.v1"];
  const canaryCohort = { variant: "canary", experimentId: "exp-alpha" } as const;
  state.runtimes.unshift({
    id: "rm-canary-1",
    cohort: canaryCohort,
    digests: [sha("5")],
    evidenceRefs: ["ce-canary-1"],
  });
  state.evidence.set("ce-canary-1", { subjects: ["rm-canary-1"], outcome: "pass" });

  const stableScope = anAdmission({ itemId: "item-stable", admissionId: "adm-stable-1" });
  const first = await resolveItem(stableScope);
  assert.deepEqual(toDomainCohort(first.cohort), { channel: "stable" });
  assert.deepEqual(toDomainFollowPolicy(first), { kind: "promoted" });

  state.releases.unshift({ releaseId: "rel-2", admittedAt: "2026-12-22T11:00:00.000Z" });
  assert.deepEqual(await resolveItem(stableScope), first);
  await assert.rejects(
    () => resolveItem(anAdmission({ ...stableScope, admissionId: "adm-stable-2" })),
    isIdempotencyConflict,
  );

  state.releases.unshift({
    releaseId: "rel-canary-1",
    cohort: canaryCohort,
    pinnedRuntimeId: "rm-canary-1",
    admittedAt: "2026-12-22T12:00:00.000Z",
  });
  const canary = await resolveItem(anAdmission({ itemId: "item-canary", admissionId: "adm-canary-1" }));
  assert.deepEqual(canary.cohort, canaryCohort);
  assert.equal(canary.pinnedRuntimeRef, "rm-canary-1");
  const picked = resolveRuntime({
    cohort: toDomainCohort(canary.cohort),
    follow: toDomainFollowPolicy(canary),
    candidates: [
      {
        runtimeManifestRef: "rm-canary-2",
        cohort: { channel: "canary", experimentId: "exp-alpha" },
        digests: [sha("6")],
        compatibilityEvidenceRef: "ce-canary-2",
      },
      {
        runtimeManifestRef: "rm-canary-1",
        cohort: { channel: "canary", experimentId: "exp-alpha" },
        digests: [sha("5")],
        compatibilityEvidenceRef: "ce-canary-1",
      },
    ],
    revokedDigests: [],
  });
  assert.deepEqual(picked, {
    ok: true,
    value: { runtimeManifestRef: "rm-canary-1", compatibilityEvidenceRef: "ce-canary-1" },
  });
});

// Why: stage_entered ignores non-passing evidence, records revision 0, and maps unavailable separately from both parked reasons.
test("releases.resolveRuntime.v1 at stage_entered requires passing evidence and distinguishes unavailable from both parked reasons", async () => {
  const { state, activities } = createReleaseHarness();
  const resolveRt = activities["releases.resolveRuntime.v1"];
  const manifest = await activities["releases.resolveItemManifest.v1"](anAdmission());
  state.evidence.set("ce-fail", { subjects: ["rm-fail"], outcome: "fail" });
  state.evidence.set("ce-inc", { subjects: ["rm-inc"], outcome: "incomplete" });
  state.runtimes.unshift(
    { id: "rm-fail", digests: [sha("5")], evidenceRefs: ["ce-fail"] },
    { id: "rm-inc", digests: [sha("7")], evidenceRefs: ["ce-inc"] },
  );

  const resolved = await resolveRt(aResolution({ effectSeq: 1, traversalId: "trav-1" }));
  assert.equal(resolved.variant, "resolved");
  assert.equal(resolved.selectionRevision, 0);
  assert.deepEqual(toDomainRuntimeChoice(resolved), {
    runtimeManifestRef: "rm-1",
    compatibilityEvidenceRef: "ce-rm-1",
  });

  state.evidence.delete("ce-rm-1");
  assert.deepEqual(await resolveRt(aResolution({ effectSeq: 2, traversalId: "trav-2" })), {
    variant: "unavailable",
    reason: "no_eligible_runtime",
    evidenceRef: "ev-no-eligible-trav-2-0",
  });
  state.evidence.set("ce-rm-1", { subjects: ["rm-1"], outcome: "pass" });
  state.revokedDigests.add(sha("3"));
  assert.deepEqual(await resolveRt(aResolution({ effectSeq: 3, traversalId: "trav-3" })), {
    variant: "parked",
    reason: "runtime_revoked",
    evidenceRef: "ev-runtime-revoked-trav-3-0",
  });
  state.revokedItemManifests.add(manifest.manifestId);
  assert.deepEqual(await resolveRt(aResolution({ effectSeq: 4, traversalId: "trav-4" })), {
    variant: "parked",
    reason: "MIGRATION_REQUIRED",
    evidenceRef: `ev-migration-required-${manifest.manifestId}`,
  });
  assert.equal(state.stageRuntimes.length, 1);
});

// Why: revocation and post-park signals round-trip unaffected no-ops, substitution, parking, unparking, and rework re-entry.
test("releases.resolveRuntime.v1 round-trips revocation signals, substitution, parking, post-park promotion and rework re-entry", async () => {
  const { state, activities } = createReleaseHarness();
  const resolveRt = activities["releases.resolveRuntime.v1"];
  state.runtimes.unshift({ id: "rm-2", digests: [sha("5"), sha("4")], evidenceRefs: ["ce-rm-2"] });
  state.evidence.set("ce-rm-2", { subjects: ["rm-2"], outcome: "pass" });

  const manifest = await activities["releases.resolveItemManifest.v1"](anAdmission());
  const initial = await resolveRt(aResolution({ effectSeq: 1, traversalId: "trav-1" }));
  assert.equal(initial.variant, "resolved");
  assert.equal(initial.runtimeManifestRef, "rm-2");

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

  const revoke = async (effectSeq: number, revocationId: string, hex: string, affectedManifestRefs: string[]) => {
    const sig = checkSignal(signals["pipeline.runtimeRevoked.v1"], {
      revocationId,
      componentDigest: sha(hex),
      scope: { projectId: "proj-1", itemId: "item-1" },
      effectiveAt: "2026-12-22T12:00:00.000Z",
      affectedManifestRefs,
    });
    if (effectSeq === 2) checkSignal(signals["releases.revoked.v1"], sig);
    state.revokedDigests.add(sig.componentDigest);
    const trigger = {
      variant: "runtime_revoked" as const,
      revocationId: sig.revocationId,
      revokedDigest: sig.componentDigest,
    };
    return resolveRt(aResolution({ effectSeq, trigger }));
  };

  assert.deepEqual(await revoke(2, "rev-unrelated", "f", []), {
    variant: "revocation_not_affecting",
    evidenceRef: "ev-unaffected-rev-unrelated",
  });
  assert.equal(state.versionAdvances.length, 0);

  const sub = await revoke(3, "rev-skill-5", "5", ["rm-2"]);
  assert.equal(sub.variant, "resolved");
  assert.equal(sub.runtimeManifestRef, "rm-1");
  assert.equal(sub.selectionRevision, 1);
  assert.deepEqual(state.versionAdvances[0], { effectiveBoundary: "stage", reason: "safe_substitution" });

  sel = selectionTransition(sel.value.state, {
    type: "runtime_revoked",
    revokedDigest: sha("5"),
    substitute: { ok: true, value: toDomainRuntimeChoice(sub) },
  });
  assert.ok(sel.ok);
  assert.deepEqual(sel.value.effects, [{ kind: "fence_traversal", traversalId: "trav-1", revokedDigest: sha("5") }]);

  assert.deepEqual(await revoke(4, "rev-cli-4", "4", ["rm-1", "rm-2"]), {
    variant: "parked",
    reason: "runtime_revoked",
    evidenceRef: "ev-runtime-revoked-trav-1-2",
  });
  sel = selectionTransition(sel.value.state, {
    type: "runtime_revoked",
    revokedDigest: sha("4"),
    substitute: { ok: false, error: { reason: "runtime_revoked" } },
  });
  assert.ok(sel.ok);
  assert.equal(sel.value.state.tag, "parked_runtime_revoked");

  state.runtimes.unshift({ id: "rm-3", digests: [sha("7"), sha("8")], evidenceRefs: ["ce-rm-3"] });
  state.evidence.set("ce-rm-3", { subjects: ["rm-3"], outcome: "pass" });
  const unparked = await resolveRt(
    aResolution({ effectSeq: 5, trigger: { variant: "new_eligible_set_promoted", promotionId: "prom-3" } }),
  );
  assert.equal(unparked.variant, "resolved");
  assert.equal(unparked.runtimeManifestRef, "rm-3");
  assert.equal(unparked.selectionRevision, 2);
  assert.deepEqual(state.versionAdvances.at(-1), { effectiveBoundary: "stage", reason: "promotion" });
  sel = selectionTransition(sel.value.state, {
    type: "new_eligible_set_promoted",
    runtime: toDomainRuntimeChoice(unparked),
  });
  assert.ok(sel.ok);
  assert.equal(sel.value.state.tag, "stage_active");

  const reentry = await resolveRt(aResolution({ effectSeq: 6, traversalId: "trav-2" }));
  assert.equal(reentry.variant, "resolved");
  assert.equal(reentry.selectionRevision, 0);
});

// Why: provision_session from run/<runId> requires bidirectional session evidence to advance and keeps sessionId unique.
test("releases.resolveRuntime.v1 at provision_session enforces bidirectional peer compatibility and unique session reservations", async () => {
  const { state, activities } = createReleaseHarness();
  const resolveRt = activities["releases.resolveRuntime.v1"];
  await activities["releases.resolveItemManifest.v1"](anAdmission());
  await resolveRt(aResolution({ effectSeq: 1 }));

  state.runtimes.unshift({
    id: "rm-2",
    digests: [sha("5"), sha("6")],
    evidenceRefs: ["ce-rm-2-stage", "ce-rm-2-session"],
  });
  state.evidence.set("ce-rm-2-stage", { subjects: ["rm-2"], outcome: "pass", mode: "stage" });

  const sess = (run: string, assignmentId: string, sessionId: string) =>
    aResolution({ workflowId: `run/${run}`, trigger: { variant: "provision_session", assignmentId, sessionId } });

  const fallback = await resolveRt(sess("run-1", "asg-1", "sess-1"));
  assert.equal(fallback.variant, "resolved");
  assert.equal(fallback.runtimeManifestRef, "rm-1");
  assert.equal(fallback.selectionRevision, 1);
  assert.equal(state.versionAdvances.length, 0);

  state.evidence.set("ce-rm-2-session", {
    subjects: ["rm-2"],
    outcome: "pass",
    mode: "session",
    exchanges: [
      ["rm-1", "rm-2"],
      ["rm-2", "rm-1"],
    ],
  });
  const advanced = await resolveRt(sess("run-2", "asg-2", "sess-2"));
  assert.deepEqual(advanced, {
    variant: "resolved",
    stageRuntimeRef: "sr-trav-1-2",
    runtimeManifestRef: "rm-2",
    compatibilityEvidenceRef: "ce-rm-2-session",
    selectionRevision: 2,
  });
  assert.deepEqual(state.versionAdvances[0], { effectiveBoundary: "session", reason: "promotion" });
  await assert.rejects(() => resolveRt(sess("run-3", "asg-2", "sess-2")), isIdempotencyConflict);
});

// Why: checkMigration from wi/<itemId> round-trips every checkKey, target, disposition, authority, and selection transition.
test("releases.checkMigration.v1 round-trips all checkKey triggers, targets, dispositions and selection transitions", async () => {
  const { state, activities } = createReleaseHarness();
  const checkMig = activities["releases.checkMigration.v1"];
  const manifest = await activities["releases.resolveItemManifest.v1"](anAdmission());
  const stageResolved = await activities["releases.resolveRuntime.v1"](aResolution({ effectSeq: 1 }));
  state.migrationPlans.set("im-same:plan-same", { buildId: "1.0.0", acceptsTransfer: [1], obligations: ["obl-same"] });
  state.migrationPlans.set("im-v2:plan-v2", { buildId: "build-v2", acceptsTransfer: [2], obligations: ["obl-v2"] });
  state.migrationPlans.set("im-b:plan-b", {
    buildId: "build-b",
    acceptsTransfer: ACCEPTS_TRANSFER,
    obligations: ["obl-1", "obl-2"],
  });

  const cmd = (c: string) => ({ variant: "command" as const, commandKey: aCommandKey(c) });
  const plan = (m: string, p: string) => ({ variant: "planned" as const, targetManifestRef: m, planRef: p });
  const unavail = (reason: "transfer_not_accepted" | "policy_never" | "untested") => ({ kind: "unavailable", reason });
  const cases = [
    [10, "never", cmd("cmd-same"), plan("im-same", "plan-same"), { kind: "not_needed" }],
    [11, "never", cmd("cmd-major"), plan("im-v2", "plan-v2"), unavail("transfer_not_accepted")],
    [12, "never", cmd("cmd-never"), plan("im-b", "plan-b"), unavail("policy_never")],
    [
      13,
      "at_stage_boundary",
      { variant: "trigger", triggerRef: "retire-1" },
      { variant: "unplanned" },
      unavail("untested"),
    ],
  ] as const;
  for (const [effectSeq, policy, checkKey, target, want] of cases) {
    state.migrationPolicy = policy;
    assert.deepEqual(toDomainMigrationDisposition(await checkMig(aMigration({ effectSeq, checkKey, target }))), want);
  }

  state.evidence.set("ce-mig-b", { subjects: [manifest.manifestId, "im-b"], outcome: "pass" });
  const ruleAuth = await checkMig(
    aMigration({ effectSeq: 14, checkKey: { variant: "trigger", triggerRef: "deploy-b" } }),
  );
  assert.deepEqual(ruleAuth, {
    variant: "authorized",
    toBuild: "build-b",
    compatibilityEvidenceRef: "ce-mig-b",
    authorization: { variant: "rule", ruleRef: "rule-mig-boundary" },
    evidenceObligationRefs: ["obl-1", "obl-2"],
  });
  assert.deepEqual(toDomainMigrationDisposition(ruleAuth), { kind: "authorized", toBuild: "build-b" });
  await assert.rejects(
    () => checkMig(aMigration({ effectSeq: 15, checkKey: { variant: "trigger", triggerRef: "deploy-dup" } })),
    isIdempotencyConflict,
  );

  // Under ask policy: manifest_revoked -> decision_required (parks + fences), denied -> declined, approved -> owner + migrated.
  state.migrationPolicy = "ask";
  const askPending = await checkMig(
    aMigration({
      effectSeq: 16,
      boundaryTraversalId: "trav-2",
      checkKey: { variant: "manifest_revoked", triggerRef: "rev-1", revokedDigest: sha("1") },
    }),
  );
  assert.deepEqual(toDomainMigrationDisposition(askPending), { kind: "unavailable", reason: "decision_required" });

  let sel = selectionTransition(admitItem(), {
    type: "eligible_release_selected",
    itemManifestRef: manifest.manifestId,
  });
  assert.ok(sel.ok);
  sel = selectionTransition(sel.value.state, {
    type: "stage_entered",
    traversalId: "trav-2",
    runtime: toDomainRuntimeChoice(stageResolved),
  });
  assert.ok(sel.ok);
  sel = selectionTransition(sel.value.state, {
    type: "manifest_revoked",
    revokedDigest: sha("1"),
    migration: toDomainMigrationDisposition(askPending),
  });
  assert.ok(sel.ok);
  assert.equal(sel.value.state.tag, "parked_migration_required");
  assert.deepEqual(sel.value.effects, [{ kind: "fence_traversal", traversalId: "trav-2", revokedDigest: sha("1") }]);

  const setOwner = (approvalId: string, hex: string, sigState: "denied" | "approved") => {
    const sig = checkSignal(signals["releases.approvalResolved.v1"], {
      approvalId,
      scopeDigest: sha(hex),
      state: sigState,
    });
    state.ownerDecisions.set(`proj-1:${manifest.manifestId}`, {
      decision: sigState === "approved" ? "approved" : "declined",
      approvalRef: sig.approvalId,
    });
  };
  setOwner("appr-deny", "a", "denied");
  const declined = await checkMig(
    aMigration({ effectSeq: 17, boundaryTraversalId: "trav-2", checkKey: cmd("cmd-deny") }),
  );
  assert.deepEqual(toDomainMigrationDisposition(declined), { kind: "unavailable", reason: "declined" });

  setOwner("appr-ok", "b", "approved");
  const ownerAuth = await checkMig(
    aMigration({ effectSeq: 18, boundaryTraversalId: "trav-2", checkKey: cmd("cmd-ok") }),
  );
  assert.deepEqual(ownerAuth, {
    variant: "authorized",
    toBuild: "build-b",
    compatibilityEvidenceRef: "ce-mig-b",
    authorization: { variant: "owner", ownerAuthorizationRef: "appr-ok" },
    evidenceObligationRefs: ["obl-1", "obl-2"],
  });
  const domainAuth = toDomainMigrationDisposition(ownerAuth);
  assert.equal(domainAuth.kind, "authorized");
  assert.deepEqual(
    selectionTransition(sel.value.state, { type: "migration_authorized", toBuild: domainAuth.toBuild }),
    {
      ok: true,
      value: { state: { tag: "migrated", itemManifestRef: manifest.manifestId, toBuild: "build-b" }, effects: [] },
    },
  );
});

// Why: workflow effect keys replay stored results across state changes, isolate projects, and answer IDEMPOTENCY_CONFLICT on drift.
test("release activities isolate projects, replay exact workflow effects and answer IDEMPOTENCY_CONFLICT on altered inputs", async () => {
  const { state, activities } = createReleaseHarness();
  const resolveItem = activities["releases.resolveItemManifest.v1"];
  const resolveRt = activities["releases.resolveRuntime.v1"];
  const checkMig = activities["releases.checkMigration.v1"];
  const manifest = await resolveItem(anAdmission());

  state.evidence.delete("ce-rm-1");
  const unavailableReq = aResolution({ effectSeq: 7, traversalId: "trav-replay" });
  const firstUnavailable = await resolveRt(unavailableReq);
  assert.equal(firstUnavailable.variant, "unavailable");

  state.evidence.set("ce-rm-1", { subjects: ["rm-1"], outcome: "pass" });
  assert.deepEqual(await resolveRt(unavailableReq), firstUnavailable);
  assert.equal(state.stageRuntimes.length, 0);

  await resolveItem(anAdmission({ projectId: "proj-2" }));
  const p2Only = await resolveItem(anAdmission({ projectId: "proj-2", itemId: "item-p2", admissionId: "adm-p2" }));
  assert.equal(
    (await resolveRt(aResolution({ projectId: "proj-2", effectSeq: 7, traversalId: "trav-replay" }))).variant,
    "resolved",
  );
  await assert.rejects(
    () => resolveRt(aResolution({ projectId: "proj-1", itemId: "item-p2", itemManifestRef: p2Only.manifestId })),
    isIdempotencyConflict,
  );
  await assert.rejects(
    () => resolveRt(aResolution({ ...unavailableReq, traversalId: "trav-other" })),
    isIdempotencyConflict,
  );

  state.migrationPlans.set("im-b:plan-b", {
    buildId: "build-b",
    acceptsTransfer: ACCEPTS_TRANSFER,
    obligations: ["obl-1"],
  });
  state.evidence.set("ce-mig-replay", { subjects: [manifest.manifestId, "im-b"], outcome: "pass" });
  const migReq = aMigration({ effectSeq: 8, checkKey: { variant: "trigger", triggerRef: "trig-1" } });
  const firstDisp = await checkMig(migReq);
  assert.deepEqual(toDomainMigrationDisposition(firstDisp), { kind: "unavailable", reason: "policy_never" });

  state.migrationPolicy = "at_stage_boundary";
  assert.deepEqual(await checkMig(migReq), firstDisp);
  await assert.rejects(
    () => checkMig(aMigration({ ...migReq, checkKey: { variant: "trigger", triggerRef: "trig-2" } })),
    isIdempotencyConflict,
  );
});
