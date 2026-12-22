import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import {
  type AdmissionRequest,
  type AdmissionScope,
  type AssignmentId,
  type AttemptId,
  type ItemId,
  type ItemManifest,
  type ProjectId,
  type QuotaObservation,
  type ResolutionScope,
  type RunId,
  type RuntimeManifest,
  type SlotRelease,
  type UsageEntry,
  validateAssignmentId,
  validateAttemptId,
  validateItemId,
  validateProjectId,
  validateRunId,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { Pool } from "pg";
import {
  admitCapacitySlot,
  listUsageEntries,
  openRepositories,
  readCapacityPools,
  readItemManifest,
  readQuotaState,
  readRuntimeProfile,
  readStageRuntime,
  recordCapacityPool,
  recordItemManifest,
  recordQuotaObservation,
  recordRuntimeRelease,
  recordStageRuntime,
  recordUsageEntry,
  releaseCapacitySlot,
  revokeRuntimeRelease,
} from "../src/index.ts";
import { migrationPlan } from "../src/migrate.ts";

function asProjectId(v: string): ProjectId {
  assert.ok(validateProjectId(v));
  return v;
}
function asItemId(v: string): ItemId {
  assert.ok(validateItemId(v));
  return v;
}
function asRunId(v: string): RunId {
  assert.ok(validateRunId(v));
  return v;
}
function asAssignmentId(v: string): AssignmentId {
  assert.ok(validateAssignmentId(v));
  return v;
}
function asAttemptId(v: string): AttemptId {
  assert.ok(validateAttemptId(v));
  return v;
}

const projectId = asProjectId("10000000-0000-4000-8000-000000000001");
const worker = { kind: "service", actorId: "worker", instanceId: "local" } as const;
const t1 = "2026-12-22T10:00:00.000Z";
const t2 = "2026-12-22T11:00:00.000Z";
const t3 = "2026-12-22T12:00:00.000Z";
const sha = (ch: string): `sha256:${string}` => `sha256:${ch.repeat(64)}`;

function aComponent(kind: string, family: string, hex: string) {
  return {
    kind,
    family,
    version: "1.0.0",
    digest: sha(hex),
    sourceRevision: "rev-1",
    provenanceRef: "prov-1",
    contractRefs: ["c-1"],
  };
}

function aRuntimeManifest(overrides: Partial<RuntimeManifest> = {}): RuntimeManifest {
  const sandboxImage = aComponent("sandbox_image", "sandbox-1", "1");
  const adapter = aComponent("adapter", "adapter-1", "2");
  const cli = aComponent("cli", "cli-1", "3");
  const base: Omit<RuntimeManifest, "digest"> = {
    manifestId: "rm-1",
    cohort: { variant: "stable" },
    components: [sandboxImage, adapter, cli],
    skills: [],
    tools: [],
    sandboxImage,
    profiles: [
      {
        profileId: "profile-a",
        provider: "openai",
        adapter,
        cli,
        capabilityRef: "cap-1",
        credentialProbeRef: "probe-1",
      },
      {
        profileId: "profile-b",
        provider: "anthropic",
        adapter,
        cli,
        capabilityRef: "cap-2",
        credentialProbeRef: "probe-2",
      },
    ],
    providerAlternatives: ["profile-b"],
    compatibilityRef: "compat-1",
    compatibilityEvidenceRefs: ["ce-1"],
    ...overrides,
  };
  return { ...base, digest: overrides.digest ?? sha("9") };
}

function anItemManifest(overrides: Partial<ItemManifest> = {}): ItemManifest {
  return {
    manifestId: "im-1",
    projectId,
    itemId: asItemId("item-1"),
    admittedReleaseRef: "rel-1",
    workflowBuild: aComponent("workflow_build", "wf-1", "4"),
    pack: aComponent("work_type_pack", "pack-1", "5"),
    effectiveWorkDefinitionRef: "wd-1",
    contractMajors: { releases: 1 },
    cohort: { variant: "stable" },
    followPolicyRef: "follow-1",
    pinnedRuntimeRef: "rm-1",
    admittedAt: t1,
    ...overrides,
  };
}

async function session(t: TestContext, respond: (sql: string, params: readonly unknown[]) => unknown[]) {
  t.mock.method(Pool.prototype, "connect", async () => ({
    escapeLiteral: () => "''",
    release() {},
    getTransactionStatus: () => "I",
    async query(q: string | { text: string }, params: readonly unknown[]) {
      if (typeof q === "string") {
        if (q.startsWith("begin ")) return [{}, {}, { rows: [{ unsafe: false }] }];
        return { rows: [{ unsafe: false }], command: q.toUpperCase() };
      }
      if (q.text.includes("public.principals")) return { rows: [{ grant_kind: 1, lifecycle: 2, revision: 1 }] };
      return { rows: respond(q.text, params) };
    },
  }));
  const db = openRepositories({
    host: "local",
    port: 5432,
    database: "factory",
    password: { revealText: () => "test" },
    ready: { open: true },
    max: 1,
  });
  t.after(() => db.close());
  const scope = await db.resolveScope(worker, projectId);
  assert.ok(scope.ok);
  return scope.value;
}

// Why: reduced releases must refuse canary cohorts and refuse switching the active release while items are open.
test("releases reject canary cohorts and active release changes while items are open", async (t) => {
  const manifest = aRuntimeManifest();
  const ctx = await session(t, (sql) => {
    if (sql.includes("from public.activity_results")) return [];
    if (sql.includes("public.activity_results")) return [{}];
    if (sql.includes("from public.active_release")) return [{ release_id: "rel-1", revision: "1" }];
    if (sql.includes("from public.items_projection")) return [{ "?column?": 1 }];
    throw new Error(`unexpected query: ${sql}`);
  });
  await assert.rejects(
    recordRuntimeRelease(
      ctx,
      { workflowId: "rel/canary", effectSeq: 1 },
      {
        releaseId: "rel-canary",
        manifest: aRuntimeManifest({ cohort: { variant: "canary", experimentId: "exp-1" } }),
        compatibilityEvidenceRef: "ce-1",
        createdAt: t1,
      },
    ),
    /Canary releases are not supported yet/,
  );
  await assert.rejects(
    recordRuntimeRelease(
      ctx,
      { workflowId: "rel/switch", effectSeq: 1 },
      {
        releaseId: "rel-2",
        manifest: aRuntimeManifest({ manifestId: "rm-2" }),
        compatibilityEvidenceRef: "ce-1",
        createdAt: t2,
      },
    ),
    /not supported yet/,
  );
  await assert.rejects(
    recordRuntimeRelease(
      ctx,
      { workflowId: "rel/bad-ce", effectSeq: 1 },
      { releaseId: "rel-1", manifest, compatibilityEvidenceRef: "ce-other", createdAt: t1 },
    ),
    /Compatibility evidence does not belong/,
  );
});

// Why: item manifest admission must replay canonical retries, conflict on drift, and refuse revoked releases.
test("item manifests replay canonical retries, conflict on drift, and refuse revoked releases", async (t) => {
  const manifest = aRuntimeManifest();
  const itemManifest = anItemManifest();
  const scope: AdmissionScope = {
    projectId,
    itemId: asItemId("item-1"),
    admissionId: "adm-1",
    workType: "feature",
    riskRef: "risk-low",
  };
  let stored: { release_id: string; request_digest: string; manifest: ItemManifest } | undefined;
  let releaseState = 1;
  const ctx = await session(t, (sql, params) => {
    if (sql.includes("from public.item_manifests")) return stored ? [stored] : [];
    if (sql.includes("from public.active_release")) return [{ release_id: "rel-1", revision: "1" }];
    if (sql.includes("from public.runtime_releases")) {
      return [
        {
          release_id: "rel-1",
          manifest_id: manifest.manifestId,
          digest: manifest.digest.slice(7),
          manifest,
          compatibility_evidence_ref: "ce-1",
          state: releaseState,
          revocation_reason: releaseState === 2 ? "rev-1" : null,
        },
      ];
    }
    if (sql.startsWith("insert into public.item_manifests")) {
      stored = {
        release_id: String(params[5]),
        request_digest: (params[4] as Buffer).toString("hex"),
        manifest: JSON.parse(String(params[6])) as ItemManifest,
      };
      return [{ bool: true }];
    }
    throw new Error(`unexpected query: ${sql}`);
  });

  assert.deepEqual(await recordItemManifest(ctx, scope, itemManifest), itemManifest);
  assert.deepEqual(await readItemManifest(ctx, "item-1"), itemManifest);
  // Reordered keys produce the same canonical digest and replay the stored manifest.
  assert.deepEqual(
    await recordItemManifest(
      ctx,
      {
        riskRef: scope.riskRef,
        workType: scope.workType,
        admissionId: scope.admissionId,
        itemId: scope.itemId,
        projectId: scope.projectId,
      },
      itemManifest,
    ),
    itemManifest,
  );
  await assert.rejects(recordItemManifest(ctx, { ...scope, workType: "bug" }, itemManifest), /IDEMPOTENCY_CONFLICT/);

  // Revoking the active release blocks new item admissions.
  stored = undefined;
  releaseState = 2;
  await assert.rejects(recordItemManifest(ctx, scope, itemManifest), /runtime_revoked/);
});

// Why: stage runtime pins and profile lookups must refuse revoked releases and never substitute another profile.
test("stage runtime pins and profile reads refuse revoked releases and return only the requested profile", async (t) => {
  const manifest = aRuntimeManifest();
  const itemManifest = anItemManifest();
  let releaseState = 1;
  let pin: Record<string, unknown> | undefined;
  const ctx = await session(t, (sql, params) => {
    if (sql.includes("from public.activity_results")) return [];
    if (sql.includes("public.activity_results")) return [{}];
    if (sql.includes("from public.active_release")) return [{ release_id: "rel-1", revision: "1" }];
    if (sql.includes("from public.item_manifests")) {
      return [{ release_id: "rel-1", request_digest: digest({}).slice(7), manifest: itemManifest }];
    }
    if (sql.includes("from public.runtime_releases")) {
      return [
        {
          release_id: "rel-1",
          manifest_id: manifest.manifestId,
          digest: manifest.digest.slice(7),
          manifest,
          compatibility_evidence_ref: "ce-1",
          state: releaseState,
          revocation_reason: releaseState === 2 ? "rev-1" : null,
        },
      ];
    }
    if (sql.startsWith("update public.runtime_releases")) {
      releaseState = 2;
      return [{ bool: true }];
    }
    if (sql.includes("from public.stage_runtime_pins")) return pin ? [pin] : [];
    if (sql.startsWith("insert into public.stage_runtime_pins")) {
      pin = {
        project_id: params[0],
        item_id: params[1],
        traversal_id: params[2],
        stage_runtime_ref: params[3],
        item_manifest_ref: params[4],
        runtime_manifest_ref: params[5],
        release_id: params[6],
        selection_revision: String(params[7]),
        settings_snapshot_ref: params[8],
        compatibility_evidence_ref: params[9],
      };
      return [{ bool: true }];
    }
    throw new Error(`unexpected query: ${sql}`);
  });

  const resScope: ResolutionScope = {
    projectId,
    itemId: asItemId("item-1"),
    itemManifestRef: "im-1",
    workflowId: "wi/item-1",
    effectSeq: 1,
    traversalId: "trav-1",
    trigger: { variant: "stage_entered" },
  };
  const resolved = await recordStageRuntime(ctx, resScope, {
    stageRuntimeRef: "sr-1",
    settingsSnapshotRef: "snap-1",
    pinnedAt: t1,
  });
  assert.deepEqual(resolved, {
    variant: "resolved",
    stageRuntimeRef: "sr-1",
    runtimeManifestRef: "rm-1",
    compatibilityEvidenceRef: "ce-1",
    selectionRevision: 0,
  });
  assert.equal((await readStageRuntime(ctx, "item-1", "trav-1"))?.runtimeManifestRef, "rm-1");

  // Exact profile lookup returns only the requested profile, never an alternative.
  assert.equal((await readRuntimeProfile(ctx, "rm-1", "profile-a"))?.profileId, "profile-a");
  assert.equal(await readRuntimeProfile(ctx, "rm-1", "profile-missing"), undefined);

  await revokeRuntimeRelease(
    ctx,
    { workflowId: "rel/revoke", effectSeq: 1 },
    {
      releaseId: "rel-1",
      reason: "rev-1",
      revokedAt: t2,
    },
  );
  await assert.rejects(readRuntimeProfile(ctx, "rm-1", "profile-a"), /runtime_revoked/);
  await assert.rejects(
    recordStageRuntime(
      ctx,
      { ...resScope, effectSeq: 2, traversalId: "trav-2" },
      {
        stageRuntimeRef: "sr-2",
        settingsSnapshotRef: "snap-1",
        pinnedAt: t2,
      },
    ),
    /runtime_revoked/,
  );
});

// Why: capacity slots must match only the requested profile, cap at total_slots, and block stale-generation releases.
test("capacity admission matches only exact profile, enforces single slot, and rejects stale generation release", async (t) => {
  const pools = new Map<string, Record<string, unknown>>();
  const reservations = new Map<string, Record<string, unknown>>();
  const ctx = await session(t, (sql, params) => {
    if (sql.startsWith("insert into public.capacity_pools")) {
      pools.set(String(params[1]), {
        pool_id: params[1],
        host_id: params[2],
        profile_id: params[3],
        provider: params[4],
        provider_account_ref: params[5],
        total_slots: params[6],
      });
      return [];
    }
    if (sql.includes("from public.capacity_pools")) {
      return [...pools.values()].filter(
        (p) => p.profile_id === params[0] && (params[1] === null || p.host_id === params[1]),
      );
    }
    if (sql.includes("select host_id from public.capacity_reservations")) {
      const hit = [...reservations.values()].find((r) => r.run_id === params[0]);
      return hit ? [{ host_id: hit.host_id }] : [];
    }
    if (sql.includes("from public.capacity_reservations where request_id=$1")) {
      const hit = reservations.get(String(params[0]));
      return hit ? [hit] : [];
    }
    if (sql.includes("from public.quota_accounts")) return [];
    if (sql.includes("select count(*)::bigint as active")) {
      const count = [...reservations.values()].filter((r) => r.pool_id === params[0] && r.state === 1).length;
      return [{ active: String(count) }];
    }
    if (sql.startsWith("insert into public.capacity_reservations")) {
      const reqId = String(params[2]);
      if (reservations.has(reqId)) return [];
      reservations.set(reqId, {
        reservation_id: params[1],
        request_id: reqId,
        request_digest: (params[3] as Buffer).toString("hex"),
        pool_id: params[4],
        host_id: params[5],
        profile_id: params[6],
        run_id: params[7],
        assignment_id: params[8],
        generation: String(params[9]),
        attempt_id: params[10],
        state: params[11],
      });
      return [{ bool: true }];
    }
    if (sql.startsWith("update public.capacity_reservations")) {
      const row = [...reservations.values()].find(
        (r) => r.reservation_id === params[0] && r.state === 1 && Number(r.generation) <= Number(params[3]),
      );
      if (!row) return [];
      row.state = 2;
      return [{ bool: true }];
    }
    throw new Error(`unexpected query: ${sql}`);
  });

  await recordCapacityPool(ctx, {
    poolId: "pool-a",
    hostId: "host-1",
    profileId: "profile-a",
    provider: "openai",
    providerAccountRef: "acct-1",
    totalSlots: 1,
    updatedAt: t1,
  });
  assert.equal((await readCapacityPools(ctx, "profile-a")).length, 1);
  assert.deepEqual(await readCapacityPools(ctx, "profile-b"), []);

  const admitReq: AdmissionRequest = {
    projectId,
    requestId: "req-1",
    runId: asRunId("run-1"),
    assignmentId: asAssignmentId("asg-1"),
    fence: { runId: asRunId("run-1"), generation: 2, attemptId: asAttemptId("att-2") },
    profileId: "profile-a",
  };
  // Wrong profile never falls back to profile-a's pool.
  assert.deepEqual(
    await admitCapacitySlot(
      ctx,
      { ...admitReq, requestId: "req-other-prof", profileId: "profile-b" },
      { reservationId: "res-0", grantedAt: t1 },
    ),
    { variant: "unavailable", reason: "no_slot" },
  );

  const granted = await admitCapacitySlot(ctx, admitReq, { reservationId: "res-1", grantedAt: t1 });
  assert.deepEqual(granted, { variant: "granted", reservationIds: ["res-1"], generation: 2, hostId: "host-1" });
  // Replay returns the same grant; drift conflicts.
  assert.deepEqual(await admitCapacitySlot(ctx, admitReq, { reservationId: "res-1", grantedAt: t1 }), granted);
  await assert.rejects(
    admitCapacitySlot(
      ctx,
      { ...admitReq, assignmentId: asAssignmentId("asg-other") },
      { reservationId: "res-1", grantedAt: t1 },
    ),
    /IDEMPOTENCY_CONFLICT/,
  );
  // Second distinct request on the 1-slot pool is unavailable.
  assert.deepEqual(
    await admitCapacitySlot(
      ctx,
      {
        ...admitReq,
        requestId: "req-2",
        runId: asRunId("run-2"),
        fence: { runId: asRunId("run-2"), generation: 1, attemptId: asAttemptId("att-1") },
      },
      { reservationId: "res-2", grantedAt: t1 },
    ),
    { variant: "unavailable", reason: "no_slot" },
  );

  // Older generation cannot release a newer generation's slot.
  const staleRelease: SlotRelease = {
    projectId,
    requestId: "req-1",
    runId: asRunId("run-1"),
    fence: { runId: asRunId("run-1"), generation: 1, attemptId: asAttemptId("att-1") },
    reservationIds: ["res-1"],
    generation: 1,
    reason: "interrupted",
  };
  assert.deepEqual(await releaseCapacitySlot(ctx, staleRelease, t2), {
    variant: "stale_generation",
    currentGeneration: 2,
  });
  // Matching generation releases the slot; repeat returns already_released.
  const validRelease: SlotRelease = {
    ...staleRelease,
    fence: { runId: asRunId("run-1"), generation: 2, attemptId: asAttemptId("att-2") },
    generation: 2,
  };
  assert.deepEqual(await releaseCapacitySlot(ctx, validRelease, t2), { variant: "released" });
  assert.deepEqual(await releaseCapacitySlot(ctx, validRelease, t2), { variant: "already_released" });
});

// Why: overlapping quota observations must replace rather than sum windows, and usage corrections must point to an existing entry.
test("quota observations never sum overlapping windows and usage corrections require a valid target", async (t) => {
  let account: Record<string, unknown> | undefined;
  const windows = new Map<string, Record<string, unknown>>();
  const entries = new Map<string, Record<string, unknown>>();
  const ctx = await session(t, (sql, params) => {
    if (sql.includes("from public.activity_results")) return [];
    if (sql.includes("public.activity_results")) return [{}];
    if (sql.includes("from public.quota_accounts")) return account ? [account] : [];
    if (sql.startsWith("insert into public.quota_accounts")) {
      account = {
        provider: params[1],
        provider_account_ref: params[2],
        revision: String(params[3]),
        observed_at: params[4],
        freshness: params[6],
        measurement_quality: params[7],
        availability: params[8],
        reservation: params[9],
        evidence_ref: params[10],
        observation_digest: (params[11] as Buffer).toString("hex"),
      };
      return [];
    }
    if (sql.startsWith("insert into public.usage_windows")) {
      windows.set(String(params[3]), {
        window_kind: params[3],
        revision: String(params[4]),
        unit: params[5],
        remaining: params[6] === null ? null : JSON.parse(String(params[6])),
        resets_at: params[7],
        limit_reached: params[8],
      });
      return [];
    }
    if (sql.includes("from public.usage_windows")) {
      return [...windows.values()].filter((w) => Number(w.revision) === Number(params[2]));
    }
    if (sql.includes("from public.usage_records where usage_id=$1")) {
      const hit = entries.get(String(params[0]));
      return hit ? [hit] : [];
    }
    if (sql.startsWith("insert into public.usage_records")) {
      const id = String(params[1]);
      if (entries.has(id)) return [];
      entries.set(id, {
        project_id: params[0],
        usage_id: id,
        item_id: params[2],
        run_id: params[3],
        attempt_id: params[4],
        provider_account_ref: params[5],
        observation_ref: params[6],
        quantity: String(params[7]),
        unit: params[8],
        cost: params[9] === null ? null : JSON.parse(String(params[9])),
        measurement_quality: params[10],
        correction_of: params[11],
      });
      return [{ bool: true }];
    }
    if (sql.includes("from public.usage_records where run_id=$1")) {
      return [...entries.values()].filter((e) => e.run_id === params[0]);
    }
    throw new Error(`unexpected query: ${sql}`);
  });

  const obs1: QuotaObservation = {
    variant: "observed",
    provider: "openai",
    providerAccountRef: "acct-1",
    observedAt: t2,
    origin: "rpc",
    windows: [{ kind: "5h", unit: "percent", remaining: 80, limitReached: false }],
    measurementQuality: "measured",
    evidenceRef: "ev-1",
  };
  assert.deepEqual(await recordQuotaObservation(ctx, obs1), { variant: "accepted", revision: 1 });
  assert.deepEqual(await recordQuotaObservation(ctx, obs1), { variant: "duplicate", currentRevision: 1 });
  assert.deepEqual(await recordQuotaObservation(ctx, { ...obs1, observedAt: t1, evidenceRef: "ev-old" }), {
    variant: "superseded",
    currentRevision: 1,
  });
  // Newer overlapping 5h window replaces 80 with 50, never sums to 130.
  assert.deepEqual(
    await recordQuotaObservation(ctx, {
      ...obs1,
      observedAt: t3,
      evidenceRef: "ev-2",
      windows: [{ kind: "5h", unit: "percent", remaining: 50, limitReached: false }],
    }),
    { variant: "accepted", revision: 2 },
  );
  const state = await readQuotaState(ctx, { provider: "openai", providerAccountRef: "acct-1" });
  assert.equal(state?.revision, 2);
  assert.deepEqual(state?.windows, [{ kind: "5h", unit: "percent", remaining: 50, limitReached: false }]);

  const entry1: UsageEntry = {
    usageId: "u-1",
    projectId,
    itemId: asItemId("item-1"),
    runId: asRunId("run-1"),
    providerAccountRef: "acct-1",
    observationRef: "obs-1",
    quantity: 100,
    unit: "tokens",
    measurementQuality: "measured",
  };
  await assert.rejects(
    recordUsageEntry(ctx, { workflowId: "u/self", effectSeq: 1 }, { ...entry1, correctionOf: "u-1" }, t1),
    /Invalid usage entry/,
  );
  await assert.rejects(
    recordUsageEntry(ctx, { workflowId: "u/missing", effectSeq: 1 }, { ...entry1, correctionOf: "u-missing" }, t1),
    /MISSING_CORRECTION_TARGET/,
  );
  assert.equal(await recordUsageEntry(ctx, { workflowId: "u/1", effectSeq: 1 }, entry1, t1), "u-1");
  await assert.rejects(
    recordUsageEntry(
      ctx,
      { workflowId: "u/bad-corr", effectSeq: 1 },
      { ...entry1, usageId: "u-bad", providerAccountRef: "acct-other", correctionOf: "u-1" },
      t2,
    ),
    /changes providerAccountRef/,
  );
  assert.equal(
    await recordUsageEntry(
      ctx,
      { workflowId: "u/2", effectSeq: 1 },
      { ...entry1, usageId: "u-2", quantity: 90, correctionOf: "u-1" },
      t2,
    ),
    "u-2",
  );
  assert.equal((await listUsageEntries(ctx, "run-1")).length, 2);
});

// Why: downstream tables must be able to reference release, manifest, pool and quota identities within a project.
test("release and capacity tables are referenceable within a project", () => {
  for (const [table, columns] of [
    ["runtime_releases", { release_id: "varchar(128)" }],
    ["item_manifests", { manifest_id: "varchar(128)" }],
    ["stage_runtime_pins", { stage_runtime_ref: "varchar(128)" }],
    ["capacity_pools", { pool_id: "varchar(128)" }],
    ["quota_accounts", { provider: "varchar(128)", provider_account_ref: "varchar(128)" }],
    ["usage_records", { usage_id: "varchar(128)" }],
  ] as const) {
    const key = ["project_id", ...Object.keys(columns)];
    assert.doesNotThrow(() =>
      migrationPlan([
        {
          tables: {
            dependent: {
              scope: "tenant",
              columns: { project_id: "uuid", ...columns },
              key,
              foreignKeys: [{ table, columns: key, target: key }],
            },
          },
        },
      ]),
    );
  }
});
