import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  type HumanStepRequest,
  registerActivities,
  type StepObservation,
  validateHumanStepRequest,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { ok } from "@acharapakha/factory-contracts/kernel";
import { openProject } from "@acharapakha/factory-platform-db/live-run";
import { temporalLog } from "@acharapakha/factory-testkit/temporal-log";
import { TestWorkflowEnvironment } from "@temporalio/testing";
import { bundleWorkflowCode, Worker } from "@temporalio/worker";
import { type StepOptions, stepActivities } from "../src/activities/index.ts";

const met: StepObservation = { variant: "met", checks: [{ name: "repository_read", passed: true }] };
const denied: StepObservation = { variant: "unmet", diagnosis: [{ code: "missing_permission" }] };

async function desk(t: TestContext, ...answers: StepObservation[]) {
  const { projectId, context, actor, asOwner } = await openProject(t);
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
    assert.ok(validateHumanStepRequest(input));
    return input;
  }
  async function create() {
    const input = request();
    const open = handlers()["humanDesk.requestStep.v1"];
    const result = await open(input);
    assert.ok("stepId" in result, JSON.stringify(result));
    assert.deepEqual(await open(input), result);
    const { assignmentId } = input;
    const { itemId } = input.scope;
    assert.ok(itemId);
    return { start: { scope: { projectId, itemId, assignmentId }, stepId: result.stepId }, assignmentId };
  }
  return { handlers, create, request, asOwner, install: () => grant(instance), reader };
}

test("a request without the child assignment does not reserve the item", async (t) => {
  const { handlers, request, install } = await desk(t);
  await install();
  const open = handlers()["humanDesk.requestStep.v1"];
  const input = request();
  const missing = { ...request(), scope: { ...input.scope } };
  delete missing.scope.assignmentId;
  assert.deepEqual(await open(missing), { refused: true, reason: "invalid_parameters" });
  assert.ok("stepId" in (await open(input)));
});

test("only a request for read access to the repository opens a step", async (t) => {
  const { handlers, request, install } = await desk(t);
  await install();
  const input = request();
  assert.ok(input.origin.variant === "missing_credential");
  const other = { ...input, origin: { ...input.origin, effectClass: "repository_write" } };
  assert.deepEqual(await handlers()["humanDesk.requestStep.v1"](other), { refused: true, reason: "unsupported_step" });
});

test("an ended item cannot open a step", async (t) => {
  const { handlers, request, install, asOwner } = await desk(t);
  await install();
  const input = request();
  await asOwner("insert into public.items_projection values ($1,$2,'task','cancelled',0,'{}',null,'[]',1,'origin')", [
    input.scope.projectId,
    input.scope.itemId,
  ]);
  assert.deepEqual(await handlers()["humanDesk.requestStep.v1"](input), {
    refused: true,
    reason: "invalid_parameters",
  });
});

test("scanner findings refuse setup and withhold proof of access", async (t) => {
  const { handlers, request, install, create } = await desk(t);
  await install();
  const calls = handlers({
    scan: async () => ok([{ kind: "rule", rule: "test", startLine: 1, startColumn: 1, endLine: 1, endColumn: 2 }]),
  });
  assert.deepEqual(await calls["humanDesk.requestStep.v1"](request()), { refused: true, reason: "secret_detected" });
  const { start } = await create();
  const result = await calls["humanDesk.observeStep.v1"]({ ...start, observationSeq: 1 });
  assert.ok(result.variant === "unavailable" && result.cause === "unsafe_response");
});

test("a withdrawal during a check prevents storing its result", async (t) => {
  const { handlers, create, install, reader, asOwner } = await desk(t);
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
  await assert.rejects(calls["humanDesk.observeStep.v1"]({ ...start, observationSeq: 1 }), { code: "invalid_request" });
  assert.deepEqual(await asOwner("select * from public.step_observations where step_id=$1", [start.stepId]), []);
});

test("only stored proof for the pinned target closes a waiting step", async (t) => {
  const { handlers, create, request, install, reader, asOwner } = await desk(t);
  const calls = handlers();
  assert.deepEqual(await calls["humanDesk.requestStep.v1"](request()), { refused: true, reason: "invalid_parameters" });
  await install();
  const { start, assignmentId } = await create();
  const { stepId, scope } = start;
  const observe = calls["humanDesk.observeStep.v1"];
  const check = { ...start, observationSeq: 1 };
  const proof = await observe(check);
  assert.ok(proof.variant === "met");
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
  await assert.rejects(done("invented"), refused);
  reader.repoId = "another";
  await assert.rejects(handlers()["humanDesk.observeStep.v1"]({ ...check, observationSeq: 2 }), {
    code: "invalid_request",
  });
  reader.repoId = "shop";
  const withdraw = calls["humanDesk.withdrawWaiter.v1"];
  const signal = { stepId, projectId: scope.projectId, assignmentId };
  await assert.rejects(withdraw({ ...signal, assignmentId: request().assignmentId }), { code: "invalid_request" });
  const cancelled = { ...header, outcome: { variant: "cancelled", reason: "item_cancelled", stepId } } as const;
  await assert.rejects(close(cancelled), { code: "invalid_request" });
  await withdraw(signal);
  await assert.rejects(done(evidenceRef), refused);
  const receipt = await close(cancelled);
  assert.equal(receipt.notifiedWaiters, 0);
  assert.deepEqual(await close(cancelled), receipt);
  assert.deepEqual(await observe(check), proof);
  assert.equal((await asOwner("select * from public.outbox where kind=1")).length, 0);
});

test("the child resumes its wait on another worker and closes once after a changed diagnosis", async (t) => {
  const changed: StepObservation = { variant: "unmet", diagnosis: [{ code: "oauth_token_rejected" }] };
  const { handlers, create, install, asOwner } = await desk(t, met, denied, changed, changed, changed, changed, met);
  await install();
  const env = await TestWorkflowEnvironment.createTimeSkipping();
  t.after(() => env.teardown());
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
    assert.deepEqual(await notices(early.stepId), ["outcome"]);
    const waiting = await start();
    const timeout = setTimeout(() => ready.reject(new Error("No step progress")), 30_000);
    await ready.promise.finally(() => clearTimeout(timeout));
    // Finish the activity and arm the timer before handing over the queue.
    await waiting.handle.query("__stack_trace");
    return waiting;
  });
  const { stepId, assignmentId, handle } = waiting;
  const [row] = await asOwner(
    "select state,progress->>'nextCheckAt' as deadline,setup->'instructions'->>'goal' as goal,waiter from public.human_steps where step_id=$1",
    [stepId],
  );
  assert.equal(row?.state, "with_human");
  assert.equal(row?.waiter, "waiting");
  assert.ok(row?.deadline && row.goal === "Read example/shop");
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
    assert.deepEqual(await child.result(), {
      variant: "cancelled",
      reason: "item_cancelled",
      stepId: cancelled.start.stepId,
    });
  });
  assert.deepEqual(await notices(stepId), ["instructions", "reminder", "diagnosis", "reminder", "outcome"]);
  const reminders = await asOwner(
    "select notice#>>'{observation,diagnosis,0,code}' as code from public.step_notices where step_id=$1 and notice->>'notice'='reminder' order by sequence",
    [stepId],
  );
  assert.deepEqual(
    reminders.map((row) => row.code),
    ["missing_permission", "oauth_token_rejected"],
  );
  const signals = await asOwner(
    "select payload->'outcome'->>'variant' as result from public.outbox where kind=1 and payload->>'assignmentId'=$1",
    [assignmentId],
  );
  assert.equal(signals.length, 1);
  assert.equal(signals[0]?.result, "done");
  assert.equal((await asOwner("select * from public.fact_feed where aggregate_id=$1", [stepId])).length, 1);
});
