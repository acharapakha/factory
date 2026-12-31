import { afterEach, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import { settleStandstill } from "../src/index.ts";
import { citeOwner, closeLiveProjects, openProject, startRun } from "./live-run.ts";

const APPROVAL = "urn:factory:pipeline:PipelineApprovalResolved:1";
const STEP = "urn:factory:human-desk:HumanStepClosedSignal:1";
const MAILBOX = "urn:factory:session:MailboxWakeup:1";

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
          runClosed: false,
          ...waits,
        }),
    };
  }

  it("stands still once its stored approval or step was delivered in vain", async () => {
    const t = await ticket();
    const waits = [{ approvalId: "approval" }, { stepIds: ["step"] }] as const;
    for (const wait of waits) expect(await t.look(wait)).toBe("unknown");
    await t.answer(APPROVAL, t.itemId, { approvalId: "approval" });
    await t.answer(STEP, t.itemId, { outcome: { stepId: "step" } });
    for (const wait of waits) expect(await t.look(wait)).toBe("answer");
    expect(await t.look({ approvalId: "another" })).toBe("unknown");
    // Each of them is on its way once more, so the workflow gets the time to take it.
    for (const wait of waits) expect(await t.look(wait)).toBeNull();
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

  it("has lost what it waits for when its run or its step at the desk has closed", async () => {
    const t = await ticket();
    expect(await t.look({ runIds: [t.runId] })).toBeNull();
    await t.phase("completed");
    expect(await t.look({ runIds: [t.runId], runClosed: true })).toBe("lost");
    expect(await t.look({ stepIds: ["step"], closedStepIds: ["step"] })).toBe("lost");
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

  it("waits for its owner until the question is answered, and then for that answer alone", async () => {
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
       values ($1,$2,$3,1,'question',$4,'{}',true,'question','owner',1,now(),now())`,
      [...turn, runId],
    );
    expect(await t.look(run)).toBeNull();
    await citeOwner(t, itemId, "answer", "The first one.");
    await asOwner("insert into public.owner_remarks values ($1,'answer',$2,1,$3,$4,null)", [
      projectId,
      itemId,
      runId,
      assignmentId,
    ]);
    await asOwner("update public.asks set open=false,answer_id='answer',option_id='o1'");
    await t.answer(MAILBOX, runId, { eventId: "answer" }, "answer");
    await t.phase("in_turn");
    expect(await t.look(run)).toBeNull();
    await t.phase("awaiting_input");
    expect(await t.look(run)).toBe("answer");
    expect(await t.look(run)).toBeNull();
  });
});
