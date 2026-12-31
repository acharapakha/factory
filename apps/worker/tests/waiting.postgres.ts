import { afterEach, describe, expect, it } from "bun:test";
import { digest } from "@acharapakha/factory-contracts/digest";
import { relayOnce } from "@acharapakha/factory-platform-db";
import {
  clean,
  closeLiveProjects,
  type LiveProject,
  now,
  openProject,
  startRun,
} from "@acharapakha/factory-platform-db/live-run";
import { waitingTickets } from "../src/bindings/waiting.ts";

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
  const ticket = { identifier: "T-1", objective: { text: "Do it.", labels: clean } };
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
      { ask: async () => structuredClone(state), inspect: async () => ({ state: "open" }) },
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
    expect(lines).toEqual([
      `Ticket ${itemId} stands still. The answer it waits for has already come. The factory has sent it again.`,
    ]);
  });
});
