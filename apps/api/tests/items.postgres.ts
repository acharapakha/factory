// Items over HTTP on PostgreSQL. Run by packages/platform-db/tests/postgres.sh.
import assert from "node:assert/strict";
import { execFile, execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { chmodSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { githubReadGuide } from "@acharapakha/factory-connectors/github";
import {
  type ItemId,
  type Message,
  registerActivities,
  type TransitionRecordRequest,
  validateAssignmentId,
  validateCommandId,
  validateItemId,
  validateRunId,
} from "@acharapakha/factory-contracts";
import { canonicalJson, digest } from "@acharapakha/factory-contracts/digest";
import { ApiError, createClient } from "@acharapakha/factory-contracts/sdk";
import { stepActivities } from "@acharapakha/factory-features/human-desk/activities";
import { whyOwnWorkTypeCannotRun } from "@acharapakha/factory-features/intake/api";
import { loadOwnWorkTypes } from "@acharapakha/factory-platform/own";
import { loadPacks } from "@acharapakha/factory-platform/packs";
import {
  admitCapacitySlot,
  fenceAttempt,
  hasOpenItems,
  type RelayTargets,
  readAdmission,
  readItemIntake,
  readRunState,
  readTogether,
  recordAdmission,
  recordCapacityPool,
  recordItemManifest,
  recordItemTransition,
  recordRunTransition,
  recordRuntimeRelease,
  recordStageRuntime,
  recordTurnUsage,
  recoverStageTurns,
  relayOnce,
  reserveTurn,
  revokeRuntimeRelease,
  takeStageTurn,
} from "@acharapakha/factory-platform-db";
import { clean, now, openProject, startRun } from "@acharapakha/factory-platform-db/live-run";
import { aFence, aLogicalTurn, aRelease, testRunRules } from "@acharapakha/factory-testkit";
import { operatorClient } from "@acharapakha/factory-testkit/postgres";
import { chatOf, principal } from "./fixtures/client-sessions.ts";
import { callHandlers } from "./fixtures/handlers.ts";
import { ownSpendOnly, workPages } from "./fixtures/read-pages.ts";
import { boot, waiting } from "./fixtures/readiness.ts";
import "@acharapakha/factory-testkit/leftovers";

async function setup(t: TestContext, { defaultWorkType = "ticket_without_validation", scan = false, env = {} } = {}) {
  const project = await openProject(t);
  const { projectId, asOwner, context } = project;
  const { shippedPacks } = await loadPacks();
  const release = aRelease({ profiles: ["profile"] });
  release.manifest.components = release.manifest.components.map((component) => {
    const pack = shippedPacks.find(({ packId }) => component.kind === "work_type_pack" && packId === component.family);
    return pack ? { ...component, digest: pack.digest, version: pack.version } : component;
  });
  await recordRuntimeRelease(context, { workflowId: "setup", effectSeq: 0 }, release);
  for (const [who, right] of [
    ["owner", 1],
    ["member", 2],
  ] as const) {
    const { instanceId, kind, actorId } = principal(`${who}-${projectId}`).actor;
    const key = digest({ instanceId, kind, actorId }).slice(7);
    await asOwner("insert into public.principals values (decode($1,'hex'),1,1)", [key]);
    await asOwner("insert into public.project_grants values (decode($1,'hex'),$2,$3,1,1)", [key, projectId, right]);
  }

  // The operations are the app's own, so they run as in the service: in their own process.
  const code = `
    import { operatorClient } from "@acharapakha/factory-testkit/postgres";
    import { openRepositories } from "@acharapakha/factory-platform-db";
    import { admissionBindings } from "./src/bindings/admission.ts";
    import { chatReach } from "./src/bindings/chat-login.ts";
    import { commandBindings } from "./src/bindings/commands.ts";
    import { startHttp } from "./src/bindings/http.ts";
    import { intakeBindings } from "./src/bindings/intake.ts";
    import { servedProjects } from "./src/bindings/items.ts";
    import { projectReadiness } from "./src/bindings/readiness.ts";
    import { resultBindings } from "./src/bindings/result.ts";
    import { spendBindings } from "./src/bindings/spend.ts";
    import { stepBindings } from "./src/bindings/steps.ts";
    import { talkBindings } from "./src/bindings/talk.ts";
    import { ticketBindings } from "./src/bindings/tickets.ts";
    import { timingBindings } from "./src/bindings/timing.ts";
    import { workBindings } from "./src/bindings/work.ts";
    import { principal } from "./tests/fixtures/client-sessions.ts";
    import { clientAuth, itemSource } from "./tests/fixtures/items-service.ts";
    const { FACTORY_APP_PASSWORD, POSTGRES_PORT, PROJECT, WORK_TYPE } = process.env;
    const database = chatReach(openRepositories({
      host: "127.0.0.1", port: Number(POSTGRES_PORT), database: "factory", max: 4,
      password: { revealText: () => FACTORY_APP_PASSWORD }, ready: { open: true },
    }), async () => principal("owner-" + PROJECT).actor);
    const { served, ready } = projectReadiness(process.env);
    const db = servedProjects(database, served);
    const source = await itemSource(PROJECT, WORK_TYPE, process.env.FACTORY_OWN_ROOT);
    let resultFault;
    process.on("message", (request) => {
      if (request !== "tracker-reads") resultFault = request;
      process.send([...source.asked.values()].reduce((total, count) => total + count, 0));
    });
    const results = JSON.parse(process.env.RESULT);
    if (process.env.ARCHIVE_ON_READ) {
      const read = source.reader.getIssue;
      source.reader.getIssue = async (ref) => {
        const operator = await operatorClient();
        try {
          await operator.query("update public.projects set lifecycle=4 where id=$1", [PROJECT]);
        } finally {
          await operator.end();
        }
        return read(ref);
      };
    }
    const checks = ${scan} && {protectedValues:["protected-command"], scanner:{
      async scan(bytes) {
        const lines = Buffer.from(bytes).toString().split("\\n");
        if (lines.includes("A question") && resultFault) {
          if (resultFault === "withhold") return {ok:true,value:[{kind:"rule"}]};
          return {ok:false,error:{kind:resultFault}};
        }
        if (lines.includes("new pattern")) return {ok:true,value:[{kind:"rule"}]};
        return lines.filter((line) => line === "pause").length === 1
          ? {ok:false,error:{kind:"timeout",limitMs:10}}
          : {ok:true,value:lines.includes("pattern-hit") ? [{kind:"rule"}] : []};
      }
    }};
    const server = await startHttp({
      host: "127.0.0.1", port: 0, visibleProjects: () => [{ projectId: PROJECT, name: "test" }],
      clientAuth: clientAuth(PROJECT), checks,
    }, [
      ...admissionBindings(db, "test"),
      ...intakeBindings({
        db, servingBuild: "test", ready, researchAvailable: true,
        // Simulate removing this setup before EX-10 returns to the preview binding.
        source: async () => source.asked.has("EX-10") ? undefined : source,
      }),
      ...workBindings(db, "test"),
      ...talkBindings(db, "test"),
      ...spendBindings(db),
      ...timingBindings(db),
      ...resultBindings(db, { get: async (_, id) => resultFault === "io"
        ? { ok:false, error:{kind:"io"} }
        : { ok:true, value:Buffer.from(results[id] ?? results.original) } }),
      ...stepBindings(db, "test"),
      ...commandBindings(db),
      ...ticketBindings(db, async () => source),
    ]);
    console.log(server.address().port);
  `;
  const child = spawn(process.execPath, ["--input-type=module", "--eval", code], {
    cwd: new URL("../", import.meta.url),
    env: {
      ...process.env,
      PROJECT: projectId,
      WORK_TYPE: defaultWorkType,
      RESULT: JSON.stringify(resultsOf(projectId)),
      FACTORY_PROJECTS: projectId,
      ...env,
    },
    stdio: ["ignore", "pipe", "inherit", "ipc"],
  });
  const closed = once(child, "close");
  t.after(async () => {
    child.kill("SIGKILL");
    await closed;
  });
  const { stdout } = child;
  assert.ok(stdout);
  const [port]: unknown[] = await Promise.race([once(createInterface({ input: stdout }), "line"), closed]);
  const baseUrl = `http://127.0.0.1:${port}`;
  const client = (who: string, target = projectId) =>
    createClient({
      baseUrl,
      token: `token-${who}`,
      projectId: target,
      onDeprecation: () => {},
    });
  const start = (id: string, ticketRef = "EX-1", as = "owner", workType?: string, expectedRevision?: string) => {
    assert.ok(validateCommandId(id));
    return client(as).submitIntake({
      commandId: id,
      schemaId: "urn:factory:intake:SubmitIntake:1",
      ...(expectedRevision !== undefined && { expectedRevision }),
      payload: { ticketRef, ...(workType !== undefined && { workType }) },
    });
  };
  const control = async (request: string) => {
    const answer = once(child, "message");
    child.send(request);
    const [reads]: unknown[] = await answer;
    assert.ok(typeof reads === "number");
    return reads;
  };
  return {
    ...project,
    baseUrl,
    client,
    release,
    owner: client("owner"),
    member: client("member"),
    stranger: client("stranger"),
    unverified: client("unverified"),
    start,
    trackerReads: () => control("tracker-reads"),
    resultFault: control,
  };
}
const problem = (code: string) => (error: unknown) => error instanceof ApiError && error.problem.code === code;

// Why: a drain must account for starts beyond the first page, even while the relay still has them all.
test("only the owner can drain and reopen admission, and a replay cannot close it again", async (t) => {
  const { projectId, owner, member, unverified, stranger, start, asOwner } = await setup(t, { scan: true });
  const change = (client: typeof owner, id: string, draining: boolean, expectedRevision?: string) => {
    assert.ok(validateCommandId(id));
    return client.drainAdmission({
      commandId: id,
      schemaId: "urn:factory:intake:DrainAdmission:1",
      payload: { draining },
      ...(expectedRevision !== undefined && { expectedRevision }),
    });
  };
  await assert.rejects(stranger.getAdmission(), problem("access_denied"));
  await assert.rejects(change(member, "close", true), problem("access_denied"));
  await assert.rejects(change(unverified, "close", true), problem("access_denied"));
  await assert.rejects(change(owner, "protected-command", true), problem("quarantined"));
  await assert.rejects(change(owner, "close", true, "0"), problem("invalid_request"));

  await asOwner(
    "insert into public.admission_policy (project_id,mode,max_open,revision,draining) values ($1,'manual',30,1,false)",
    [projectId],
  );
  const ids: string[] = [];
  for (let i = 0; i < 30; i++) {
    const item = (await start(`start-${i}`, `EX-${100 + i}`)).resultingRef;
    assert.ok(item?.kind === "item");
    ids.push(item.id);
  }
  const receipt = await change(owner, "close", true);
  assert.equal(receipt.resultingRef?.revision, "2");
  assert.deepEqual(await owner.getCommand("close"), receipt);
  await assert.rejects(change(owner, "close", false), problem("IDEMPOTENCY_CONFLICT"));
  const admission = await member.getAdmission();
  assert.deepEqual(admission.activeItemIds.toSorted(), ids.toSorted());
  const policy = { projectId, mode: "manual", maxOpen: 30, activeItemIds: admission.activeItemIds };
  assert.deepEqual(admission, { ...policy, draining: true, revision: 2 });
  assert.deepEqual((await start("later")).decline?.recovery, { variant: "ref", recoveryRef: "admission_draining" });
  await assert.rejects(change(member, "abort", false), problem("access_denied"));
  await change(owner, "abort", false);
  assert.deepEqual(await change(owner, "close", true), receipt);
  assert.deepEqual(await owner.getAdmission(), { ...policy, draining: false, revision: 3 });
});

// Why: this command lets the factory start tickets without the owner, so nobody else may give it.
test("only the owner switches automatic starts on, sets how many may be open and switches them off", async (t) => {
  const { projectId, owner, member, unverified, client } = await setup(t, { scan: true });
  const set = (who: typeof owner, id: string, mode: "manual" | "auto", maxOpen: number) => {
    assert.ok(validateCommandId(id));
    return who.setAdmission({
      commandId: id,
      schemaId: "urn:factory:intake:SetAdmission:1",
      payload: { mode, maxOpen },
    });
  };
  for (const other of [member, unverified, client("chat")])
    await assert.rejects(set(other, "on", "auto", 3), problem("access_denied"));
  // This login is withdrawn while its request is under way.
  await assert.rejects(set(client("leaving"), "on", "auto", 3), problem("unauthenticated"));
  const policy = { projectId, draining: false, activeItemIds: [] };
  assert.deepEqual(await owner.getAdmission(), { ...policy, mode: "manual", maxOpen: 1, revision: 0 });

  const receipt = await set(owner, "on", "auto", 3);
  assert.equal(receipt.disposition, "applied");
  assert.deepEqual(await member.getAdmission(), { ...policy, mode: "auto", maxOpen: 3, revision: 1 });
  await set(owner, "off", "manual", 3);
  // A repeat gives the first receipt and doesn't switch it on again.
  assert.deepEqual(await set(owner, "on", "auto", 3), receipt);
  assert.deepEqual(await owner.getAdmission(), { ...policy, mode: "manual", maxOpen: 3, revision: 2 });
});

async function waitingStep(t: TestContext, bindingRef?: string) {
  const project = await setup(t, { scan: true });
  const { start, projectId, context, asOwner, actor, baseUrl } = project;
  let restored = false;
  const itemId = (await start("first")).resultingRef?.id;
  assert.ok(validateItemId(itemId));
  const instance = "00000000-0000-4000-8000-000000000000";
  const key = digest({ ...principal(`owner-${projectId}`).actor }).slice(7);
  await asOwner("insert into public.projects values ($1,3,2,1) on conflict do nothing", [instance]);
  await asOwner("insert into public.project_grants values (decode($1,'hex'),$2,1,1,1)", [key, instance]);
  const guide = githubReadGuide(
    { hostname: "github.com", account: "reader", repo: { owner: "example", name: "shop" } },
    {
      exec: async () => "test",
      transport: async ({ url }) =>
        url.endsWith("/user")
          ? Response.json({ login: "reader" })
          : restored
            ? Response.json({ full_name: "example/shop", permissions: { pull: true } })
            : new Response(null, { status: 404 }),
    },
  );
  assert.ok(guide);
  if (bindingRef) guide.binding.bindingRef = bindingRef;
  const desk = registerActivities(
    stepActivities({
      context,
      service: actor,
      build: "test",
      scanner: { scan: async () => ({ ok: true, value: [] }) },
      reader: { ...guide, repoId: "repo-1", setupDigest: digest(["setup"]), reminders: ["1h"] },
    }),
  );
  const assignmentId = "waiting";
  const commandId = "access";
  assert.ok(validateAssignmentId(assignmentId) && validateCommandId(commandId));
  const scope = { projectId, itemId, assignmentId };
  const created = await desk["humanDesk.requestStep.v1"]({
    commandId,
    scope,
    assignmentId,
    origin: {
      variant: "missing_credential",
      bindingRef: "repository_read",
      effectClass: "repository_read",
      reason: "binding_failing",
    },
  });
  assert.ok("stepId" in created);
  const { stepId } = created;
  const observation = await desk["humanDesk.observeStep.v1"]({ scope, stepId, observationSeq: 1 });
  await desk["humanDesk.notifyStep.v1"]({ scope, stepId, notice: "instructions", noticeSeq: 1, observation });
  await desk["humanDesk.progressStep.v1"]({
    scope,
    stepId,
    workflowId: `hs/${stepId}`,
    effectSeq: 1,
    state: "with_human",
    nextCheckAt: now,
  });
  const cli = async (who: string, ...args: string[]) =>
    (
      await promisify(execFile)(
        process.execPath,
        [fileURLToPath(new URL("../../cli/src/main.ts", import.meta.url)), "--project", projectId, ...args],
        {
          env: {
            FACTORY_API_URL: baseUrl,
            FACTORY_TOKEN: `token-${who}`,
            FACTORY_STATE_DIR: process.env.FACTORY_SECRETS_ROOT,
          },
          timeout: 10000,
        },
      )
    ).stdout;
  const report = (commandId: string, expectedRevision: string, outcome: "done" | "failed" | "unsure") => {
    assert.ok(validateCommandId(commandId));
    return {
      commandId,
      expectedRevision,
      schemaId: "urn:factory:human-desk:HumanReportRequest:1",
      payload: { commandId, outcome },
    } as const;
  };
  return {
    ...project,
    cli,
    desk,
    stepId,
    scope,
    itemId,
    report,
    restore: () => {
      restored = true;
    },
  };
}

// Only the assignee may read the stored guide. The terminal must give a way forward while no task exists.
test("a private repository denial reaches the owner through steps and text status", async (t) => {
  const { owner, member, projectId, asOwner, stepId, itemId, cli } = await waitingStep(t);
  assert.deepEqual(await asOwner("select step_id from public.human_steps where setup ? 'ownerId'"), []);
  const view = await owner.getHumanStepDetails(stepId);
  assert.deepEqual(view.view, await owner.getHumanStep(stepId));
  assert.deepEqual([view.revision, view.latestNotice?.notice, view.view.nextCheckAt], ["2", "instructions", now]);
  assert.deepEqual(
    (await owner.listHumanSteps({ itemId })).items.map((s) => s.stepId),
    [stepId],
  );
  const other = "another";
  assert.ok(validateItemId(other));
  assert.deepEqual((await owner.listHumanSteps({ itemId: other })).items, []);
  await assert.rejects(member.getHumanStepDetails(stepId), problem("access_denied"));
  await assert.rejects(member.getHumanStep(stepId), problem("access_denied"));
  // A chat of the owner reads the owner's step, and the terminal offers it no report.
  assert.match(await cli("chat", "steps", "show", stepId), /gh auth login/);
  assert.doesNotMatch(await cli("chat", "steps", "show", stepId), /steps report/);
  await assert.rejects(member.listHumanSteps(), problem("access_denied"));
  assert.match(await cli("member", "status", itemId), /The ticket is accepted\./);
  assert.ok((await cli("owner", "steps", "list")).includes(`--project ${projectId} steps show ${stepId}`));
  for (const text of [await cli("owner", "steps", "show", stepId), await cli("owner", "status", itemId)]) {
    assert.match(text, /gh auth login --hostname github.com --web/);
    assert.match(text, /missing or inaccessible/);
    assert.match(text, /No reply is needed/);
    assert.ok(text.includes(`--project ${projectId} cancel ${itemId}`));
    assert.ok(text.includes(`--project ${projectId} steps report ${stepId} done --revision ${view.revision}`));
    assert.doesNotMatch(text, /check that the factory's worker runs/);
  }
  assert.doesNotMatch(await cli("owner", "status", itemId, "--json"), /github|human_step|gh auth/i);
  // An unreadable step still needs a warning.
  await asOwner(`update public.human_steps set progress='{"nextCheckAt":"invalid"}' where step_id=$1`, [stepId]);
  assert.match(await cli("owner", "status", itemId), /could not check for a step/);
});
// The file may disappear, be replaced, or still describe the previous boot. None should spend a tracker read.
test("only the current private readiness file permits a new start", async (t) => {
  const { env, publish } = boot(t);
  const { start, trackerReads, projectId, owner } = await setup(t, { env });
  const refused = (id: string) => assert.rejects(start(id), problem("access_denied"));
  await refused("missing");
  await assert.rejects(owner.getTicket("EX-1"), problem("access_denied"));
  publish([projectId], crypto.randomUUID());
  await refused("stale");
  publish([crypto.randomUUID()]);
  await refused("elsewhere");
  publish([projectId]);
  chmodSync(env.FACTORY_READINESS_FILE, 0o644);
  await refused("public");
  publish([]);
  writeFileSync(env.FACTORY_READINESS_FILE, "{");
  await refused("invalid");
  publish([], undefined, [projectId]);
  assert.deepEqual((await owner.getTicket("EX-1")).answer, { variant: "refusal", reason: "project_not_ready" });
  assert.deepEqual((await start("early")).decline, {
    code: "unroutable",
    recovery: { variant: "ref", recoveryRef: "project_not_ready" },
  });
  assert.equal(await trackerReads(), 0);
  publish([projectId]);
  const receipt = await start("served");
  assert.equal(receipt.disposition, "applied");
  publish([]);
  assert.deepEqual(await start("served"), receipt);
  assert.deepEqual(await owner.getCommand("served"), receipt);
  assert.equal(await trackerReads(), 1);
});

test("an inactive project keeps its receipts without asking the tracker", async (t) => {
  const { start, trackerReads, projectId, asOwner } = await setup(t);
  const old = await start("closed", "EX-3");
  for (const lifecycle of [3, 4]) {
    await asOwner("update public.projects set lifecycle=$1 where id=$2", [lifecycle, projectId]);
    await assert.rejects(start("inactive"), problem("unroutable"));
    assert.deepEqual(await start("closed", "EX-3"), old);
  }
  assert.equal(await trackerReads(), 1);
});

// Archiving makes even a decline read-only. Both writes must still give the caller an HTTP answer.
for (const ticket of ["EX-1", "EX-3"]) {
  test(`archiving during the tracker read returns unroutable for ${ticket}`, async (t) => {
    const { start, owner } = await setup(t, { env: { ARCHIVE_ON_READ: "1" } });
    await assert.rejects(start("archiving", ticket), problem("unroutable"));
    await assert.rejects(owner.getCommand("archiving"), problem("access_denied"));
  });
}

// Unlike the queue, a preview spends a tracker read and reveals the full text.
test("only the owner in person can preview a ticket", async (t) => {
  const { owner, member, stranger, unverified, trackerReads } = await setup(t);
  for (const client of [member, stranger, unverified])
    await assert.rejects(client.getTicket("EX-1"), problem("access_denied"));
  assert.equal(await trackerReads(), 0);
  assert.deepEqual((await owner.getTicket("EX-3")).answer, { variant: "refusal", reason: "closed_ticket" });
  assert.deepEqual((await owner.getTicket("EX-4")).answer, { variant: "refusal", reason: "timeout" });
});

test("a preview is refused if its project setup was removed during the tracker read", async (t) => {
  const { owner, trackerReads } = await setup(t);
  assert.deepEqual((await owner.getTicket("EX-10")).answer, {
    variant: "refusal",
    reason: "project_changed",
  });
  assert.equal(await trackerReads(), 1);
});

// A stale start must leave the project free, and its receipt must survive later edits.
test("a ticket that changed after it was shown is not started", async (t) => {
  const { owner, start, trackerReads } = await setup(t);
  const { answer } = await owner.getTicket("EX-8");
  assert.ok(answer.variant === "ticket");
  const submit = (revision: string) => start("seen", "EX-8", "owner", undefined, revision);
  const receipt = await submit(answer.revision);
  assert.equal(receipt.disposition, "declined");
  assert.deepEqual(receipt.decline, {
    code: "stale_revision",
    recovery: { variant: "ref", recoveryRef: "ticket_changed" },
  });
  assert.deepEqual((await owner.listWork()).items, []);
  const fresh = (await owner.getTicket("EX-8")).answer;
  assert.ok(fresh.variant === "ticket" && fresh.description === "Edited");
  assert.deepEqual(await submit(answer.revision), receipt);
  await assert.rejects(submit(fresh.revision), problem("IDEMPOTENCY_CONFLICT"));
  assert.equal(await trackerReads(), 3);
  assert.equal((await start("another")).disposition, "applied");
});

// The list title loses the end. Intake must use the full text, also on a retry after a timeout.
test("start stores the shown text after a label change and replays without another read", async (t) => {
  const { owner, start, trackerReads, context } = await setup(t);
  const submit = (revision: string) => start("same", "EX-9", "owner", undefined, revision);
  await assert.rejects(submit("no-digest"), problem("invalid_request"));
  assert.equal(await trackerReads(), 0);
  const { answer } = await owner.getTicket("EX-9");
  assert.ok(answer.variant === "ticket");
  assert.equal(answer.title, "Title".repeat(110));
  assert.deepEqual(answer.comments, ["first", "second"]);
  assert.equal(answer.labels.untrusted, true);
  await assert.rejects(submit(answer.revision), problem("POLICY_STORE_UNAVAILABLE"));
  const receipt = await submit(answer.revision);
  const id = receipt.resultingRef?.id;
  assert.ok(validateItemId(id));
  const stored = await readItemIntake(context, id);
  assert.ok(stored);
  assert.deepEqual(stored.ticket.tracker, { teamId: "team-1", stateId: "state" });
  assert.deepEqual(stored.ticket.objective.labels, answer.labels);
  const { text } = stored.ticket.objective;
  const data: { title: { text: string }; description: { text: string }; comments: { text: string }[] } = JSON.parse(
    text.slice(text.indexOf("\n") + 1),
  );
  assert.deepEqual(
    [data.title.text, data.description.text, data.comments.map((comment) => comment.text)],
    [answer.title, answer.description, answer.comments],
  );
  assert.deepEqual(await submit(answer.revision), receipt);
  assert.equal(await trackerReads(), 3);
});

// Why: an identifier still needs the exact check. A timeout on a reason must leave the command retryable.
test("exact checks cover identifiers and a pattern scan timeout can be retried", async (t) => {
  const { start, owner } = await setup(t, { scan: true });
  await assert.rejects(start("protected-command"), problem("quarantined"));
  await assert.rejects(start("token-owner"), problem("quarantined"));
  const id = (await start("first")).resultingRef?.id;
  assert.ok(validateItemId(id));
  const commandId = "retry";
  assert.ok(validateCommandId(commandId));
  const cancel = (reason?: string) =>
    owner.cancelWork(id, {
      commandId,
      schemaId: "urn:factory:work:CancelWork:1",
      expectedRevision: "0",
      payload: { target: { variant: "item" }, ...(reason && { reason }) },
    });
  await assert.rejects(
    cancel("pause"),
    (error) => error instanceof ApiError && error.problem.code === "scan_timeout" && error.problem.retryable,
  );
  assert.equal((await cancel()).disposition, "accepted");
});

// Knowing the owner's identity is insufficient. A retry from another device must leave the first writer on record.
test("a start records the verified channel with the original actor", async (t) => {
  const { start, asOwner, projectId } = await setup(t);
  await assert.rejects(start("unverified", "EX-1", "unverified"), problem("access_denied"));
  const receipt = await start("first", "EX-1", "phone");
  assert.deepEqual(await start("first"), receipt);
  assert.deepEqual(
    await asOwner(
      `select r.receipt->'actor' as actor, c.channel, c.xmin=r.xmin as together
       from public.command_receipts r join public.command_channels c using (project_id,command_key)
       where r.command_id='first'`,
    ),
    [{ actor: principal(`owner-${projectId}`).actor, channel: "ios", together: true }],
  );
});

// Why: the owner's grant is the authority, and the record must still say that a chat acted, on no verified channel.
test("a chat of the owner starts a ticket in its own name and reads what the owner reads", async (t) => {
  const { client, start, owner, asOwner, projectId } = await setup(t, { scan: true });
  const chat = client("chat");
  const receipt = await start("by-chat", "EX-1", "chat");
  assert.equal(receipt.disposition, "applied");
  assert.deepEqual(await start("by-chat", "EX-1", "chat"), receipt);
  assert.deepEqual(
    await asOwner(
      `select r.receipt->'actor' as actor, c.channel from public.command_receipts r
       left join public.command_channels c using (project_id,command_key) where r.command_id='by-chat'`,
    ),
    [{ actor: chatOf(principal(`owner-${projectId}`)).actor, channel: null }],
  );
  const id = receipt.resultingRef?.id;
  const commandId = "by-chat";
  assert.ok(validateItemId(id) && validateCommandId(commandId));
  assert.deepEqual(await chat.getCommand(commandId), receipt);
  // It is no command of the owner, and the owner's commands are none of its own.
  await assert.rejects(owner.getCommand(commandId), problem("access_denied"));
  for (const read of [
    (who: typeof chat) => who.getWorkStatus(id),
    (who: typeof chat) => who.listWork(),
    (who: typeof chat) => who.getSpend(id, "own"),
    (who: typeof chat) => who.getAdmission(),
    (who: typeof chat) => who.getProjectSpend(),
    (who: typeof chat) => who.getResult(id),
    (who: typeof chat) => who.listHumanSteps(),
  ]) {
    const { asOf: _, ...seen } = { asOf: undefined, ...(await read(chat)) };
    const { asOf: __, ...own } = { asOf: undefined, ...(await read(owner)) };
    assert.deepEqual(seen, own, String(read));
    // Acting for a member opens nothing: only the owner's own grant counts.
    await assert.rejects(read(client("chat-of-member")), problem("access_denied"), String(read));
  }
  assert.equal((await chat.getTicket("EX-2")).answer.variant, "ticket");
  await assert.rejects(start("by-other-chat", "EX-2", "chat-of-member"), problem("access_denied"));
});

// Why: the tracker can take a minute to answer. Whoever withdraws a login meanwhile must not find a ticket started.
test("a login withdrawn while the tracker answers starts nothing", async (t) => {
  const { start, asOwner, trackerReads } = await setup(t);
  await assert.rejects(start("left", "EX-1", "leaving"), problem("unauthenticated"));
  await assert.rejects(start("chat-left", "EX-2", "leaving-chat"), problem("unauthenticated"));
  assert.equal(await trackerReads(), 2);
  assert.deepEqual(await asOwner("select command_id from public.command_receipts"), []);
  assert.deepEqual(await asOwner("select intake_id from public.intakes"), []);
});

// Why: the list of operations is one lock. With it open by mistake, each command must still ask for the owner in person.
test("without the list, a chat's command on work, talk, steps or starts still finds no owner", async (t) => {
  const project = await waitingStep(t);
  const { projectId, stepId, report } = project;
  const caller = principal(`owner-${projectId}`);
  const research = await awaitingDirection(t, project);
  const { itemId, runId } = await startRun(project, "writing", { writing: "b".repeat(40) });
  const target = { variant: "run", runId };
  const steer = { variant: "direct", text: "Do it", target, reviewedThrough: 0 };
  const command = (commandId: string, payload: object) => ({
    commandId,
    schemaId: "urn:factory:test:Command:1",
    expectedRevision: "0",
    payload,
  });
  const direct = research.command("direct");
  const calls: Record<string, readonly [id: string, input: object]> = {
    CancelWork: [itemId, command("cancel", { target: { variant: "item" } })],
    DrainAdmission: [itemId, { ...command("drain", { draining: true }), expectedRevision: undefined }],
    HumanReport: [stepId, report("report", "2", "done")],
    ResumeWork: [itemId, command("resume", { target })],
    SetAdmission: [itemId, { ...command("set", { mode: "auto", maxOpen: 2 }), expectedRevision: undefined }],
    StopWork: [itemId, command("stop", { runId })],
    SubmitDirection: [research.itemId, { ...direct, payload: { ...direct.payload, choice: "decline" } }],
    SubmitSteer: [itemId, command("steer", steer)],
  };
  const call = (who: typeof caller) =>
    callHandlers(
      `import { admissionBindings } from "./src/bindings/admission.ts";
       import { resultBindings } from "./src/bindings/result.ts";
       import { stepBindings } from "./src/bindings/steps.ts";
       import { talkBindings } from "./src/bindings/talk.ts";
       import { workBindings } from "./src/bindings/work.ts";`,
      `[admissionBindings(db, "test"), resultBindings(db, undefined), workBindings(db, "test"),
        talkBindings(db, "test"), stepBindings(db, "test")].flat()`,
      caller.actor,
      Object.entries(calls).map(([operation, [id, input]]) => ({
        caller: who,
        operation,
        input,
        path: { projectId, id },
      })),
    );
  const names = Object.keys(calls);
  const stored = () => project.asOwner("select command_id from public.command_receipts order by 1");
  const before = await stored();
  // Each handler returned nothing: it found no owner.
  assert.deepEqual(
    await call(chatOf(caller)),
    names.map(() => ({})),
  );
  assert.deepEqual(await stored(), before);
  // The same input is good, so it was the caller that was refused.
  const answers = (await call(caller)).map(({ value, code }, index) => [names[index], value?.disposition ?? code]);
  assert.deepEqual(answers, [
    ["CancelWork", "accepted"],
    ["DrainAdmission", "applied"],
    ["HumanReport", "applied"],
    ["ResumeWork", "accepted"],
    ["SetAdmission", "applied"],
    ["StopWork", "accepted"],
    ["SubmitDirection", "applied"],
    ["SubmitSteer", "applied"],
  ]);
});

// Why: this is all the owner sees of a start. Two items for one ticket, or another tenant's item, must not come of it.
test("a ticket starts once, and only its project sees it", async (t) => {
  const { start, owner, stranger } = await setup(t);
  // The tracker gave no answer. That must not settle the command, so its repeat gets one.
  await assert.rejects(start("slow", "EX-4"), problem("POLICY_STORE_UNAVAILABLE"));
  const [one, two] = await Promise.all([start("one"), start("two")]);
  const id = one.resultingRef?.id ?? "";
  assert.match(id, /^item-/);
  assert.equal(two.resultingRef?.id, id);
  assert.deepEqual([one, two].map(({ resultingRef }) => resultingRef?.kind).sort(), ["item", "running_item"]);

  // The tracker would fail a third read of the ticket.
  assert.deepEqual(await start("one"), one);
  await assert.rejects(start("one", "EX-2"), problem("IDEMPOTENCY_CONFLICT"));
  assert.deepEqual(await owner.getCommand("one"), one);

  assert.deepEqual((await start("three", "EX-3")).decline?.recovery, { variant: "ref", recoveryRef: "closed_ticket" });
  assert.deepEqual((await start("four", "EX-2")).decline?.recovery, { variant: "ref", recoveryRef: `open_item:${id}` });

  assert.deepEqual((await start("slow", "EX-4")).decline?.recovery, { variant: "ref", recoveryRef: `open_item:${id}` });

  const status = await owner.getWorkStatus(id);
  assert.deepEqual([status.status, status.revision, status.tasks.variant], ["received", "0", "unknown"]);
  assert.deepEqual((await owner.getResult(id)).result, { variant: "none" });
  await assert.rejects(owner.getResult("item-unknown"), problem("access_denied"));
  // Without a time nobody could tell a start of a moment ago from one that no worker takes up.
  const waited = Date.now() - Date.parse(status.lastTransitionAt ?? "");
  assert.ok(waited >= 0 && waited < 60_000, status.lastTransitionAt);
  for (const hidden of [
    () => stranger.getWorkStatus(id),
    () => stranger.getCommand("one"),
    () => start("five", "EX-1", "stranger"),
    () => owner.getWorkStatus("item-none"),
  ])
    await assert.rejects(hidden, problem("access_denied"));
});

// Why: titles in a tracker can be private, so only those who may see the project get them. The workspace stays unnamed.
test("a member sees the tracker's tickets, and a stranger does not", async (t) => {
  const { member, stranger } = await setup(t);
  const { source, answer } = await member.getTicketQueue();
  assert.deepEqual([source, answer?.list.tickets.map(({ key }) => key)], ["tracker", ["EX-1", "EX-2"]]);
  await assert.rejects(stranger.getTicketQueue({ refresh: "now" }), problem("access_denied"));
});

// Why: the tracker can still call a ticket "to do" that the factory works on, and a person would start it again.
test("a ticket is started as long as its item can do something, whatever the tracker last said", async (t) => {
  const { open, member, asOwner, projectId } = await slotProject(t);
  // Another project has the same tracker and the same tickets.
  const other = await setup(t);
  const statesFor = async (who: typeof member) =>
    (await who.getTicketQueue()).answer?.list.tickets.map(({ key, state }) => `${key} ${state}`);
  /** EX-2 is never started, so whatever happens to EX-1 leaves it as it is. */
  const expect = async (state: string, about?: string) =>
    assert.deepEqual(await statesFor(member), [`EX-1 ${state}`, "EX-2 unstarted"], about);
  await expect("unstarted");
  const { itemId, become } = await open("one", "EX-1");
  // The tracker's answer is still the one from before the start.
  await expect("started");
  assert.deepEqual(await statesFor(other.member), ["EX-1 unstarted", "EX-2 unstarted"]);
  for (const [status, shown] of [
    ["running", "started"],
    ["stopping", "started"],
    ["delivered", "unstarted"],
    ["failed", "unstarted"],
    ["cancelled", "unstarted"],
    ["closed", "unstarted"],
  ] as const) {
    await become(status);
    await expect(shown, status);
  }
  // A tracker rename leaves the original key on the intake.
  await become("running");
  await asOwner(
    `update public.intakes set ticket=jsonb_set(ticket,'{identifier}','"OLD-1"') where project_id=$1 and item_id=$2`,
    [projectId, itemId],
  );
  await expect("started", "a renamed ticket stays in progress");
  // Another tracker can have a ticket with the same source ID.
  await asOwner(
    `update public.intakes set connector_id='tracker:other',
     record=replace(record::text,'"tracker:workspace-1"','"tracker:other"')::jsonb
     where project_id=$1 and item_id=$2`,
    [projectId, itemId],
  );
  await expect("unstarted");
});

// The active route forgets the first visits after a return. Their stage names and times must survive.
test("the owner sees every pass of an item that never reported a checkpoint", async (t) => {
  const { start, owner, member, unverified, client, projectId, context, actor, asOwner } = await setup(t, {
    scan: true,
  });
  const itemId = (await start("one")).resultingRef?.id;
  assert.ok(validateItemId(itemId));
  assert.deepEqual(await owner.getWorkPath(itemId), { projectId, itemId, passes: [] });
  await assert.rejects(owner.getWorkPath("item-unknown"), problem("access_denied"));
  const names = ["implement", "review", "implement"];
  for (const [index, stageId] of names.entries()) {
    const eventId = `move-${index}`;
    const traversalId = `visit-${index}`;
    const causation = { variant: "root", correlationId: "corr" } as const;
    await recordItemTransition(
      context,
      {
        projectId,
        itemId,
        workflowId: `wi/${itemId}`,
        effectSeq: index + 1,
        causation,
        fromState: index ? "running" : "received",
        toState: "running",
        enteredStage: { stageId, traversalId, turnKind: "agent" },
      },
      { enter: { stageId, traversalId }, turnKind: "agent" },
      {
        eventId,
        contexts: [{ kind: "item", id: itemId }],
        labels: clean,
        servingBuild: "test",
        causation,
        provenance: {
          provenanceId: eventId,
          sourceKind: "factory_control",
          producer: actor,
          parentRefs: [],
          observedAt: now,
          labels: clean,
        },
      },
    );
  }
  for (const caller of [member, unverified, client("chat")])
    await assert.rejects(caller.getWorkPath(itemId), problem("access_denied"));
  const path = await owner.getWorkPath(itemId);
  const times = await asOwner(
    "select queued_at,released_at from public.stage_turns where item_id=$1 order by sequence",
    [itemId],
  );
  assert.equal(times.length, names.length);
  assert.deepEqual(
    path.passes,
    times.map(({ queued_at, released_at }, index) => {
      assert.ok(queued_at instanceof Date);
      assert.ok(index === 2 ? released_at === null : released_at instanceof Date);
      return {
        stageId: names[index],
        traversalId: `visit-${index}`,
        startedAt: queued_at.toISOString(),
        endedAt: released_at instanceof Date ? released_at.toISOString() : null,
        checkpoints: [],
      };
    }),
  );
});

// A claim can come long after stage entry. Readers need its own time and must never see the claim ID.
test("delivery order shows the claim and only the project's eligible delivery turns", async (t) => {
  const { projectId, context, actor, owner, member, client, stranger, asOwner } = await setup(t);
  const empty = { projectId, holder: { variant: "none" }, next: { variant: "ordered", itemIds: [] } };
  assert.deepEqual(await owner.getDeliveryOrder(), empty);
  await assert.rejects(stranger.getDeliveryOrder(), problem("access_denied"));
  for (const id of ["first", "agent", "third", "second"]) {
    assert.ok(validateItemId(id));
    const turnKind = id === "agent" ? "agent" : "delivery";
    const enter = { stageId: turnKind === "agent" ? "write" : "publish", traversalId: id };
    const causation = { variant: "root", correlationId: "corr" } as const;
    await recordItemTransition(
      context,
      {
        projectId,
        itemId: id,
        workflowId: `wi/${id}`,
        effectSeq: 1,
        causation,
        fromState: "received",
        toState: "running",
        enteredStage: { ...enter, turnKind },
      },
      { enter, turnKind },
      {
        eventId: id,
        contexts: [{ kind: "item", id }],
        labels: clean,
        servingBuild: "test",
        causation,
        provenance: {
          provenanceId: id,
          sourceKind: "factory_control",
          producer: actor,
          parentRefs: [],
          observedAt: now,
          labels: clean,
        },
      },
    );
  }
  assert.equal(await takeStageTurn(context, { itemId: "first", traversalId: "first", claimId: "private" }), "granted");
  const [claim] = await asOwner("select claimed_at from public.stage_turns where claim_id='private'");
  assert.ok(claim?.claimed_at instanceof Date);
  const holder = { variant: "held", itemId: "first", stageId: "publish", claimedAt: claim.claimed_at.toISOString() };
  const next = { variant: "ordered", itemIds: ["third", "second"] };
  for (const who of [owner, member, client("chat")])
    assert.deepEqual(await who.getDeliveryOrder(), { projectId, holder, next });
  assert.equal(await takeStageTurn(context, { itemId: "third", traversalId: "third", claimId: "other" }), "waiting");
});

// Why: the exact end and the wait for CI are what the owner acts on, and a cancel must reach the workflow as asked.
test("status and reason follow the stored item, and stop, resume and cancel are handed to its workflow", async (t) => {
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
  // The owner sees since when: the time of the last move, not of one before it.
  const [last] = await asOwner(
    "select committed_at as at from public.fact_feed where project_id=$1 and event_id='move-2'",
    [projectId],
  );
  assert.ok(last?.at instanceof Date);
  assert.equal(work.lastTransitionAt, last.at.toISOString());
  assert.deepEqual(await owner.getWorkReason(id), { projectId, itemId: id, ciWaitUntil });

  const [stopId, resumeId, cancelId, runId]: unknown[] = ["stop-1", "resume-1", "cancel-1", "run-1"];
  assert.ok(validateCommandId(stopId) && validateCommandId(resumeId) && validateCommandId(cancelId));
  assert.ok(validateRunId(runId));
  const stopped = await owner.stopWork(id, {
    commandId: stopId,
    schemaId: "urn:factory:work:StopWork:1",
    payload: { runId },
  });
  const resumed = await owner.resumeWork(id, {
    commandId: resumeId,
    schemaId: "urn:factory:work:ResumeWork:1",
    expectedRevision: "2",
    payload: { target: { variant: "run", runId } },
  });
  assert.equal(resumed.disposition, "accepted");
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
  assert.deepEqual(sent("resume")?.payload, {
    variant: "resume",
    commandKey: sent("resume")?.key,
    expectedRevision: "2",
    runId,
    ...common,
  });
  assert.deepEqual(sent("cancel")?.payload, {
    variant: "cancel",
    commandKey: sent("cancel")?.key,
    expectedRevision: "2",
    reasonRef: "owner_cancelled",
    ...common,
  });
  assert.deepEqual(sent("cancel")?.preconditions, { expectedRevision: "2", reason: "not needed any more" });

  // Before its start has arrived, an item has no workflow, and a command would be refused for good.
  const relay = async () => {
    let sent: string | undefined;
    const targets = {
      check: async () => "absent" as const,
      dispatch: async ({ contract }: { contract: string }) => {
        sent = contract;
        return contract.includes("OwnerCommand") ? ("uncertain" as const) : ("delivered" as const);
      },
      inspect: async () => ({ state: "open" }) as const,
      publishWake: async () => {},
    };
    await relayOnce(context, targets, undefined, "dispatch");
    return sent;
  };
  const retryStart = (wait: string) =>
    asOwner(
      "update public.outbox set next_try=now()+$2::interval where project_id=$1 and contract='urn:factory:pipeline:BoundIntakeSignal:1'",
      [projectId, wait],
    );
  await retryStart("1 hour");
  assert.equal(await relay(), undefined);
  await retryStart("0");
  assert.equal(await relay(), "urn:factory:pipeline:BoundIntakeSignal:1");
  assert.equal(await relay(), "urn:factory:pipeline:OwnerCommand:1");

  await move({ fromState: "running", toState: "failed", reasonRef: "ci_wait_exhausted" });
  assert.equal((await owner.getWorkStatus(id)).status, "failed");
  assert.deepEqual(await owner.getWorkReason(id), {
    projectId,
    itemId: id,
    endReason: "ci_wait_exhausted",
  });
});

/** Items whose runs ask for a slot as a run does: it selects its item's runtime first. No slot is there at first. */
/** What an item was admitted with, which its stages need for their runtime. */
function manifestOf(
  { context, projectId }: Pick<Awaited<ReturnType<typeof setup>>, "context" | "projectId">,
  release: ReturnType<typeof aRelease>,
  itemId: ItemId,
  name: string,
) {
  const component = release.manifest.sandboxImage;
  return recordItemManifest(
    context,
    { projectId, itemId, admissionId: `admission-${name}`, workType: "ticket", riskRef: "risk" },
    {
      projectId,
      itemId,
      manifestId: `manifest-${name}`,
      admittedReleaseRef: release.releaseId,
      workflowBuild: { ...component, kind: "workflow_build" },
      pack: { ...component, kind: "work_type_pack" },
      effectiveWorkDefinitionRef: "work",
      contractMajors: {},
      cohort: { variant: "stable" },
      followPolicyRef: "pinned",
      admittedAt: now,
    },
  );
}

async function slotProject(t: TestContext) {
  const project = await setup(t);
  const { context, projectId, asOwner, start, release } = project;
  /** Asks for a slot as an attempt of a run, which may have no item. */
  const slotOf = async (name: string, generation: number) => {
    const { runId, attemptId } = aFence({ runId: `run-${name}`, attemptId: `${name}-${generation}` });
    const attempt = { projectId, runId, variant: "new_attempt", attemptId, requestId: attemptId } as const;
    const fence = await fenceAttempt(context, attempt, testRunRules);
    const { assignmentId } = aLogicalTurn();
    const request = { projectId, requestId: attemptId, runId, assignmentId, fence, profileId: "profile" };
    const admit = () => admitCapacitySlot(context, request, { reservationId: attemptId, grantedAt: now });
    return { runId, attemptId, assignmentId, admit };
  };
  const open = async (name: string, ticket: string) => {
    const itemId = (await start(name, ticket)).resultingRef?.id;
    assert.ok(validateItemId(itemId));
    await manifestOf(project, release, itemId, name);
    const ask = async (generation: number) => {
      const { runId, attemptId, assignmentId, admit } = await slotOf(name, generation);
      await recordStageRuntime(
        context,
        {
          projectId,
          itemId,
          traversalId: "stage",
          itemManifestRef: `manifest-${name}`,
          workflowId: `run/${runId}`,
          effectSeq: generation,
          trigger: { variant: "provision_session", assignmentId, sessionId: attemptId },
        },
        { stageRuntimeRef: `stage-${name}`, settingsSnapshotRef: "settings", pinnedAt: now },
      );
      assert.equal((await admit()).variant, "unavailable");
      return admit;
    };
    /** Its own state comes with its first transition. */
    const become = (status: string) =>
      asOwner(
        `insert into public.items_projection values ($1,$2,'task',$3,0,'{"variant":"stable"}','manifest','[]',1,'origin')
         on conflict (project_id,item_id) do update set status=excluded.status`,
        [projectId, itemId, status],
      );
    const nothing = { projectId, itemId, pullRequest: { variant: "none" } };
    return { itemId, ask, become, nothing, waits: { ...nothing, waitsFor: { kind: "run_slot" } } };
  };
  return { ...project, open, slotOf };
}

// Why: a run that waits for its first slot isn't linked to its item yet. The owner would see an item that does nothing.
test("the progress of an item says that its next run waits for a slot, until it has one or ends", async (t) => {
  const { open, owner, member, stranger, context } = await slotProject(t);
  const { itemId: id, ask, become, nothing, waits } = await open("one", "EX-1");
  assert.deepEqual(await owner.getWorkProgress(id), nothing);
  await ask(1);
  await become("running");
  assert.deepEqual(await owner.getWorkProgress(id), waits);
  assert.deepEqual(await member.getWorkProgress(id), waits);
  const admit = await ask(2);
  assert.deepEqual(await owner.getWorkProgress(id), waits);
  await recordCapacityPool(context, {
    poolId: "pool",
    hostId: "host",
    profileId: "profile",
    provider: "local",
    providerAccountRef: "account",
    totalSlots: 1,
    updatedAt: now,
  });
  assert.equal((await admit()).variant, "granted");
  // The request of the first attempt is still stored. Nobody waits for it any more.
  assert.deepEqual(await owner.getWorkProgress(id), nothing);
  for (const hidden of [stranger.getWorkProgress(id), owner.getWorkProgress("item-none")])
    await assert.rejects(hidden, problem("access_denied"));
});

// Why: a run that breaks while storage is away can neither give its slot back nor store its end. The host has one slot, so
// every other ticket would wait for it for ever. While the item is still there, the run may be, too.
for (const over of ["ends", "goes on to another stage"] as const)
  test(`a broken run loses its slot once its item ${over}, and not before`, async (t) => {
    const { open, slotOf, context, projectId, asOwner } = await slotProject(t);
    const one = await open("one", "EX-1");
    const admit = await one.ask(1);
    // A project has one open item at a time, so the next run has none here.
    const { admit: next } = await slotOf("next", 1);
    await recordCapacityPool(context, {
      poolId: "pool",
      hostId: "host",
      profileId: "profile",
      provider: "local",
      providerAccountRef: "account",
      totalSlots: 1,
      updatedAt: now,
    });
    const at = (traversalId: string) =>
      asOwner("update public.items_projection set route=$3 where project_id=$1 and item_id=$2", [
        projectId,
        one.itemId,
        JSON.stringify([{ stageId: "review", traversalId }]),
      ]);
    await one.become("running");
    await at("stage");
    assert.equal((await admit()).variant, "granted");
    for (const status of ["running", "stopping"]) {
      await one.become(status);
      assert.deepEqual(await next(), { variant: "unavailable", reason: "no_slot", heldBy: ["run-one"] });
    }
    await (over === "ends" ? one.become("failed") : at("next-stage"));
    if (over === "ends") {
      await asOwner(
        "insert into public.stage_turns values ($1,$2,'stage','agent',1,false,true,now(),'claim',now(),null)",
        [projectId, one.itemId],
      );
      assert.deepEqual(await next(), { variant: "unavailable", reason: "no_slot", heldBy: ["run-one"] });
      await asOwner("update public.stage_turns set active=false,released_at=now() where item_id=$1", [one.itemId]);
    }
    assert.equal((await next()).variant, "granted");
  });

// Why: a run stores its end before its host is clean. A parallel task of the item must not start beside what it left.
test("a run that ended without giving its slot back keeps it also from the next run of its item", async (t) => {
  const { open, slotOf, context, projectId, asOwner } = await slotProject(t);
  const one = await open("one", "EX-1");
  const admit = await one.ask(1);
  const pool = { poolId: "pool", hostId: "host", profileId: "profile", provider: "local" };
  await recordCapacityPool(context, { ...pool, providerAccountRef: "account", totalSlots: 1, updatedAt: now });
  await one.become("running");
  await asOwner("update public.items_projection set route=$3 where project_id=$1 and item_id=$2", [
    projectId,
    one.itemId,
    JSON.stringify([{ stageId: "build", traversalId: "stage" }]),
  ]);
  await asOwner("insert into public.stage_turns values ($1,$2,'stage','agent',1,false,true,now(),'claim',now(),null)", [
    projectId,
    one.itemId,
  ]);
  assert.equal((await admit()).variant, "granted");
  const again = await slotOf("again", 1);
  const stageRuntimeRef = "stage-one";
  await recordStageRuntime(
    context,
    {
      projectId,
      itemId: one.itemId,
      traversalId: "stage",
      itemManifestRef: "manifest-one",
      workflowId: `run/${again.runId}`,
      effectSeq: 1,
      trigger: { variant: "provision_session", assignmentId: again.assignmentId, sessionId: again.attemptId },
    },
    { stageRuntimeRef, settingsSnapshotRef: "settings", pinnedAt: now },
  );
  const taken = { variant: "unavailable", reason: "no_slot", heldBy: ["run-one"] };
  assert.deepEqual(await again.admit(), taken);
  await asOwner(
    `update public.run_fences set run_state='{"tag":"completed","runId":"run-one"}' where project_id=$1 and run_id='run-one'`,
    [projectId],
  );
  assert.deepEqual(await again.admit(), taken);
});

const briefOf = (projectId: string, summary = "A question") => ({
  kind: "brief",
  projectId,
  itemId: "item-brief",
  runId: "run-brief",
  traversalId: "traversal-brief",
  sourceRevision: "a".repeat(40),
  body: { summary, questions: ["Which source?"], directions: ["Trace calls", "Read logs"] },
});

const reportOf = (projectId: string) => ({
  ...briefOf(projectId),
  kind: "report",
  runId: "run-report",
  traversalId: "traversal-report",
  body: {
    findings: "Two readers",
    references: [{ path: "notes", line: 1 }],
    unverified: "Order",
    recommendations: "Measure",
    followUps: "Time both",
  },
});

const withheld = ["protected-command", "token-owner", "new pattern", "pause"];
function resultsOf(projectId: string) {
  const report = reportOf(projectId);
  const results: Record<string, string> = {
    [digest(report)]: canonicalJson(report),
    original: canonicalJson(briefOf(projectId)),
  };
  for (const summary of withheld) {
    const brief = briefOf(projectId, summary);
    results[digest(brief)] = canonicalJson(brief);
  }
  return results;
}

// Why: even a valid file in the store must stay private and must belong to this visit.
test("only the verified owner can read a matching research artifact on the active traversal", async (t) => {
  const { owner, member, stranger, unverified, baseUrl, ...project } = await setup(t, { scan: true });
  const { projectId, asOwner } = project;
  const { itemId, runId } = await startRun(project, "brief");
  const read = async () => (await owner.getResult(itemId)).result;
  const labels = { untrusted: true, sensitive: false, uSources: ["agent"], sSources: [] };
  const brief = briefOf(projectId);
  const checkpoint = async (resultDigest: string) =>
    asOwner(
      `update public.turns set reserved=false,checkpoint_id='checkpoint',command_digest=$3,checkpoint=$4
     where project_id=$1 and run_id=$2`,
      [projectId, runId, Buffer.alloc(32), JSON.stringify({ resultDigest, disposition: { labels } })],
    );
  const finish = (tag: string) =>
    asOwner("update public.run_fences set run_state=$3 where project_id=$1 and run_id=$2", [
      projectId,
      runId,
      JSON.stringify({ tag }),
    ]);
  const route = (stageId: string, traversalId: string) =>
    asOwner("update public.items_projection set route=$2 where project_id=$1", [
      projectId,
      JSON.stringify([{ stageId, traversalId }]),
    ]);
  await finish("completed");
  await checkpoint(digest("different"));
  // A sealed bug result is private to the bug route, even when its file is unavailable.
  const workType = (type: string) =>
    asOwner("update public.items_projection set work_type=$2 where project_id=$1", [projectId, type]);
  await workType("bug");
  assert.deepEqual(await read(), { variant: "none" });
  assert.deepEqual((await owner.getResearchResult(itemId)).result, { variant: "none" });
  await workType("research");
  await route("brief", "traversal-brief");
  assert.deepEqual(await read(), { variant: "unavailable" });
  for (const summary of withheld) {
    await checkpoint(digest(briefOf(projectId, summary)));
    assert.deepEqual(await read(), { variant: "unavailable" }, summary);
  }
  const resultDigest = digest(brief);
  await checkpoint(resultDigest);
  assert.deepEqual(await read(), { variant: "brief", brief, labels, resultDigest });
  const response = await fetch(`${baseUrl}/v1/projects/${projectId}/items/${itemId}/result`, {
    headers: { authorization: "Bearer token-owner" },
  });
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), {
    projectId,
    itemId,
    result: { variant: "brief", brief, labels, resultDigest },
  });
  for (const who of [member, stranger, unverified])
    await assert.rejects(who.getResult(itemId), problem("access_denied"));
  for (const tag of ["cancelled", "failed"]) {
    await finish(tag);
    assert.deepEqual(await read(), { variant: "none" });
  }
  await finish("completed");
  await route("brief", "next");
  assert.deepEqual(await read(), { variant: "none" });
  await startRun(project, "replacement", { item: "brief", traversal: "brief" });
  // Starting a run puts its item on a build stage.
  await route("brief", "traversal-brief");
  assert.deepEqual(await read(), { variant: "none" });
});

// Why: runtime selection can be the only trace of a review that failed before assembly.
test("status reports no review when selection never led to a session", async (t) => {
  const project = await slotProject(t);
  const { projectId, context, release, asOwner, owner, slotOf } = project;
  const writer = await startRun(project, "writer");
  const { itemId } = writer;
  await manifestOf(project, release, itemId, "writer");
  const { runId, assignmentId } = await slotOf("review", 1);
  await recordStageRuntime(
    context,
    {
      projectId,
      itemId,
      traversalId: "reading",
      itemManifestRef: "manifest-writer",
      workflowId: `run/${runId}`,
      effectSeq: 1,
      trigger: { variant: "provision_session", assignmentId, sessionId: "review" },
    },
    { stageRuntimeRef: "stage-review", settingsSnapshotRef: "settings", pinnedAt: now },
  );
  const headRevision = "a".repeat(40);
  await asOwner("update public.runs set head_revision=$3 where project_id=$1 and run_id=$2", [
    projectId,
    writer.runId,
    headRevision,
  ]);
  await asOwner(`update public.run_fences set run_state='{"tag":"completed"}' where project_id=$1 and run_id=$2`, [
    projectId,
    writer.runId,
  ]);
  await asOwner("insert into public.change_summaries values ($1,$2,$3,$4,'{}')", [
    projectId,
    itemId,
    headRevision,
    Buffer.alloc(32),
  ]);
  const route = [
    { stageId: "implement", traversalId: "traversal-writer" },
    { stageId: "review", traversalId: "reading" },
    { stageId: "ship", traversalId: "shipping" },
  ];
  await asOwner("update public.items_projection set route=$3 where project_id=$1 and item_id=$2", [
    projectId,
    itemId,
    JSON.stringify(route),
  ]);
  assert.deepEqual((await owner.getWorkReview(itemId)).review, { variant: "none" });
});

// Why: a reviewer that broke keeps its last state. The owner would wait for an answer that never comes.
test("a review is under way only while its item is in that stage", async (t) => {
  const { owner, member, stranger, ...project } = await setup(t);
  const headRevision = "a".repeat(40);
  const { itemId } = await startRun(project, "work");
  assert.deepEqual((await owner.getWorkReview(itemId)).review, { variant: "none" });
  const review = await startRun(project, "review", { item: "work", reviews: headRevision });
  const running = { variant: "running", runId: review.runId, headRevision };
  for (const who of [owner, member]) assert.deepEqual((await who.getWorkReview(itemId)).review, running);
  // An item can end in this stage, too. It stays there, and so does its broken run.
  const become = (status: string) =>
    project.asOwner("update public.items_projection set status=$3 where project_id=$1 and item_id=$2", [
      project.projectId,
      itemId,
      status,
    ]);
  await become("failed");
  assert.deepEqual((await owner.getWorkReview(itemId)).review, { ...running, variant: "unanswered" });
  await become("running");
  assert.deepEqual((await owner.getWorkReview(itemId)).review, running);
  // The item has gone on, and another run of it is no review.
  await startRun(project, "ship", { item: "work" });
  assert.deepEqual((await owner.getWorkReview(itemId)).review, { ...running, variant: "unanswered" });
  for (const hidden of [stranger.getWorkReview(itemId), owner.getWorkReview("item-none")])
    await assert.rejects(hidden, problem("access_denied"));
});

test("status retains the run identities of a finished item across profile changes", async (t) => {
  const { owner, member, stranger, ...project } = await setup(t);
  const { asOwner, projectId } = project;
  const writer = await startRun(project, "history", { provider: "starling", model: "starling-v2" });
  const { itemId } = writer;
  const reviewer = await startRun(project, "history-review", {
    item: "history",
    provider: "heron",
    reviews: "a".repeat(40),
  });
  await asOwner(
    `update public.session_assemblies set launch_content=(launch_content-'model') ||
       '{"account":"review-login","login":"review@example.test"}'
     where project_id=$1 and run_id=$2`,
    [projectId, reviewer.runId],
  );
  await asOwner("update public.items_projection set status='delivered' where project_id=$1 and item_id=$2", [
    projectId,
    itemId,
  ]);
  const expected = {
    projectId,
    itemId,
    runs: [
      { runId: writer.runId, program: "starling", model: "starling-v2", part: "worked" },
      { runId: reviewer.runId, program: "heron", model: "unknown", part: "reviewed" },
    ],
  };
  assert.deepEqual(await owner.getWorkRuns(itemId), expected);
  // A later launch in the same project pins a different model for the same profile.
  await startRun(project, "history-next-ticket", { provider: "starling", model: "starling-v3" });
  assert.deepEqual(await member.getWorkRuns(itemId), expected);
  await assert.rejects(stranger.getWorkRuns(itemId), problem("access_denied"));
  await assert.rejects(owner.getWorkRuns("item-none"), problem("access_denied"));
});

// Why: an answer that didn't count would look like one that the owner can count on.
test("an answer is shown only if its run completed and the item went on from there", async (t) => {
  const { owner, ...project } = await setup(t);
  const { projectId, asOwner } = project;
  const headRevision = "a".repeat(40);
  const { itemId, runId, logicalTurn } = await startRun(project, "review", { reviews: headRevision });
  const said = {
    ...{ headRevision, diffDigest: digest("diff"), answer: "approve", summary: "It is fine." },
    ...{ reasons: [], lookedAt: ["name.js"] },
  };
  await asOwner(
    `update public.turns set reserved=false,checkpoint_id='checkpoint',command_digest=$3,checkpoint=$4
     where project_id=$1 and run_id=$2 and logical_turn_seq=$5`,
    [
      ...[projectId, runId, Buffer.alloc(32), JSON.stringify({ review: { schemaVersion: 1, ...said } })],
      logicalTurn.logicalTurnSeq,
    ],
  );
  const ends = (tag: string) =>
    asOwner("update public.run_fences set run_state=$3 where project_id=$1 and run_id=$2", [
      projectId,
      runId,
      JSON.stringify({ tag }),
    ]);
  const become = (status: string) =>
    asOwner("update public.items_projection set status=$3 where project_id=$1 and item_id=$2", [
      projectId,
      itemId,
      status,
    ]);
  const shows = async (review: object) => assert.deepEqual((await owner.getWorkReview(itemId)).review, review);
  const unanswered = { variant: "unanswered", runId, headRevision };
  await ends("cancelled");
  await shows(unanswered);
  await ends("completed");
  await shows({ ...unanswered, variant: "running" });
  await become("failed");
  await shows(unanswered);
  await become("running");
  await startRun(project, "ship", { item: "review" });
  // As the store keeps it: a stage that is entered again takes itself and all that followed out of the route.
  const goes = (...route: (readonly [stageId: string, traversalId: string])[]) =>
    asOwner("update public.items_projection set route=$3 where project_id=$1 and item_id=$2", [
      ...[projectId, itemId],
      JSON.stringify(route.map(([stageId, traversalId]) => ({ stageId, traversalId }))),
    ]);
  const first = [["implement", "one"] as const, ["review", "traversal-review"] as const];
  await goes(...first, ["ship", "traversal-ship"]);
  await shows({ variant: "answered", runId, ...said });
  // The change was sent back. The next review ended before its session was put together, so no run of it is stored here.
  await goes(["implement", "two"], ["review", "again"], ["ship", "traversal-ship"]);
  await shows({ variant: "none" });
  await goes(...first, ["ship", "traversal-ship"]);
  await ends("cancelled");
  await shows(unanswered);
});

// Why: a single approval of a big change must not count, and an objection must not get lost behind an approval.
test("the reviews of a big change count together", async (t) => {
  const { owner: _, ...project } = await setup(t);
  const { projectId, context, asOwner } = project;
  const headRevision = "a".repeat(40);
  const review = () => readTogether(context, (read) => read.review("item-big"));
  const starts = (focus: "correctness" | "design") =>
    startRun(project, focus, { item: "big", traversal: "review", reviews: headRevision, focus });
  const says = async ({ runId }: { runId: string }, ...texts: string[]) => {
    const reasons = texts.map((text) => ({ code: "unsure", text, paths: [] }));
    const said = { schemaVersion: 1, headRevision, diffDigest: digest("diff"), summary: "Read.", lookedAt: [runId] };
    await asOwner(
      `update public.turns set reserved=false,checkpoint_id='checkpoint-'||run_id,command_digest=$3,checkpoint=$4
       where project_id=$1 and run_id=$2`,
      [
        ...[projectId, runId, Buffer.alloc(32)],
        JSON.stringify({ review: { ...said, answer: texts.length ? "ask_owner" : "approve", reasons } }),
      ],
    );
    await asOwner(`update public.run_fences set run_state='{"tag":"completed"}' where project_id=$1 and run_id=$2`, [
      projectId,
      runId,
    ]);
  };
  const counts = async (answer: string | undefined, ...texts: string[]) => {
    const found = await review();
    assert.equal(found?.answer?.answer, answer);
    assert.deepEqual(found?.answer?.reasons.map(({ text }) => text) ?? [], texts);
    return found;
  };
  const correctness = await starts("correctness");
  await says(correctness);
  await counts(undefined);
  await says(correctness, "It is wrong.");
  await counts("ask_owner", "It is wrong.");
  const design = await starts("design");
  await counts("ask_owner", "It is wrong.");
  await says(correctness);
  await counts(undefined);
  await says(design);
  const both = await counts("approve");
  assert.deepEqual([both?.runId, both?.other?.runId], [correctness.runId, design.runId]);
  assert.deepEqual(both?.answer?.lookedAt, [correctness.runId, design.runId]);
  await says(design, "It leaks.");
  assert.equal((await counts("ask_owner", "It leaks."))?.runId, design.runId);
  await says(correctness, "It is wrong.");
  await counts("ask_owner", "It is wrong.", "It leaks.");
  // Neither a limit nor a reviewer that never began a turn may hide what the other one found.
  await says(correctness, ...Array.from({ length: 50 }, () => "It is wrong."));
  await says(design, "It leaks.");
  await asOwner(
    `update public.turns set checkpoint=jsonb_set(checkpoint,'{review,reasons,0,code}','"private_text"')
     where project_id=$1 and run_id=$2`,
    [projectId, design.runId],
  );
  const codes = async () => new Set((await review())?.answer?.reasons.map(({ code }) => code));
  assert.deepEqual(await codes(), new Set(["unsure", "private_text"]));
  await asOwner(
    `insert into public.turn_meter
      (project_id,run_id,generation,attempt_id,logical_turn_seq,snapshot_id,decided_at,decision,not_launched)
     select t.project_id,t.run_id,t.generation,t.attempt_id,t.logical_turn_seq,
       (select snapshot_id from public.settings_snapshots where project_id=$1 limit 1),now(),'allow',true
     from public.turns t where t.project_id=$1 and t.run_id=$2`,
    [projectId, correctness.runId],
  );
  assert.ok((await codes()).has("private_text"));
});

// A reviewer may finish just before revocation. A failed replacement in the same pass must hide its vote.
for (const revoked of [true, false])
  test(`an unassembled replacement hides a completed review (revoked: ${revoked})`, async (t) => {
    const project = await slotProject(t);
    const { projectId, context, release, asOwner, slotOf } = project;
    const headRevision = "a".repeat(40);
    const { itemId, runId } = await startRun(project, "old", { reviews: headRevision });
    await manifestOf(project, release, itemId, "old");
    const traversalId = "traversal-old";
    const review = {
      schemaVersion: 1,
      headRevision,
      diffDigest: digest("diff"),
      answer: "approve",
      summary: "Read.",
      reasons: [],
      lookedAt: [],
    };
    await asOwner(
      `update public.turns set reserved=false,checkpoint_id='done',command_digest=$3,checkpoint=$4
    where project_id=$1 and run_id=$2`,
      [projectId, runId, Buffer.alloc(32), { review }],
    );
    await asOwner(`update public.run_fences set run_state='{"tag":"completed"}' where project_id=$1 and run_id=$2`, [
      projectId,
      runId,
    ]);
    await asOwner(
      `update public.session_assemblies set assembly=assembly || jsonb_build_object('runtimeManifestRef',$3::text)
    where project_id=$1 and run_id=$2`,
      [projectId, runId, release.manifest.manifestId],
    );
    const stored = () => readTogether(context, (read) => read.review(itemId));
    assert.deepEqual((await stored())?.answer, review);
    const replacement = await slotOf("new", 1);
    for (const id of [runId, replacement.runId])
      await recordStageRuntime(
        context,
        {
          projectId,
          itemId,
          traversalId,
          itemManifestRef: "manifest-old",
          workflowId: `run/${id}`,
          effectSeq: 1,
          trigger: { variant: "provision_session", assignmentId: replacement.assignmentId, sessionId: id },
        },
        { stageRuntimeRef: "stage-review", settingsSnapshotRef: "settings", pinnedAt: now },
      );
    if (revoked) {
      await revokeRuntimeRelease(
        context,
        { workflowId: "revoke", effectSeq: 0 },
        { releaseId: release.releaseId, reason: "unsafe", revokedAt: now },
      );
      assert.equal(await stored(), null);
    } else assert.equal(await readTogether(context, (read) => read.selectedRun(itemId, traversalId)), runId);
    // Only the replacement recorded its first transition. An older selection with no position sorts last.
    const causation = { variant: "root", correlationId: "root" } as const;
    const id = replacement.runId;
    await recordRunTransition(
      context,
      {
        projectId,
        runId: id,
        workflowId: `run/${id}`,
        effectSeq: 2,
        causation,
        fromState: "requested",
        toState: "cancelled",
      },
      () => ({ event: { type: "run_cancelled" } as const }),
      testRunRules,
      {
        eventId: "ends",
        contexts: [{ kind: "run", id }],
        labels: clean,
        provenance: project.provenance("ends", clean),
        causation,
        servingBuild: "test",
      },
    );
    assert.equal(await readTogether(context, (read) => read.selectedRun(itemId, traversalId)), id);
    assert.equal(await stored(), null);
  });

// Why: a run that was killed keeps its request. The next item must not seem to wait because of it.
test("a run that an ended item left behind doesn't count for the next item", async (t) => {
  const { open, owner } = await slotProject(t);
  const ended = await open("one", "EX-1");
  await ended.ask(1);
  await ended.become("failed");
  const next = await open("two", "EX-2");
  await next.become("running");
  assert.deepEqual(await owner.getWorkProgress(next.itemId), next.nothing);
  await next.ask(1);
  assert.deepEqual(await owner.getWorkProgress(next.itemId), next.waits);
});

// Why: the run of a cancelled item takes its request back a moment later. Until then the item seemed to wait to start.
test("a cancelled item waits for no slot", async (t) => {
  const { open, owner } = await slotProject(t);
  const item = await open("one", "EX-1");
  await item.ask(1);
  await item.become("stopping");
  assert.deepEqual(await owner.getWorkProgress(item.itemId), item.nothing);
});

// Why: this list is the only way to find an item without its ID. It must miss none, and show nobody else's.
test("the list pages through every started item, newest first, and only for its own project", async (t) => {
  const { start, owner, member, stranger, projectId, asOwner } = await setup(t);
  assert.deepEqual(await owner.listWork(), { projectId, items: [] });
  const ids: string[] = [];
  for (const [index, key] of ["EX-1", "EX-2", "EX-5"].entries()) {
    const id = (await start(`start-${index}`, key)).resultingRef?.id ?? "";
    ids.unshift(id);
    // The next ticket can start only after the end of this one.
    if (index < 2)
      await asOwner(
        `insert into public.items_projection values ($1,$2,'task','failed',0,'{"variant":"stable"}','manifest','[]',1,'origin','ci_failed')`,
        [projectId, id],
      );
  }
  // A second start of a ticket at work is stored, but it is no item of its own.
  assert.equal((await start("again", "EX-5")).resultingRef?.kind, "running_item");
  // Starts of one moment keep their places, too.
  await asOwner("update public.intakes set received_at=$2 where project_id=$1 and item_id<>$3", [
    projectId,
    now,
    ids[0],
  ]);

  const { items, next } = await member.listWork();
  assert.equal(next, undefined);
  assert.deepEqual([items[0]?.status.itemId, items.length], [ids[0], 3]);
  assert.deepEqual(new Set(items.map(({ status }) => status.itemId)), new Set(ids));
  assert.deepEqual(
    [items[0]?.ticket.key, items[0]?.ticket.title, items[0]?.ticket.labels.untrusted],
    ["EX-5", "Title", true],
  );
  assert.deepEqual(
    items.map(({ status }) => status.status),
    ["received", "failed", "failed"],
  );
  for (const { status, reason, progress } of items) {
    assert.deepEqual(status, await owner.getWorkStatus(status.itemId));
    assert.deepEqual(reason, await owner.getWorkReason(status.itemId));
    assert.deepEqual(progress, await owner.getWorkProgress(status.itemId));
  }

  const cursor = await workPages(owner);

  // Someone with rights in another project sees only that one, and a cursor of this one means nothing there.
  const other = await setup(t);
  await other.start("elsewhere");
  const elsewhere = await other.owner.listWork();
  assert.equal(elsewhere.items.length, 1);
  assert.ok(!ids.includes(elsewhere.items[0]?.status.itemId ?? ""));
  assert.deepEqual(await owner.listWork(), { projectId, items });
  assert.ok(cursor);
  await assert.rejects(other.owner.listWork({ cursor }), problem("invalid_request"));

  // An item from before titles were kept still has its place.
  await asOwner("update public.intakes set ticket=ticket-'title' where project_id=$1", [projectId]);
  assert.equal((await owner.listWork({ limit: 1 })).items[0]?.ticket.title, undefined);
  await assert.rejects(stranger.listWork(), problem("access_denied"));
  const encoded = (text: string) => Buffer.from(text).toString("base64url");
  // The last one decodes to a good item ID all the same.
  for (const wrong of [encoded("item-none"), encoded("\0"), `${cursor}A`])
    await assert.rejects(owner.listWork({ cursor: wrong }), problem("invalid_request"));
});

// Why: clients tell by this number whether a delivered change was sent back. A lost return would make it look flawless.
test("the list counts every stage that a delivered item entered, returns included", async (t) => {
  const { start, owner, member, context, projectId, actor } = await setup(t, { defaultWorkType: "ticket_with_review" });
  const causation = { variant: "root", correlationId: "corr" } as const;
  const straight = ["implement", "review", "ship"];
  const routes = {
    "EX-1": straight,
    "EX-2": ["implement", "review", ...straight],
    "EX-5": [...straight, ...straight],
  };
  for (const [ticket, stages] of Object.entries(routes)) {
    const itemId = (await start(`start-${ticket}`, ticket)).resultingRef?.id;
    assert.ok(validateItemId(itemId));
    const moves: Pick<TransitionRecordRequest, "fromState" | "toState" | "enteredStage" | "stageEvidence">[] = [
      { fromState: "received", toState: "running" },
      ...stages.map((stageId, index) => ({
        fromState: "running" as const,
        toState: "running" as const,
        enteredStage: { stageId, traversalId: `${itemId}-${index}` },
      })),
      {
        fromState: "running",
        toState: "delivered",
        stageEvidence: {
          projectId,
          itemId,
          traversalId: `${itemId}-${stages.length - 1}`,
          stageId: "ship",
          assessmentRef: "assessment",
          acceptedRevisionRef: "accepted",
          outputs: [],
          checkpoints: [],
        },
      },
      { fromState: "delivered", toState: "closed" },
    ];
    for (const [index, move] of moves.entries()) {
      const eventId = `${itemId}-move-${index}`;
      await recordItemTransition(
        context,
        { projectId, itemId, workflowId: `wi/${itemId}`, effectSeq: index + 1, causation, ...move },
        {},
        {
          eventId,
          contexts: [{ kind: "item", id: itemId }],
          labels: clean,
          servingBuild: "test",
          causation,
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
    }
  }
  for (const who of [owner, member])
    assert.deepEqual(
      (await who.listWork()).items.map(({ ticket, status }) => [
        ticket.key,
        status.status,
        status.workTypeId,
        status.stage?.stageId,
        status.stage?.traversalSeq,
      ]),
      Object.entries(routes)
        .map(([key, stages]) => [key, "closed", "ticket_with_review", "ship", stages.length])
        .toReversed(),
    );
});

// Why: nothing goes on after a stop until a person acts. Without a word of that, the item looks as if it were at work.
test("the progress of an item says that a stopped run waits to be let go on", async (t) => {
  const project = await setup(t);
  const { start, owner, asOwner } = project;
  const id = (await start("one")).resultingRef?.id ?? "";
  const { runId } = await startRun(project, "one", { item: id.slice("item-".length) });
  const kind = async (phase: string) => {
    await asOwner("update public.run_fences set run_state=$2 where run_id=$1", [
      runId,
      JSON.stringify({ runId, tag: phase }),
    ]);
    const { waitsFor } = await owner.getWorkProgress(id);
    // The list has to say it, too: it is where the owner sees that an item needs somebody.
    assert.deepEqual((await owner.listWork()).items[0]?.progress.waitsFor, waitsFor);
    return waitsFor?.kind;
  };
  assert.equal(await kind("idle"), undefined);
  assert.equal(await kind("stopped"), "resume");
  await asOwner("update public.items_projection set status='stopping' where item_id=$1", [id]);
  assert.equal(await kind("stopped"), undefined);
});

const accepting: RelayTargets = {
  canAbandon: async () => true,
  check: async () => "absent",
  dispatch: async () => "delivered",
  inspect: async () => ({ state: "open" }),
  publishWake: async () => {},
};

/** One item whose workflow no longer answers, and the owner's cancels of it. */
async function lostItem(t: TestContext, startReply: "delivered" | "uncertain" | "target_rejected" = "delivered") {
  const project = await setup(t);
  const { start, owner, context, projectId, asOwner } = project;
  const ref = (await start("one")).resultingRef;
  const id = ref?.id;
  assert.ok(validateItemId(id) && ref?.provenanceRef);
  const relay = async (inspect: RelayTargets["inspect"]) => {
    await asOwner("update public.outbox set next_try=now() where project_id=$1 and state=1", [projectId]);
    return relayOnce(
      context,
      {
        ...accepting,
        dispatch: async ({ contract }) => (contract.includes("OwnerCommand") ? "target_not_found" : startReply),
        inspect,
      },
      undefined,
      "dispatch",
    );
  };
  const neverAsked: RelayTargets["inspect"] = async () => assert.fail("only a cancel asks");
  assert.equal(
    (await relay(neverAsked))?.state,
    { delivered: "delivered", uncertain: "pending", target_rejected: "dead" }[startReply],
  );
  const cancel = async (name: string, reason?: string) => {
    const { revision } = await owner.getWorkStatus(id);
    assert.ok(validateCommandId(name) && revision);
    const { disposition } = await owner.cancelWork(id, {
      commandId: name,
      schemaId: "urn:factory:work:CancelWork:1",
      expectedRevision: revision,
      payload: { target: { variant: "item" }, ...(reason && { reason }) },
    });
    assert.equal(disposition, "accepted");
  };
  return { ...project, id, relay, cancel, intakeId: ref.provenanceRef };
}

// A server that never answers a read must never get a send, even after several attempts.
test("an outage before the first send frees the ticket on expiry", async (t) => {
  const { start, asOwner, context, owner } = await setup(t);
  const id = (await start("one")).resultingRef?.id;
  assert.ok(validateItemId(id));
  let sends = 0;
  const offline: RelayTargets = {
    ...accepting,
    check: async () => {
      throw new Error("Offline");
    },
    dispatch: async () => {
      sends++;
      return "uncertain";
    },
  };
  assert.equal((await relayOnce(context, offline))?.state, "pending");
  await asOwner("update public.outbox set next_try=now() where target_ref=$1", [id]);
  // The relay's own deadline can win the race with a read that doesn't answer.
  const late = Promise.withResolvers<"absent">();
  const stalled = await relayOnce(context, { ...offline, check: () => late.promise }, 1000);
  assert.equal(stalled?.state, "pending");
  late.resolve("absent");
  assert.equal(await hasOpenItems(context), true);
  await asOwner("update public.outbox set created_at=now()-interval '1 day',next_try=now() where target_ref=$1", [id]);
  const expired = await relayOnce(context, offline);
  assert.equal(sends, 0);
  assert.deepEqual([expired?.state, expired?.code], ["dead", "retry_exhausted"]);
  assert.equal((await owner.getWorkReason(id)).endReason, "start_not_delivered");
  assert.equal(await hasOpenItems(context), false);
  assert.equal((await start("again")).resultingRef?.kind, "item");
});

async function afterOutage(t: TestContext) {
  const project = await setup(t);
  const { start, asOwner, context } = project;
  const id = (await start("one")).resultingRef?.id;
  assert.ok(validateItemId(id));
  const first = await relayOnce(context, { ...accepting, check: async () => "uncertain" });
  assert.equal(first?.outcome, "never_sent");
  await asOwner("update public.outbox set next_try=now() where target_ref=$1", [id]);
  return { ...project, id };
}

test("a refusal of the first send after an outage frees the ticket", async (t) => {
  const { start, context } = await afterOutage(t);
  const refused = await relayOnce(context, { ...accepting, dispatch: async () => "target_rejected" });
  assert.equal(refused?.code, "target_rejected");
  assert.equal(await hasOpenItems(context), false);
  assert.equal((await start("again")).resultingRef?.kind, "item");
});

test("a lost reply to the first send after an outage keeps the ticket even on expiry", async (t) => {
  const { start, context, asOwner, id } = await afterOutage(t);
  const sent = await relayOnce(context, { ...accepting, dispatch: async () => "uncertain" });
  assert.equal(sent?.state, "pending");
  await asOwner("update public.outbox set created_at=now()-interval '1 day',next_try=now() where target_ref=$1", [id]);
  assert.equal((await relayOnce(context, accepting))?.state, "dead");
  assert.equal(await hasOpenItems(context), true);
  assert.equal((await start("again")).resultingRef?.id, id);
});

// A send may land just before the process dies. No later claimant may inherit the old proof.
test("a lost claim after an outage leaves the start uncertain", async (t) => {
  const { context, asOwner, id } = await afterOutage(t);
  const lost = await relayOnce(context, {
    ...accepting,
    async dispatch() {
      await asOwner(
        "update public.outbox set claim_until=now(),created_at=now()-interval '1 day' where target_ref=$1",
        [id],
      );
      return "delivered";
    },
  });
  assert.equal(lost?.state, "lost_claim");
  assert.equal((await relayOnce(context, accepting))?.state, "dead");
  assert.equal(await hasOpenItems(context), true);
});

test("expiry on the first claim frees the ticket without a send", async (t) => {
  const { start, asOwner, context, owner } = await setup(t);
  const id = (await start("one")).resultingRef?.id;
  assert.ok(validateItemId(id));
  await asOwner("update public.outbox set created_at=now()-interval '1 day' where target_ref=$1", [id]);
  const expired = await relayOnce(context, accepting);
  assert.deepEqual([expired?.attempt, expired?.code], [1, "retry_exhausted"]);
  assert.equal((await owner.getWorkReason(id)).endReason, "start_not_delivered");
  assert.equal(await hasOpenItems(context), false);
});

test("a refusal on retry cannot rule out an earlier send", async (t) => {
  const { id, context, owner, asOwner } = await lostItem(t, "uncertain");
  await asOwner("update public.outbox set next_try=now() where target_ref=$1", [id]);
  const refused = await relayOnce(context, { ...accepting, dispatch: async () => "target_rejected" });
  assert.deepEqual([refused?.attempt, refused?.outcome], [2, "target_rejected"]);
  assert.equal((await owner.getWorkStatus(id)).status, "received");
  assert.equal(await hasOpenItems(context), true);
});

for (const outcome of ["target_rejected", "dismissed"] as const) {
  test(`cancel skips the search for an already ended start (${outcome})`, async (t) => {
    const { id, intakeId, owner, context, cancel, relay } = await lostItem(
      t,
      outcome === "dismissed" ? "delivered" : outcome,
    );
    if (outcome === "dismissed")
      await recordAdmission(context, intakeId, { variant: "dismissed", reason: "closed_ticket" });
    assert.equal((await owner.getWorkStatus(id)).status, "failed");
    await cancel("end");
    assert.equal((await relay(async () => ({ state: "missing" })))?.outcome, "target_not_found");
  });
}

const acceptMissing = (id: string) => `End ${id} even though its workflows may still run and publish`;

// A start can reach Temporal and lose its reply before the item stores its first transition.
test("an unacknowledged start keeps the ticket until the owner can settle it", async (t) => {
  const { id, relay, cancel, start, owner, context, asOwner } = await lostItem(t, "uncertain");
  await asOwner("update public.outbox set created_at=now()-interval '1 day',next_try=now() where target_ref=$1", [id]);
  const expired = await relayOnce(context, {
    ...accepting,
    check: async () => {
      throw new Error("History unavailable");
    },
  });
  assert.equal(expired?.outcome, "retry_exhausted");
  const again = (await start("again")).resultingRef;
  assert.deepEqual([again?.kind, again?.id], ["running_item", id]);
  const other = await start("other", "EX-2");
  assert.deepEqual(other.decline?.recovery, { variant: "ref", recoveryRef: `open_item:${id}` });
  assert.equal(await hasOpenItems(context), true);
  const queue = (await owner.getTicketQueue()).answer?.list.tickets;
  assert.equal(queue?.find((ticket) => ticket.key === "EX-1")?.state, "started");
  assert.equal((await owner.getWorkStatus(id)).status, "received");

  // No fact or acknowledged delivery ties this start to a server, even after retention.
  const missing: RelayTargets["inspect"] = async () => ({ state: "missing" });
  await cancel("early");
  assert.equal((await relay(missing))?.outcome, "workflow_missing");
  await asOwner("update public.outbox set next_try=now()-interval '8 days' where id=$1", [expired.id]);
  await cancel("late");
  assert.equal((await relay(missing))?.outcome, "workflow_missing");
  assert.equal(await hasOpenItems(context), true);
  await cancel("accept", acceptMissing(id));
  assert.equal((await relay(missing))?.state, "delivered");
  assert.equal((await owner.getWorkReason(id)).endReason, "workflow_end_unproven");
  assert.equal(await hasOpenItems(context), false);
  assert.equal((await start("next", "EX-2")).resultingRef?.kind, "item");
});

// A closed workflow and stopped run cannot prove whether the merge landed.
test("a lost item waits for its runs to close and keeps the ticket until shipment settles", async (t) => {
  const project = await lostItem(t);
  const { id, relay, cancel, start, owner, context, projectId, asOwner } = project;
  const { fence } = await startRun(project, "lost", { item: id.slice("item-".length) });
  const operation = "operation-1";
  await asOwner("insert into public.operations values ($1,$2,'ship','digest',$3,'in_progress','digest','{}')", [
    projectId,
    operation,
    JSON.stringify({ scope: { projectId, itemId: id } }),
  ]);
  await asOwner("insert into public.steps values ($1,$2,'merge',0,'{}',$3)", [
    projectId,
    operation,
    JSON.stringify({ tag: "uncertain", applied: "unknown" }),
  ]);
  await cancel("cancel");
  // The second one was started and stored nothing.
  const closed = { state: "closed", runs: [fence.runId, "run-unstored"] } as const;
  const still = async (inspect: RelayTargets["inspect"], name: string) => {
    assert.equal((await relay(inspect))?.state, "pending");
    const { decline } = await start(name, "EX-2");
    assert.deepEqual(decline?.recovery, { variant: "ref", recoveryRef: `open_item:${id}` });
    assert.equal((await owner.getCommand("cancel")).disposition, "accepted");
  };
  await still(async () => {
    throw new Error("offline");
  }, "two");
  await still(async ({ kind }) => (kind === "run" ? { state: "open" } : closed), "three");

  assert.equal((await relay(async () => closed))?.state, "delivered");
  assert.equal((await owner.getCommand("cancel")).disposition, "applied");
  assert.equal((await owner.getWorkStatus(id)).status, "failed");
  assert.equal((await owner.getWorkReason(id)).endReason, `workflow_gone_while_shipping:${operation}`);
  const run = await readRunState(context, fence.runId);
  // A late turn of the attempt finds the run stopped.
  assert.deepEqual([run?.state.tag, run?.reason, run?.active], ["cancelled", "stop", false]);
  assert.equal(run?.turn, null);
  // Other tests use the same database, and one of them starts a run with this name.
  const tokens = await asOwner(
    "select from public.run_tokens where bound_project_id=$1 and run_id=$2 and revoked_at is null",
    [projectId, fence.runId],
  );
  assert.equal(tokens.length, 0);
  assert.deepEqual((await readAdmission(context)).activeItemIds, [id]);
  assert.equal((await start("four", "EX-5")).disposition, "declined");
  assert.equal((await start("again")).resultingRef?.id, id);
});

// History can expire before cancellation or between the recorded end and cleanup.
for (const expired of ["before", "after"] as const)
  test(`history missing ${expired} cancellation needs one owner acceptance and a clean host`, async (t) => {
    const project = await lostItem(t);
    const { id, relay, cancel, context, projectId, asOwner, start } = project;
    const { fence } = await startRun(project, "lost", { item: id.slice("item-".length) });
    await asOwner(
      "insert into public.stage_turns values ($1,$2,'traversal-lost','agent',1,false,true,now(),'claim',now(),null)",
      [projectId, id],
    );
    const missing = async () => ({ state: "missing" }) as const;
    const closed = async () => ({ state: "closed", runs: [fence.runId] }) as const;
    await cancel("end", expired === "before" ? acceptMissing(id) : undefined);
    assert.equal((await relay(expired === "before" ? missing : closed))?.state, "delivered");
    assert.equal((await readRunState(context, fence.runId))?.turn, null);
    const sweep = async (clean: boolean) => {
      await recoverStageTurns(context, {
        signal: new AbortController().signal,
        inspect: missing,
        clean: async () => clean,
        probe: async () => assert.fail(),
        report: () => {},
      });
      return hasOpenItems(context);
    };
    if (expired === "after") {
      assert.equal(await sweep(true), true);
      await cancel("ordinary");
      assert.equal((await relay(missing))?.outcome, "workflow_missing");
      assert.equal((await project.owner.getWorkProgress(id)).waitsFor?.kind, "workflow_missing");
      await cancel("accept", acceptMissing(id));
      assert.equal((await relay(missing))?.state, "delivered");
      assert.equal((await project.owner.getWorkProgress(id)).waitsFor, undefined);
    }
    assert.equal(await sweep(false), true);
    assert.deepEqual((await readAdmission(context)).activeItemIds, [id]);
    assert.equal((await start("again")).resultingRef?.id, id);
    assert.equal(await sweep(true), false);
  });

// The same missing answer follows a change of server, a wipe and normal expiry on the original server.
test("a missing item stays open even when the last confirmed delivery predates retention", async (t) => {
  const project = await lostItem(t);
  const { id, relay, cancel, owner, context, projectId, asOwner } = project;
  const original = new Set([id]);
  const server =
    (items: Set<string>): RelayTargets["inspect"] =>
    async (target) => ({ state: target.kind === "work_item" && items.has(target.itemId) ? "open" : "missing" });
  await asOwner("update public.outbox set delivered_at=delivered_at-interval '8 days' where project_id=$1", [
    projectId,
  ]);
  await cancel("other");
  assert.equal((await relay(server(new Set())))?.outcome, "workflow_missing");
  assert.deepEqual((await owner.getCommand("other")).decline, {
    code: "unroutable",
    recovery: { variant: "ref", recoveryRef: "workflow_missing" },
  });
  assert.equal((await owner.getWorkProgress(id)).waitsFor?.kind, "workflow_missing");
  assert.equal((await owner.listWork()).items[0]?.progress.waitsFor?.kind, "workflow_missing");
  // A sign of life invalidates the offer to end this revision.
  await startRun(project, "back", { item: id.slice("item-".length) });
  assert.equal((await owner.getWorkProgress(id)).waitsFor, undefined);
  await cancel("original");
  assert.equal((await relay(server(original)))?.state, "pending");
  original.clear();
  assert.equal((await relay(server(original)))?.outcome, "workflow_missing");
  assert.equal(await hasOpenItems(context), true);
  await cancel("accept", acceptMissing(id));
  assert.equal((await relay(server(original)))?.state, "delivered");
  assert.equal((await owner.getWorkReason(id)).endReason, "workflow_end_unproven");
  assert.equal(await hasOpenItems(context), false);
  assert.equal((await owner.getWorkProgress(id)).waitsFor, undefined);
});

test("a missing run needs its own proof even when the item workflow closed", async (t) => {
  const { id, relay, cancel, owner, context, projectId, asOwner } = await lostItem(t);
  const { runId, attemptId } = aFence({ runId: "run-silent", attemptId: "silent-first" });
  const attempt = { projectId, runId, variant: "new_attempt", attemptId, requestId: "silent-first" } as const;
  await fenceAttempt(context, attempt, testRunRules);
  await asOwner("update public.outbox set delivered_at=delivered_at-interval '8 days' where project_id=$1", [
    projectId,
  ]);
  await asOwner("update public.run_fences set run_state='{}' where run_id=$1", [runId]);
  const missingRun: RelayTargets["inspect"] = async ({ kind }) =>
    kind === "work_item" ? { state: "closed", runs: [runId] } : { state: "missing" };
  await cancel("ordinary", acceptMissing("another-item"));
  assert.equal((await relay(missingRun))?.outcome, "workflow_missing");
  assert.equal((await owner.getWorkStatus(id)).status, "received");
  await cancel("accept", acceptMissing(id));
  // An open child still blocks recovery when the parent history is gone.
  assert.equal((await relay(async ({ kind }) => ({ state: kind === "run" ? "open" : "missing" })))?.state, "pending");
  await asOwner(`insert into public.items_projection values ($1,'other','task','running',0,'{}',null,'[]',1,'start')`, [
    projectId,
  ]);
  const missing = async () => ({ state: "missing" }) as const;
  assert.equal((await relay(missing))?.state, "pending");
  await asOwner("update public.items_projection set status='closed' where item_id='other'");
  assert.equal((await relay(missing))?.state, "delivered");
  assert.equal((await owner.getWorkReason(id)).endReason, "workflow_end_unproven");
  assert.equal((await readRunState(context, runId))?.state.tag, "cancelled");
});

test("only the owner in person can read project spend and only for their own project", async (t) => {
  const { client, owner, member, unverified, start } = await setup(t);
  const other = await openProject(t);
  const itemId = (await start("first")).resultingRef?.id;
  assert.ok(validateItemId(itemId));
  for (const caller of [member, unverified, client("program"), client("owner", other.projectId)])
    await assert.rejects(caller.getProjectSpend(), problem("access_denied"));
  const report = await owner.getProjectSpend();
  assert.equal(report.tickets[0]?.starts[0]?.itemId, itemId);
  assert.equal(report.omitted, undefined);
  assert.equal(report.total.pricedUsd, null);
});

test("project spend shows the newest tickets and unlinked starts and counts omitted usage in its month", async (t) => {
  const project = await setup(t);
  const { projectId, owner, asOwner } = project;
  await startRun(project, "2");
  // The oldest ticket restarts last. Only the second oldest has a pending attempt.
  await asOwner(
    `insert into public.intakes
     select $1,'start-'||n,'tracker','source-'||case when n=502 then 1 else n end,
       case when n=502 then 2 else 1 end,'item-'||n,'task','{}',jsonb_build_object('identifier','key-'||n),
       null,null,timestamptz '2026-01-01 UTC'+n*interval '1 second' from generate_series(1,502) n`,
    [projectId],
  );
  await asOwner(`insert into public.turn_meter
    select t.project_id,t.run_id,t.generation,t.attempt_id,t.logical_turn_seq,a.snapshot_id,
      '2026-01-01 UTC','allow',null from public.turns t join public.session_assemblies a using(project_id,run_id)`);
  await asOwner(
    `insert into public.items_projection
     select $1,'extra-'||n,'task','running',0,'{"variant":"stable"}','manifest','[]',1,'origin'
     from generate_series(1,502) n`,
    [projectId],
  );
  await asOwner(
    `insert into public.activity_results
     select $1,'extra-'||n,1,'pipeline.recordTransition.v1',decode(repeat('00',32),'hex'),
       jsonb_build_object('itemId','extra-'||n,'revision',1,'recordedAt',timestamptz '2026-01-01 UTC'+n*interval '1 second')
     from generate_series(1,502) n`,
    [projectId],
  );
  const { tickets, unlinked, omitted, total, months } = await owner.getProjectSpend();
  assert.deepEqual([tickets.length, unlinked.length, omitted], [500, 500, 3]);
  assert.deepEqual(
    tickets[0]?.starts.map((s) => s.itemId),
    ["item-1", "item-502"],
  );
  assert.equal(tickets.at(-1)?.sourceObjectId, "source-3");
  assert.deepEqual([unlinked[0]?.itemId, unlinked.at(-1)?.itemId], ["extra-502", "extra-3"]);
  assert.equal(total.pendingAttempts, 1);
  assert.deepEqual(months, [{ month: "2026-01", total }]);
});

// An estimate can be an upper bound on the priced part while the project still has gaps.
test("project spend keeps gaps separate and prices a late report in its admission month", async (t) => {
  const project = await setup(t);
  const { owner, context, asOwner, start } = project;
  const id = (await start("first")).resultingRef?.id;
  assert.ok(validateItemId(id));
  const run = await startRun(project, "priced", {
    item: id.slice("item-".length),
    provider: "claude",
    model: "claude-sonnet-5-6",
  });
  const other = await startRun(project, "unlisted");
  await asOwner(`update public.settings_snapshots set snapshot=jsonb_set(snapshot,'{values,spend.hard_cap}',
    '{"variant":"money","limit":{"amount":"1.00","currency":"USD"}}')`);
  await asOwner(`insert into public.turn_meter
    select t.project_id,t.run_id,t.generation,t.attempt_id,t.logical_turn_seq,a.snapshot_id,
      '2026-02-01 00:30+01'::timestamptz,'allow',null
    from public.turns t join public.session_assemblies a using(project_id,run_id) where t.run_id='run-priced'`);
  const count = (attempt: typeof run, newInputTokens: number) =>
    recordTurnUsage(context, {
      runId: attempt.runId,
      generation: attempt.fence.generation,
      turn: attempt.logicalTurn.logicalTurnSeq,
      newInputTokens,
      cachedInputTokens: 0,
      outputTokens: 0,
    });
  await count(other, 25);
  const pending = await owner.getProjectSpend();
  assert.equal(pending.total.pendingAttempts, 1);
  assert.equal(pending.total.unpricedAttempts, 1);
  assert.equal(pending.total.pricedUsd, null);
  assert.equal(pending.unlinked[0]?.itemId, other.itemId);
  assert.equal(pending.unlinked[0]?.total.unpricedAttempts, 1);
  await run.replace();
  const missing = (await owner.getProjectSpend()).tickets[0]?.total;
  assert.ok(missing);
  assert.deepEqual(
    [missing.pendingAttempts, missing.missingAttempts, missing.tokens, missing.pricedUsd],
    [0, 1, null, null],
  );

  await count(run, 250_000);
  const report = await owner.getProjectSpend();
  assert.deepEqual(report.total, {
    tokens: "250025",
    pricedUsd: "1.00",
    atMost: true,
    reports: 2,
    unpricedAttempts: 1,
    receiptDatedReports: 1,
    pendingAttempts: 0,
    missingAttempts: 0,
    legacyTurnsWithoutReports: 0,
  });
  const [ticket] = report.tickets;
  assert.ok(ticket);
  assert.equal(ticket.ticketIdentifier, "EX-1");
  const [first] = ticket.starts;
  assert.ok(first);
  assert.equal(first.tryNumber, 1);
  assert.deepEqual(first.limit, { unit: "USD", amount: "1.00", hard: true });
  assert.equal(first.state, "reached");
  assert.deepEqual(first.crossed, [0.5, 1]);
  assert.deepEqual(first.total, ticket.total);
  assert.equal(ticket.total.atMost, true);
  assert.equal(ticket.total.pricedUsd, "1.00");
  assert.deepEqual(first.months, [{ month: "2026-01", total: ticket.total }]);
  assert.deepEqual(ticket.months, first.months);
  assert.deepEqual(
    report.months.find(({ month }) => month === "2026-01"),
    first.months[0],
  );
  assert.doesNotMatch(JSON.stringify(report), /Title|Body|objective|claude|effort/);
});

// Why: time and tokens are what the owner pays with. Another item's, a member's look or a wait must not get in.
test("the owner sees agent time and tokens of an item, and how many turns have none", async (t) => {
  const project = await setup(t);
  const { owner, member, context, asOwner, projectId } = project;
  const one = await startRun(project, "one", { item: "used" });
  const again = await one.replace();
  await one.resume(again);
  const adoption = { variant: "adopt_native_resume", turn: one.logicalTurn, priorFence: one.fence } as const;
  const { assignmentId } = one;
  await reserveTurn(context, { projectId, assignmentId, fence: again, requestId: "adopt", adoption }, testRunRules);
  // The next run moves the item on, so the first one is continued before it.
  const silent = await startRun(project, "silent", { item: "used" });
  const other = await startRun(project, "other");
  const count = (run: typeof one, generation: number, outputTokens: number) =>
    recordTurnUsage(context, {
      runId: run.runId,
      generation,
      turn: run.logicalTurn.logicalTurnSeq,
      newInputTokens: 15,
      cachedInputTokens: 1000,
      outputTokens,
    });
  await count(one, one.fence.generation, 20);
  await count(one, again.generation, 7);
  await count(other, other.fence.generation, 500);

  await recordCapacityPool(context, {
    poolId: "pool",
    hostId: "host",
    profileId: "profile",
    provider: "local",
    providerAccountRef: "account",
    totalSlots: 9,
    updatedAt: now,
  });
  const slot = (id: string, run: typeof one, granted: string | null, released: string | null, reason: string | null) =>
    asOwner(
      `insert into public.capacity_reservations(project_id,request_id,run_id,attempt_id,generation,reservation_id,pool_id,granted_at,released_at,release_reason)
       values ($1,$2,$3,$4,$5,$2,'pool',now()-$6::interval,now()-$7::interval,$8)`,
      [projectId, id, run.runId, run.fence.attemptId, run.fence.generation, granted, released, reason],
    );
  await slot("done", one, "3 hours", "2 hours", "ended");
  await slot("waits", one, null, null, null);
  await slot("held", silent, "10 minutes", null, null);
  await slot("other", other, "9 hours", "1 hour", "ended");

  const spend = await owner.getSpend(one.itemId, "own");
  const quantity = (name: string) => spend.quantitiesByUnit.find(({ unit }) => unit === name)?.quantity;
  const seconds = quantity("agent_seconds") ?? 0;
  assert.ok(seconds >= 4200 && seconds < 4260, String(seconds));
  assert.deepEqual(
    ["turns", "turns_without_tokens", "new_input_tokens", "cached_input_tokens", "output_tokens"].map(quantity),
    [2, 1, 30, 2000, 27],
  );
  // No cost is recorded. That must never look like a cost of zero.
  assert.deepEqual([spend.totalsByCurrency, spend.completeness, spend.gaps], [[], "incomplete", ["unavailable_cost"]]);
  assert.equal(spend.unavailableComponents.length, 2);

  // The runner of a run that was killed gave no slot back. The run's last fact is its end, not the moment of this look.
  const causation = { variant: "root", correlationId: "root" } as const;
  const end = { projectId, runId: silent.runId, workflowId: `run/${silent.runId}`, effectSeq: 1, causation } as const;
  await recordRunTransition(
    context,
    { ...end, fromState: "requested", toState: "cancelled" },
    () => ({ event: { type: "run_cancelled" } as const }),
    testRunRules,
    {
      eventId: "silent-ends",
      contexts: [{ kind: "run", id: silent.runId }],
      labels: clean,
      provenance: project.provenance("silent-ends", clean),
      causation,
      servingBuild: "test",
    },
  );
  await asOwner(
    "update public.fact_feed set committed_at=now()-interval '5 minutes' where project_id=$1 and aggregate_id=$2",
    [projectId, silent.runId],
  );
  const ends = async () => {
    const after = await owner.getSpend(one.itemId, "own");
    const ended = after.quantitiesByUnit.find(({ unit }) => unit === "agent_seconds")?.quantity ?? 0;
    assert.ok(ended >= 3900 && ended < 3960, String(ended));
  };
  await ends();
  // The same for a run that broke before it could store its end: once its item has ended or gone on, also if nobody asks
  // for its slot, and once another run was given that. Until then it may still work.
  await asOwner(`update public.run_fences set run_state='{"tag":"idle"}' where project_id=$1 and run_id=$2`, [
    projectId,
    silent.runId,
  ]);
  const { release } = project;
  await manifestOf(project, release, one.itemId, "used");
  const { assignmentId: task, runId: silentId } = silent;
  await recordStageRuntime(
    context,
    {
      projectId,
      itemId: one.itemId,
      traversalId: "traversal-silent",
      itemManifestRef: "manifest-used",
      workflowId: `run/${silentId}`,
      effectSeq: 2,
      trigger: { variant: "provision_session", assignmentId: task, sessionId: "session-silent" },
    },
    { stageRuntimeRef: "stage-silent", settingsSnapshotRef: "settings", pinnedAt: now },
  );
  const item = (status: string, traversalId: string) =>
    asOwner("update public.items_projection set status=$3,route=$4 where project_id=$1 and item_id=$2", [
      projectId,
      one.itemId,
      status,
      JSON.stringify([{ stageId: "build", traversalId }]),
    ]);
  const { quantitiesByUnit } = await owner.getSpend(one.itemId, "own");
  assert.ok((quantitiesByUnit.find(({ unit }) => unit === "agent_seconds")?.quantity ?? 0) >= 4200);
  await item("failed", "traversal-silent");
  await ends();
  await item("running", "traversal-next");
  await ends();
  await item("running", "traversal-silent");
  await asOwner(
    "update public.capacity_reservations set released_at=now(),release_reason='run_ended' where project_id=$1 and request_id='held'",
    [projectId],
  );
  await ends();

  await assert.rejects(member.getSpend(one.itemId, "own"), problem("access_denied"));
  await assert.rejects(owner.getSpend("item-none", "own"), problem("access_denied"));
  await ownSpendOnly(owner, one.itemId);
});

// Why: where the time went is the owner's to see, like what it cost.
test("only the owner sees where the time of an item went", async (t) => {
  const { owner, member, start } = await setup(t);
  const itemId = (await start("first")).resultingRef?.id;
  assert.ok(validateItemId(itemId));
  const timing = await owner.getWorkTiming(itemId);
  assert.deepEqual([timing.itemId, timing.status, timing.coverage], [itemId, "received", "none"]);
  assert.deepEqual(timing.buckets, [{ kind: "other", ms: timing.totalMs }]);
  await assert.rejects(member.getWorkTiming(itemId), problem("access_denied"));
});

// Why: a member may look. What spends the owner's money or ends the owner's work is the owner's to decide.
test("a member reads items and can't start, stop, resume or cancel one", async (t) => {
  const { start, member } = await setup(t);
  const id = (await start("one")).resultingRef?.id ?? "";
  assert.equal((await member.getWorkStatus(id)).status, "received");
  const [commandId, runId]: unknown[] = ["by-member", "run-1"];
  assert.ok(validateCommandId(commandId) && validateRunId(runId));
  for (const command of [
    () => start(commandId, "EX-2", "member"),
    () => member.stopWork(id, { commandId, schemaId: "urn:factory:work:StopWork:1", payload: { runId } }),
    () =>
      member.resumeWork(id, {
        commandId,
        schemaId: "urn:factory:work:ResumeWork:1",
        expectedRevision: "0",
        payload: { target: { variant: "run", runId } },
      }),
    () =>
      member.cancelWork(id, {
        commandId,
        schemaId: "urn:factory:work:CancelWork:1",
        expectedRevision: "0",
        payload: { target: { variant: "item" } },
      }),
  ])
    await assert.rejects(command, problem("access_denied"));
});

test("an own work type keeps the role, tools and merge policy it started with", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "factory-own-type-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const folder = join(root, "work-types");
  await mkdir(folder);
  const file = join(folder, "docs.yaml");
  const source = (name: string) =>
    readFile(new URL(`../../../packages/packs/pack-ticket/work-types/${name}.yaml`, import.meta.url), "utf8");
  await writeFile(
    file,
    (await source("ticket-with-review"))
      .replace("typeId: ticket_with_review", "typeId: docs")
      .replace("softTokenBudget: 500000", "softTokenBudget: 42000"),
  );
  await writeFile(join(folder, "broken.yaml"), "definition: {}\n");
  const packs = await loadPacks();
  const load = () => loadOwnWorkTypes(root, packs, whyOwnWorkTypeCannotRun);
  const [original] = (await load()).entries;
  assert.ok(original);
  assert.equal(original.stageBindings.find(({ stageId }) => stageId === "review")?.primaryRole, "validator");

  const { start, context, projectId, actor, owner } = await setup(t, { env: { FACTORY_OWN_ROOT: root } });
  await assert.rejects(
    start("broken-type", "EX-1", "owner", "broken"),
    (error) =>
      error instanceof ApiError &&
      error.problem.title ===
        `Own work type "broken" can't be used because the file does not match the work type format.`,
  );
  const itemId = (await start("own-type", "EX-6", "owner", "docs")).resultingRef?.id;
  assert.ok(validateItemId(itemId));
  const causation = { variant: "root", correlationId: "corr" } as const;
  await recordItemTransition(
    context,
    {
      projectId,
      itemId,
      workflowId: `wi/${itemId}`,
      effectSeq: 1,
      causation,
      fromState: "received",
      toState: "running",
    },
    {},
    {
      eventId: "own-type-started",
      contexts: [{ kind: "item", id: itemId }],
      labels: clean,
      servingBuild: "test",
      causation,
      provenance: {
        provenanceId: "own-type-started",
        sourceKind: "test",
        producer: actor,
        parentRefs: [],
        observedAt: now,
        labels: clean,
      },
    },
  );

  await writeFile(
    file,
    (await source("ticket-first"))
      .replace("typeId: ticket_without_validation", "typeId: docs")
      .replace("mergePolicy: human_only", "mergePolicy: ship_gate")
      .replace("workTypeTools: []", "workTypeTools: [usage_get]"),
  );
  const edited = (await load()).entries;
  assert.equal(edited[0]?.mergePolicy, "ship_gate");
  assert.deepEqual(edited[0]?.workTypeTools, ["usage_get"]);
  assert.equal(
    edited[0]?.stageBindings.find(({ stageId }) => stageId === "review"),
    undefined,
  );
  const resolved = (shipped: typeof packs.workTypes) =>
    readTogether(context, (read) => read.itemWorkType(itemId, "docs", shipped));
  assert.deepEqual(await resolved([...packs.workTypes, ...edited]), { own: true, entry: original });

  await rm(file);
  assert.deepEqual((await load()).entries, []);
  assert.deepEqual(await resolved(packs.workTypes), { own: true, entry: original });
  const spend = await owner.getProjectSpend();
  assert.deepEqual(spend.tickets[0]?.starts[0]?.limit, { unit: "tokens", amount: "42000", hard: false });
});

// Why: a start may pick another released work type, as long as it never weakens the project's review or changes an open item's type.
test("a start picks a released work type without weakening review or changing an open item's type", async (t) => {
  const { start, context, projectId, asOwner, trackerReads } = await setup(t);
  const storedCount = async (query: typeof asOwner) =>
    Number((await query("select count(*)::int as n from public.intakes"))[0]?.n ?? 0);

  // Neither rejected selection reads the tracker or stores an intake.
  assert.deepEqual((await start("unknown", "EX-1", "owner", "missing")).decline?.recovery, {
    variant: "ref",
    recoveryRef: "unsupported_work_type",
  });
  assert.deepEqual((await start("unreleased", "EX-1", "owner", "secret_incident")).decline?.recovery, {
    variant: "ref",
    recoveryRef: "unsupported_work_type",
  });
  assert.equal(await trackerReads(), 0);
  assert.equal(await storedCount(asOwner), 0);

  // An explicit released type with stronger review starts and pins that definition.
  const reviewed = await start("reviewed", "EX-6", "owner", "ticket_with_review");
  const firstId = reviewed.resultingRef?.id;
  assert.ok(reviewed.resultingRef?.kind === "item" && validateItemId(firstId));
  assert.equal((await readItemIntake(context, firstId))?.workType, "ticket_with_review");
  const [dispatched] = await asOwner(
    "select preconditions->'start'->'workDefinition'->>'typeId' as type, preconditions->'start'->'stagePlans' ? 'review' as has_review from public.outbox where project_id=$1 and target_ref=$2",
    [projectId, firstId],
  );
  assert.deepEqual(dispatched, { type: "ticket_with_review", has_review: true });

  // A duplicate start with the same type names the running item; another type (explicit or default) is refused naming the open item.
  const same = await start("same", "EX-6", "owner", "ticket_with_review");
  assert.deepEqual(same.resultingRef && [same.resultingRef.kind, same.resultingRef.id], ["running_item", firstId]);
  const intakesBeforeMismatch = await storedCount(asOwner);
  for (const [cmd, chosen] of [
    ["mismatch-explicit", "ticket_without_validation"],
    ["mismatch-default", undefined],
  ] as const) {
    const mismatch = await start(cmd, "EX-6", "owner", chosen);
    assert.equal(mismatch.disposition, "declined");
    assert.deepEqual(mismatch.decline?.recovery, { variant: "ref", recoveryRef: `work_type_mismatch:${firstId}` });
  }
  assert.equal(await storedCount(asOwner), intakesBeforeMismatch);
  assert.equal((await readItemIntake(context, firstId))?.workType, "ticket_with_review");

  // Once the item ends, the next start is a new try that may take the project's default work type.
  await asOwner(
    `insert into public.items_projection values ($1,$2,'ticket_with_review','closed',0,'{"variant":"stable"}','manifest','[]',1,'origin')`,
    [projectId, firstId],
  );
  const next = await start("default-next", "EX-6");
  const secondId = next.resultingRef?.id;
  assert.ok(next.resultingRef?.kind === "item" && validateItemId(secondId) && secondId !== firstId);
  assert.equal((await readItemIntake(context, secondId))?.workType, "ticket_without_validation");

  // On a project that requires review, choosing an unreviewed change type is refused before reading the ticket.
  const strict = await setup(t, { defaultWorkType: "ticket_with_review" });
  assert.deepEqual((await strict.start("downgrade", "EX-1", "owner", "ticket_without_validation")).decline?.recovery, {
    variant: "ref",
    recoveryRef: "review_weakened",
  });
  assert.equal(await strict.trackerReads(), 0);
  assert.equal(await storedCount(strict.asOwner), 0);
  // A mismatch, even under a renamed key, must find the second open ticket too.
  await strict.asOwner("insert into public.admission_policy values ($1,'manual',2,1,false)", [strict.projectId]);
  assert.equal((await strict.start("another", "EX-2")).disposition, "applied");
  const strictDefault = await strict.start("strict-default", "EX-1");
  const strictId = strictDefault.resultingRef?.id;
  assert.ok(strictDefault.resultingRef?.kind === "item" && validateItemId(strictId));
  assert.equal((await readItemIntake(strict.context, strictId))?.workType, "ticket_with_review");
  const readsBeforeTimeout = await strict.trackerReads();
  const tryDowngrade = () => strict.start("retry-downgrade", "EX-4", "owner", "ticket_without_validation");
  await assert.rejects(tryDowngrade(), problem("POLICY_STORE_UNAVAILABLE"));
  assert.deepEqual((await tryDowngrade()).decline?.recovery, { variant: "ref", recoveryRef: "review_weakened" });
  assert.equal(await strict.trackerReads(), readsBeforeTimeout + 2);

  assert.deepEqual((await strict.start("downgrade", "EX-1", "owner", "ticket_without_validation")).decline?.recovery, {
    variant: "ref",
    recoveryRef: "review_weakened",
  });
  for (const ticketRef of ["EX-1", "EX-7"])
    assert.deepEqual(
      (await strict.start(`duplicate-downgrade-${ticketRef}`, ticketRef, "owner", "ticket_without_validation")).decline
        ?.recovery,
      { variant: "ref", recoveryRef: `work_type_mismatch:${strictId}` },
    );
  assert.equal(await storedCount(strict.asOwner), 2);
});

// Why: matching the installed packs is insufficient once the active release has been revoked.
test("a default start refuses a revoked active release before reading the tracker", async (t) => {
  const { context, release, start, trackerReads } = await setup(t);
  await revokeRuntimeRelease(
    context,
    { workflowId: "revoke", effectSeq: 0 },
    { releaseId: release.releaseId, reason: "broken", revokedAt: new Date().toISOString() },
  );
  assert.deepEqual((await start("revoked-release")).decline?.recovery, {
    variant: "ref",
    recoveryRef: "work_type_release_mismatch",
  });
  assert.equal(await trackerReads(), 0);
});

// Closing admission must win even after the tracker answered, while the start is waiting for its lock.
test("a waiting start checks readiness under the start lock", async (t) => {
  const { env, publish } = boot(t);
  const { start, trackerReads, projectId, owner } = await setup(t, { env });
  publish([projectId]);
  const operator = await operatorClient();
  try {
    await operator.query("begin");
    await operator.query("select pg_advisory_xact_lock(hashtextextended($1, 3))", [projectId]);
    const pending = start("draining");
    await waiting(operator, 1);
    assert.equal(await trackerReads(), 1);
    publish([]);
    await operator.query("commit");
    const receipt = await pending;
    assert.deepEqual(receipt.decline, {
      code: "unroutable",
      recovery: { variant: "ref", recoveryRef: "project_not_ready" },
    });
    assert.deepEqual((await owner.listWork()).items, []);
    publish([projectId]);
    assert.deepEqual(await start("draining"), receipt);
    assert.equal((await start("later")).disposition, "applied");
  } finally {
    await operator.end();
  }
});

// Why: activation must wait for a start that already checked its release and is still storing the intake.
test("release activation cannot overtake a start that checked its release", async (t) => {
  const { context, projectId, start } = await setup(t);
  const operator = await operatorClient();
  try {
    await operator.query("begin");
    await operator.query(`set local app.project_id='${projectId}'`);
    // The same try of the ticket stops this start at its insert. A table lock would also stop those of other test files.
    await operator.query(
      `insert into public.intakes values
       ($1,'held','tracker:workspace-1','id-EX-1',1,'held','task','{}','{}',null,null,now())`,
      [projectId],
    );
    const started = start("first");
    await waiting(operator, 1);
    const refused = assert.rejects(
      recordRuntimeRelease(context, { workflowId: "next-release", effectSeq: 0 }, aRelease({ releaseId: "second" })),
      /Changing the active release while items are open/,
    );
    // Keep both promise rejections observable after releasing the start.
    const outcomes = Promise.all([started, refused]);
    void outcomes.catch(() => {});
    await waiting(operator, 2);
    await operator.query("rollback");
    assert.equal((await outcomes)[0].disposition, "applied");
  } finally {
    await operator.end();
  }
});

function talkCli(baseUrl: string, state: string, ...args: string[]) {
  return execFileSync(process.execPath, [fileURLToPath(new URL("../../cli/src/main.ts", import.meta.url)), ...args], {
    encoding: "utf8",
    stdio: "pipe",
    env: { FACTORY_STATE_DIR: state, FACTORY_API_URL: baseUrl, FACTORY_TOKEN: "token-owner" },
  });
}

// A refused remark must leave no receipt or citation. A lost terminal reply must never make a second remark.
test("only the owner can steer the writer, and the terminal recovers the original receipt", async (t) => {
  const s = await setup(t, { scan: true });
  const { itemId, runId } = await startRun(s, "writing", { writing: "b".repeat(40) });
  const { owner, member } = s;
  const send = (text: string, client = owner, commandId = "remark") => {
    assert.ok(validateCommandId(commandId));
    return client.submitSteer(itemId, {
      commandId,
      expectedRevision: "0",
      schemaId: "urn:factory:work:SubmitSteer:1",
      payload: { variant: "direct", text, target: { variant: "run", runId }, reviewedThrough: 0 },
    });
  };
  await assert.rejects(send("change", s.unverified), problem("access_denied"));
  await assert.rejects(member.getWriterTalk(itemId), problem("access_denied"));
  await assert.rejects(send("protected-command", member), problem("access_denied"));
  await assert.rejects(
    send("pause"),
    (error) => error instanceof ApiError && error.problem.code === "scan_timeout" && error.problem.retryable,
  );
  const wrapped = Buffer.from("token-owner").toString("base64").replace(/.{8}/g, "$&\n");
  for (const text of ["protected-command", "pattern-hit", "token-owner", wrapped]) {
    await assert.rejects(send(text), problem("quarantined"));
  }
  assert.deepEqual(await s.asOwner("select citation_id from public.citations"), []);
  assert.deepEqual(await owner.getWriterTalk(itemId), { itemId, runId, revision: "0", entries: [] });
  const root = await mkdtemp(join(tmpdir(), "factory-talk-"));
  let state = root;
  t.after(() => rm(root, { recursive: true, force: true }));
  const cli = (...args: string[]) => talkCli(s.baseUrl, state, ...args);
  const text = "Keep the old spelling.\x1b[2J";
  const steer = () => cli("steer", itemId, text, "--command-id", "remark");
  assert.match(steer(), /Recorded/);
  assert.match(steer(), /Already recorded/);
  state = join(root, "fresh");
  assert.match(steer(), /Already recorded/);
  const shown = cli("talk", itemId);
  assert.match(shown, /Keep the old spelling.*Not yet received/);
  assert.ok(!shown.includes("\x1b"));
  assert.equal((await owner.getWriterTalk(itemId)).entries.length, 1);
  await assert.rejects(send("different"), problem("IDEMPOTENCY_CONFLICT"));
  assert.equal((await send("late", owner, "late")).decline?.code, "stale_revision");
  assert.throws(() => cli("steer", itemId, "late", "--command-id", "late"), /declined: stale_revision/);
  await s.asOwner("update public.items_projection set status='delivered' where item_id=$1", [itemId]);
  assert.match(cli("talk", itemId), /Keep the old spelling.*Not received/);
  const review = await startRun(s, "reading", { reviews: "a".repeat(40) });
  assert.equal((await owner.getWriterTalk(review.itemId)).runId, undefined);
});

// Seed a posted question to exercise the API independently of the writer.
async function postedQuestion(t: TestContext, text: string, options: string[]) {
  const s = await setup(t, { scan: true });
  const { projectId, asOwner, owner } = s;
  const { itemId, runId, assignmentId, logicalTurn } = await startRun(s, "writer", { writing: "b".repeat(40) });
  const read = () => owner.getWriterConversation(itemId);
  const scope = { itemId, pipelineId: itemId, runId };
  assert.deepEqual(await read(), { ...scope, revision: "0", reviewedThrough: 0, entries: [] });
  const waitUntil = "2099-01-02T00:00:00.000Z";
  const message: Message = {
    projectId,
    messageId: "ask",
    pipelineId: itemId,
    sequence: 1,
    correlationId: "ask",
    identity: { variant: "turn", requestIdentity: { logicalTurn, publicationSlot: 1 } },
    from: { kind: "run", instanceId: "local", actorId: runId },
    address: "human",
    resolvedAssignmentIds: [],
    kind: "question",
    artifactRefs: [],
    createdAt: now,
    body: {
      schemaId: "urn:factory:messaging:TypedMessageBody:1",
      value: { variant: "inline", data: { variant: "question", text, options } },
      labels: clean,
      provenanceRef: "ask",
      disclosureScopeRef: "local",
    },
  };
  await asOwner("update public.run_fences set run_state=$1", [JSON.stringify({ tag: "idle", runId })]);
  await asOwner("update public.turns set reserved=false,checkpoint_id='checkpoint'");
  await asOwner(
    `insert into public.staged_messages values
    ($1,$2,1,1,'pipeline_ask',decode($3,'hex'),'{"state":"posted","dispositionRef":"checkpoint"}')`,
    [projectId, assignmentId, digest({ text, options }).slice(7)],
  );
  await asOwner("insert into public.messages values ($1,'ask',$2,1,1,$3,1,$4)", [
    projectId,
    assignmentId,
    itemId,
    JSON.stringify(message),
  ]);
  await asOwner(
    `insert into public.asks(project_id,ask_id,run_id,assignment_id,logical_turn_seq,publication_slot,proposal,
    open,message_id,respondent_id,revision,opened_at,wait_until)
    values ($1,'ask',$2,$3,1,1,'{}',true,'ask',$4,'v1',$5,$6)`,
    [projectId, runId, assignmentId, `owner-${projectId}`, now, waitUntil],
  );
  return { ...s, scope, read, waitUntil, assignmentId };
}

test("the owner sees the writer's choices while idle and the selected option in order with remarks", async (t) => {
  const text = "Warn?\nYou\x1b[2J";
  const options = ["No", "Yes\u202e"];
  const { client, owner, member, unverified, stranger, baseUrl, scope, read, asOwner, waitUntil } =
    await postedQuestion(t, text, options);
  const { itemId, runId } = scope;
  for (const client of [member, unverified, stranger])
    await assert.rejects(client.getWriterConversation(itemId), problem("access_denied"));
  const question = {
    variant: "question",
    id: "ask",
    runId,
    sequence: 1,
    text,
    options,
    revision: "v1",
    openedAt: now,
    waitUntil,
    state: "open",
  };
  assert.deepEqual(await read(), { ...scope, revision: "1", reviewedThrough: 1, entries: [question] });
  assert.deepEqual(await client("chat").getWriterConversation(itemId), await read());
  const state = await mkdtemp(join(tmpdir(), "factory-conversation-"));
  t.after(() => rm(state, { recursive: true, force: true }));
  const cli = (...args: string[]) => talkCli(baseUrl, state, ...args);
  assert.match(cli("status", itemId), /^The writer has a question for you\.\nNext: .*\n {2}.*talk item-writer/m);
  const shown = cli("talk", itemId);
  assert.ok(shown.includes('Writer  "Warn?\\nYou\\u001b[2J"\n  1  "No"\n  2  "Yes\\u{202e}"'));
  assert.ok(shown.includes(`Question ask. Waiting for you until ${waitUntil}.`));
  // A separate remark advances the conversation but leaves the question revision intact.
  const post = async (commandId: string, text: string, sequence: number) => {
    assert.ok(validateCommandId(commandId));
    const receipt = await owner.submitSteer(itemId, {
      commandId,
      expectedRevision: String(sequence),
      schemaId: "urn:factory:work:SubmitSteer:1",
      payload: { variant: "direct", text, target: { variant: "run", runId }, reviewedThrough: sequence },
    });
    assert.ok(receipt.resultingRef);
    return receipt.resultingRef.id;
  };
  const id = await post("remark", "Keep it", 1);
  const command = ["answer", itemId, "ask", "2", "--command-id", "selection"];
  assert.match(cli(...command), /Recorded/);
  const answerId = (await owner.getCommand("selection")).resultingRef?.id;
  assert.ok(answerId);
  assert.match(cli(...command), /Recorded/);
  assert.deepEqual(JSON.parse(cli("talk", itemId, "--json")), {
    ...scope,
    revision: "3",
    reviewedThrough: 3,
    entries: [
      { ...question, state: "answered", answerId },
      { variant: "remark", sequence: 2, runId, id, text: "Keep it", state: "pending" },
      { variant: "answer", sequence: 3, runId, id: answerId, state: "pending", askId: "ask", optionId: "o2" },
    ],
  });
  assert.match(
    cli("talk", itemId),
    /Question ask\. Answered\.\nYou {2}"Keep it".*\nYou chose option 2 for question ask\./,
  );
  assert.doesNotMatch(cli("status", itemId), /talk item-writer/);
  // Fill the wire text limit. The answer cites an option without repeating its text.
  const remaining = 65536 - Buffer.byteLength(`${options.join("")}Keep it`);
  await asOwner("update public.messages set body=jsonb_set(body,'{body,value,data,text}',to_jsonb(repeat('x',$1)))", [
    remaining,
  ]);
  assert.equal((await read()).entries.length, 3);
  await asOwner("update public.asks set respondent_id='another'");
  await assert.rejects(read(), problem("access_denied"));
});

test("a conversation with unsafe options or too much UTF-8 text is withheld as a whole", async (t) => {
  const { read, asOwner } = await postedQuestion(t, "Warn?", ["No", "pattern-hit"]);
  const withheld = () => assert.rejects(read(), problem("POLICY_STORE_UNAVAILABLE"));
  await withheld();
  const replace = (text: string, option: string) =>
    asOwner(`update public.messages set body=jsonb_set(body,'{body,value,data}',$1::jsonb)`, [
      JSON.stringify({ variant: "question", text, options: ["No", option] }),
    ]);
  for (const option of ["token-owner", "pause"]) {
    await replace("Warn?", option);
    await withheld();
  }
  const exact = "é".repeat(32766);
  await replace(exact, "OK");
  assert.equal((await read()).entries.length, 1);
  await replace(exact, "Yes");
  await withheld();
});

// A pasted credential must not reach the receipt, the report history or a delivery.
test("step reports reject extra text and protected IDs before writing", async (t) => {
  const { owner, unverified, member, projectId, baseUrl, stepId, report, asOwner, cli } = await waitingStep(t);
  const input = report("claim", "2", "done");
  for (const client of [unverified, member])
    await assert.rejects(client.humanReport(stepId, input), problem("access_denied"));
  await assert.rejects(owner.humanReport(stepId, report("protected-command", "2", "failed")), problem("quarantined"));
  const secret = "private-browser-code";
  for (const field of ["text", "output", "note"]) {
    const body = { ...input, payload: { ...input.payload, [field]: secret } };
    await assert.rejects(owner.humanReport(stepId, body), TypeError);
    const response = await fetch(`${baseUrl}/v1/projects/${projectId}/human-steps/${stepId}/reports`, {
      method: "POST",
      headers: { authorization: "Bearer token-owner", "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, 400);
    assert.ok(!(await response.text()).includes(secret));
  }
  await assert.rejects(cli("owner", "steps", "report", stepId, "done", secret), {
    code: 2,
    stderr: /^(?![\s\S]*private-browser-code)/,
  });
  assert.deepEqual(await asOwner("select command_id from public.command_receipts where command_id<>'first'"), []);
  assert.deepEqual((await owner.getHumanStep(stepId)).reports.items, []);
  assert.deepEqual(await asOwner("select 1 from public.outbox where target_ref=$1", [stepId]), []);
});

// The two lock orders must both leave an unjudged report late. Only a guide check can close the step.
test("step reports replay the first receipt and judgment and stay local after closure", async (t) => {
  const { owner, projectId, stepId, scope, report, asOwner, desk, cli, restore, context } = await waitingStep(t);
  const read = () => owner.getHumanStepDetails(stepId);
  const send = (input: ReturnType<typeof report>) => owner.humanReport(stepId, input);
  const first = report("first-report", "2", "done");
  const [one, two] = await Promise.all([send(first), send(first)]);
  assert.deepEqual(one, two);
  assert.equal(one.disposition, "applied");
  await assert.rejects(send(report("first-report", "2", "failed")), problem("IDEMPOTENCY_CONFLICT"));
  await assert.rejects(send(report("stale", "2", "done")), problem("stale_revision"));
  const pending = await read();
  assert.equal(pending.view.state, "with_human");
  assert.deepEqual(
    pending.view.reports.items.map((r) => [r.reportId, r.text, r.disposition]),
    [[one.resultingRef?.id, "done", "pending"]],
  );
  assert.deepEqual(
    await asOwner(
      `select o.payload,r.xmin=o.xmin and r.xmin=s.xmin as together
      from public.step_reports s join public.outbox o on o.dedupe_key=s.report_id
      join public.command_receipts r on r.command_key::text=s.report_id where s.step_id=$1`,
      [stepId],
    ),
    [{ payload: { projectId, stepId, reportId: one.resultingRef?.id, outcome: "done" }, together: true }],
  );
  await assert.rejects(cli("owner", "steps", "report", stepId, "failed", "--revision", "2"), {
    code: 1,
    stderr: /stale_revision.*steps show/,
  });
  assert.match(await cli("owner", "steps", "report", stepId, "failed"), /Report recorded/);
  const [second, original] = (await read()).view.reports.items;
  assert.ok(original && second);
  const relay = (targets: RelayTargets) => relayOnce(context, targets, undefined, "dispatch");
  assert.equal((await relay(accepting))?.state, "delivered"); // Item start
  assert.equal((await relay(accepting))?.state, "delivered"); // First report
  // A missing workflow still needs attention while the report is pending.
  const missing = await relay({ ...accepting, dispatch: async () => "target_not_found" });
  assert.equal(missing?.state, "dead");
  const judge = desk["humanDesk.recordReport.v1"];
  const claim = { projectId, stepId, reportId: original.reportId };
  const accepted = { reportSeq: 1, disposition: "accepted" };
  assert.deepEqual(await judge({ ...claim, disposition: "accepted" }), accepted);
  assert.deepEqual(await judge({ ...claim, disposition: "report_while_checking" }), accepted);
  assert.deepEqual(await judge({ ...claim, reportId: second.reportId, disposition: "report_while_checking" }), {
    reportSeq: 2,
    disposition: "report_while_checking",
  });
  const before = await send(report("before", (await read()).revision, "unsure"));
  const close = (evidenceRef: string, observedAt: string, lastSeq: number) =>
    desk["humanDesk.recordStep.v1"]({
      scope,
      stepId,
      workflowId: `hs/${stepId}`,
      effectSeq: 2,
      outcome: {
        stepId,
        variant: "done",
        verificationEvidenceRef: { stepId, kind: "observation", result: "met", observedAt, evidenceRef },
        observationHistory: { count: 2, lastSeq: 2 },
        reportHistory: { count: lastSeq, lastSeq },
      },
    });
  const refused = { code: "UNVERIFIED_CLOSING_EVIDENCE" };
  await assert.rejects(close(original.reportId, now, 2), refused);
  restore();
  const proof = await desk["humanDesk.observeStep.v1"]({ scope, stepId, observationSeq: 2 });
  assert.ok(proof.variant === "met");
  await assert.rejects(close(proof.evidenceRef, proof.observedAt, 1), refused);
  // The third signal races closure after the relay has claimed it.
  const late = await relay({
    ...accepting,
    async dispatch(intent) {
      assert.equal(intent.dedupeKey, before.resultingRef?.id);
      await close(proof.evidenceRef, proof.observedAt, 2);
      return "target_not_found";
    },
  });
  assert.equal(late?.state, "delivered");
  await asOwner(
    `update public.intakes set record=record || '{"disposition":"dismissed","rejectionRef":"access_lost_again"}'`,
  );
  const finished = await relay({ ...accepting, dispatch: async () => "target_rejected" });
  assert.equal(finished?.state, "delivered");
  assert.deepEqual(await asOwner("select id from public.outbox where kind=1 and state<>2"), [{ id: missing.id }]);
  assert.deepEqual(await send(first), one);
  assert.deepEqual(await send(report("after", (await read()).revision, "done")).then((r) => r.disposition), "applied");
  const closed = await read();
  assert.equal(closed.view.state, "done");
  assert.deepEqual(
    closed.view.reports.items.map((r) => [r.text, r.disposition]),
    [
      ["done", "late_report"],
      ["unsure", "late_report"],
      ["failed", "report_while_checking"],
      ["done", "accepted"],
    ],
  );
  assert.equal(closed.view.reports.items[1]?.reportId, before.resultingRef?.id);
  assert.equal((await asOwner("select 1 from public.outbox where target_ref=$1", [stepId])).length, 3);
  assert.equal((await cli("owner", "steps", "show", stepId)).match(/late_report/g)?.length, 2);
  // One full page of newer reports must leave all four earlier reports reachable.
  await asOwner(
    `insert into public.step_reports(project_id,step_id,report_id,revision,outcome,received_at,disposition)
     select $1,$2,'older-page-'||n,n,'done',clock_timestamp(),'late_report' from generate_series(100,199) n`,
    [projectId, stepId],
  );
  const { items, nextCursor } = (await read()).view.reports;
  assert.equal(items.length, 100);
  assert.ok(nextCursor);
  assert.deepEqual((await owner.getHumanStep(stepId, { cursor: nextCursor })).reports, closed.view.reports);
  await asOwner("update public.human_steps set owner_key=sha256('another'::bytea) where step_id=$1", [stepId]);
  await assert.rejects(send(first), problem("access_denied"));
});

// Why: each code host names its own step. The request only says that access to the repository is missing.
test("a step opens and closes under the name that another code host's guide gives", async (t) => {
  const { owner, desk, stepId, scope, restore } = await waitingStep(t, "forge_read");
  const { view } = await owner.getHumanStepDetails(stepId);
  assert.deepEqual(view.recipe, { variant: "connector_setup", bindingRef: "forge_read" });
  restore();
  const proof = await desk["humanDesk.observeStep.v1"]({ scope, stepId, observationSeq: 2 });
  assert.ok(proof.variant === "met");
  const { observedAt, evidenceRef } = proof;
  await desk["humanDesk.recordStep.v1"]({
    scope,
    stepId,
    workflowId: `hs/${stepId}`,
    effectSeq: 2,
    outcome: {
      stepId,
      variant: "done",
      verificationEvidenceRef: { stepId, kind: "observation", result: "met", observedAt, evidenceRef },
      observationHistory: { count: 2, lastSeq: 2 },
      reportHistory: { count: 0, lastSeq: 0 },
    },
  });
  assert.equal((await owner.getHumanStep(stepId)).state, "done");
});

// Why: starting research under a reviewed project must never spend a writer run.
test("research starts two read-only stages with a research objective", async (t) => {
  const { start, context, asOwner, projectId } = await setup(t, { defaultWorkType: "ticket_with_review", scan: true });
  const first = await start("read", "EX-1", "owner", "research");
  const itemId = first.resultingRef?.id;
  assert.ok(itemId, JSON.stringify(first.decline));
  assert.match((await readItemIntake(context, itemId))?.ticket.objective.text ?? "", /^Research the ticket/);
  const [dispatched] = await asOwner(
    "select preconditions->'start'->'stagePlans' as plans from public.outbox where project_id=$1 and target_ref=$2",
    [projectId, itemId],
  );
  assert.deepEqual(Object.keys(dispatched?.plans ?? {}).sort(), ["brief", "investigate"]);
  const plans = JSON.stringify(dispatched?.plans);
  assert.equal(plans.match(/"roleMode":"code"/g)?.length, 2);
  assert.equal(plans.match(/"provider":"claude"/g)?.length, 2);
});

async function awaitingDirection(t: TestContext, opened?: Awaited<ReturnType<typeof setup>>) {
  const project = opened ?? (await setup(t, { scan: true }));
  const { projectId, asOwner, owner } = project;
  const { itemId } = await startRun(project, "brief");
  async function complete(stageId: string, result: ReturnType<typeof briefOf> | ReturnType<typeof reportOf>) {
    const { runId, traversalId } = result;
    await asOwner("update public.items_projection set work_type='research',route=$2 where project_id=$1", [
      projectId,
      JSON.stringify([{ stageId, traversalId }]),
    ]);
    await asOwner(
      "update public.turns set reserved=false,checkpoint_id=$3,command_digest=$4,checkpoint=$5 where project_id=$1 and run_id=$2",
      [
        projectId,
        runId,
        stageId,
        Buffer.alloc(32),
        JSON.stringify({
          resultDigest: digest(result),
          disposition: { labels: { ...clean, untrusted: true, uSources: [runId] } },
        }),
      ],
    );
    await asOwner(`update public.run_fences set run_state='{"tag":"completed"}' where project_id=$1 and run_id=$2`, [
      projectId,
      runId,
    ]);
  }
  await complete("brief", briefOf(projectId));
  const { result } = await owner.getResearchResult(itemId);
  assert.ok(result.variant === "brief" && result.expectedRevision);
  const { expectedRevision } = result;
  const command = (commandId: string) => {
    assert.ok(validateCommandId(commandId));
    return {
      commandId,
      schemaId: "urn:factory:work:SubmitDirection:1" as const,
      expectedRevision,
      payload: { traversalId: result.brief.traversalId, resultDigest: result.resultDigest, choice: "2" as const },
    };
  };
  return { ...project, itemId, command, complete };
}

// A retry with the same command ID must still be able to apply the choice.
test("research direction leaves no receipt during file and scanner outages", async (t) => {
  const { itemId, owner, command, resultFault } = await awaitingDirection(t);
  const submit = () => owner.submitDirection(itemId, command("choose"));
  for (const fault of ["io", "timeout", "scan_failed"]) {
    await resultFault(fault);
    await assert.rejects(submit(), problem(fault === "timeout" ? "scan_timeout" : "POLICY_STORE_UNAVAILABLE"));
    await assert.rejects(owner.getCommand("choose"), problem("access_denied"));
  }
  await resultFault("");
  assert.equal((await submit()).disposition, "applied");
});

// The owner already saw the brief before the scanner started withholding it.
test("research direction can decline a withheld brief but cannot select its text", async (t) => {
  const { itemId, owner, command, resultFault } = await awaitingDirection(t);
  await resultFault("withhold");
  assert.deepEqual((await owner.getResearchResult(itemId)).result, { variant: "unavailable" });
  assert.equal((await owner.submitDirection(itemId, command("choose"))).decline?.code, "invalid_request");
  const decline = command("stop");
  const answer = await owner.submitDirection(itemId, {
    ...decline,
    payload: { ...decline.payload, choice: "decline" },
  });
  assert.equal(answer.disposition, "applied");
});

// Why: only a verified owner may answer the exact brief and a lost response must survive a change of stage.
test("research direction is bound once and the report replaces the brief", async (t) => {
  const project = await awaitingDirection(t);
  const { owner, member, unverified, itemId, command, complete, projectId, asOwner } = project;
  const submit = command("choose");
  for (const client of [member, unverified])
    await assert.rejects(client.submitDirection(itemId, submit), problem("access_denied"));
  assert.equal(
    (await owner.submitDirection(itemId, { ...command("old"), expectedRevision: "0" })).decline?.code,
    "stale_revision",
  );
  assert.equal(
    (
      await owner.submitDirection(itemId, {
        ...command("wrong"),
        payload: { ...submit.payload, resultDigest: digest("other") },
      })
    ).decline?.code,
    "stale_revision",
  );
  assert.equal(
    (await owner.submitDirection(itemId, { ...command("outside"), payload: { ...submit.payload, choice: "3" } }))
      .decline?.code,
    "invalid_request",
  );
  const applied = await owner.submitDirection(itemId, submit);
  assert.equal(applied.disposition, "applied");
  assert.equal((await owner.submitDirection(itemId, command("again"))).decline?.code, "stale_revision");
  await startRun(project, "report", { item: "brief" });
  await complete("investigate", reportOf(projectId));
  assert.deepEqual(await owner.submitDirection(itemId, submit), applied);
  const report = (await owner.getResearchResult(itemId)).result;
  assert.ok(report.variant === "report");
  assert.deepEqual(report.report, reportOf(projectId));
  assert.deepEqual(
    await asOwner(
      "select payload from public.outbox where project_id=$1 and contract='urn:factory:pipeline:DirectionReceived:1'",
      [projectId],
    ),
    [{ payload: { projectId, itemId, traversalId: submit.payload.traversalId } }],
  );
});

// Why: a kind added later must not deliver a report that nobody can read.
test("a report is read by the item's route, whatever its kind is called", async (t) => {
  const project = await setup(t, { scan: true });
  const { projectId, asOwner, owner } = project;
  const { itemId, runId } = await startRun(project, "report", { item: "brief" });
  const report = reportOf(projectId);
  const resultDigest = digest(report);
  const labels = { ...clean, untrusted: true, uSources: [runId] };
  await asOwner(
    "update public.turns set reserved=false,checkpoint_id='checkpoint',command_digest=$3,checkpoint=$4 where project_id=$1 and run_id=$2",
    [projectId, runId, Buffer.alloc(32), JSON.stringify({ resultDigest, disposition: { labels } })],
  );
  await asOwner(`update public.run_fences set run_state='{"tag":"completed"}' where project_id=$1 and run_id=$2`, [
    projectId,
    runId,
  ]);
  const read = async (workType: string, stageId: string) => {
    await asOwner("update public.items_projection set work_type=$2,route=$3 where project_id=$1", [
      projectId,
      workType,
      JSON.stringify([{ stageId, traversalId: report.traversalId }]),
    ]);
    return (await owner.getResearchResult(itemId)).result;
  };
  assert.deepEqual(await read("survey", "investigate"), { variant: "report", report, labels, resultDigest });
  // A stage that changes the repository stores a result too.
  assert.deepEqual(await read("ticket_with_review", "implement"), { variant: "none" });
});

// A foreign or stale screen cannot select anything. A retry of the command that won must keep its receipt.
test("only the owner can answer once with the reviewed question, pipeline and option", async (t) => {
  const {
    owner,
    member,
    unverified,
    client,
    context,
    assignmentId,
    read,
    scope: { itemId, runId },
  } = await postedQuestion(t, "Keep both?", ["One", "Both"]);
  const original = await read();
  const send = (
    id: string,
    expectedRevision = "v1",
    optionId = "o2",
    who = owner,
    pipeline: string = itemId,
    replyTo = "ask",
  ) => {
    assert.ok(validateCommandId(id));
    return who.answerAsk(pipeline, {
      commandId: id,
      expectedRevision,
      schemaId: "urn:factory:human-desk:AnswerAsk:1",
      payload: { askId: "ask", replyTo, choice: { variant: "option", optionId } },
    });
  };
  const other = await setup(t);
  for (const denied of [member, unverified, client("chat"), client("owner", other.projectId)])
    await assert.rejects(send("denied", "v1", "o2", denied), problem("access_denied"));
  // An owner authenticated in a second project cannot reach the first project's item there either.
  assert.equal((await send("foreign", "v1", "o2", other.owner)).decline?.code, "unroutable");
  assert.equal((await send("revision", "other")).decline?.code, "stale_revision");
  assert.equal((await send("option", "v1", "o3")).decline?.code, "invalid_request");
  assert.equal((await send("pipeline", "v1", "o1", owner, "elsewhere")).decline?.code, "unroutable");
  await assert.rejects(send("wrong", "v1", "o1", owner, itemId, "different"), problem("invalid_request"));
  const commandId = "text";
  assert.ok(validateCommandId(commandId));
  await assert.rejects(
    owner.answerAsk(itemId, {
      commandId,
      expectedRevision: "v1",
      schemaId: "urn:factory:human-desk:AnswerAsk:1",
      payload: { askId: "ask", replyTo: "ask", choice: { variant: "text", text: "Both" } },
    }),
    problem("invalid_request"),
  );
  assert.deepEqual(await read(), original);
  const [first, retry] = await Promise.all([send("answer"), send("answer")]);
  assert.equal(first.disposition, "applied");
  assert.deepEqual(retry, first);
  assert.equal(first.actor.actorId, `owner-${first.projectId}`);
  await assert.rejects(send("answer", "v1", "o1"), problem("IDEMPOTENCY_CONFLICT"));
  assert.equal((await send("again")).decline?.code, "stale_revision");
  // A retry after a lost response must leave just one wake, routed to the original writer.
  const wakes: unknown[] = [];
  const targets: RelayTargets = {
    ...accepting,
    dispatch: async ({ target, contract, payload }) => {
      wakes.push({ target, contract, payload });
      return "delivered";
    },
  };
  await relayOnce(context, targets, undefined, "dispatch");
  assert.equal(await relayOnce(context, targets, undefined, "dispatch"), null);
  assert.deepEqual(wakes, [
    {
      target: runId,
      contract: "urn:factory:session:MailboxWakeup:1",
      payload: { projectId: first.projectId, recipientAssignmentId: assignmentId, eventId: first.resultingRef?.id },
    },
  ]);
  assert.deepEqual(
    (await read()).entries.map((e) => e.variant),
    ["question", "answer"],
  );
});

// A late click can beat the workflow timer to storage. A replacement can also leave a stale card on screen.
for (const expired of [true, false])
  test(`answer refuses a question that ${expired ? "expired" : "lost its writer"} without changing it`, async (t) => {
    const {
      owner,
      asOwner,
      read,
      scope: { itemId },
    } = await postedQuestion(t, "Keep both?", ["One", "Both"]);
    if (expired) await asOwner("update public.asks set wait_until=opened_at");
    else await asOwner("update public.run_fences set terminal=true");
    const before = await read();
    const commandId = "late";
    assert.ok(validateCommandId(commandId));
    const result = await owner.answerAsk(itemId, {
      commandId,
      expectedRevision: "v1",
      schemaId: "urn:factory:human-desk:AnswerAsk:1",
      payload: { askId: "ask", replyTo: "ask", choice: { variant: "option", optionId: "o2" } },
    });
    assert.deepEqual(result.decline?.recovery, {
      variant: "ref",
      recoveryRef: expired ? "question_expired" : "question_replaced",
    });
    assert.deepEqual(await read(), before);
  });
