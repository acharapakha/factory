// Round-trip tests of the generated release Temporal declarations and signals against domain-releases.

import assert from "node:assert/strict";
import { test } from "node:test";
import { checkSignal } from "@acharapakha/factory-contracts";
import { signals } from "@acharapakha/factory-contracts/temporal";
import { ACCEPTS_TRANSFER, admitItem, selectionTransition } from "@acharapakha/factory-domain-releases";
import type { Overrides } from "../src/index.ts";
import {
  aCommandKey,
  aCompatibilityEvidence,
  aMigration,
  anAdmission,
  aResolution,
  aRuntimeManifest,
  createReleaseHarness,
  isIdempotencyConflict,
  sha,
  toDomainCohort,
  toDomainFollowPolicy,
  toDomainMigrationDisposition,
  toDomainRuntimeChoice,
  toSelectionEventFromMigration,
  toSelectionEventFromResolution,
} from "./fixtures/release-round-trip.ts";

const resolvedOf = (
  rev: number,
  runtimeManifestRef: string,
  compatibilityEvidenceRef: string,
  traversalId = "trav-1",
) => ({
  variant: "resolved" as const,
  stageRuntimeRef: `sr-${traversalId}-${rev}`,
  runtimeManifestRef,
  compatibilityEvidenceRef,
  selectionRevision: rev,
});

// Why: admission pins stable and canary manifests once, replays canonical-equivalent retries, and conflicts on drift.
test("releases.resolveItemManifest.v1 round-trips stable and canary pins, replays canonical retries and conflicts on drift", async () => {
  const { state, activities } = createReleaseHarness();
  const resolveItem = activities["releases.resolveItemManifest.v1"];
  const canaryCohort = { variant: "canary", experimentId: "exp-alpha" } as const;
  state.runtimes.unshift(aRuntimeManifest("rm-canary-1", ["5", "6"], ["ce-canary-1"], canaryCohort));
  state.evidence.set("ce-canary-1", aCompatibilityEvidence("ce-canary-1", ["rm-canary-1"]));

  const stableScope = anAdmission({ itemId: "item-stable", admissionId: "adm-stable-1" });
  const first = await resolveItem(stableScope);
  assert.deepEqual(state.recorded.admissions.at(-1), { request: stableScope, result: first });
  assert.deepEqual(toDomainCohort(first.cohort), { channel: "stable" });
  assert.deepEqual(toDomainFollowPolicy(first), { kind: "promoted" });

  // Move pointer and replay with reordered object keys to verify canonical digest matching.
  state.releases.unshift({ releaseId: "rel-2", admittedAt: "2026-12-22T11:00:00.000Z" });
  assert.deepEqual(
    await resolveItem({
      riskRef: stableScope.riskRef,
      workType: stableScope.workType,
      admissionId: stableScope.admissionId,
      itemId: stableScope.itemId,
      projectId: stableScope.projectId,
    }),
    first,
  );
  assert.equal(state.recorded.admissions.length, 1);

  for (const drift of [{ admissionId: "adm-stable-2" }, { workType: "bug" }, { riskRef: "risk-high" }] as const) {
    await assert.rejects(() => resolveItem(anAdmission({ ...stableScope, ...drift })), isIdempotencyConflict);
  }

  state.runtimes.unshift(aRuntimeManifest("rm-canary-2", ["7", "8"], ["ce-canary-2"], canaryCohort));
  state.evidence.set("ce-canary-2", aCompatibilityEvidence("ce-canary-2", ["rm-canary-2"]));
  state.releases.unshift({
    releaseId: "rel-canary-1",
    cohort: canaryCohort,
    pinnedRuntimeId: "rm-canary-1",
    admittedAt: "2026-12-22T12:00:00.000Z",
  });
  const canaryScope = anAdmission({ itemId: "item-canary", admissionId: "adm-canary-1" });
  const canary = await resolveItem(canaryScope);
  assert.deepEqual(state.recorded.admissions.at(-1), { request: canaryScope, result: canary });
  assert.deepEqual(toDomainCohort(canary.cohort), { channel: "canary", experimentId: "exp-alpha" });
  assert.deepEqual(toDomainFollowPolicy(canary), { kind: "pinned", runtimeManifestRef: "rm-canary-1" });
});

// Why: stage_entered ignores non-passing evidence, validates StageRuntime, distinguishes all non-resolved outcomes and replays each after state changes.
test("releases.resolveRuntime.v1 at stage_entered requires passing evidence, distinguishes outcomes and replays each", async () => {
  const { state, activities } = createReleaseHarness();
  const resolveRt = activities["releases.resolveRuntime.v1"];
  const manifest = await activities["releases.resolveItemManifest.v1"](anAdmission());
  state.evidence.set("ce-fail", aCompatibilityEvidence("ce-fail", ["rm-fail"], { outcome: "fail" }));
  state.evidence.set("ce-inc", aCompatibilityEvidence("ce-inc", ["rm-inc"], { outcome: "incomplete" }));
  state.runtimes.unshift(
    aRuntimeManifest("rm-fail", ["5", "6"], ["ce-fail"]),
    aRuntimeManifest("rm-inc", ["7", "8"], ["ce-inc"]),
  );

  const checkReplay = async (
    req: ReturnType<typeof aResolution>,
    want: unknown,
    mutate: () => void,
    expectedRecords: number,
  ) => {
    const res = await resolveRt(req);
    assert.deepEqual(res, want);
    assert.deepEqual(state.recorded.resolutions.at(-1), { request: req, result: res });
    mutate();
    assert.deepEqual(await resolveRt(req), res);
    assert.equal(state.recorded.resolutions.length, expectedRecords);
    return res;
  };

  const resolved = await checkReplay(
    aResolution({ effectSeq: 1, traversalId: "trav-1" }),
    resolvedOf(0, "rm-1", "ce-rm-1"),
    () => state.evidence.delete("ce-rm-1"),
    1,
  );
  assert.deepEqual(toDomainRuntimeChoice(resolved), {
    runtimeManifestRef: "rm-1",
    compatibilityEvidenceRef: "ce-rm-1",
  });
  assert.equal(state.stageRuntimes.length, 1);
  assert.equal(state.stageRuntimes[0]?.runtimeManifestRef, "rm-1");
  await checkReplay(
    aResolution({ effectSeq: 2, traversalId: "trav-2" }),
    { variant: "unavailable", reason: "no_eligible_runtime", evidenceRef: "ev-no-eligible-trav-2-0" },
    () => state.evidence.set("ce-rm-1", aCompatibilityEvidence("ce-rm-1", ["rm-1"])),
    2,
  );
  state.revokedDigests.add(sha("3"));
  await checkReplay(
    aResolution({ effectSeq: 3, traversalId: "trav-3" }),
    { variant: "parked", reason: "runtime_revoked", evidenceRef: "ev-runtime-revoked-trav-3-0" },
    () => state.revokedDigests.delete(sha("3")),
    3,
  );
  state.revokedItemManifests.add(manifest.manifestId);
  await checkReplay(
    aResolution({ effectSeq: 4, traversalId: "trav-4" }),
    { variant: "parked", reason: "MIGRATION_REQUIRED", evidenceRef: `ev-migration-required-${manifest.manifestId}` },
    () => state.revokedItemManifests.delete(manifest.manifestId),
    4,
  );
  assert.equal(state.stageRuntimes.length, 1);
});

// Why: revocation and promotion signals preserve trigger identity, derive domain events from request/result pairs, and replay unaffected outcomes.
test("releases.resolveRuntime.v1 round-trips revocation signals, substitution, parking, post-park promotion and rework re-entry", async () => {
  const { state, activities } = createReleaseHarness();
  const resolveRt = activities["releases.resolveRuntime.v1"];
  state.runtimes.unshift(aRuntimeManifest("rm-2", ["5", "4"], ["ce-rm-2"]));
  state.evidence.set("ce-rm-2", aCompatibilityEvidence("ce-rm-2", ["rm-2"]));

  const manifest = await activities["releases.resolveItemManifest.v1"](anAdmission());
  const initReq = aResolution({ effectSeq: 1, traversalId: "trav-1" });
  const initial = await resolveRt(initReq);
  assert.deepEqual(initial, resolvedOf(0, "rm-2", "ce-rm-2"));

  let sel = selectionTransition(admitItem(), {
    type: "eligible_release_selected",
    itemManifestRef: manifest.manifestId,
  });
  assert.ok(sel.ok);
  sel = selectionTransition(sel.value.state, toSelectionEventFromResolution(initReq, initial));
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
    const req = aResolution({
      effectSeq,
      trigger: { variant: "runtime_revoked", revocationId: sig.revocationId, revokedDigest: sig.componentDigest },
    });
    return { req, res: await resolveRt(req) };
  };

  const { req: unaffectedReq, res: unaffected } = await revoke(2, "rev-unrelated", "f", []);
  assert.deepEqual(unaffected, { variant: "revocation_not_affecting", evidenceRef: "ev-unaffected-rev-unrelated" });
  assert.deepEqual(state.recorded.resolutions.at(-1), { request: unaffectedReq, result: unaffected });
  state.revokedDigests.add(sha("5"));
  assert.deepEqual(await resolveRt(unaffectedReq), unaffected);
  state.revokedDigests.delete(sha("5"));

  const { req: subReq, res: sub } = await revoke(3, "rev-skill-5", "5", ["rm-2"]);
  assert.deepEqual(sub, resolvedOf(1, "rm-1", "ce-rm-1"));
  assert.deepEqual(state.recorded.resolutions.at(-1), { request: subReq, result: sub });
  sel = selectionTransition(sel.value.state, toSelectionEventFromResolution(subReq, sub));
  assert.ok(sel.ok);
  assert.deepEqual(sel.value.effects, [{ kind: "fence_traversal", traversalId: "trav-1", revokedDigest: sha("5") }]);

  const { req: parkReq, res: parked } = await revoke(4, "rev-cli-4", "4", ["rm-1", "rm-2"]);
  assert.deepEqual(parked, {
    variant: "parked",
    reason: "runtime_revoked",
    evidenceRef: "ev-runtime-revoked-trav-1-2",
  });
  assert.deepEqual(state.recorded.resolutions.at(-1), { request: parkReq, result: parked });
  sel = selectionTransition(sel.value.state, toSelectionEventFromResolution(parkReq, parked));
  assert.ok(sel.ok);
  assert.equal(sel.value.state.tag, "parked_runtime_revoked");

  state.runtimes.unshift(aRuntimeManifest("rm-3", ["7", "8"], ["ce-rm-3"]));
  state.evidence.set("ce-rm-3", aCompatibilityEvidence("ce-rm-3", ["rm-3"]));
  const promoReq = aResolution({
    effectSeq: 5,
    trigger: { variant: "new_eligible_set_promoted", promotionId: "prom-3" },
  });
  const unparked = await resolveRt(promoReq);
  assert.deepEqual(unparked, resolvedOf(2, "rm-3", "ce-rm-3"));
  assert.deepEqual(state.recorded.resolutions.at(-1), { request: promoReq, result: unparked });
  sel = selectionTransition(sel.value.state, toSelectionEventFromResolution(promoReq, unparked));
  assert.ok(sel.ok);
  assert.equal(sel.value.state.tag, "stage_active");

  const reentryReq = aResolution({ effectSeq: 6, traversalId: "trav-2" });
  const reentry = await resolveRt(reentryReq);
  assert.deepEqual(reentry, resolvedOf(0, "rm-3", "ce-rm-3", "trav-2"));
  assert.deepEqual(state.recorded.resolutions.at(-1), { request: reentryReq, result: reentry });
});

// Why: provision_session requires bidirectional session exchanges (rejecting stage-only and one-way evidence) and preserves trigger identity.
test("releases.resolveRuntime.v1 at provision_session enforces bidirectional peer compatibility and preserves trigger identity", async () => {
  const { state, activities } = createReleaseHarness();
  const resolveRt = activities["releases.resolveRuntime.v1"];
  await activities["releases.resolveItemManifest.v1"](anAdmission());
  await resolveRt(aResolution({ effectSeq: 1 }));

  state.runtimes.unshift(aRuntimeManifest("rm-2", ["5", "6"], ["ce-rm-2-stage", "ce-rm-2-oneway", "ce-rm-2-session"]));
  state.evidence.set("ce-rm-2-stage", aCompatibilityEvidence("ce-rm-2-stage", ["rm-2"], { mode: "stage" }));
  const sess = (run: string, assignmentId: string, sessionId: string) =>
    aResolution({ workflowId: `run/${run}`, trigger: { variant: "provision_session", assignmentId, sessionId } });
  const checkSess = async (run: string, asg: string, sid: string, want: ReturnType<typeof resolvedOf>) => {
    const req = sess(run, asg, sid);
    const res = await resolveRt(req);
    assert.deepEqual(res, want);
    assert.deepEqual(state.recorded.resolutions.at(-1), { request: req, result: res });
    return { req, res };
  };

  await checkSess("run-1", "asg-1", "sess-1", resolvedOf(1, "rm-1", "ce-rm-1"));

  // One-way session exchange (rm-1 -> rm-2 without rm-2 -> rm-1) must still fall back to rm-1.
  state.evidence.set(
    "ce-rm-2-oneway",
    aCompatibilityEvidence("ce-rm-2-oneway", ["rm-2"], { mode: "session", exchanges: [["rm-1", "rm-2"]] }),
  );
  await checkSess("run-2", "asg-2", "sess-2", resolvedOf(2, "rm-1", "ce-rm-1"));

  state.evidence.set(
    "ce-rm-2-session",
    aCompatibilityEvidence("ce-rm-2-session", ["rm-2"], {
      mode: "session",
      exchanges: [
        ["rm-1", "rm-2"],
        ["rm-2", "rm-1"],
      ],
    }),
  );
  const { req: bidirReq, res: advanced } = await checkSess(
    "run-3",
    "asg-3",
    "sess-3",
    resolvedOf(3, "rm-2", "ce-rm-2-session"),
  );
  state.evidence.delete("ce-rm-2-session");
  assert.deepEqual(await resolveRt(bidirReq), advanced);
  assert.equal(state.stageRuntimes.length, 4);
});

// Why: checkMigration round-trips every checkKey, target, disposition, authority, replays each outcome after state changes and derives same-traversal events.
test("releases.checkMigration.v1 round-trips all triggers, targets, dispositions, replays and selection transitions", async () => {
  const { state, activities } = createReleaseHarness();
  const checkMig = activities["releases.checkMigration.v1"];
  const manifest = await activities["releases.resolveItemManifest.v1"](anAdmission());
  const stageReq = aResolution({ effectSeq: 1, traversalId: "trav-2" });
  const stageResolved = await activities["releases.resolveRuntime.v1"](stageReq);
  state.migrationPlans.set("im-same:plan-same", { buildId: "1.0.0", acceptsTransfer: [1], obligations: ["obl-same"] });
  state.migrationPlans.set("im-v2:plan-v2", { buildId: "build-v2", acceptsTransfer: [2], obligations: ["obl-v2"] });
  state.migrationPlans.set("im-b:plan-b", {
    buildId: "build-b",
    acceptsTransfer: ACCEPTS_TRANSFER,
    obligations: ["obl-1", "obl-2"],
  });
  const cmd = (c: string) => ({ variant: "command" as const, commandKey: aCommandKey(c) });
  const plan = (m: string, p: string) => ({ variant: "planned" as const, targetManifestRef: m, planRef: p });
  const checkMigReplay = async (req: ReturnType<typeof aMigration>, wantDomain: unknown, mutate: () => void) => {
    const res = await checkMig(req);
    assert.deepEqual(toDomainMigrationDisposition(res), wantDomain);
    assert.deepEqual(state.recorded.migrations.at(-1), { request: req, result: res });
    mutate();
    assert.deepEqual(await checkMig(req), res);
    return res;
  };

  await checkMigReplay(
    aMigration({ effectSeq: 10, checkKey: cmd("cmd-same"), target: plan("im-same", "plan-same") }),
    { kind: "not_needed" },
    () =>
      state.migrationPlans.set("im-same:plan-same", {
        buildId: "2.0.0",
        acceptsTransfer: [1],
        obligations: ["obl-same"],
      }),
  );
  await checkMigReplay(
    aMigration({ effectSeq: 11, checkKey: cmd("cmd-major"), target: plan("im-v2", "plan-v2") }),
    { kind: "unavailable", reason: "transfer_not_accepted" },
    () =>
      state.migrationPlans.set("im-v2:plan-v2", { buildId: "build-v2", acceptsTransfer: [1], obligations: ["obl-v2"] }),
  );
  await checkMigReplay(
    aMigration({ effectSeq: 12, checkKey: cmd("cmd-never"), target: plan("im-b", "plan-b") }),
    { kind: "unavailable", reason: "policy_never" },
    () => {
      state.migrationPolicy = "at_stage_boundary";
    },
  );
  await checkMigReplay(
    aMigration({
      effectSeq: 13,
      checkKey: { variant: "trigger", triggerRef: "retire-1" },
      target: { variant: "unplanned" },
    }),
    { kind: "unavailable", reason: "untested" },
    () => state.evidence.set("ce-mig-b", aCompatibilityEvidence("ce-mig-b", [manifest.manifestId, "im-b"])),
  );
  const authOf = (
    authorization: { variant: "rule"; ruleRef: string } | { variant: "owner"; ownerAuthorizationRef: string },
  ) => ({
    variant: "authorized" as const,
    toBuild: "build-b",
    compatibilityEvidenceRef: "ce-mig-b",
    authorization,
    evidenceObligationRefs: ["obl-1", "obl-2"],
  });
  const ruleAuth = await checkMigReplay(
    aMigration({ effectSeq: 14, checkKey: { variant: "trigger", triggerRef: "deploy-b" } }),
    { kind: "authorized", toBuild: "build-b" },
    () => {
      state.migrationPolicy = "never";
    },
  );
  assert.deepEqual(ruleAuth, authOf({ variant: "rule", ruleRef: "rule-mig-boundary" }));

  // Under ask policy on trav-2: manifest_revoked -> decision_required (parks + fences trav-2), denied -> declined, approved -> owner + migrated.
  state.migrationPolicy = "ask";
  const askReq = aMigration({
    effectSeq: 16,
    boundaryTraversalId: "trav-2",
    checkKey: { variant: "manifest_revoked", triggerRef: "rev-1", revokedDigest: sha("1") },
  });
  const askPending = await checkMig(askReq);
  assert.deepEqual(toDomainMigrationDisposition(askPending), { kind: "unavailable", reason: "decision_required" });
  assert.deepEqual(state.recorded.migrations.at(-1), { request: askReq, result: askPending });

  let sel = selectionTransition(admitItem(), {
    type: "eligible_release_selected",
    itemManifestRef: manifest.manifestId,
  });
  assert.ok(sel.ok);
  sel = selectionTransition(sel.value.state, toSelectionEventFromResolution(stageReq, stageResolved));
  assert.ok(sel.ok);
  sel = selectionTransition(sel.value.state, toSelectionEventFromMigration(askReq, askPending));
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
  const denyReq = aMigration({ effectSeq: 17, boundaryTraversalId: "trav-2", checkKey: cmd("cmd-deny") });
  const declined = await checkMigReplay(denyReq, { kind: "unavailable", reason: "declined" }, () =>
    setOwner("appr-ok", "b", "approved"),
  );
  assert.deepEqual(await checkMig(askReq), askPending);
  assert.deepEqual(await checkMig(denyReq), declined);

  const ownerReq = aMigration({ effectSeq: 18, boundaryTraversalId: "trav-2", checkKey: cmd("cmd-ok") });
  const ownerAuth = await checkMigReplay(ownerReq, { kind: "authorized", toBuild: "build-b" }, () => {
    state.migrationPolicy = "never";
  });
  assert.deepEqual(ownerAuth, authOf({ variant: "owner", ownerAuthorizationRef: "appr-ok" }));
  assert.equal(state.recorded.migrations.length, 8);
  assert.deepEqual(selectionTransition(sel.value.state, toSelectionEventFromMigration(ownerReq, ownerAuth)), {
    ok: true,
    value: { state: { tag: "migrated", itemManifestRef: manifest.manifestId, toBuild: "build-b" }, effects: [] },
  });
});

// Why: changing any single identity field under the same effect key conflicts, proving no trigger or request identity is dropped.
test("altering any single identity field under the same effect key conflicts", async () => {
  const { state, activities } = createReleaseHarness();
  const resolveRt = activities["releases.resolveRuntime.v1"];
  const checkMig = activities["releases.checkMigration.v1"];
  await activities["releases.resolveItemManifest.v1"](anAdmission());
  state.migrationPlans.set("im-b:plan-b", {
    buildId: "build-b",
    acceptsTransfer: ACCEPTS_TRANSFER,
    obligations: ["obl-1"],
  });

  const rev = (id: string, h: string) => ({
    variant: "runtime_revoked" as const,
    revocationId: id,
    revokedDigest: sha(h),
  });
  const promo = (id: string) => ({ variant: "new_eligible_set_promoted" as const, promotionId: id });
  const sessT = (a: string, s: string) => ({ variant: "provision_session" as const, assignmentId: a, sessionId: s });
  const mrev = (id: string, h: string) => ({
    variant: "manifest_revoked" as const,
    triggerRef: id,
    revokedDigest: sha(h),
  });
  const conflictAll = async <T extends object>(
    run: (req: T) => Promise<unknown>,
    build: (v: Overrides<T>) => T,
    groups: readonly (readonly [T, readonly Overrides<T>[]])[],
  ) => {
    for (const [base, changes] of groups) {
      await run(base);
      for (const altered of changes) {
        await assert.rejects(() => run(build({ ...(base as Overrides<T>), ...altered })), isIdempotencyConflict);
      }
    }
  };

  await conflictAll(resolveRt, aResolution, [
    [
      aResolution({ effectSeq: 20, traversalId: "trav-id" }),
      [{ itemManifestRef: "im-other" }, { traversalId: "trav-other" }, { trigger: promo("prom-x") }],
    ],
    [
      aResolution({ effectSeq: 21, traversalId: "trav-id", trigger: rev("rev-a", "a") }),
      [{ trigger: rev("rev-b", "a") }, { trigger: rev("rev-a", "b") }],
    ],
    [aResolution({ effectSeq: 22, traversalId: "trav-id", trigger: promo("prom-a") }), [{ trigger: promo("prom-b") }]],
    [
      aResolution({
        workflowId: "run/run-id",
        effectSeq: 23,
        traversalId: "trav-id",
        trigger: sessT("asg-a", "sess-a"),
      }),
      [
        { itemId: "item-2" },
        { itemManifestRef: "im-other" },
        { traversalId: "trav-other" },
        { trigger: sessT("asg-b", "sess-a") },
        { trigger: sessT("asg-a", "sess-b") },
      ],
    ],
  ]);

  await conflictAll(checkMig, aMigration, [
    [
      aMigration({ effectSeq: 30 }),
      [
        { itemManifestRef: "im-other" },
        { boundaryTraversalId: "trav-other" },
        { checkKey: { variant: "command", commandKey: aCommandKey("cmd-mig-2") } },
        { target: { variant: "planned", targetManifestRef: "im-c", planRef: "plan-b" } },
        { target: { variant: "planned", targetManifestRef: "im-b", planRef: "plan-c" } },
        { target: { variant: "unplanned" } },
      ],
    ],
    [
      aMigration({ effectSeq: 31, checkKey: { variant: "trigger", triggerRef: "trig-a" } }),
      [{ checkKey: { variant: "trigger", triggerRef: "trig-b" } }],
    ],
    [
      aMigration({ effectSeq: 32, checkKey: mrev("mrev-a", "1") }),
      [{ checkKey: mrev("mrev-b", "1") }, { checkKey: mrev("mrev-a", "2") }],
    ],
  ]);
});
