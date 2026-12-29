import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { type TestContext, test } from "node:test";
import {
  type RunTransitionRequest,
  validateItemId,
  validateRoleDefinition,
  validateWorkTypePackEntry,
  type WorkerStatus,
} from "@acharapakha/factory-contracts";
import {
  fenceAttempt,
  openRepositories,
  recordCapacityPool,
  recordItemManifest,
  recordItemTransition,
  recordQuotaActivity,
  recordRunTransition,
  recordRuntimeRelease,
  recordSnapshot,
  recordStageRuntime,
  revokeRuntimeRelease,
} from "@acharapakha/factory-platform-db";
import { aFence, aLogicalTurn, aRelease, resolveTestSettings, testRunRules } from "@acharapakha/factory-testkit";
import { liveProject } from "@acharapakha/factory-testkit/postgres";
import { parse } from "yaml";
import { schedulingActivities } from "../src/activities/index.ts";

const now = "2026-01-01T00:00:00.000Z";
const type = (expected: string) => (error: unknown) =>
  error instanceof Error && "type" in error && error.type === expected && "nonRetryable" in error && error.nonRetryable;

const pack = (file: string): unknown =>
  parse(readFileSync(new URL(`../../../packs/${file}.yaml`, import.meta.url), "utf8"));
const ticket = pack("pack-ticket/work-types/ticket-with-review");
const validator = pack("pack-core/roles/validator");
if (!validateWorkTypePackEntry(ticket) || !validateRoleDefinition(validator)) throw new Error("Missing review pack");

const loaded = { roles: [validator], workTypes: [ticket] };
async function setup(t: TestContext, profiles: readonly string[], strict = false) {
  const { projectId, actor, options, asOwner } = await liveProject("scheduling");
  const limit = (maxOpen: number) =>
    asOwner(
      `insert into public.admission_policy values ($1,'manual',$2,1,false)
       on conflict (project_id) do update set max_open=excluded.max_open`,
      [projectId, maxOpen],
    );
  const db = openRepositories(options);
  t.after(() => db.close());
  const scope = await db.resolveScope(actor, projectId);
  assert.ok(scope.ok);
  const context = scope.value;
  const providerOf = (id: string) => (id.startsWith("other") ? ("codex" as const) : ("claude" as const));
  const accountOf = (id: string) => (providerOf(id) === "codex" ? "second" : "account");
  const pool = (profileId: string, totalSlots = 1) =>
    recordCapacityPool(context, {
      poolId: profileId === "main" ? "main" : `pool-${profileId}`,
      hostId: "mac",
      profileId,
      provider: providerOf(profileId),
      providerAccountRef: accountOf(profileId),
      totalSlots,
      updatedAt: now,
    });
  // The projects of all tests share one host. A finished test must not keep its places.
  t.after(() => asOwner("update public.capacity_reservations set released_at=now() where released_at is null"));
  await pool("main");
  const release = aRelease({ profiles });
  for (const profile of release.manifest.profiles) profile.provider = providerOf(profile.profileId);
  await recordRuntimeRelease(context, { workflowId: "setup", effectSeq: 0 }, release);
  const itemId: string = "item-one";
  assert.ok(validateItemId(itemId));
  const item = { projectId, itemId, admissionId: "admission", workType: "ticket_with_review", riskRef: "risk" };
  const component = release.manifest.sandboxImage;
  const manifest: Parameters<typeof recordItemManifest>[2] = {
    projectId,
    itemId,
    manifestId: "manifest",
    admittedReleaseRef: release.releaseId,
    workflowBuild: { ...component, kind: "workflow_build" },
    pack: { ...component, kind: "work_type_pack" },
    effectiveWorkDefinitionRef: "work",
    contractMajors: {},
    cohort: { variant: "stable" },
    followPolicyRef: "pinned",
    admittedAt: now,
  };
  await recordItemManifest(context, item, manifest);
  const stage = { projectId, itemId, traversalId: "traversal-stage" };
  const labels = { sensitive: false, untrusted: true, uSources: ["source"], sSources: [] };
  const causation = { variant: "root", correlationId: "root" } as const;
  const itemFact = (eventId: string): Parameters<typeof recordItemTransition>[3] => ({
    eventId,
    contexts: [{ kind: "item", id: itemId }],
    labels,
    causation,
    servingBuild: "test",
    provenance: {
      provenanceId: eventId,
      sourceKind: "unknown",
      producer: actor,
      parentRefs: [],
      observedAt: now,
      labels,
    },
  });
  const pause = () =>
    recordItemTransition(
      context,
      {
        projectId,
        itemId,
        workflowId: `wi/${itemId}`,
        effectSeq: 2,
        fromState: "running",
        toState: "paused",
        causation,
      },
      {},
      itemFact("pause"),
    );
  await recordItemTransition(
    context,
    {
      projectId,
      itemId,
      workflowId: `wi/${itemId}`,
      effectSeq: 0,
      fromState: "received",
      toState: "running",
      causation,
    },
    {
      expectedRevision: 0,
      workType: item.workType,
      manifestId: "manifest",
      enter: { stageId: "review", traversalId: stage.traversalId },
    },
    itemFact("start"),
  );
  const snapshot = (effectSeq: number, chain: string[]) =>
    recordSnapshot(
      context,
      { workflowId: "settings", effectSeq, machineId: "mac", resolvedAt: now, labels, provenanceRef: "settings" },
      { scope: stage, applyPoint: "next_stage" },
      (layers) => {
        const resolved = resolveTestSettings(layers);
        const modelProfiles = Object.fromEntries(
          profiles.map((id) => [
            id,
            {
              provider: providerOf(id),
              model: id,
              effort: "high",
              modelClass: "review",
            },
          ]),
        );
        return {
          ...resolved,
          values: {
            ...resolved.values,
            "machine.providers.claude": { adapter: "claude", image: "image" },
            "machine.providers.codex": { adapter: "codex", image: "image" },
            "user.model_profiles.{id}": modelProfiles,
            "project.bindings.{role}": { validator: { chain, ...(strict && { distinct_provider_from: "lead" }) } },
          },
        };
      },
    );
  const settingsSnapshotRef = (await snapshot(0, [...profiles])).snapshotRef.id;
  const pin = { stageRuntimeRef: stage.traversalId, settingsSnapshotRef, pinnedAt: now };
  const scopeOfStage = { ...stage, itemManifestRef: "manifest" };
  await recordStageRuntime(
    context,
    { ...scopeOfStage, workflowId: `wi/${itemId}`, effectSeq: 1, trigger: { variant: "stage_entered" } },
    pin,
  );
  await snapshot(1, []);
  const run = (runId: string, generation = 1) => {
    const fence = aFence({ runId, attemptId: `${runId}-${generation}`, generation });
    return { projectId, runId: fence.runId, assignmentId: aLogicalTurn().assignmentId, fence };
  };
  const choice = {
    ...stage,
    assignmentId: run("one").assignmentId,
    fence: run("one").fence,
    runtimeManifestRef: release.manifest.manifestId,
    selectionRevision: 0,
  };
  const attempt = async (runId: string, generation = 1, selection = scopeOfStage, task?: string) => {
    const request = run(runId, generation);
    if (task) request.assignmentId = aLogicalTurn({ assignmentId: task }).assignmentId;
    const { fence } = request;
    const requestId = `${runId}-${generation}`;
    const next = {
      projectId,
      runId: fence.runId,
      variant: "new_attempt",
      attemptId: fence.attemptId,
      requestId,
    } as const;
    assert.deepEqual(await fenceAttempt(context, next, testRunRules), fence);
    await recordStageRuntime(
      context,
      {
        ...selection,
        workflowId: `run/${runId}`,
        effectSeq: 0,
        trigger: { variant: "provision_session", assignmentId: request.assignmentId, sessionId: runId },
      },
      { ...pin, stageRuntimeRef: selection.traversalId },
    );
    return request;
  };
  // Only runtime resolution links a waiting ticket to its run before assembly.
  const otherTicket = async () => {
    const itemId = "item-two";
    assert.ok(validateItemId(itemId));
    const manifestId = "second-manifest";
    await recordItemManifest(context, { ...item, itemId, admissionId: "another" }, { ...manifest, itemId, manifestId });
    const traversalId = "another-stage";
    await asOwner(
      `insert into public.items_projection values ($1,$2,'task','running',0,'{"variant":"stable"}',$3,$4,1,'origin')`,
      [projectId, itemId, manifestId, JSON.stringify([{ stageId: "implement", traversalId }])],
    );
    return (generation = 1, runId = "waiting", task?: string) =>
      attempt(runId, generation, { projectId, itemId, traversalId, itemManifestRef: manifestId }, task);
  };
  /** Stores that the run was cancelled, as a run does just before it ends. */
  const cancel = async (runId: string) => {
    const request: RunTransitionRequest = {
      projectId,
      runId: run(runId).runId,
      workflowId: `run/${runId}`,
      effectSeq: 1,
      fromState: "requested",
      toState: "cancelled",
      causation,
    };
    await recordRunTransition(context, request, () => ({ event: { type: "run_cancelled" } as const }), testRunRules, {
      eventId: `cancelled-${runId}`,
      contexts: [{ kind: "run", id: runId }],
      labels,
      provenance: {
        provenanceId: `cancelled-${runId}`,
        sourceKind: "unknown",
        producer: actor,
        parentRefs: [],
        observedAt: now,
        labels,
      },
      causation,
      servingBuild: "test",
    });
  };
  const digests = Object.fromEntries(
    release.manifest.components.filter((c) => c.kind === "work_type_pack").map((c) => [c.family, c.digest]),
  );
  const writer: { provider: string | undefined; helpers?: string[] } = { provider: "claude" };
  const call = schedulingActivities({
    context,
    hostId: "mac",
    packs: { ...loaded, digests },
    writers: async () =>
      writer.provider
        ? { providers: [writer.provider, ...(writer.helpers ?? [])], delegated: !!writer.helpers }
        : undefined,
  });
  const workerStatus: WorkerStatus = {
    projectId,
    hostId: "mac",
    profiles: release.manifest.profiles.map(({ profileId, provider, cli, adapter }) => ({
      variant: "ready",
      profileId,
      provider,
      providerAccountRef: accountOf(profileId),
      pollQuota: false,
      cliVersion: cli.version,
      cliDigest: cli.digest,
      adapterVersion: adapter.version,
      configDigest: adapter.digest,
    })),
  };
  const review = { ...choice, role: "validator", workerStatus };
  /** Revokes the attempt, as the end of every run does, also of one that stores no final state. */
  const revoke = (runId: string) =>
    fenceAttempt(
      context,
      { projectId, runId: run(runId).runId, variant: "stop", requestId: `stop-${runId}` },
      testRunRules,
    );
  /** The run had a session for the item. */
  const worked = (runId: string, of: { itemId: string; traversalId: string } = stage) =>
    asOwner("insert into public.runs values ($1,$2,$3,$4,'assignment','claude',null)", [
      projectId,
      runId,
      of.itemId,
      of.traversalId,
    ]);
  return {
    context,
    projectId,
    asOwner,
    otherTicket,
    pool,
    limit,
    revoke,
    worked,
    run,
    attempt,
    pause,
    cancel,
    choice,
    call,
    review,
    writer,
  };
}

// One host slot is shared by every run, so a second run must neither start early nor lose its place for good.
test("a second run waits for the slot and gets it after the release", async (t) => {
  const { call, attempt } = await setup(t, ["main"]);
  await attempt("one");
  const { fence, ...one } = await attempt("one", 2);
  const first = { ...one, fence, requestId: "first", profileId: "main" };
  const second = { ...(await attempt("two")), requestId: "second", profileId: "main" };
  const granted = await call["scheduling.admit.v1"](first);
  assert.ok(granted.variant === "granted");
  assert.equal(granted.hostId, "mac");
  assert.deepEqual(await call["scheduling.admit.v1"](first), granted);
  const noSlot = { variant: "unavailable", reason: "no_slot", heldBy: ["one"] };
  assert.deepEqual(await call["scheduling.admit.v1"](second), noSlot);

  const { projectId, runId } = first;
  const { reservationIds, generation } = granted;
  const slot = { projectId, runId, fence, requestId: "first", reservationIds, generation };
  const stale = { ...slot, fence: { ...fence, generation: 1 }, generation: 1 };
  assert.deepEqual(await call["scheduling.release.v1"](stale), { variant: "stale_generation", currentGeneration: 2 });
  assert.deepEqual(await call["scheduling.admit.v1"](second), noSlot);
  assert.deepEqual(await call["scheduling.release.v1"](slot), { variant: "released" });
  assert.equal((await call["scheduling.admit.v1"](second)).variant, "granted");
  // A lasting refusal must stop the workflow's retries.
  await assert.rejects(call["scheduling.admit.v1"]({ ...second, profileId: "other" }), type("IDEMPOTENCY_CONFLICT"));
});

test("the default allows only one agent even across different accounts", async (t) => {
  const { call, attempt, pool } = await setup(t, ["main", "other"]);
  await pool("other");
  const first = { ...(await attempt("one")), requestId: "first", profileId: "main" };
  const second = { ...(await attempt("two")), requestId: "second", profileId: "other" };
  const admit = call["scheduling.admit.v1"];
  assert.equal((await admit(first)).variant, "granted");
  assert.deepEqual(await admit(second), { variant: "unavailable", reason: "no_slot", heldBy: ["one"] });
});

test("four places cover all profiles, including a run waiting between turns", async (t) => {
  const { call, attempt, pool, limit, worked } = await setup(t, ["main", "other"]);
  await limit(5);
  await pool("main", 4);
  await pool("other", 4);
  await pool("unused", 8);
  const admit = call["scheduling.admit.v1"];
  const release = call["scheduling.release.v1"];
  const request = async (id: string, profileId = "main") => ({ ...(await attempt(id)), requestId: id, profileId });
  const first = await request("one");
  const second = await request("two");
  const third = await request("three");
  const fourth = await request("four", "other");
  const fifth = await request("five", "other");
  for (const run of [first, second, third, fourth]) assert.equal((await admit(run)).variant, "granted");
  assert.equal((await admit(fifth)).variant, "unavailable");
  const wait = ({ projectId, runId, requestId, fence }: typeof first) =>
    release({ projectId, runId, requestId, fence, reason: "wait" });
  await wait(first);
  assert.equal((await admit(fifth)).variant, "unavailable");
  const next = { ...first, requestId: "next" };
  assert.equal((await admit(next)).variant, "granted");

  await limit(3);
  await wait(second);
  assert.equal((await admit({ ...second, requestId: "again" })).variant, "unavailable");
  await wait(third);
  await worked("one");
  // Even a continuation cannot take a fifth place. Once a session ends it may use the fourth.
  assert.equal((await admit(fifth)).variant, "unavailable");
  const { projectId, runId, requestId, fence } = next;
  await release({ projectId, runId, requestId, fence, reason: "ended" });
  assert.equal((await admit(fifth)).variant, "granted");
});

// Why: a fixed share left places empty while another project had tickets waiting.
test("projects share the places of the host, and one with nothing at work still gets its first", async (t) => {
  const start = async () => {
    const { call, attempt, pool, limit } = await setup(t, ["main"]);
    await limit(9);
    await pool("main", 3);
    const request = async (id: string) => ({ ...(await attempt(id)), requestId: id, profileId: "main" });
    return { request, admit: call["scheduling.admit.v1"], release: call["scheduling.release.v1"] };
  };
  const [busy, late] = [await start(), await start()];
  const ending = [await busy.request("one"), await busy.request("two")];
  for (const run of [...ending, await busy.request("three")]) assert.equal((await busy.admit(run)).variant, "granted");
  // One more than the host has places for, so that the second project isn't shut out.
  assert.equal((await late.admit(await late.request("four"))).variant, "granted");
  const fifth = await late.request("five");
  assert.deepEqual(await late.admit(fifth), { variant: "unavailable", reason: "no_slot", heldBy: ["four"] });
  for (const { projectId, runId, fence, requestId } of ending)
    await busy.release({ projectId, runId, fence, requestId, reason: "ended" });
  // One place is free, and both projects ask for it at the same moment.
  const sixth = await busy.request("six");
  const answers = await Promise.all([busy.admit(sixth), late.admit(fifth)]);
  assert.deepEqual(answers.map((answer) => answer.variant).sort(), ["granted", "unavailable"]);
  // A run that comes back from a wait takes a place like any other while they are full.
  const [winner, run] = answers[0]?.variant === "granted" ? [busy, sixth] : [late, fifth];
  const loser = winner === busy ? { project: late, run: fifth } : { project: busy, run: sixth };
  const { projectId, runId, fence, requestId } = run;
  await winner.release({ projectId, runId, fence, requestId, reason: "wait" });
  assert.equal((await loser.project.admit(loser.run)).variant, "granted");
  assert.equal((await winner.admit({ ...run, requestId: "again" })).variant, "unavailable");
});

// Why: a run can be recorded as ended while its sandbox still runs.
test("a cancelled run keeps its place from other projects until its host is clean", async (t) => {
  const [lost, other] = [await setup(t, ["main"]), await setup(t, ["main"])];
  const admit = async ({ call, attempt }: typeof lost, id: string) =>
    (await call["scheduling.admit.v1"]({ ...(await attempt(id)), requestId: id, profileId: "main" })).variant;
  for (const project of [lost, other]) {
    await project.limit(9);
    await project.pool("main", 2);
  }
  assert.equal(await admit(lost, "one"), "granted");
  await lost.worked("one");
  await lost.asOwner(
    `insert into public.stage_turns select project_id,item_id,traversal_id,'review',1,false,true,now(),'claim',now(),null
     from public.runs`,
  );
  await lost.cancel("one");
  assert.equal(await admit(other, "two"), "granted");
  assert.equal(await admit(other, "three"), "unavailable");
  await lost.asOwner("update public.stage_turns set active=false,released_at=now()");
  assert.equal(await admit(other, "four"), "granted");
});

test("two agents can share a profile and keep their places between turns", async (t) => {
  const { call, attempt, pool, limit } = await setup(t, ["main", "other"]);
  await limit(3);
  await pool("main", 2);
  await pool("other");
  const first = { ...(await attempt("one")), requestId: "first", profileId: "main" };
  const second = { ...(await attempt("two")), requestId: "second", profileId: "main" };
  const third = { ...(await attempt("three")), requestId: "third", profileId: "other" };
  const admit = call["scheduling.admit.v1"];
  const release = call["scheduling.release.v1"];
  const results = await Promise.all([admit(first), admit(second)]);
  assert.deepEqual(
    results.map((r) => r.variant),
    ["granted", "granted"],
  );
  const full = { variant: "unavailable", reason: "no_slot", heldBy: ["one", "two"] };
  assert.deepEqual(await admit(third), full);
  const { projectId, runId, requestId, fence } = first;
  await release({ projectId, runId, requestId, fence, reason: "wait" });
  assert.deepEqual(await admit(third), full);
  const next = { ...first, requestId: "next" };
  assert.equal((await admit(next)).variant, "granted");
  assert.equal((await release({ projectId, runId, requestId, fence })).variant, "already_released");
  assert.deepEqual(await admit(third), full);
  await release({ projectId, runId, requestId: next.requestId, fence, reason: "ended" });
  assert.equal((await admit(third)).variant, "granted");
});

// The review and each helper start only once the run before them has closed. A run that closed must not hold their place.
test("with a limit of one a waiting writer keeps its place, and its end makes room for a helper and the review", async (t) => {
  const { call, attempt, cancel } = await setup(t, ["main"]);
  const admit = call["scheduling.admit.v1"];
  const ask = async (runId: string, requestId: string) => ({
    ...(await attempt(runId)),
    requestId,
    profileId: "main",
  });
  const giveBack = (
    { projectId, runId, requestId, fence }: Awaited<ReturnType<typeof ask>>,
    reason: "wait" | "ended",
  ) => call["scheduling.release.v1"]({ projectId, runId, requestId, fence, reason });
  const writer = await ask("writer", "first");
  const helper = await ask("helper", "helper");
  const review = await ask("review", "review");
  const full = (runId: string) => ({ variant: "unavailable", reason: "no_slot", heldBy: [runId] });
  assert.equal((await admit(writer)).variant, "granted");
  // It waits for an answer or for quota with its sandbox. Its own next turn is never refused.
  for (const requestId of ["second", "third"]) {
    await giveBack({ ...writer, requestId: requestId === "second" ? "first" : "second" }, "wait");
    assert.deepEqual(await admit(helper), full("writer"));
    assert.equal((await admit({ ...writer, requestId })).variant, "granted");
  }
  await giveBack({ ...writer, requestId: "third" }, "ended");
  assert.equal((await admit(helper)).variant, "granted");
  assert.deepEqual(await admit(review), full("helper"));
  // A run can also end while it waits, with nothing left to release.
  await giveBack(helper, "wait");
  assert.deepEqual(await admit(review), full("helper"));
  await cancel("helper");
  assert.equal((await admit(review)).variant, "granted");
});

// Why: a run that hits a plan limit for too long fails without a final state. Its next helper would wait for it for hours.
test("a waiting run that was stopped or failed leaves its place, and a resume asks for one again", async (t) => {
  const { call, attempt, pool, limit, revoke } = await setup(t, ["main"]);
  await limit(2);
  await pool("main", 2);
  const admit = call["scheduling.admit.v1"];
  const ask = async (runId: string, generation = 1) => ({
    ...(await attempt(runId, generation)),
    requestId: `${runId}-${generation}`,
    profileId: "main",
  });
  const waits = ({ projectId, runId, requestId, fence }: Awaited<ReturnType<typeof ask>>) =>
    call["scheduling.release.v1"]({ projectId, runId, requestId, fence, reason: "limit" });
  const one = await ask("one");
  const two = await ask("two");
  const three = await ask("three");
  for (const request of [one, two]) {
    assert.equal((await admit(request)).variant, "granted");
    await waits(request);
  }
  assert.equal((await admit(three)).variant, "unavailable");
  await revoke("one");
  assert.equal((await admit(three)).variant, "granted");
  await waits(three);
  // Its sandbox is gone, so the resumed run has no place of its own although it once waited with one.
  const resumed = await ask("one", 3);
  assert.deepEqual(await admit(resumed), { variant: "unavailable", reason: "no_slot", heldBy: ["three", "two"] });
  await revoke("two");
  assert.equal((await admit(resumed)).variant, "granted");
});

// Why: an answer of the owner can take days, and the review of the other ticket has a time limit.
test("after the limit is lowered, a waiting agent doesn't block the next run of another ticket at work", async (t) => {
  const { call, attempt, pool, limit, worked } = await setup(t, ["main"]);
  await limit(2);
  await pool("main", 2);
  const admit = call["scheduling.admit.v1"];
  const waiting = { ...(await attempt("waiting")), requestId: "waiting", profileId: "main" };
  const review = { ...(await attempt("review")), requestId: "review", profileId: "main" };
  assert.equal((await admit(waiting)).variant, "granted");
  const { projectId, runId, requestId, fence } = waiting;
  await call["scheduling.release.v1"]({ projectId, runId, requestId, fence, reason: "wait" });
  await limit(1);
  assert.deepEqual(await admit(review), { variant: "unavailable", reason: "no_slot", heldBy: ["waiting"] });
  await attempt("writer");
  await worked("writer");
  assert.equal((await admit(review)).variant, "granted");
  // Still one turn at a time.
  assert.equal((await admit({ ...waiting, requestId: "next" })).variant, "unavailable");
});

test("after the limit is lowered to one, both agents finish and no other starts before", async (t) => {
  const { call, attempt, pool, limit } = await setup(t, ["main"]);
  await limit(2);
  await pool("main", 2);
  const admit = call["scheduling.admit.v1"];
  const release = call["scheduling.release.v1"];
  const one = { ...(await attempt("one")), requestId: "one-1", profileId: "main" };
  const two = { ...(await attempt("two")), requestId: "two-1", profileId: "main" };
  const three = { ...(await attempt("three")), requestId: "three-1", profileId: "main" };
  const end = ({ projectId, runId, fence }: typeof one, requestId: string, reason: "wait" | "ended") =>
    release({ projectId, runId, fence, requestId, reason });
  for (const request of [one, two]) assert.equal((await admit(request)).variant, "granted");
  await limit(1);
  // They take turns now. Neither can lock the other out for good.
  await end(one, "one-1", "wait");
  assert.deepEqual(await admit({ ...one, requestId: "one-2" }), {
    variant: "unavailable",
    reason: "no_slot",
    heldBy: ["two"],
  });
  await end(two, "two-1", "wait");
  assert.equal((await admit({ ...one, requestId: "one-2" })).variant, "granted");
  assert.equal((await admit(three)).variant, "unavailable");
  await end(one, "one-2", "ended");
  assert.deepEqual(await admit(three), { variant: "unavailable", reason: "no_slot", heldBy: ["two"] });
  assert.equal((await admit({ ...two, requestId: "two-2" })).variant, "granted");
  await end(two, "two-2", "ended");
  assert.equal((await admit(three)).variant, "granted");
});

test("a late release cannot take a recovered grant away from its new attempt", async (t) => {
  const { call, attempt } = await setup(t, ["main"]);
  const { projectId, runId, fence, assignmentId } = await attempt("one");
  const first = { projectId, runId, fence, requestId: "first" };
  const second = { ...(await attempt("two")), requestId: "second", profileId: "main" };
  const admit = call["scheduling.admit.v1"];
  const grant = await admit({ ...first, assignmentId, profileId: "main" });
  assert.ok(grant.variant === "granted");
  const release = { ...first, reservationIds: grant.reservationIds, generation: grant.generation };
  const recovered = await attempt("one", 2);
  for (const old of [first, release])
    assert.deepEqual(await call["scheduling.release.v1"](old), { variant: "stale_generation", currentGeneration: 2 });
  assert.deepEqual(await admit(second), { variant: "unavailable", reason: "no_slot", heldBy: ["one"] });
  assert.equal((await call["scheduling.release.v1"]({ ...release, fence: recovered.fence })).variant, "released");
  assert.equal((await admit(second)).variant, "granted");
});

// The item signals its runs to resume before recording the return to running.
test("a resumed attempt can select its profile and get a slot while the item is paused", async (t) => {
  const { call, attempt, choice, pause } = await setup(t, ["main"]);
  await attempt("one");
  await pause();
  const resumed = await attempt("one", 2);
  const profileId = "main";
  const [selection, slot] = await Promise.all([
    call["scheduling.chooseProfile.v1"]({ ...choice, fence: resumed.fence, provider: "claude", profileId }),
    call["scheduling.admit.v1"]({ ...resumed, requestId: "resume", profileId }),
  ]);
  assert.equal(selection.variant, "selected");
  assert.equal(slot.variant, "granted");
});

// An attempt that lost its run must not take the slot, or the attempt that replaced it waits for ever.
test("an attempt that was taken over gets no slot", async (t) => {
  const { call, run, attempt } = await setup(t, ["main"]);
  const admit = call["scheduling.admit.v1"];
  const old = { ...(await attempt("one")), requestId: "old", profileId: "main" };
  const next = { ...(await attempt("one", 2)), requestId: "next", profileId: "main" };
  await assert.rejects(admit(old), type("attempt_superseded"));
  await assert.rejects(
    admit({ ...run("unknown"), requestId: "unknown", profileId: "main" }),
    type("attempt_superseded"),
  );
  assert.equal((await admit(next)).variant, "granted");
});

// A run killed after its last stored state never gives its slot back, and every later run would wait for it.
test("a run that has ended loses its slot to the next one", async (t) => {
  const { call, attempt, cancel } = await setup(t, ["main"]);
  const admit = call["scheduling.admit.v1"];
  const first = { ...(await attempt("one")), requestId: "first", profileId: "main" };
  const second = { ...(await attempt("two")), requestId: "second", profileId: "main" };
  assert.equal((await admit(first)).variant, "granted");
  assert.deepEqual(await admit(second), { variant: "unavailable", reason: "no_slot", heldBy: ["one"] });
  await cancel("one");
  assert.equal((await admit(second)).variant, "granted");
});

// A run can use only the profile its item chose, so any other or unclear choice has to fail for good.
test("the profile is the only one with a slot, and an unclear or revoked choice fails", async (t) => {
  const { call, choice, pool, context, attempt } = await setup(t, ["main", "spare", "bare"]);
  const choose = call["scheduling.chooseProfile.v1"];
  await attempt("one");
  // The stored traversal belongs to the validator.
  const workerStatus = { projectId: choice.projectId, hostId: "mac", profiles: [] };
  await assert.rejects(choose({ ...choice, role: "lead", workerStatus }), type("invalid_request"));
  assert.deepEqual(await choose(choice), {
    variant: "selected",
    profileId: "main",
    provider: "claude",
    providerAccountRef: "account",
    skipped: [],
  });
  await assert.rejects(choose({ ...choice, selectionRevision: 1 }), type("stale_revision"));
  await assert.rejects(choose({ ...choice, runtimeManifestRef: "other" }), type("stale_revision"));
  await pool("spare");
  await assert.rejects(choose(choice), type("invalid_request"));
  const named = await choose({ ...choice, provider: "claude", profileId: "spare" });
  assert.equal(named.variant === "selected" && named.profileId, "spare");
  for (const wrong of [{ profileId: "unknown" }, { profileId: "main", provider: "codex" }, { profileId: "bare" }])
    await assert.rejects(choose({ ...choice, provider: "claude", ...wrong }), type("invalid_request"));
  await revokeRuntimeRelease(
    context,
    { workflowId: "revoke", effectSeq: 0 },
    { releaseId: "first", reason: "unsafe", revokedAt: now },
  );
  await assert.rejects(choose(choice), type("runtime_revoked"));
});

// A newer snapshot on this machine has an empty chain. Review the actual writer with the stage's choices.
test("review prefers a different provider and falls back only to a checked profile", async (t) => {
  const { call, review, attempt, pool, writer } = await setup(t, ["main", "other", "other2"]);
  await attempt("one");
  await pool("other");
  await pool("other2");
  const choose = call["scheduling.chooseProfile.v1"];
  const selected = async () => {
    const result = await choose(review);
    assert.ok(result.variant === "selected");
    return result;
  };
  assert.equal((await selected()).profileId, "other");
  const [, first, second] = review.workerStatus.profiles;
  assert.ok(first?.variant === "ready" && second?.variant === "ready");
  first.configDigest = first.cliDigest;
  assert.equal((await selected()).profileId, "other2");
  second.providerAccountRef = "account";
  assert.deepEqual(await selected(), {
    variant: "selected",
    profileId: "main",
    provider: "claude",
    providerAccountRef: "account",
    skipped: ["other", "other2"].map((profileId) => ({ profileId, reason: "evidence_ineligible" })),
  });
  writer.provider = undefined;
  assert.equal((await choose(review)).variant, "no_eligible_profile");
  await attempt("one", 2);
  await assert.rejects(choose(review), type("attempt_superseded"));
});

// A second profile or a retry on the same provider is still a review by a contributor.
test("a split change excludes all its writers even with a permissive review binding", async (t) => {
  const { call, choice, review, attempt, pool, writer } = await setup(t, ["main", "other"]);
  await attempt("one");
  await pool("other");
  const choose = call["scheduling.chooseProfile.v1"];
  writer.helpers = ["claude"];
  assert.equal((await choose(review)).variant, "selected");
  assert.equal((await choose({ ...choice, profileId: "main", provider: "claude" })).variant, "no_eligible_profile");
  writer.helpers = ["codex"];
  assert.equal((await choose(review)).variant, "no_eligible_profile");
  assert.equal((await choose({ ...choice, profileId: "other", provider: "codex" })).variant, "no_eligible_profile");
});

// An exact retry is still subject to the separation rule, even when the runner can start the writer's program.
test("a strict binding excludes the writer for exact and role requests and refuses an unknown writer", async (t) => {
  const { call, choice, review, attempt, pool, writer } = await setup(t, ["main", "other"], true);
  await attempt("one");
  await pool("other");
  const choose = call["scheduling.chooseProfile.v1"];
  const exact = { ...choice, profileId: "main", provider: "claude" };
  const excluded = (profileId: string) => ({ profileId, reason: "diversity_excluded" });
  assert.deepEqual(await choose(exact), { variant: "no_eligible_profile", skipped: [excluded("main")] });
  const onlyWriter = { ...review.workerStatus, profiles: review.workerStatus.profiles.slice(0, 1) };
  assert.deepEqual(await choose({ ...review, workerStatus: onlyWriter }), {
    variant: "no_eligible_profile",
    skipped: [{ profileId: "other", reason: "evidence_ineligible" }, excluded("main")],
  });
  writer.provider = "codex";
  assert.equal((await choose(exact)).variant, "selected");
  writer.provider = undefined;
  const unknown = await choose(review);
  assert.ok(unknown.variant === "no_eligible_profile");
  assert.deepEqual(new Set(unknown.skipped), new Set([excluded("main"), excluded("other")]));
});

// One login has several pools. Even concurrent admissions can grant only one trial, and release permits the next.
// Without a refusal, a missing reading must not cost the free slots.
test("an elapsed refusal permits one trial across profiles sharing the account, a missing reading none", async (t) => {
  const { call, context, attempt, pool, limit } = await setup(t, ["main", "spare"]);
  await limit(2);
  await pool("main", 2);
  await pool("spare");
  const requests = [
    { ...(await attempt("one")), requestId: "first", profileId: "main" },
    { ...(await attempt("two")), requestId: "second", profileId: "spare" },
  ];
  const admit = call["scheduling.admit.v1"];
  const free = await Promise.all(
    requests.map((request) => admit({ ...request, requestId: `free-${request.requestId}` })),
  );
  assert.deepEqual(
    free.map((r) => r.variant),
    ["granted", "granted"],
  );
  for (const { projectId, runId, fence, requestId } of requests)
    await call["scheduling.release.v1"]({ projectId, runId, fence, requestId: `free-${requestId}` });
  const past = (seconds: number) => new Date(Date.now() - 1000 * seconds).toISOString();
  await recordQuotaActivity(
    context,
    { workflowId: "quota", effectSeq: 0, operation: "test", input: {} },
    async ({ area }) => {
      const account = { provider: "claude", providerAccountRef: "account" };
      await area.retry(account, "limit", () => ({ observedAt: past(90), retryAt: past(60), consecutiveFailures: 1 }));
      return { result: true };
    },
  );
  const results = await Promise.all(requests.map((request) => admit(request)));
  assert.deepEqual(results.map((r) => r.variant).sort(), ["granted", "unavailable"]);
  const first = results.findIndex((r) => r.variant === "granted");
  const winner = requests[first];
  const next = requests[1 - first];
  assert.ok(winner && next);
  const { projectId, runId, fence, requestId } = winner;
  await call["scheduling.release.v1"]({ projectId, runId, fence, requestId });
  assert.equal((await admit(next)).variant, "granted");
});

// Keep the trial slot held. Only a later reading or success may open the other pool.
for (const cause of ["early reset", "reading during outage", "refusal without readings", "distant window reset"])
  test(`the account admits a single trial before reopening both pools (${cause})`, async (t) => {
    const { call, context, attempt, pool, limit } = await setup(t, ["main", "spare"]);
    await limit(2);
    await pool("main", 2);
    await pool("spare");
    const first = { ...(await attempt("one")), requestId: "first", profileId: "main" };
    const next = { ...(await attempt("two")), requestId: "second", profileId: "spare" };
    const time = Date.now();
    const at = (seconds: number) => new Date(time + 1000 * seconds).toISOString();
    const account = { provider: "claude", providerAccountRef: "account" };
    const observation = {
      ...account,
      variant: "observed" as const,
      observedAt: at(-90),
      origin: "stream" as const,
      measurementQuality: "reported" as const,
      evidenceRef: "reading",
      windows: [{ kind: "week", unit: "percent" as const, remaining: 80, limitReached: false }],
    };
    const write = (effectSeq: number) => ({ workflowId: "quota", effectSeq, operation: "test", input: {} });
    await recordQuotaActivity(context, write(0), async ({ area }) => {
      if (cause === "distant window reset") {
        await area.observe({
          ...observation,
          windows: [{ kind: "week", unit: "unknown", limitReached: true, resetsAt: at(8 * 86_400) }],
        });
      } else {
        const early = cause === "early reset";
        await area.retry(account, cause === "reading during outage" ? "outage" : "limit", () => ({
          observedAt: at(early ? -240 : -100),
          retryAt: at(early ? 300 : -70),
          consecutiveFailures: 1,
        }));
        if (cause !== "refusal without readings") await area.observe(observation, () => early);
      }
      return { result: true };
    });
    const admit = call["scheduling.admit.v1"];
    assert.equal((await admit(first)).variant, "granted");
    assert.deepEqual(await admit(next), { variant: "unavailable", reason: "no_slot", heldBy: ["one"] });
    await recordQuotaActivity(context, write(1), async ({ area }) => {
      if (cause === "reading during outage")
        await area.observe({ ...observation, observedAt: at(-10), evidenceRef: "later" });
      else await area.retry(account, "limit", () => ({ observedAt: at(-10), retryAt: null, consecutiveFailures: 0 }));
      return { result: true };
    });
    assert.equal((await admit(next)).variant, "granted");
  });

// A limit can arrive after selection. Each plan waits for its last block, but either plan can reopen the binding.
test("admission rechecks quota and revocation and choice waits for the first unblocked account", async (t) => {
  const { call, context, attempt, pool, review, choice } = await setup(t, ["main", "other"]);
  const run = await attempt("one");
  await pool("other");
  const choose = call["scheduling.chooseProfile.v1"];
  const exact = { ...choice, profileId: "main", provider: "claude" };
  const admit = () => call["scheduling.admit.v1"]({ ...run, profileId: "main", requestId: "trial" });
  assert.equal((await choose(exact)).variant, "selected");
  const time = Date.now();
  const at = (seconds: number) => new Date(time + 1000 * seconds).toISOString();
  const first = { provider: "claude", providerAccountRef: "account" };
  const second = { provider: "codex", providerAccountRef: "second" };
  await recordQuotaActivity(
    context,
    { workflowId: "quota", effectSeq: 0, operation: "test", input: {} },
    async ({ area }) => {
      await area.observe({
        ...first,
        variant: "observed",
        observedAt: at(0),
        origin: "stream",
        measurementQuality: "reported",
        evidenceRef: "reading",
        windows: [
          { kind: "short", unit: "unknown", limitReached: true },
          { kind: "long", unit: "percent", remaining: 0, limitReached: true, resetsAt: at(300) },
        ],
      });
      await area.retry(second, "outage", () => ({ observedAt: at(0), retryAt: at(120), consecutiveFailures: 3 }));
      return { result: true };
    },
  );
  assert.deepEqual(await admit(), {
    variant: "binding_exhausted",
    hostId: "mac",
    providerAccountRef: "account",
    resetsAt: at(300),
  });
  const blocked = await choose(review);
  assert.ok(blocked.variant === "binding_exhausted");
  assert.equal(blocked.retryAt, at(120));
  assert.deepEqual(blocked.skipped, [
    { profileId: "other", reason: "provider_down" },
    { profileId: "main", reason: "quota_exhausted" },
  ]);
  const alone = await choose(exact);
  assert.ok(alone.variant === "binding_exhausted");
  assert.equal(alone.retryAt, at(300));
  await revokeRuntimeRelease(
    context,
    { workflowId: "revoke", effectSeq: 0 },
    { releaseId: "first", reason: "unsafe", revokedAt: now },
  );
  await assert.rejects(admit(), type("runtime_revoked"));
});

// A stream-only account cannot supply another reading until a trial starts.
test("an elapsed unknown reset permits a trial and a new refusal restores the wait", async (t) => {
  const { context, call, attempt, review } = await setup(t, ["main"]);
  const run = await attempt("one");
  const account = { provider: "claude", providerAccountRef: "account" };
  const time = Date.now();
  const at = (seconds: number) => new Date(time + 1000 * seconds).toISOString();
  const choose = () => call["scheduling.chooseProfile.v1"](review);
  const admit = () => call["scheduling.admit.v1"]({ ...run, profileId: "main", requestId: "trial" });
  await recordQuotaActivity(
    context,
    { workflowId: "quota", effectSeq: 0, operation: "test", input: {} },
    async ({ area }) => {
      await area.observe({
        ...account,
        variant: "observed",
        observedAt: at(-90),
        origin: "stream",
        measurementQuality: "reported",
        evidenceRef: "limit",
        windows: [{ kind: "week", unit: "unknown", limitReached: true }],
      });
      await area.retry(account, "outage", () => ({ observedAt: at(-90), retryAt: at(-60), consecutiveFailures: 1 }));
      return { result: true };
    },
  );
  assert.equal((await choose()).variant, "selected");
  assert.equal((await admit()).variant, "granted");
  await recordQuotaActivity(
    context,
    { workflowId: "quota", effectSeq: 1, operation: "test", input: {} },
    async ({ area }) => {
      await area.retry(account, "limit", () => ({ observedAt: at(0), retryAt: at(60), consecutiveFailures: 2 }));
      return { result: true };
    },
  );
  assert.deepEqual(await choose(), {
    variant: "binding_exhausted",
    retryAt: at(60),
    skipped: [{ profileId: "main", reason: "rate_limited" }],
  });
});

async function split(t: TestContext, profileId = "main", firstProfile = "main") {
  const fixture = await setup(t, ["main", "other"]);
  const { call, attempt, pool, otherTicket } = fixture;
  await pool("main", 2);
  await pool("other");
  const helper = async (index: number) => ({
    ...(await attempt(`part-${index}`, 1, undefined, `helper-writer-${index}`)),
    profileId: "main",
    requestId: `part-${index}`,
  });
  const first = { ...(await helper(0)), profileId: firstProfile };
  const second = await helper(1);
  const another = await otherTicket();
  const waiting = { ...(await another()), profileId, requestId: "waiting" };
  const admit = call["scheduling.admit.v1"];
  const full = { variant: "unavailable", reason: "no_slot", heldBy: [first.runId] };
  assert.equal((await admit(first)).variant, "granted");
  assert.deepEqual(await admit(waiting), full);
  const release = ({ projectId, runId, requestId, fence }: typeof first, reason: "wait" | "ended") =>
    call["scheduling.release.v1"]({ projectId, runId, requestId, fence, reason });
  return { ...fixture, first, second, helper, another, waiting, admit, release, full };
}

// The other ticket has no session yet. Winning the next poll must not give both places to one ticket.
test("a second helper leaves the free place for the waiting ticket", async (t) => {
  const { first, second, waiting, admit, limit, full, release } = await split(t);
  await limit(2);
  assert.deepEqual(await admit(second), full);
  await release(first, "wait");
  assert.deepEqual(await admit(second), full);
  assert.equal((await admit(waiting)).variant, "granted");
  // The resident already owns its sandbox and must be able to finish.
  assert.equal((await admit({ ...first, requestId: "resume" })).variant, "granted");
});

// A poll that lost its priority cannot block later polls, even when nobody withdraws it.
const unusable = [
  "cancelled",
  "stopped",
  "superseded",
  "item over",
  "account exhausted",
  "account on trial",
  "pool full",
];
for (const reason of unusable)
  test(`a second helper can use the spare place when the waiter is ${reason}`, async (t) => {
    const { context, second, another, waiting, admit, limit, full, cancel, revoke, pool, asOwner } = await split(
      t,
      reason === "account exhausted" || reason === "pool full" ? "other" : "main",
      reason === "pool full" ? "other" : "main",
    );
    if (reason === "pool full") await pool("other", 2);
    await limit(2);
    assert.deepEqual(await admit(second), full);
    if (reason === "cancelled") await cancel(waiting.runId);
    if (reason === "stopped") await revoke(waiting.runId);
    if (reason === "superseded") await another(2);
    // The run died without storing its end. Only its item tells.
    if (reason === "item over")
      await asOwner("update public.items_projection set status='failed' where item_id='item-two'", []);
    // After a refusal has elapsed an account serves one trial at a time, and here the first helper has it.
    const trial = reason === "account on trial";
    if (reason === "account exhausted" || trial)
      await recordQuotaActivity(
        context,
        { workflowId: "quota", effectSeq: 0, operation: "test", input: {} },
        async ({ area }) => {
          const account = trial
            ? { provider: "claude", providerAccountRef: "account" }
            : { provider: "codex", providerAccountRef: "second" };
          await area.retry(account, "limit", () => ({
            observedAt: new Date(Date.now() - (trial ? 90_000 : 0)).toISOString(),
            retryAt: new Date(Date.now() + (trial ? -60_000 : 60_000)).toISOString(),
            consecutiveFailures: 1,
          }));
          return { result: true };
        },
      );
    if (reason === "pool full") await pool("other", 1);
    assert.equal(
      (await admit(trial ? { ...second, requestId: "other", profileId: "other" } : second)).variant,
      "granted",
    );
  });

async function three(t: TestContext) {
  const fixture = await setup(t, ["main"]);
  await fixture.pool("main", 3);
  const another = await fixture.otherTicket();
  const ask = (run: Awaited<ReturnType<typeof another>>) => ({ ...run, profileId: "main", requestId: run.runId });
  const own = async (part: number) => ask(await fixture.attempt(`own-${part}`, 1, undefined, `helper-writer-${part}`));
  const other = async (part: number) => ask(await another(1, `other-${part}`, `helper-writer-${part}`));
  return { ...fixture, another, own, other, admit: fixture.call["scheduling.admit.v1"] };
}

// Both tickets have a place, so neither waits for its first one. Yielding to each other would leave the third unused.
test("with three places the second helpers of two tickets don't wait for each other", async (t) => {
  const { own, other, admit, limit } = await three(t);
  await limit(2);
  assert.equal((await admit(await own(0))).variant, "granted");
  assert.equal((await admit(await other(0))).variant, "granted");
  const seconds = [await own(1), await other(1)] as const;
  for (const second of seconds) assert.equal((await admit(second)).variant, "unavailable");
  await limit(3);
  assert.deepEqual((await Promise.all(seconds.map((second) => admit(second)))).map((r) => r.variant).sort(), [
    "granted",
    "unavailable",
  ]);
});

// The two residents share a ticket, but not the one of the helper that asks.
test("after a lowered limit a ticket at work gets its first helper beside another ticket's two", async (t) => {
  const { own, other, another, admit, limit, worked, call } = await three(t);
  await limit(3);
  for (const helper of [await own(0), await own(1)]) {
    assert.equal((await admit(helper)).variant, "granted");
    const { projectId, runId, requestId, fence } = helper;
    await call["scheduling.release.v1"]({ projectId, runId, requestId, fence, reason: "wait" });
  }
  const { runId } = await another(1, "earlier");
  await worked(runId, { itemId: "item-two", traversalId: "another-stage" });
  await limit(1);
  assert.equal((await admit(await other(0))).variant, "granted");
});

// The same ticket must not queue behind its own pending helpers, or take the last place twice.
test("a single place passes to the next helper and only one concurrent poll can take the spare", async (t) => {
  const { first, second, helper, waiting, admit, limit, full, release, cancel } = await split(t);
  assert.deepEqual(await admit(second), full);
  await release(first, "ended");
  assert.equal((await admit(second)).variant, "granted");
  await limit(2);
  const third = await helper(2);
  assert.deepEqual(await admit(third), { ...full, heldBy: [second.runId] });
  await cancel(waiting.runId);
  const fourth = await helper(3);
  assert.deepEqual((await Promise.all([admit(third), admit(fourth)])).map((r) => r.variant).sort(), [
    "granted",
    "unavailable",
  ]);
});

// After the limit was lowered, a second place beside a resident would still fit the host. It isn't the ticket's to take.
test("with one place a second helper waits for a resident although nobody else does", async (t) => {
  const { first, second, waiting, admit, full, release, cancel, worked } = await split(t);
  await worked(first.runId);
  await cancel(waiting.runId);
  await release(first, "wait");
  assert.deepEqual(await admit(second), full);
});

// A resident owns its place even while another ticket waits. Ordinary assignments keep their admission rule.
test("a resident helper can resume and a reviewer can start while another ticket waits", async (t) => {
  const { first, second, admit, limit, full, release, attempt } = await split(t);
  await release(first, "wait");
  await limit(2);
  assert.deepEqual(await admit(second), full);
  assert.equal((await admit({ ...first, requestId: "resume" })).variant, "granted");
  assert.equal(
    (await admit({ ...(await attempt("review")), requestId: "review", profileId: "main" })).variant,
    "granted",
  );
});
