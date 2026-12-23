// Items over HTTP on PostgreSQL. Run by packages/platform-db/tests/postgres.sh.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { type TestContext, test } from "node:test";
import {
  type ClientPrincipal,
  type TransitionRecordRequest,
  validateCommandId,
  validateItemId,
  validateRunId,
  validateWorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { ApiError, createClient } from "@acharapakha/factory-contracts/sdk";
import { recordItemTransition } from "@acharapakha/factory-platform-db";
import { clean, now, openProject } from "@acharapakha/factory-testkit/live-run";
import { parse } from "yaml";
import { commandBindings } from "../src/bindings/commands.ts";
import { startHttp } from "../src/bindings/http.ts";
import { type IntakeSource, intakeBindings } from "../src/bindings/intake.ts";
import { workBindings } from "../src/bindings/work.ts";
import { principal } from "./fixtures/client-sessions.ts";

const file = new URL("../../../packages/packs/pack-ticket/work-types/ticket-first.yaml", import.meta.url);
const workType: unknown = parse(readFileSync(file, "utf8"));

async function grant(
  asOwner: Awaited<ReturnType<typeof openProject>>["asOwner"],
  projectId: string,
  { actor: { instanceId, kind, actorId } }: ClientPrincipal,
) {
  const key = digest({ instanceId, kind, actorId }).slice(7);
  await asOwner("insert into public.principals values (decode($1,'hex'),1,1)", [key]);
  await asOwner("insert into public.project_grants values (decode($1,'hex'),$2,2,1,1)", [key, projectId]);
}

async function setup(t: TestContext) {
  const project = await openProject(t);
  const { db, projectId, asOwner } = project;
  assert.ok(validateWorkTypePackEntry(workType));
  const people = new Map<string, ClientPrincipal>(
    ["owner", "stranger"].map((id) => [`token-${id}`, principal(`${id}-${projectId}`)]),
  );
  await grant(asOwner, projectId, principal(`owner-${projectId}`));

  const tracker = { asked: 0, closed: new Set<string>() };
  const connectorInstanceId = "tracker";
  const source: IntakeSource = {
    workType,
    project: {
      projectId,
      connectorInstanceId,
      allowedTeamIds: ["team-1"],
      provider: "claude",
      profileId: "profile-1",
      workType: workType.definition.typeId,
      riskRef: "risk-1",
      confidenceThreshold: 1,
      observeWindowMs: 1000,
      values: { "item.history_soft_limit": 10_000 },
    },
    reader: {
      async getIssue(ref) {
        tracker.asked += 1;
        assert.ok(ref.kind === "identifier");
        const { identifier } = ref;
        const id = `id-${identifier}`;
        return {
          ok: true,
          value: {
            id,
            identifier,
            teamId: "team-1",
            title: "Title",
            description: "Body",
            state: {
              id: "state",
              teamId: "team-1",
              name: "State",
              category: tracker.closed.has(identifier) ? "completed" : "unstarted",
            },
            labelIds: [],
            priority: 0,
            archived: false,
            createdAtMs: 1,
            updatedAtMs: 1,
            sourceRevision: "rev-1",
            authorship: {
              connectorInstanceId,
              sourceObjectId: id,
              sourceRevision: "rev-1",
              objectKind: "issue",
              verdict: "unattributed",
            },
            comments: [],
            relations: [],
          },
        };
      },
    },
  };
  const server = await startHttp(
    {
      host: "127.0.0.1",
      port: 0,
      clientAuth: (credential) => ({
        async authenticate() {
          const value = people.get(credential);
          return value ? { ok: true, value } : { ok: false, error: "unauthenticated" };
        },
      }),
    },
    [
      ...intakeBindings({ db, servingBuild: "test", source: async () => source }),
      ...workBindings(db, "test"),
      ...commandBindings(db),
    ],
  );
  t.after(() => server.close());
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const client = (who: string) =>
    createClient({
      baseUrl: `http://127.0.0.1:${address.port}`,
      token: `token-${who}`,
      projectId,
      onDeprecation: () => {},
    });
  const start = (id: string, ticketRef = "EX-1", as = "owner") => {
    assert.ok(validateCommandId(id));
    return client(as).submitIntake({
      commandId: id,
      schemaId: "urn:factory:intake:SubmitIntake:1",
      payload: { ticketRef },
    });
  };
  return { ...project, tracker, owner: client("owner"), stranger: client("stranger"), start };
}
const problem = (code: string) => (error: unknown) => error instanceof ApiError && error.problem.code === code;

// Why: this is all the owner sees of a start. Two items for one ticket, or another tenant's item, must not come of it.
test("a ticket starts once, and only its owner sees it", async (t) => {
  const { start, owner, stranger, tracker } = await setup(t);
  const [one, two] = await Promise.all([start("one"), start("two")]);
  const id = one.resultingRef?.id ?? "";
  assert.match(id, /^item-/);
  assert.equal(two.resultingRef?.id, id);
  assert.deepEqual([one, two].map(({ resultingRef }) => resultingRef?.kind).sort(), ["item", "running_item"]);

  const asked = tracker.asked;
  assert.deepEqual(await start("one"), one);
  assert.equal(tracker.asked, asked);
  await assert.rejects(start("one", "EX-2"), problem("IDEMPOTENCY_CONFLICT"));
  assert.deepEqual(await owner.getCommand("one"), one);

  tracker.closed.add("EX-3");
  assert.deepEqual((await start("three", "EX-3")).decline?.recovery, { variant: "ref", recoveryRef: "closed_ticket" });
  assert.deepEqual((await start("four", "EX-2")).decline?.recovery, { variant: "ref", recoveryRef: `open_item:${id}` });

  const status = await owner.getWorkStatus(id);
  assert.deepEqual([status.status, status.revision, status.tasks.variant], ["received", "0", "unknown"]);
  for (const hidden of [
    () => stranger.getWorkStatus(id),
    () => stranger.getCommand("one"),
    () => start("five", "EX-1", "stranger"),
    () => owner.getWorkStatus("item-none"),
  ])
    await assert.rejects(hidden, problem("access_denied"));
});

// Why: the exact end and the wait for CI are what the owner acts on, and a cancel must reach the workflow as asked.
test("status and reason follow the stored item, and stop and cancel are handed to its workflow", async (t) => {
  const { start, owner, context, projectId, actor, asOwner } = await setup(t);
  const id = (await start("one")).resultingRef?.id;
  assert.ok(validateItemId(id));
  let effectSeq = 0;
  const move = (change: Pick<TransitionRecordRequest, "fromState" | "toState"> & Partial<TransitionRecordRequest>) => {
    effectSeq += 1;
    const eventId = `move-${effectSeq}`;
    return recordItemTransition(
      context,
      {
        projectId,
        itemId: id,
        workflowId: `wi/${id}`,
        effectSeq,
        causation: { variant: "root", correlationId: "corr" },
        ...change,
      },
      {},
      {
        eventId,
        contexts: [{ kind: "item", id }],
        labels: clean,
        servingBuild: "test",
        causation: { variant: "root", correlationId: "corr" },
        provenance: {
          provenanceId: eventId,
          sourceKind: "test",
          producer: actor,
          parentRefs: [],
          observedAt: now,
          labels: clean,
        },
      },
    );
  };
  await move({ fromState: "received", toState: "running" });
  const ciWaitUntil = "2030-01-01T00:00:00.000Z";
  await move({
    fromState: "running",
    toState: "running",
    enteredStage: { stageId: "ship", traversalId: "trv-1" },
    ciWaitUntil,
  });
  const work = await owner.getWorkStatus(id);
  assert.deepEqual([work.status, work.revision, work.stage?.stageId], ["running", "2", "ship"]);
  assert.deepEqual(await owner.getWorkReason(id), { projectId, itemId: id, ciWaitUntil });

  const [stopId, cancelId, runId]: unknown[] = ["stop-1", "cancel-1", "run-1"];
  assert.ok(validateCommandId(stopId) && validateCommandId(cancelId) && validateRunId(runId));
  const stopped = await owner.stopWork(id, {
    commandId: stopId,
    schemaId: "urn:factory:work:StopWork:1",
    payload: { runId },
  });
  const cancelled = await owner.cancelWork(id, {
    commandId: cancelId,
    schemaId: "urn:factory:work:CancelWork:1",
    expectedRevision: "2",
    payload: { target: { variant: "item" }, reason: "not needed any more" },
  });
  assert.deepEqual([stopped.disposition, cancelled.disposition], ["accepted", "accepted"]);
  const rows = await asOwner(
    "select dedupe_key as key, payload, preconditions from public.outbox where project_id=$1 and receipt_key is not null",
    [projectId],
  );
  const sent = (variant: string) => rows.find((row) => JSON.stringify(row.payload).includes(`"${variant}"`));
  const common = { projectId, itemId: id };
  assert.deepEqual(sent("stop")?.payload, { variant: "stop", commandKey: sent("stop")?.key, runId, ...common });
  assert.deepEqual(sent("cancel")?.payload, {
    variant: "cancel",
    commandKey: sent("cancel")?.key,
    expectedRevision: "2",
    reasonRef: "owner_cancelled",
    ...common,
  });
  assert.deepEqual(sent("cancel")?.preconditions, { expectedRevision: "2", reason: "not needed any more" });

  await move({ fromState: "running", toState: "failed", reasonRef: "ci_wait_exhausted" });
  assert.equal((await owner.getWorkStatus(id)).status, "failed");
  assert.deepEqual(await owner.getWorkReason(id), { projectId, itemId: id, endReason: "ci_wait_exhausted" });
});
