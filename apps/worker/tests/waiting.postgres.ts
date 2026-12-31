import { afterEach, describe, expect, it, mock } from "bun:test";
import { digest } from "@acharapakha/factory-contracts/digest";
import { pipelineActivities } from "@acharapakha/factory-features/pipeline/activities";
import { outboxSink, type ProjectTemporalClient } from "@acharapakha/factory-platform/temporal";
import { recoverStageTurns, relayOnce } from "@acharapakha/factory-platform-db";
import {
  clean,
  closeLiveProjects,
  type LiveProject,
  now,
  openProject,
  startRun,
} from "@acharapakha/factory-platform-db/live-run";
import { waitingTickets } from "../src/bindings/waiting.ts";
import { change, headRevision, resolver } from "./shipping-fixture.ts";

const OUTBOX = `insert into public.outbox(project_id,id,kind,dedupe_key,target_ref,contract,payload,state,created_at,next_try,attempt_count,delivered_at)
  values ($1,gen_random_uuid(),1,$2,$3,$4,$5,2,now()-interval '41 seconds',now(),1,now()-interval '40 seconds')`;

/** The start that makes the item an open ticket. */
async function admit({ projectId, asOwner, itemId }: Pick<LiveProject, "projectId" | "asOwner"> & { itemId: string }) {
  const source = { connectorInstanceId: "tracker", observedAt: now, provenanceRef: "intake" };
  const record = {
    intakeId: "intake",
    sourceObject: { projectId, connectorInstanceId: "tracker", sourceObjectId: "source" },
    sourceEvent: { ...source, sourceEventId: "event" },
    bindingRef: "tracker",
    contentRef: {
      projectId,
      kind: "ticket",
      id: "intake",
      schemaId: "urn:factory:intake:IntakeRecord:1",
      labels: clean,
      provenanceRef: "intake",
    },
    disposition: "observed",
  };
  const ticket = { identifier: "example", objective: { text: "Do it.", labels: clean } };
  await asOwner(
    "insert into public.intakes values ($1,'intake','tracker','source',1,$2,'task',$3,$4,null,null,now())",
    [projectId, itemId, JSON.stringify(record), JSON.stringify(ticket)],
  );
}

describe("a waiting ticket", () => {
  afterEach(closeLiveProjects);

  // Why: the signal was sent, but the workflow never took it. The ticket then waited for ever.
  it("gets its lost approval from the second look and the relay, and moves on", async () => {
    const project = await openProject();
    const { projectId, asOwner, context } = project;
    const { itemId } = await startRun(project, "one", { withQuestion: true });
    const approval = { approvalId: "approval", state: "pending" };
    const state = {
      effectSeq: 7,
      item: { tag: "running" },
      tasks: {},
      runs: {},
      stoppedRuns: [],
      approval,
      awaitedEvidence: null,
      workDefinition: { typeId: "ticket" },
    };
    const lines: string[] = [];
    const received: unknown[] = [];
    const look = waitingTickets(
      context,
      {
        ask: async () => structuredClone(state),
        inspect: async () => ({ state: "open" }),
        position: async () => null,
        endWait: async () => expect.unreachable(),
      },
      new AbortController().signal,
      (line) => lines.push(line),
    );
    const payload = { projectId, approvalId: "approval", scopeDigest: digest("scope"), state: "approved" };
    await admit({ projectId, asOwner, itemId });
    const start = ["intake", itemId, "urn:factory:pipeline:BoundIntakeSignal:1", { intakeId: "intake" }] as const;
    const answer = ["answer", itemId, "urn:factory:pipeline:PipelineApprovalResolved:1", payload] as const;
    for (const [key, target, contract, body] of [start, answer])
      await asOwner(OUTBOX, [projectId, key, target, contract, JSON.stringify(body)]);
    const relay = () =>
      relayOnce(context, {
        decideItemEnd: () => "warning",
        publishWake: async () => {},
        check: async () => "absent",
        async dispatch(intent) {
          received.push([intent.target, intent.payload]);
          state.approval.state = "approved";
          return "delivered";
        },
        inspect: async () => ({ state: "open" }),
      });
    await look();
    expect(await relay()).toBeNull();
    await look();
    await relay();
    expect(received).toEqual([[itemId, payload]]);
    await look();
    await look();
    expect(await relay()).toBeNull();
    expect(lines).toEqual([`Ticket ${itemId} was waiting for an answer. Queued the stored answer for delivery.`]);
  });

  // Why: Temporal can lose the end of a run whose work is already paid for and stored.
  it("restarts after its run closed unheard, and the new workflow reads that run's change from storage", async () => {
    const project = await openProject();
    const { projectId, asOwner, context, actor } = project;
    const { itemId, runId } = await startRun(project, "one", { writing: change.baseRevision });
    const start = {
      kind: "start",
      projectId,
      itemId,
      waiters: [],
      intake: { projectId, sourceConnectorId: "tracker", sourceObjectId: "source" },
      workDefinition: { typeId: "task", initialStage: "writer", requiredOutputs: [] },
      stagePlans: { writer: {} },
    };
    await admit({ projectId, asOwner, itemId });
    const sourceEvent = {
      connectorInstanceId: "tracker",
      sourceEventId: "event",
      observedAt: now,
      provenanceRef: "intake",
    };
    const signal = { projectId, intakeId: "intake", bindingRef: "tracker", sourceEvent };
    const contract = "urn:factory:pipeline:BoundIntakeSignal:1";
    await asOwner(OUTBOX, [projectId, "intake", itemId, contract, JSON.stringify(signal)]);
    await asOwner("update public.outbox set preconditions=$1", [JSON.stringify({ start })]);
    await asOwner("update public.intakes set repository='repo',base_revision=$1", [change.baseRevision]);
    const visit = { stageId: "writer", traversalId: "traversal-one", traversalSeq: 1 };
    await asOwner("update public.items_projection set route=$1", [JSON.stringify([visit])]);
    // The run stored its commit and its end, and then closed.
    await asOwner("update public.runs set head_revision=$1", [headRevision]);
    await asOwner("insert into public.change_summaries values ($1,$2,$3,sha256('summary'),$4)", [
      projectId,
      itemId,
      headRevision,
      change,
    ]);
    const outcome = { turnOutcome: "result", resultRef: `journal-${"d".repeat(64)}` };
    await asOwner("update public.turns set reserved=false,checkpoint_id='checkpoint',command_digest=$1,checkpoint=$2", [
      Buffer.alloc(32),
      JSON.stringify({ outcome }),
    ]);
    await asOwner(`update public.run_fences set run_state='{"tag":"completed"}'`);

    let open = true;
    const lines: string[] = [];
    const inspect = async (target: { kind: string }) =>
      target.kind === "work_item" && open
        ? { state: "open" as const }
        : { state: "closed" as const, execution: "execution", runs: [runId] };
    const look = waitingTickets(
      context,
      {
        ask: async () => ({
          effectSeq: 7,
          item: { tag: "running" },
          tasks: {},
          runs: { [runId]: "one" },
          stoppedRuns: [],
          approval: null,
          awaitedEvidence: null,
          workDefinition: { typeId: "task" },
        }),
        inspect,
        position: async () => ({ execution: "execution", historyLength: 40 }),
        async endWait(_id, _position, closedRuns, confirm) {
          expect(closedRuns).toEqual([runId]);
          open = !(await confirm([runId]));
          return !open;
        },
      },
      new AbortController().signal,
      (line) => lines.push(line),
    );
    await look();
    expect(open).toBe(true);
    await look();
    expect(open).toBe(false);
    expect(lines).toEqual([
      `Ticket ${itemId} waited for runs that have ended without an answer. Ended its workflow so that it restarts from its last saved position.`,
    ]);
    await recoverStageTurns(context, {
      inspect,
      canAbandon: async () => true,
      clean: async () => true,
      probe: async () => {},
      report: (line) => lines.push(line),
      signal: new AbortController().signal,
    });
    expect(lines.slice(1)).toEqual([
      `Ticket ${itemId} lost its workflow. Queued a restart from its last saved position.`,
    ]);
    // The relay checks the queued restart and hands it to Temporal as a new workflow of the ticket.
    const signalWithStart = mock(async (...[route]: Parameters<ProjectTemporalClient["signalWithStart"]>) => ({
      workflowId: route.workflowId,
      firstExecutionRunId: "next",
    }));
    const lookup = async () => "closed" as const;
    const client = { projectId, namespace: "test", lookup, signalWithStart } as Partial<ProjectTemporalClient>;
    const sink = outboxSink(client as ProjectTemporalClient);
    const target = { ...sink, decideItemEnd: () => "warning" as const, publishWake: async () => {} };
    expect(await relayOnce(context, target, undefined, "dispatch")).toMatchObject({ state: "delivered" });
    expect(signalWithStart.mock.calls.map(([route, workflow, input]) => [route.workflowId, workflow, input])).toEqual([
      [
        `wi/${itemId}`,
        "WorkItemWorkflow",
        expect.objectContaining({
          workDefinition: start.workDefinition,
          recovery: expect.objectContaining({ execution: "execution", status: "running", visit }),
        }),
      ],
    ]);
    // The first thing that a restarted workflow asks for. The next writer then goes on from this commit.
    const activities = pipelineActivities({
      context,
      producer: actor,
      servingBuild: "test",
      closeApprovals: async () => {},
      lastChange: resolver().lastChange,
    });
    expect(await activities["pipeline.readRound.v1"]({ projectId, itemId })).toMatchObject({
      status: "running",
      headRevision,
      finishedRevision: headRevision,
    });
  });
});
