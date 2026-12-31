import { afterEach, expect, it } from "bun:test";
import type { ItemId, Labels } from "@acharapakha/factory-contracts";
import { digest, digestBytes } from "@acharapakha/factory-contracts/digest";
import { type IntakeOptions, intakeActivities } from "@acharapakha/factory-features/intake/activities";
import { readTicket } from "@acharapakha/factory-features/intake/api";
import { messagingActivities } from "@acharapakha/factory-features/messaging/activities";
import { contentReaders } from "@acharapakha/factory-features/messaging/activities/host";
import { readRetroObjective, type retroObjective } from "@acharapakha/factory-features/session/api";
import {
  RETRO_SOURCE,
  readItemIntake,
  readRunEvidence,
  recordItemTransition,
  recordRuntimeRelease,
  submitIntake,
} from "@acharapakha/factory-platform-db";
import { clean, closeLiveProjects, openProject, startRun, untrusted } from "@acharapakha/factory-platform-db/live-run";
import type { ArtifactStore } from "@acharapakha/factory-ports/artifact-store";
import { aRelease } from "@acharapakha/factory-testkit";
import { earlierRetroObjective } from "./stand-ins/earlier-retro.ts";

afterEach(closeLiveProjects);

// Why: an owner who corrects a refused ticket in the tracker gets one new attempt. On the text of the start it would be
// refused again, and the correction would be lost.
it("a refused task is put together anew with the ticket text that the tracker has by then", async () => {
  const project = await openProject();
  const { projectId, context, actor, asOwner } = project;
  const stored = new Map<string, Uint8Array>();
  const files: Pick<ArtifactStore, "put" | "get"> = {
    async put(projectId, bytes) {
      const digest = digestBytes(bytes);
      stored.set(digest, bytes);
      return { ok: true, value: { projectId, digest, size: bytes.length } };
    },
    async get(projectId, digest) {
      const value = stored.get(digest);
      return value ? { ok: true, value } : { ok: false, error: { kind: "not_found", projectId, digest } };
    },
  };

  const tracker = { description: "The words of the start", revision: "rev-1" };
  const read = async () => {
    const authorship = {
      connectorInstanceId: "tracker",
      objectKind: "issue",
      sourceObjectId: "ticket-1",
      sourceRevision: tracker.revision,
      verdict: "unattributed",
    } as const;
    const ticket = await readTicket(
      {
        getIssue: async () => ({
          ok: true,
          value: {
            id: "ticket-1",
            identifier: "EX-1",
            teamId: "team-1",
            title: "Title",
            description: tracker.description,
            state: { id: "todo", teamId: "team-1", name: "Todo", category: "unstarted" },
            labelIds: [],
            priority: 0,
            archived: false,
            createdAtMs: 1,
            updatedAtMs: 1,
            sourceRevision: tracker.revision,
            authorship,
            comments: [],
            relations: [],
          },
        }),
      },
      { projectId, connectorInstanceId: "tracker", allowedTeamIds: ["team-1"] },
      "EX-1",
    );
    if (!ticket.ok) expect.unreachable(ticket.error);
    return ticket.value.objective();
  };

  const objective = await read();
  const receipt = await submitIntake(
    await project.openAsClient(),
    {
      commandId: "start",
      operationName: "SubmitIntake",
      target: "EX-1",
      preconditions: {},
      payload: { ticketRef: "EX-1" },
      originalSchemaId: "urn:factory:intake:SubmitIntake:1",
      causation: { variant: "root", correlationId: "start" },
      servingBuild: "test",
    },
    {
      connectorInstanceId: "tracker",
      sourceObjectId: "ticket-1",
      ticket: { identifier: "EX-1", objective },
      workType: "change",
    },
    () => ({ ok: true, value: { itemId: "item-one" } }),
    () => ({ code: "invalid_request", recovery: { variant: "none" } }),
  );
  const options = {
    context,
    producer: actor,
    files,
    updateSource: async () => ({ ok: true, value: { repository: "repo", baseRevision: "a".repeat(40) } }),
    currentTicket: read,
  } satisfies IntakeOptions;
  const intake = intakeActivities(options);
  const intakeId = receipt.resultingRef?.provenanceRef ?? "";
  expect(await intake["intake.prepareAdmission.v1"]({ projectId, intakeId })).toStrictEqual({ variant: "admit" });

  const messaging = messagingActivities({ context, files });
  const stageTurn = (itemId: string, traversalId: string, sequence: number) =>
    asOwner("insert into public.stage_turns values ($1,$2,$3,'agent',$4,false,false,$5,null,null,$5)", [
      projectId,
      itemId,
      traversalId,
      sequence,
      "2026-01-01T00:00:00.000Z",
    ]);
  const refused = await startRun(project, "refused", { item: "one", assignment: "build" });
  await stageTurn(refused.itemId, "traversal-refused", 1);
  await asOwner("select public.raise_labels($1)", [
    JSON.stringify({
      kind: "run",
      id: refused.runId,
      source: "secret",
      labels: { ...clean, sensitive: true, sSources: ["secret"] },
    }),
  ]);
  const { logicalTurn, fence } = refused;
  await expect(messaging["messaging.bindBatch.v1"]({ logicalTurn, fence })).rejects.toMatchObject({
    nonRetryable: true,
    details: ["unsafe"],
  });
  await asOwner("update public.turns set reserved=false where run_id=$1", [refused.runId]);

  Object.assign(tracker, { description: "The words of the edit", revision: "rev-2" });
  const refresh = { projectId, itemId: refused.itemId, workflowId: `wi/${refused.itemId}`, effectSeq: 7 };
  expect(await intake["intake.refreshTicket.v1"](refresh)).toBe("stored");

  const again = await startRun(project, "again", { item: "one", assignment: "build" });
  const round = { traversalId: "traversal-again", baseRevision: "a".repeat(40), reason: "task_text_unsafe" };
  await asOwner("update public.items_projection set route=$2 where item_id=$1", [
    again.itemId,
    JSON.stringify([{ stageId: "build", traversalId: round.traversalId, round }]),
  ]);
  await stageTurn(again.itemId, round.traversalId, 2);
  const key = { logicalTurn: again.logicalTurn, fence: again.fence };
  const batch = await messaging["messaging.bindBatch.v1"](key);
  if (batch.variant !== "objective_only") expect.unreachable();
  const { batchId, objectiveRef, possiblySeen } = batch;
  const shown = await messaging["messaging.present.v1"]({ ...key, batchId });
  if (shown.variant !== "objective_only") expect.unreachable();
  const { content } = await contentReaders(files).readTurn({
    ...key,
    batchId,
    objectiveRef,
    turnContentDigest: shown.turnContentDigest,
    deliveryIds: [],
    possiblySeen,
    abandonedStagedRequests: [],
  });
  expect(content.objective).toContain("The words of the edit");
  expect(content.objective).not.toContain("The words of the start");

  // The words can change back. The text that was read last counts, not the one that was stored first.
  Object.assign(tracker, { description: "The words of the start", revision: "rev-3" });
  expect(await intake["intake.refreshTicket.v1"]({ ...refresh, effectSeq: 9 })).toBe("stored");
  const { artifacts } = await readRunEvidence(context, again.fence, (evidence) => ({
    value: evidence,
    labels: evidence.labels,
  }));
  const last = artifacts.findLast(({ mediaKind }) => mediaKind === "ticket_objective");
  expect(new TextDecoder().decode(stored.get(last?.digest ?? ""))).toContain("The words of the start");

  // Without an answer nothing is stored, and work without a ticket keeps its text.
  const count = () => asOwner("select id from public.artifacts where media_kind='ticket_objective'", []);
  const before = await count();
  for (const [currentTicket, end] of [
    [async () => Promise.reject(new Error("no_live_answer")), "no_live_answer"],
    [async () => null, "no_ticket"],
  ] as const) {
    const other = intakeActivities({ ...options, currentTicket })["intake.refreshTicket.v1"];
    expect(await other({ ...refresh, effectSeq: 11 }).catch((error: Error) => error.message)).toBe(end);
  }
  expect(await count()).toEqual(before);
});

// Why: one stored ticket marked sensitive used to mark the whole text of a retro, whose first turn was then refused.
// The third ticket's mark is made-up input. Both retros below are read from the same stored tickets and are submitted as
// they were built. Only the builder differs.
it("stored tickets with a sensitive one refuse the retro of the earlier builder, and the next retro begins", async () => {
  const project = await openProject();
  const { projectId, context, actor, asOwner } = project;
  const stored = new Map<string, Uint8Array>();
  const files: Pick<ArtifactStore, "put" | "get"> = {
    async put(projectId, bytes) {
      const digest = digestBytes(bytes);
      stored.set(digest, bytes);
      return { ok: true, value: { projectId, digest, size: bytes.length } };
    },
    async get(projectId, digest) {
      const value = stored.get(digest);
      return value ? { ok: true, value } : { ok: false, error: { kind: "not_found", projectId, digest } };
    },
  };
  const intake = intakeActivities({
    context,
    producer: actor,
    files,
    updateSource: async () => ({ ok: true, value: { repository: "repo", baseRevision: "a".repeat(40) } }),
    currentTicket: async () => null,
  });
  const messaging = messagingActivities({ context, files });

  const release = aRelease();
  await recordRuntimeRelease(context, { workflowId: "setup", effectSeq: 0 }, release);
  const setupDigest = digest("setup");
  const configuration = { configId: "config", repos: [], connectors: [], profileImports: [] };
  await asOwner("insert into public.project_setups values ($1,$2,decode($3,'hex'),null,null,null,now())", [
    projectId,
    JSON.stringify({
      provider: "claude",
      profileId: "main",
      workType: "change",
      allowedTeamIds: ["team"],
      configuration,
    }),
    setupDigest.slice(7),
  ]);
  await asOwner(
    "insert into public.admission_policy (project_id,mode,max_open,revision,draining) values ($1,'auto',1,1,false)",
    [projectId],
  );

  /** Starts a ticket as the automatic starter does and returns its run with the labels that each step has stored. */
  const begin = async (
    name: string,
    objective: Awaited<ReturnType<typeof retroObjective>>,
    connectorInstanceId: string,
  ) => {
    const result = await submitIntake(context, {
      source: {
        connectorInstanceId,
        sourceObjectId: name,
        ticket: { identifier: name, objective },
        workType: connectorInstanceId === RETRO_SOURCE ? "retro" : "change",
        releaseId: release.releaseId,
        setupDigest,
        trackerVersion: 0,
      },
      build: () => ({ ok: true, value: { itemId: `item-${name}` } }),
      ready: () => true,
      blockerIds: [],
      account: { provider: "claude", providerAccountRef: "host-login" },
      deadlines: () => ({ limit: 0, outage: 0 }),
    });
    if (result.variant !== "applied") expect.unreachable(result.reason);
    const intakeId = result.resultingRef.provenanceRef;
    expect(await intake["intake.prepareAdmission.v1"]({ projectId, intakeId })).toStrictEqual({ variant: "admit" });
    const run = await startRun(project, name);
    const { artifacts } = await readRunEvidence(context, run.fence, (evidence) => ({
      value: evidence,
      labels: evidence.labels,
    }));
    return {
      ...run,
      intakeLabels: (await readItemIntake(context, run.itemId))?.ticket.objective.labels,
      textLabels: artifacts.find(({ mediaKind }) => mediaKind === "ticket_objective")?.labels,
    };
  };
  const end = (itemId: ItemId, reasonRef: string) => {
    const eventId = `end-${itemId}`;
    const causation = { variant: "root", correlationId: itemId } as const;
    return recordItemTransition(
      context,
      {
        projectId,
        itemId,
        workflowId: `wi/${itemId}`,
        effectSeq: 1,
        causation,
        fromState: "running",
        toState: "failed",
        reasonRef,
      },
      {},
      {
        eventId,
        contexts: [{ kind: "item", id: itemId }],
        labels: clean,
        servingBuild: "test",
        causation,
        provenance: { ...project.provenance(eventId, clean), sourceKind: "factory_control" },
      },
    );
  };

  const hidden: Labels = { ...untrusted("hidden-3"), sensitive: true, sSources: ["hidden-3"] };
  for (const [key, labels] of [
    ["EX-1", untrusted("source-1")],
    ["EX-2", untrusted("source-2")],
    ["hidden-3", hidden],
  ] as const) {
    const ticket = await begin(key, { text: `The words of ${key}`, labels }, "tracker");
    expect([ticket.intakeLabels, ticket.textLabels]).toStrictEqual([labels, labels]);
    await asOwner("insert into public.turn_usage values ($1,$2,$3,$4,1,0,1)", [
      projectId,
      ticket.fence.runId,
      ticket.fence.generation,
      ticket.logicalTurn.logicalTurnSeq,
    ]);
    await end(ticket.itemId, "spend_limit");
  }

  const readable: Labels = { untrusted: true, sensitive: false, uSources: ["source-1", "source-2"], sSources: [] };
  /** Reads the stored tickets, checks the labels from the builder up to the first turn, and binds that turn. */
  const retro = async (id: string, expected: Labels, build?: typeof retroObjective) => {
    const objective = await readRetroObjective(context, id, Date.now() + 60_000, [], undefined, build);
    if (!objective) expect.unreachable();
    expect(objective.labels).toStrictEqual(expected);
    const run = await begin(id, objective, RETRO_SOURCE);
    expect([run.intakeLabels, run.textLabels]).toStrictEqual([expected, expected]);
    const { logicalTurn, fence } = run;
    return { ...run, bound: messaging["messaging.bindBatch.v1"]({ logicalTurn, fence }) };
  };

  const all: Labels = { ...hidden, uSources: ["hidden-3", "source-1", "source-2"] };
  const refused = await retro("retro-1", all, earlierRetroObjective);
  await expect(refused.bound).rejects.toMatchObject({ nonRetryable: true, details: ["unsafe"] });
  await end(refused.itemId, "task_text_unsafe");

  // No ticket has ended since, and the refused retro doesn't use up the tickets.
  const { bound, logicalTurn, fence } = await retro("retro-2", readable);
  const batch = await bound;
  if (batch.variant !== "objective_only") expect.unreachable();
  const turn = await messaging["messaging.present.v1"]({ logicalTurn, fence, batchId: batch.batchId });
  if (turn.variant !== "objective_only") expect.unreachable();
  const shown = new TextDecoder().decode(stored.get(turn.turnContentDigest));
  expect(shown).toContain("EX-1");
  expect(shown).toContain("EX-2");
  expect(shown).toContain('omittedSensitive\\":{\\"items\\":1');
  expect(shown).toContain('lastWeek\\":{\\"tickets\\":3');
  expect(shown).not.toContain("hidden-3");
});
