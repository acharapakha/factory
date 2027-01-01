import { afterEach, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import { digest } from "@acharapakha/factory-contracts/digest";
import {
  acceptCommand,
  checkWriterRemarks,
  confirmRestart,
  noteStandstills,
  postRemark,
  readAgentRecords,
  readTogether,
  readTurnSources,
  recordTurnObjective,
  recoverStageTurns,
  relayOnce,
  releaseLostAgent,
  settleStandstill,
  submitDirection,
  writerTalk,
} from "../src/index.ts";
import { citeOwner, closeLiveProjects, openOwner, openProject, sealResearch, startRun } from "./live-run.ts";

const APPROVAL = "urn:factory:pipeline:PipelineApprovalResolved:1";
const STEP = "urn:factory:human-desk:HumanStepClosedSignal:1";
const DIRECTION = "urn:factory:pipeline:DirectionReceived:1";
const MAILBOX = "urn:factory:session:MailboxWakeup:1";
const INTAKE = "urn:factory:pipeline:BoundIntakeSignal:1";

type Waits = Parameters<typeof settleStandstill>[2];

describe("a waiting ticket", () => {
  afterEach(closeLiveProjects);

  async function ticket() {
    const project = await openProject();
    const { projectId, asOwner, context } = project;
    const run = await startRun(project, "one", { withQuestion: true });
    const { itemId, runId } = run;
    return {
      ...project,
      ...run,
      /** An answer that was delivered long enough ago. */
      answer: (contract: string, target: string, payload: object, key: string = randomUUID()) =>
        asOwner(
          `insert into public.outbox(project_id,id,kind,dedupe_key,target_ref,contract,payload,state,created_at,next_try,attempt_count,delivered_at)
           values ($1,gen_random_uuid(),1,$2,$3,$4,$5,2,now()-interval '5 minutes',now(),1,now()-interval '40 seconds')`,
          [projectId, key, target, contract, JSON.stringify(payload)],
        ),
      phase: (tag: string) => asOwner("update public.run_fences set run_state=$1", [JSON.stringify({ tag, runId })]),
      look: (waits: Partial<Waits>) =>
        settleStandstill(context, itemId, {
          approvalId: null,
          stepIds: [],
          closedStepIds: [],
          runIds: [],
          direction: false,
          runClosed: false,
          ...waits,
        }),
    };
  }

  it("stands still once its stored approval, step or direction was delivered in vain", async () => {
    const t = await ticket();
    const waits = [{ approvalId: "approval" }, { stepIds: ["step"] }] as const;
    for (const wait of waits) expect(await t.look(wait)).toBe("unknown");
    expect(await t.look({ direction: true })).toBeNull();
    await t.answer(APPROVAL, t.itemId, { approvalId: "approval" });
    await t.answer(STEP, t.itemId, { outcome: { stepId: "step" } });
    const [row] = await t.asOwner("select route->-1->>'traversalId' as id from public.items_projection");
    await t.answer(DIRECTION, t.itemId, { traversalId: row?.id });
    for (const wait of [...waits, { direction: true }]) expect(await t.look(wait)).toBe("answer");
    expect(await t.look({ approvalId: "another" })).toBe("unknown");
    // Each of them is on its way once more, so the workflow gets the time to take it.
    for (const wait of [...waits, { direction: true }]) expect(await t.look(wait)).toBeNull();
    await t.asOwner("update public.outbox set state=2,delivered_at=now() where contract=$1", [APPROVAL]);
    expect(await t.look({ approvalId: "approval" })).toBeNull();
  });

  // Why: the server drops a repeat of the same delivery, and an answer that is no use must not be sent for ever.
  it("gets the stored closing of its step once more, and never a second time", async () => {
    const t = await ticket();
    const payload = { outcome: { stepId: "step" } };
    await t.answer(STEP, t.itemId, payload);
    const sent = () =>
      t.asOwner("select id,target_ref,payload,state from public.outbox where contract=$1 order by created_at", [STEP]);
    expect(await t.look({ stepIds: ["step"], closedStepIds: ["step"] })).toBe("answer");
    const [first, again, ...more] = await sent();
    expect(more).toEqual([]);
    expect(again).toMatchObject({ target_ref: t.itemId, payload, state: 1 });
    expect(again?.id).not.toBe(first?.id);
    await t.asOwner(
      "update public.outbox set state=2,created_at=now()-interval '4 minutes',delivered_at=now()-interval '3 minutes' where id=$1",
      [again?.id],
    );
    expect(await t.look({ stepIds: ["step"], closedStepIds: ["step"] })).toBe("unknown");
    expect(await sent()).toHaveLength(2);
  });

  /** The start as intake stored and the relay delivered it. */
  async function started(t: Awaited<ReturnType<typeof ticket>>, visit: object, brief = false) {
    const { projectId, itemId, asOwner } = t;
    const start = {
      kind: "start",
      projectId,
      itemId,
      waiters: [],
      intake: { projectId, sourceObjectId: "source" },
      workDefinition: { typeId: "research", initialStage: "brief", requiredOutputs: [] },
      stagePlans: { brief: {}, investigate: {}, review: {} },
    };
    await asOwner(
      `insert into public.intakes values ($1,'intake','tracker','source',1,$2,'research','{"disposition":"accepted"}','{}',null,null,now())`,
      [projectId, itemId],
    );
    await t.answer(INTAKE, itemId, { intakeId: "intake" }, "intake");
    await asOwner("update public.outbox set preconditions=$1 where contract=$2", [JSON.stringify({ start }), INTAKE]);
    const route = [{ stageId: "brief", traversalId: "earlier", traversalSeq: 1 }, visit];
    await asOwner("update public.items_projection set work_type='research',route=$1", [JSON.stringify(route)]);
    if (brief) {
      await seal(t, "brief");
      await asOwner("insert into public.stage_outputs values ($1,$2,'earlier','brief',$3)", [
        projectId,
        itemId,
        `checkpoint-${t.runId}`,
      ]);
      // The writer that then worked on the visit was cut off.
      await t.phase("in_turn");
    }
  }

  const seal = (t: Awaited<ReturnType<typeof ticket>>, kind: "brief" | "direction") =>
    sealResearch(t, { kind, itemId: t.itemId, runId: t.runId, resultDigest: digest(kind), size: 1 });
  const missing = (t: Awaited<ReturnType<typeof ticket>>) =>
    readTogether(t.context, async (read) => [...(await read.missingWorkflows([t.itemId]))]);
  const recoveries = async (t: Awaited<ReturnType<typeof ticket>>) =>
    (
      await t.asOwner(
        "select preconditions#>'{start,recovery}' as recovery from public.outbox where dedupe_key='recover-execution'",
      )
    ).map(({ recovery }) => recovery);
  const sweep = (t: Awaited<ReturnType<typeof ticket>>, execution = "execution") =>
    recoverStageTurns(t.context, {
      inspect: async () => ({ state: "closed", execution, runs: [] }),
      canAbandon: async () => true,
      clean: async () => true,
      probe: async () => {},
      report: () => {},
      signal: new AbortController().signal,
    });

  // Why: research was the one kind of work that stayed open for ever once its workflow had closed.
  it("starts research again when its writer closed without an answer and its workflow is gone", async () => {
    const t = await ticket();
    await started(t, { stageId: "investigate", traversalId: "traversal-one", traversalSeq: 2 }, true);
    await sweep(t);
    await sweep(t);
    expect(await recoveries(t)).toMatchObject([
      { status: "running", visit: { stageId: "investigate" }, committedOutputs: ["brief"], publishing: false },
    ]);
    expect(await missing(t)).toEqual([]);
  });

  it("counts the restarts since the last new output", async () => {
    const t = await ticket();
    await started(t, { stageId: "investigate", traversalId: "traversal-one", traversalSeq: 2 }, true);
    for (const execution of ["first", "second", "third"]) {
      await sweep(t, execution);
      await t.asOwner("update public.outbox set state=2 where dedupe_key=$1", [`recover-${execution}`]);
    }
    await t.asOwner(
      "insert into public.stage_outputs select project_id,item_id,'traversal-one','plan',output_ref from public.stage_outputs",
    );
    await sweep(t, "fourth");
    const counts = await t.asOwner(
      "select preconditions#>'{start,recovery,earlier}' as earlier from public.outbox where dedupe_key like 'recover-%' order by created_at",
    );
    expect(counts.map(({ earlier }) => earlier)).toEqual([0, 1, 2, 0]);
  });

  it("leaves research alone while its written brief waits for the owner, and starts it again before that", async () => {
    const t = await ticket();
    const visit = { stageId: "brief", traversalId: "traversal-one", traversalSeq: 2 };
    await started(t, visit);
    await seal(t, "brief");
    await sweep(t);
    expect(await recoveries(t)).toEqual([]);
    expect(await missing(t)).toEqual([]);
    // The same visit without a finished writer has nothing for the owner to read.
    await t.phase("failed");
    await sweep(t);
    expect(await recoveries(t)).toHaveLength(1);
    expect(await missing(t)).toEqual([]);
  });

  // Why: the owner can still choose after the workflow has closed, and only a new workflow can apply that choice.
  it("starts research again once the owner has chosen from its written brief", async () => {
    const t = await ticket();
    await started(t, { stageId: "brief", traversalId: "traversal-one", traversalSeq: 2 });
    await seal(t, "brief");
    await sweep(t);
    expect(await recoveries(t)).toEqual([]);
    const { context } = await openOwner(t);
    const item = await readTogether(t.context, (read) => read.item(t.itemId));
    const answer = await submitDirection(
      context,
      {
        commandId: "choose",
        operationName: "SubmitDirection",
        target: t.itemId,
        originalSchemaId: "urn:factory:work:SubmitDirection:1",
        causation: { variant: "root", correlationId: "choose" },
        servingBuild: "test",
        preconditions: { expectedRevision: String(item?.revision) },
        payload: { traversalId: "traversal-one", resultDigest: digest("brief"), choice: "2" },
      },
      2,
    );
    expect(answer.disposition).toBe("applied");
    await sweep(t);
    await sweep(t);
    expect(await recoveries(t)).toMatchObject([
      { chosen: true, visit: { stageId: "brief", traversalId: "traversal-one" }, committedOutputs: [] },
    ]);
    expect(await missing(t)).toEqual([]);
  });

  it("starts a plan again whose direction the ticket had already decided", async () => {
    const t = await ticket();
    await started(t, { stageId: "brief", traversalId: "traversal-one", traversalSeq: 2 });
    await seal(t, "direction");
    await sweep(t);
    expect(await recoveries(t)).toHaveLength(1);
  });

  it("leaves a finished report in review alone and says why", async () => {
    const t = await ticket();
    await started(t, { stageId: "review", traversalId: "traversal-one", traversalSeq: 3 }, true);
    await sweep(t);
    expect(await recoveries(t)).toEqual([]);
    expect(await readTogether(t.context, async (read) => (await read.standstills([t.itemId])).get(t.itemId))).toBe(
      "review",
    );
  });

  it("goes on publishing an approved plan instead of writing it again", async () => {
    const t = await ticket();
    await started(t, { stageId: "review", traversalId: "traversal-one", traversalSeq: 3 }, true);
    await t.asOwner("insert into public.stage_outputs values ($1,$2,'traversal-one','report',$3)", [
      t.projectId,
      t.itemId,
      `checkpoint-${t.runId}`,
    ]);
    await sweep(t);
    expect(await recoveries(t)).toMatchObject([{ publishing: true }]);
  });

  // Why: without a new workflow nobody records the end of the observation, and the item keeps its place.
  it("starts research again whose report was delivered, so that it can close", async () => {
    const t = await ticket();
    await started(t, { stageId: "review", traversalId: "traversal-one", traversalSeq: 3 }, true);
    await t.asOwner("update public.items_projection set status='delivered'");
    await sweep(t);
    expect(await recoveries(t)).toMatchObject([{ status: "delivered" }]);
    expect(await missing(t)).toEqual([]);
  });

  it("keeps for the status why it stands still until it moves, and leaves a missing workflow alone", async () => {
    const t = await ticket();
    await started(t, { stageId: "investigate", traversalId: "traversal-one", traversalSeq: 2 });
    const status = () => readTogether(t.context, async (read) => (await read.standstills([t.itemId])).get(t.itemId));
    await noteStandstills(t.context, new Map([[t.itemId, "lost"]]));
    expect(await status()).toBe("lost");
    // The slower sweep finds the workflow open and clears only what it wrote itself.
    await recoverStageTurns(t.context, {
      inspect: async () => ({ state: "open" }),
      clean: async () => true,
      probe: async () => {},
      report: () => {},
      signal: new AbortController().signal,
    });
    expect(await status()).toBe("lost");
    await noteStandstills(t.context, new Map([[t.itemId, null]]));
    expect(await status()).toBeUndefined();
    await t.asOwner("update public.outbox set failure_code='workflow_missing'");
    await noteStandstills(t.context, new Map([[t.itemId, "unknown"]]));
    expect(await status()).toBeUndefined();
    expect(await missing(t)).toEqual([t.itemId]);
  });

  it("has lost what it waits for when its run or its step at the desk has closed", async () => {
    const t = await ticket();
    expect(await t.look({ runIds: [t.runId] })).toBeNull();
    await t.phase("completed");
    expect(await t.look({ runIds: [t.runId], runClosed: true })).toBe("lost");
    expect(await t.look({ stepIds: ["step"], closedStepIds: ["step"] })).toBe("lost");
  });

  const VISIT = { stageId: "brief", traversalId: "traversal-one", traversalSeq: 2 };
  // Why: the worker ends the workflow on this answer, so the sweep must then really start it again.
  it("can restart once all its runs have closed and it waits for nothing else, and the sweep then does so", async () => {
    const t = await ticket();
    await started(t, VISIT);
    const closed = { runIds: [t.runId], runClosed: true };
    const step = { stepIds: ["step"], closedStepIds: ["step"] };
    expect(await t.look(closed)).toBe("restart");
    // Only runs may be given up. A step stays with its owner, also when it has closed.
    expect(await t.look({ ...closed, ...step })).toBe("lost");
    expect(await t.look(step)).toBe("lost");
    // The rest can still come.
    expect(await t.look({ ...closed, stepIds: ["step"] })).toBe("lost");
    expect(await t.look({ ...step, runIds: [t.runId] })).toBe("lost");
    expect(await t.look({ ...closed, approvalId: "approval", approved: true })).toBe("lost");
    expect(await t.look({ ...closed, direction: true })).toBe("lost");
    await sweep(t);
    expect(await recoveries(t)).toHaveLength(1);
    // A ticket that stands still again so soon would start paid runs without a pause.
    expect(await t.look(closed)).toBe("lost");
    await t.asOwner(
      "update public.outbox set state=2,created_at=now()-interval '2 hours' where dedupe_key like 'recover-%'",
    );
    expect(await t.look(closed)).toBe("restart");
    // Why: the restart would pay for the finished report a second time.
    await seal(t, "brief");
    expect(await t.look(closed)).toBe("lost");
    // Also when its run failed after it had stored the report.
    await t.phase("failed");
    expect(await t.look(closed)).toBe("lost");
  });

  // Why: a restart enters the first stage, or `implement` once the ticket has been there. Every stage in between is paid again.
  it("restarts only in the stage in which it waits, so that no finished stage is paid for twice", async () => {
    const t = await ticket();
    await started(t, VISIT);
    const closed = { runIds: [t.runId], runClosed: true };
    const at = async (typeId: string, ...stages: string[]) => {
      const route = stages.map((stageId, i) => ({ stageId, traversalId: `visit-${i}`, traversalSeq: i + 1 }));
      const [initialStage] = stages;
      const plans = Object.fromEntries(stages.map((stageId) => [stageId, {}]));
      await t.asOwner(
        `update public.outbox set preconditions=jsonb_set(jsonb_set(preconditions,'{start,workDefinition}',$1),'{start,stagePlans}',$2)`,
        [JSON.stringify({ typeId, initialStage, requiredOutputs: [] }), JSON.stringify(plans)],
      );
      await t.asOwner("update public.items_projection set work_type=$1,route=$2", [typeId, JSON.stringify(route)]);
      return t.look(closed);
    };
    expect(await at("bug", "triage")).toBe("restart");
    expect(await at("bug", "triage", "reproduce")).toBe("lost");
    expect(await at("bug", "triage", "reproduce", "implement")).toBe("restart");
    expect(await at("task", "implement")).toBe("restart");
    expect(await at("task", "implement", "review")).toBe("lost");
    expect(await at("task", "implement", "review", "implement")).toBe("restart");
    expect(await at("task", "implement", "review", "ship")).toBe("lost");
    expect(await at("research", "brief")).toBe("restart");
    // Without its stored brief it would write that again.
    expect(await at("research", "brief", "investigate")).toBe("lost");
    await seal(t, "brief");
    await t.asOwner("insert into public.stage_outputs values ($1,$2,'visit-0','brief',$3)", [
      t.projectId,
      t.itemId,
      `checkpoint-${t.runId}`,
    ]);
    expect(await at("research", "brief", "investigate")).toBe("restart");
  });

  // Why: the new writer can go on from one finished change, but not from a plan and the parts that its helpers finished.
  it("does not restart a stage whose writer has split up its work", async () => {
    const t = await ticket();
    await started(t, VISIT);
    const closed = { runIds: ["helper"], runClosed: true };
    expect(await t.look(closed)).toBe("restart");
    await t.asOwner(
      "update public.turns set reserved=false,checkpoint_id='checkpoint',command_digest=$1,checkpoint=$2",
      [
        Buffer.alloc(32),
        JSON.stringify({ outcome: { turnOutcome: "result" }, delegationHead: { headRevision: "a".repeat(40) } }),
      ],
    );
    await t.phase("completed");
    expect(await t.look(closed)).toBe("lost");
  });

  it("stays with the owner when the sweep would not restart it", async () => {
    const t = await ticket();
    const closed = { runIds: [t.runId], runClosed: true };
    await started(t, VISIT);
    expect(await t.look(closed)).toBe("restart");
    await t.asOwner(
      `insert into public.outbox(project_id,id,kind,dedupe_key,target_ref,contract,payload,state,created_at,next_try,attempt_count)
       values ($1,gen_random_uuid(),1,'cancel',$2,'urn:factory:pipeline:OwnerCommand:1','{"variant":"cancel"}',1,now(),now(),0)`,
      [t.projectId, t.itemId],
    );
    expect(await t.look(closed)).toBe("lost");
    // Why: the reply to a pause can be lost after its workflow has taken it.
    await t.asOwner(`update public.outbox set payload='{"variant":"pause"}',attempt_count=1 where dedupe_key='cancel'`);
    expect(await t.look(closed)).toBe("lost");
    await t.asOwner("delete from public.outbox where dedupe_key='cancel'");
    await t.asOwner(
      "insert into public.human_steps(project_id,step_id,item_id,assignment_id,owner_key,setup,state,waiter,revision) select $1,'step',$2,'a',id,'{}','with_human','waiting',1 from public.principals limit 1",
      [t.projectId, t.itemId],
    );
    expect(await t.look(closed)).toBe("lost");
  });

  const presence =
    (states: Record<string, "open" | "missing"> = {}) =>
    async (target: { kind: string; runId?: string }) => {
      const state = states[target.runId ?? target.kind];
      return state ? { state } : { state: "closed" as const, runs: [] };
    };

  /** The owner's command to the whole ticket, and the relay that finds the workflow closed. */
  async function commands(t: Awaited<ReturnType<typeof ticket>>) {
    const { projectId, itemId, context, asOwner } = t;
    const owner = (await openOwner(t)).context;
    const item = () => readTogether(context, (read) => read.item(itemId));
    return {
      item,
      give: async (variant: "pause" | "stop" | "resume", commandId: string) => {
        const expectedRevision = String((await item())?.revision);
        const schema = "urn:factory:pipeline:OwnerCommand:1";
        const request = {
          commandId,
          operationName: variant,
          target: itemId,
          originalSchemaId: schema,
          causation: { variant: "root", correlationId: commandId },
          servingBuild: "test",
          preconditions: { expectedRevision },
          payload: { variant },
        } as const;
        await acceptCommand(owner, request, (commandKey) => ({
          contract: schema,
          payload: { variant, commandKey, projectId, itemId, expectedRevision },
        }));
      },
      relay: async (sent: "target_not_found" | "applied" = "target_not_found") => {
        await asOwner("update public.outbox set next_try=now() where state=1");
        return relayOnce(
          context,
          {
            decideItemEnd: () => expect.unreachable(),
            publishWake: async () => expect.unreachable(),
            check: async () => "absent",
            dispatch: async () => (sent === "applied" ? { variant: sent, operationRef: "live" } : sent),
            canAbandon: async () => true,
            inspect: async () => ({ state: "closed", execution: "execution", runs: [] }),
          },
          undefined,
          "dispatch",
        );
      },
    };
  }

  // Why: the workflow can be ended just as the owner pauses the ticket. The pause must keep it from a new paid run.
  it("is not restarted over a pause that finds its workflow closed, only once the owner resumes it", async () => {
    for (const halt of ["pause", "stop"] as const) {
      const t = await ticket();
      await started(t, VISIT);
      await t.phase("completed");
      const { item, give, relay } = await commands(t);
      await give(halt, "halt");
      // The sweep comes before the relay.
      await sweep(t);
      expect(await recoveries(t)).toEqual([]);
      const { revision = 0 } = (await item()) ?? {};
      expect(await relay()).toMatchObject({ state: "delivered", outcome: "applied" });
      expect(await item()).toMatchObject({ status: "paused", revision: revision + 1 });
      await sweep(t);
      expect(await recoveries(t)).toEqual([]);
      await give("resume", "resume");
      expect(await relay()).toMatchObject({ state: "delivered", outcome: "applied" });
      await sweep(t);
      expect(await recoveries(t)).toMatchObject([{ status: "running", revision: revision + 2 }]);
    }
  });

  it("gives a pause to the new workflow once its restart is queued", async () => {
    const t = await ticket();
    await started(t, VISIT);
    await t.phase("completed");
    const { item, give, relay } = await commands(t);
    await sweep(t);
    expect(await recoveries(t)).toHaveLength(1);
    // The relay sends the start first.
    await t.asOwner("update public.outbox set state=2,delivered_at=now() where dedupe_key='recover-execution'");
    await give("pause", "pause");
    // It has still seen the old workflow.
    expect(await relay()).toMatchObject({ state: "pending", code: "uncertain" });
    expect((await item())?.status).toBe("running");
    expect(await relay("applied")).toMatchObject({ state: "delivered", outcome: "applied" });
  });

  // Why: the sweep can't restart a ticket with such a run, so ending its workflow would leave it without one.
  it("is not ended once the server has forgotten one of its earlier runs", async () => {
    const t = await ticket();
    await started(t, VISIT);
    const waits = {
      approvalId: null,
      stepIds: [],
      closedStepIds: [],
      runIds: ["late"],
      direction: false,
      runClosed: true,
    };
    const confirm = (inspect = presence(), runs = ["late"]) =>
      confirmRestart(t.context, t.itemId, waits, runs, inspect);
    expect(await confirm()).toBe(true);
    expect(await confirm(presence({ late: "open" }))).toBe(false);
    // One that only storage knows, and one that only the history knows.
    expect(await confirm(presence({ [t.runId]: "missing" }))).toBe(false);
    expect(await confirm(presence({ early: "missing" }), ["early", "late"])).toBe(false);
  });

  it("is left out while a person, an access or quota holds it", async () => {
    const t = await ticket();
    const run = { runIds: [t.runId], runClosed: true };
    for (const tag of ["stopped", "suspended", "awaiting_approval"]) {
      await t.phase(tag);
      expect(await t.look(run)).toBeNull();
    }
    await t.asOwner(
      "insert into public.human_steps(project_id,step_id,item_id,assignment_id,owner_key,setup,state,waiter,revision) select $1,'step',$2,'a',id,'{}','with_human','waiting',1 from public.principals limit 1",
      [t.projectId, t.itemId],
    );
    expect(await t.look({ stepIds: ["step"] })).toBeNull();
    expect(await t.look({ stepIds: ["step"], closedStepIds: ["step"] })).toBe("lost");
  });

  it("recovers a report only after the person has answered and before the desk has judged it", async () => {
    const t = await ticket();
    const step = { stepIds: ["step"] };
    await t.asOwner(
      "insert into public.human_steps(project_id,step_id,item_id,assignment_id,owner_key,setup,state,waiter,revision) select $1,'step',$2,'a',id,'{}','with_human','waiting',1 from public.principals limit 1",
      [t.projectId, t.itemId],
    );
    await t.asOwner(
      "insert into public.step_reports(project_id,step_id,report_id,revision,outcome,received_at,disposition) values ($1,'step','report',2,'done',now(),'pending')",
      [t.projectId],
    );
    await t.answer("urn:factory:human-desk:HumanReportRef:1", "step", { stepId: "step", reportId: "report" });
    expect(await t.look(step)).toBe("answer");
    await started(t, { stageId: "investigate", traversalId: "traversal-one", traversalSeq: 2 });
    await sweep(t);
    expect(await readTogether(t.context, async (read) => (await read.standstills([t.itemId])).get(t.itemId))).toBe(
      "lost",
    );
    await t.asOwner("update public.step_reports set disposition='accepted',sequence=1");
    expect(await t.look(step)).toBeNull();
  });

  it("only wakes an approved delivery for a withdrawal", async () => {
    const t = await ticket();
    const wait = { approvalId: "approval", approved: true };
    await t.answer(APPROVAL, t.itemId, { approvalId: "approval", state: "approved" });
    expect(await t.look(wait)).toBeNull();
    await t.answer(APPROVAL, t.itemId, { approvalId: "approval", state: "voided" });
    expect(await t.look(wait)).toBe("answer");
    expect(await t.look(wait)).toBeNull();
  });

  async function question() {
    const t = await ticket();
    await t.phase("awaiting_input");
    const run = { runIds: [t.runId] };
    const { projectId, asOwner, runId, itemId, assignmentId, logicalTurn } = t;
    const turn = [projectId, assignmentId, logicalTurn.logicalTurnSeq];
    await asOwner("insert into public.staged_messages values ($1,$2,$3,1,'pipeline_ask',$4,'{}')", [
      ...turn,
      Buffer.alloc(32),
    ]);
    await asOwner("insert into public.messages values ($1,'question',$2,$3,1,$4,1,'{}')", [...turn, itemId]);
    await asOwner(
      `insert into public.asks(project_id,assignment_id,logical_turn_seq,publication_slot,ask_id,run_id,proposal,open,message_id,respondent_id,revision,opened_at,wait_until)
       values ($1,$2,$3,1,'question',$4,'{}',true,'question','owner',1,now(),now()+interval '1 hour')`,
      [...turn, runId],
    );
    expect(await t.look(run)).toBeNull();
    await started(t, { stageId: "investigate", traversalId: "traversal-one", traversalSeq: 2 });
    return { t, run };
  }

  it("reports an expired question only after closure, without restarting over it", async () => {
    const { t, run } = await question();
    const closed = { ...run, runClosed: true };
    expect(await t.look(closed)).toBeNull();
    await t.asOwner("update public.asks set wait_until=opened_at");
    expect(await t.look(run)).toBeNull();
    expect(await t.look(closed)).toBe("lost");
    await sweep(t);
    expect(await recoveries(t)).toEqual([]);
    await noteStandstills(t.context, new Map([[t.itemId, null]]));
    expect(await readTogether(t.context, async (read) => (await read.standstills([t.itemId])).get(t.itemId))).toBe(
      "lost",
    );
  });

  it("reports writer receipt before checkpoint while an unbound remark continues to wait", async () => {
    const project = await openProject();
    const { context: owner } = await openOwner(project);
    const { itemId, logicalTurn, fence, runId } = await startRun(project, "writer", { writing: "a".repeat(40) });
    const text = "Keep the first file.";
    const request = {
      operationName: "SubmitSteer",
      commandId: "remark",
      originalSchemaId: "urn:factory:work:SubmitSteer:1",
      target: itemId,
      preconditions: { expectedRevision: "0" },
      payload: { variant: "direct", target: { variant: "run", runId }, text, reviewedThrough: 0 },
      causation: { variant: "root", correlationId: "remark" },
      servingBuild: "test",
    } as const;
    const posted = await postRemark(owner, request);
    expect(posted.disposition).toBe("applied");
    expect(await postRemark(owner, request)).toEqual(posted);
    expect(await project.asOwner("select target_ref from public.outbox where contract=$1", [MAILBOX])).toEqual([
      { target_ref: runId },
    ]);
    const key = { logicalTurn, fence };
    expect(await checkWriterRemarks(project.context, key, true)).toBe(true);
    expect((await writerTalk(owner, itemId))?.entries).toEqual([expect.objectContaining({ text, state: "pending" })]);
    const sources = await readTurnSources(project.context, key);
    const remark = sources.remarks?.[0]?.citation;
    if (!remark) expect.unreachable();
    expect(remark.text).toBe(text);
    expect(sources.decided?.map(({ citation }) => citation.citationId)).toContain(remark.citationId);
    await recordTurnObjective(
      project.context,
      key,
      {
        digest: digest(text),
        size: Buffer.byteLength(text),
        remarkIds: [remark.citationId],
        deliveryIds: [],
        possiblySeen: false,
      },
      ({ labels }) => ({
        labels,
        inputs: [{ kind: "citation", id: remark.citationId, digest: remark.textDigest }],
        parentRefs: [remark.provenanceRef],
      }),
      async () => {},
      { deliveryTransition: () => expect.unreachable() },
    );
    expect(await checkWriterRemarks(project.context, key, false)).toBe(false);
    expect((await writerTalk(owner, itemId))?.entries[0]?.state).toBe("pending");
    expect(await checkWriterRemarks(project.context, key, true)).toBe(false);
    expect(await checkWriterRemarks(project.context, key, true)).toBe(false);
    expect((await writerTalk(owner, itemId))?.entries).toEqual([expect.objectContaining({ text, state: "received" })]);
  });

  for (const phase of ["awaiting_input", "idle"]) {
    it(`protects the owner question in ${phase} and wakes only for its pending answer`, async () => {
      const { t, run } = await question();
      const { projectId, asOwner, runId, itemId, assignmentId, logicalTurn } = t;
      await t.phase(phase);
      const [candidate] = await readAgentRecords(t.context, []);
      if (!candidate) expect.unreachable();
      expect(await releaseLostAgent(t.context, candidate)).toBe(false);
      await sweep(t);
      expect(await recoveries(t)).toEqual([]);
      await citeOwner(t, itemId, "answer", "The first one.");
      await asOwner("insert into public.owner_remarks values ($1,'answer',$2,1,$3,$4,null)", [
        projectId,
        itemId,
        runId,
        assignmentId,
      ]);
      await asOwner("update public.asks set open=false,answer_id='answer',option_id='o1'");
      expect(await t.look(run)).toBe("unknown");
      await t.answer(MAILBOX, runId, { eventId: "answer" }, "answer");
      await t.phase("in_turn");
      expect(await t.look(run)).toBeNull();
      await t.phase(phase);
      expect(await t.look(run)).toBe("answer");
      expect(await t.look(run)).toBeNull();
      await asOwner("update public.owner_remarks set logical_turn_seq=$1", [logicalTurn.logicalTurnSeq]);
      await t.phase("idle");
      expect(await t.look(run)).toBeNull();
    });
  }
});
