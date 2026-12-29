import { afterEach, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import {
  type HumanStepRequest,
  registerActivities,
  type StepObservation,
  validateHumanStepRequest,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { ok } from "@acharapakha/factory-contracts/kernel";
import { closeLiveProjects, openProject } from "@acharapakha/factory-platform-db/live-run";
import { temporalLog } from "@acharapakha/factory-testkit/temporal-log";
import { TestWorkflowEnvironment } from "@temporalio/testing";
import { bundleWorkflowCode, Worker } from "@temporalio/worker";
import { type StepOptions, stepActivities } from "../src/activities/index.ts";

const met: StepObservation = { variant: "met", checks: [{ name: "repository_read", passed: true }] };
const denied: StepObservation = { variant: "unmet", diagnosis: [{ code: "missing_permission" }] };

async function desk(...answers: StepObservation[]) {
  const { projectId, context, actor, asOwner } = await openProject();
  const owner = digest({ instanceId: randomUUID(), actorId: "owner", kind: "human" }).slice(7);
  const instance = "00000000-0000-4000-8000-000000000000";
  await asOwner("insert into public.projects values ($1,3,2,1) on conflict do nothing", [instance]);
  await asOwner("insert into public.principals values (decode($1,'hex'),1,1)", [owner]);
  const grant = (id: string) =>
    asOwner("insert into public.project_grants values (decode($1,'hex'),$2,1,1,1)", [owner, id]);
  await grant(projectId);
  const reader: NonNullable<StepOptions["reader"]> = {
    account: "octo",
    repoId: "shop",
    setupDigest: digest(["setup"]),
    reminders: ["1m", "4h"],
    binding: {
      bindingRef: "shop_read",
      connector: "github",
      status: "failing",
      previousValue: "unknown",
      owner: "example",
      repository: "shop",
    },
    guide: {
      describe: () => ({
        goal: "Read example/shop",
        whyHuman: "Sign in",
        removal: "Stay signed in",
        environment: { kind: "both" },
        actions: [{ variant: "command", text: "gh auth login --web" }],
        success: ["Signed in"],
        failureModes: [],
        reportBack: "Automatic",
      }),
      recheckAfter: ["2s", "5s", "30s"],
      async observe() {
        return answers.shift() ?? met;
      },
    },
  };
  const handlers = (scanner: StepOptions["scanner"] = { scan: async () => ok([]) }) =>
    registerActivities(stepActivities({ reader, context, service: actor, build: "build", scanner }));
  function request(): HumanStepRequest {
    const assignmentId = randomUUID();
    const input = {
      scope: { projectId, itemId: randomUUID(), assignmentId },
      commandId: randomUUID(),
      assignmentId,
      origin: {
        variant: "missing_credential",
        bindingRef: "repository_read",
        effectClass: "repository_read",
        reason: "binding_failing",
      },
    };
    if (!validateHumanStepRequest(input)) expect.unreachable();
    return input;
  }
  async function create() {
    const input = request();
    const open = handlers()["humanDesk.requestStep.v1"];
    const result = await open(input);
    if (!("stepId" in result)) expect.unreachable(JSON.stringify(result));
    expect(await open(input)).toStrictEqual(result);
    const { assignmentId } = input;
    const { itemId } = input.scope;
    if (!itemId) expect.unreachable();
    return { start: { scope: { projectId, itemId, assignmentId }, stepId: result.stepId }, assignmentId };
  }
  return { handlers, create, request, asOwner, install: () => grant(instance), reader };
}

describe("steps", () => {
  afterEach(closeLiveProjects);

  const environments: TestWorkflowEnvironment[] = [];
  afterEach(async () => {
    for (const env of environments.splice(0).reverse()) await env.teardown();
  });

  it("a request without the child assignment does not reserve the item", async () => {
    const { handlers, request, install } = await desk();
    await install();
    const open = handlers()["humanDesk.requestStep.v1"];
    const input = request();
    const missing = { ...request(), scope: { ...input.scope } };
    delete missing.scope.assignmentId;
    expect(await open(missing)).toStrictEqual({ refused: true, reason: "invalid_parameters" });
    if (!("stepId" in (await open(input)))) expect.unreachable();
  });

  it("only a request for read access to the repository opens a step", async () => {
    const { handlers, request, install } = await desk();
    await install();
    const input = request();
    if (!(input.origin.variant === "missing_credential")) expect.unreachable();
    const other = { ...input, origin: { ...input.origin, effectClass: "repository_write" } };
    expect(await handlers()["humanDesk.requestStep.v1"](other)).toStrictEqual({
      refused: true,
      reason: "unsupported_step",
    });
  });

  it("an ended item cannot open a step", async () => {
    const { handlers, request, install, asOwner } = await desk();
    await install();
    const input = request();
    await asOwner("insert into public.items_projection values ($1,$2,'task','cancelled',0,'{}',null,'[]',1,'origin')", [
      input.scope.projectId,
      input.scope.itemId,
    ]);
    expect(await handlers()["humanDesk.requestStep.v1"](input)).toStrictEqual({
      refused: true,
      reason: "invalid_parameters",
    });
  });

  it("scanner findings refuse setup and withhold proof of access", async () => {
    const { handlers, request, install, create } = await desk();
    await install();
    const calls = handlers({
      scan: async () => ok([{ kind: "rule", rule: "test", startLine: 1, startColumn: 1, endLine: 1, endColumn: 2 }]),
    });
    expect(await calls["humanDesk.requestStep.v1"](request())).toStrictEqual({
      refused: true,
      reason: "secret_detected",
    });
    const { start } = await create();
    const result = await calls["humanDesk.observeStep.v1"]({ ...start, observationSeq: 1 });
    if (!(result.variant === "unavailable" && result.cause === "unsafe_response")) expect.unreachable();
  });

  it("a withdrawal during a check prevents storing its result", async () => {
    const { handlers, create, install, reader, asOwner } = await desk();
    await install();
    const { start, assignmentId } = await create();
    const calls = handlers();
    reader.guide.observe = async () => {
      await calls["humanDesk.withdrawWaiter.v1"]({
        projectId: start.scope.projectId,
        stepId: start.stepId,
        assignmentId,
      });
      return met;
    };
    await expect(calls["humanDesk.observeStep.v1"]({ ...start, observationSeq: 1 })).rejects.toMatchObject({
      code: "invalid_request",
    });
    expect(await asOwner("select * from public.step_observations where step_id=$1", [start.stepId])).toStrictEqual([]);
  });

  it("only stored proof for the pinned target closes a waiting step", async () => {
    const { handlers, create, request, install, reader, asOwner } = await desk();
    const calls = handlers();
    expect(await calls["humanDesk.requestStep.v1"](request())).toStrictEqual({
      refused: true,
      reason: "invalid_parameters",
    });
    await install();
    const { start, assignmentId } = await create();
    const { stepId, scope } = start;
    const observe = calls["humanDesk.observeStep.v1"];
    const check = { ...start, observationSeq: 1 };
    const proof = await observe(check);
    if (!(proof.variant === "met")) expect.unreachable();
    const { observedAt, evidenceRef } = proof;
    const close = calls["humanDesk.recordStep.v1"];
    const header = { ...start, workflowId: `hs/${stepId}`, effectSeq: 1 };
    const done = (ref: string) =>
      close({
        ...header,
        outcome: {
          variant: "done",
          stepId,
          verificationEvidenceRef: { kind: "observation", stepId, evidenceRef: ref, result: "met", observedAt },
          observationHistory: { lastSeq: 1, count: 1 },
          reportHistory: { lastSeq: 0, count: 0 },
        },
      });
    const refused = { code: "UNVERIFIED_CLOSING_EVIDENCE" };
    await expect(done("invented")).rejects.toMatchObject(refused);
    reader.repoId = "another";
    await expect(handlers()["humanDesk.observeStep.v1"]({ ...check, observationSeq: 2 })).rejects.toMatchObject({
      code: "invalid_request",
    });
    reader.repoId = "shop";
    const withdraw = calls["humanDesk.withdrawWaiter.v1"];
    const signal = { stepId, projectId: scope.projectId, assignmentId };
    await expect(withdraw({ ...signal, assignmentId: request().assignmentId })).rejects.toMatchObject({
      code: "invalid_request",
    });
    const cancelled = { ...header, outcome: { variant: "cancelled", reason: "item_cancelled", stepId } } as const;
    await expect(close(cancelled)).rejects.toMatchObject({ code: "invalid_request" });
    await withdraw(signal);
    await expect(done(evidenceRef)).rejects.toMatchObject(refused);
    const receipt = await close(cancelled);
    if (receipt.notifiedWaiters !== 0) expect.unreachable();
    expect(await close(cancelled)).toStrictEqual(receipt);
    expect(await observe(check)).toStrictEqual(proof);
    if ((await asOwner("select * from public.outbox where kind=1")).length !== 0) expect.unreachable();
  });

  it("the child resumes its wait on another worker and closes once after a changed diagnosis", async () => {
    const changed: StepObservation = { variant: "unmet", diagnosis: [{ code: "oauth_token_rejected" }] };
    const { handlers, create, install, asOwner } = await desk(met, denied, changed, changed, changed, changed, met);
    await install();
    const env = await TestWorkflowEnvironment.createTimeSkipping();
    environments.push(env);
    const taskQueue = "control";
    const workflowBundle = await bundleWorkflowCode({
      logger: temporalLog,
      workflowsPath: fileURLToPath(new URL("../src/workflows/index.ts", import.meta.url)),
    });
    const worker = async (activities: ReturnType<typeof handlers>) =>
      Worker.create({ maxCachedWorkflows: 0, taskQueue, activities, workflowBundle, connection: env.nativeConnection });
    const start = async () => {
      const { start, assignmentId } = await create();
      const handle = await env.client.workflow.start("humanDesk.HumanStepWorkflow.v1", {
        workflowId: `hs/${start.stepId}`,
        taskQueue,
        args: [start],
        workflowExecutionTimeout: "2h",
      });
      return { handle, stepId: start.stepId, assignmentId };
    };
    const notices = async (id: string) =>
      (
        await asOwner("select notice->>'notice' as kind from public.step_notices where step_id=$1 order by sequence", [
          id,
        ])
      ).map((n) => n.kind);
    const ready = Promise.withResolvers<void>();
    const calls = handlers();
    const first = await worker({
      ...calls,
      "humanDesk.progressStep.v1": async (input) => {
        const receipt = await calls["humanDesk.progressStep.v1"](input);
        ready.resolve();
        return receipt;
      },
    });
    const waiting = await first.runUntil(async () => {
      const early = await start();
      await early.handle.result();
      expect(await notices(early.stepId)).toStrictEqual(["outcome"]);
      const waiting = await start();
      const timeout = setTimeout(() => ready.reject(new Error("No step progress")), 30_000);
      await ready.promise.finally(() => clearTimeout(timeout));
      // Finish the activity and arm the timer before handing over the queue.
      await waiting.handle.query("__temporal_workflow_metadata");
      return waiting;
    });
    const { stepId, assignmentId, handle } = waiting;
    const [row] = await asOwner(
      "select state,progress->>'nextCheckAt' as deadline,setup->'instructions'->>'goal' as goal,waiter from public.human_steps where step_id=$1",
      [stepId],
    );
    if (row?.state !== "with_human") expect.unreachable();
    if (row?.waiter !== "waiting") expect.unreachable();
    if (!(row?.deadline && row.goal === "Read example/shop")) expect.unreachable();
    await (await worker(handlers())).runUntil(async () => {
      await handle.result();
      const cancelled = await create();
      const workflowId = `hs/${cancelled.start.stepId}`;
      const child = await env.client.workflow.signalWithStart("humanDesk.HumanStepWorkflow.v1", {
        workflowId,
        taskQueue,
        args: [cancelled.start],
        signal: "humanDesk.stepWithdrawn.v1",
        signalArgs: [
          {
            projectId: cancelled.start.scope.projectId,
            stepId: cancelled.start.stepId,
            assignmentId: cancelled.assignmentId,
          },
        ],
      });
      expect(await child.result()).toStrictEqual({
        variant: "cancelled",
        reason: "item_cancelled",
        stepId: cancelled.start.stepId,
      });
    });
    expect(await notices(stepId)).toStrictEqual(["instructions", "reminder", "diagnosis", "reminder", "outcome"]);
    const reminders = await asOwner(
      "select notice#>>'{observation,diagnosis,0,code}' as code from public.step_notices where step_id=$1 and notice->>'notice'='reminder' order by sequence",
      [stepId],
    );
    expect(reminders.map((row) => row.code)).toStrictEqual(["missing_permission", "oauth_token_rejected"]);
    const signals = await asOwner(
      "select payload->'outcome'->>'variant' as result from public.outbox where kind=1 and payload->>'assignmentId'=$1",
      [assignmentId],
    );
    if (signals.length !== 1) expect.unreachable();
    if (signals[0]?.result !== "done") expect.unreachable();
    if ((await asOwner("select * from public.fact_feed where aggregate_id=$1", [stepId])).length !== 1)
      expect.unreachable();
  });
});
