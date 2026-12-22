// Black-box tests of an item's runtime selection through the package entry: resolveRuntime picks
// the runtime, the selection machine records it, and a revocation either substitutes or parks.
// The revocation sequence is the lifecycle scenario `runtime-revoked-mid-turn`.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  admitItem,
  type RuntimeCandidate,
  type RuntimeQuery,
  resolveRuntime,
  type SelectionEvent,
  type SelectionState,
  selectionTransition,
} from "@acharapakha/factory-domain/releases";

const STABLE = { channel: "stable" } as const;
const candidate = (
  ref: string,
  digests: readonly string[],
  extra: Partial<RuntimeCandidate> = {},
): RuntimeCandidate => ({
  runtimeManifestRef: ref,
  cohort: STABLE,
  digests,
  compatibilityEvidenceRef: `ev-${ref}`,
  ...extra,
});
const NEW = candidate("rt-new", ["sha256:skills-2", "sha256:cli-1"]);
const OLD = candidate("rt-old", ["sha256:skills-1", "sha256:cli-1"]);
const query = (extra: Partial<RuntimeQuery> = {}): RuntimeQuery => ({
  cohort: STABLE,
  follow: { kind: "promoted" },
  candidates: [NEW, OLD],
  revokedDigests: [],
  ...extra,
});

function run(state: SelectionState, events: readonly SelectionEvent[]): SelectionState {
  let current = state;
  for (const event of events) {
    const next = selectionTransition(current, event);
    assert.ok(next.ok, `${current.tag} refused ${event.type}`);
    current = next.value.state;
  }
  return current;
}

// Why: under the promoted policy a stage runs on the newest eligible runtime, and a newer one
// that cannot serve this item (revoked, untested or another cohort) leaves a prior set eligible.
test("resolveRuntime picks the newest eligible runtime and falls back to a prior compatible one", () => {
  assert.deepEqual(resolveRuntime(query()), {
    ok: true,
    value: { runtimeManifestRef: "rt-new", compatibilityEvidenceRef: "ev-rt-new" },
  });
  const { compatibilityEvidenceRef: _evidence, ...untested } = NEW;
  const canary = candidate("rt-canary", ["sha256:skills-3"], { cohort: { channel: "canary", experimentId: "x1" } });
  for (const candidates of [
    [untested, OLD],
    [canary, OLD],
  ]) {
    const picked = resolveRuntime(query({ candidates }));
    assert.ok(picked.ok);
    assert.equal(picked.value.runtimeManifestRef, "rt-old");
  }
});

// Why: a pinned item keeps its admitted runtime even when a newer one is promoted, and a revoked
// pin is never used: revocation overrides every pin.
test("resolveRuntime keeps a pinned runtime and refuses it once revoked", () => {
  const pinned = query({ follow: { kind: "pinned", runtimeManifestRef: "rt-old" } });
  assert.deepEqual(resolveRuntime(pinned), {
    ok: true,
    value: { runtimeManifestRef: "rt-old", compatibilityEvidenceRef: "ev-rt-old" },
  });
  assert.deepEqual(resolveRuntime({ ...pinned, revokedDigests: ["sha256:skills-1"] }), {
    ok: false,
    error: { reason: "runtime_revoked" },
  });
});

// Why: the two "no runtime" outcomes differ for the owner: everything that could serve the item
// was revoked, or nothing could serve it at all.
test("resolveRuntime tells a revoked set from no eligible set", () => {
  assert.deepEqual(resolveRuntime(query({ revokedDigests: ["sha256:cli-1"] })), {
    ok: false,
    error: { reason: "runtime_revoked" },
  });
  assert.deepEqual(resolveRuntime(query({ cohort: { channel: "canary", experimentId: "x9" } })), {
    ok: false,
    error: { reason: "no_eligible_runtime" },
  });
});

// Why: the selection records the admitted manifest and each traversal's runtime, and a revocation
// with a substitute keeps the stage running on it after fencing the traversal's runs.
test("a revocation with a substitute stays stage_active on the substitute and fences the runs", () => {
  const active = run(admitItem(), [
    { type: "eligible_release_selected", itemManifestRef: "im-1" },
    {
      type: "stage_entered",
      traversalId: "tr-1",
      runtime: { runtimeManifestRef: "rt-new", compatibilityEvidenceRef: "e" },
    },
    { type: "provision_session" },
  ]);
  const substitute = resolveRuntime(query({ revokedDigests: ["sha256:skills-2"] }));
  const next = selectionTransition(active, { type: "runtime_revoked", revokedDigest: "sha256:skills-2", substitute });
  assert.deepEqual(next, {
    ok: true,
    value: {
      state: {
        tag: "stage_active",
        itemManifestRef: "im-1",
        traversalId: "tr-1",
        runtime: { runtimeManifestRef: "rt-old", compatibilityEvidenceRef: "ev-rt-old" },
      },
      effects: [{ kind: "fence_traversal", traversalId: "tr-1", revokedDigest: "sha256:skills-2" }],
    },
  });
});

// Why: with no substitute the item parks as runtime-revoked (not migration-required) and resumes
// on the traversal it was in once a new eligible set is promoted.
test("a revocation with no substitute parks the selection until a new set is promoted", () => {
  const active = run(admitItem(), [
    { type: "eligible_release_selected", itemManifestRef: "im-1" },
    {
      type: "stage_entered",
      traversalId: "tr-1",
      runtime: { runtimeManifestRef: "rt-new", compatibilityEvidenceRef: "e" },
    },
  ]);
  const substitute = resolveRuntime(query({ revokedDigests: ["sha256:cli-1"] }));
  const revoked = selectionTransition(active, { type: "runtime_revoked", revokedDigest: "sha256:cli-1", substitute });
  assert.ok(revoked.ok);
  const parked = revoked.value.state;
  assert.deepEqual(parked, {
    tag: "parked_runtime_revoked",
    itemManifestRef: "im-1",
    traversalId: "tr-1",
    revokedDigest: "sha256:cli-1",
  });
  assert.deepEqual(revoked.value.effects, [
    { kind: "fence_traversal", traversalId: "tr-1", revokedDigest: "sha256:cli-1" },
  ]);
  const promoted = { runtimeManifestRef: "rt-fixed", compatibilityEvidenceRef: "ev-fixed" };
  assert.deepEqual(run(parked, [{ type: "new_eligible_set_promoted", runtime: promoted }]), {
    tag: "stage_active",
    itemManifestRef: "im-1",
    traversalId: "tr-1",
    runtime: promoted,
  });
});

// Why: a manifest revoked while a stage runs fences the traversal's runs whichever way the
// migration goes: migrated when authorized, parked as migration-required otherwise.
test("a manifest revocation during a stage fences the runs and migrates or parks", () => {
  const active = run(admitItem(), [
    { type: "eligible_release_selected", itemManifestRef: "im-1" },
    {
      type: "stage_entered",
      traversalId: "tr-1",
      runtime: { runtimeManifestRef: "rt", compatibilityEvidenceRef: "e" },
    },
  ]);
  const fenced = [{ kind: "fence_traversal", traversalId: "tr-1", revokedDigest: "sha256:build-a" }];
  const authorized = { kind: "authorized", toBuild: "build-b" } as const;
  assert.deepEqual(
    selectionTransition(active, { type: "manifest_revoked", revokedDigest: "sha256:build-a", migration: authorized }),
    { ok: true, value: { state: { tag: "migrated", itemManifestRef: "im-1", toBuild: "build-b" }, effects: fenced } },
  );
  const unavailable = { kind: "unavailable", reason: "policy_never" } as const;
  assert.deepEqual(
    selectionTransition(active, { type: "manifest_revoked", revokedDigest: "sha256:build-a", migration: unavailable }),
    {
      ok: true,
      value: {
        state: { tag: "parked_migration_required", itemManifestRef: "im-1", migration: unavailable },
        effects: fenced,
      },
    },
  );
});

// Why: between stages nothing runs, so a revoked item manifest is applied only through an
// authorized migration, else the item parks as migration-required until one is authorized.
test("a manifest revocation between stages migrates when authorized and parks otherwise", () => {
  const between = run(admitItem(), [
    { type: "eligible_release_selected", itemManifestRef: "im-1" },
    {
      type: "stage_entered",
      traversalId: "tr-1",
      runtime: { runtimeManifestRef: "rt-new", compatibilityEvidenceRef: "e" },
    },
    { type: "stage_exited" },
  ]);
  const authorized = { kind: "authorized", toBuild: "build-b" } as const;
  assert.deepEqual(
    run(between, [{ type: "manifest_revoked", revokedDigest: "sha256:build-a", migration: authorized }]),
    {
      tag: "migrated",
      itemManifestRef: "im-1",
      toBuild: "build-b",
    },
  );
  const unavailable = { kind: "unavailable", reason: "transfer_not_accepted" } as const;
  const parked = run(between, [{ type: "manifest_revoked", revokedDigest: "sha256:build-a", migration: unavailable }]);
  assert.deepEqual(parked, { tag: "parked_migration_required", itemManifestRef: "im-1", migration: unavailable });
  assert.equal(run(parked, [{ type: "migration_authorized", toBuild: "build-c" }]).tag, "migrated");
});

// Why: an event a state does not accept fails clearly instead of being applied: a finished
// selection never enters another stage.
test("an event the state does not accept is rejected", () => {
  const finished = run(admitItem(), [
    { type: "eligible_release_selected", itemManifestRef: "im-1" },
    {
      type: "stage_entered",
      traversalId: "tr-1",
      runtime: { runtimeManifestRef: "rt", compatibilityEvidenceRef: "e" },
    },
    { type: "rework_edge" },
    { type: "item_finished" },
  ]);
  const refused = selectionTransition(finished, {
    type: "stage_entered",
    traversalId: "tr-2",
    runtime: { runtimeManifestRef: "rt", compatibilityEvidenceRef: "e" },
  });
  assert.ok(!refused.ok);
  assert.equal(refused.error.rejected, "invalid_transition");
  assert.equal(refused.error.state, finished);
});
