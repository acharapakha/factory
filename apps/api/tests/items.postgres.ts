// Items over HTTP on PostgreSQL. Run by packages/platform-db/tests/postgres.sh.
import { afterEach, describe, expect, it } from "bun:test";
import { execFile, execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { chmodSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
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
import {
  observeTrackerUpdate,
  trackerUpdates,
  whyOwnWorkTypeCannotRun,
} from "@acharapakha/factory-features/intake/api";
import { loadOwnWorkTypes } from "@acharapakha/factory-platform/own";
import { loadPacks } from "@acharapakha/factory-platform/packs";
import {
  admitCapacitySlot,
  confirmLost,
  fenceAttempt,
  hasOpenItems,
  noteStandstills,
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
  takeOverWork,
  takeStageTurn,
  ticketChatStore,
} from "@acharapakha/factory-platform-db";
import {
  clean,
  closeLiveProjects,
  now,
  openOwner,
  openProject,
  startRun,
} from "@acharapakha/factory-platform-db/live-run";
import { aFence, aLogicalTurn, aRelease, testRunRules } from "@acharapakha/factory-testkit";
import { operatorClient } from "@acharapakha/factory-testkit/postgres";
import { intakeBindings } from "../src/bindings/intake.ts";
import { keepOfflineWork } from "../src/bindings/offline-takeover.ts";
import { spendBindings } from "../src/bindings/spend.ts";
import { ticketsBeforeRestart } from "../src/bindings/work.ts";
import { chatOf, principal } from "./fixtures/client-sessions.ts";
import { closeFixtures, fixtureCleanups, privateRoot } from "./fixtures/folder.ts";
import { callHandlers } from "./fixtures/handlers.ts";
import { baseUrl as memoryUrl, serveSdk } from "./fixtures/http.ts";
import { clientAuth, itemSource } from "./fixtures/items-service.ts";
import { ownSpendOnly, workPages } from "./fixtures/read-pages.ts";
import { boot, waiting } from "./fixtures/readiness.ts";
import "@acharapakha/factory-testkit/leftovers";

async function projectWithRelease() {
  const project = await openProject();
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

  return { ...project, release };
}

async function setup(
  { defaultWorkType = "ticket_without_validation", scan = false, env = {} } = {},
  existing?: Awaited<ReturnType<typeof projectWithRelease>>,
) {
  const project = existing ?? (await projectWithRelease());
  const { projectId } = project;

  // The operations are the app's own, so they run as in the service: in their own process.
  const code = `
    import { operatorClient } from "@acharapakha/factory-testkit/postgres";
    import { openRepositories } from "@acharapakha/factory-platform-db";
    import { admissionBindings } from "./src/bindings/admission.ts";
    import { chatReach } from "./src/bindings/chat-login.ts";
    import { commandBindings } from "./src/bindings/commands.ts";
    import { handoffBindings } from "./src/bindings/handoffs.ts";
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
    const source = await itemSource(PROJECT, WORK_TYPE);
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
      ...handoffBindings(db, "test"),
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
  fixtureCleanups.push(async () => {
    child.kill("SIGKILL");
    await closed;
  });
  const { stdout } = child;
  if (!stdout) expect.unreachable();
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
    if (!validateCommandId(id)) expect.unreachable();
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
    if (!(typeof reads === "number")) expect.unreachable();
    return reads;
  };
  return {
    ...project,
    baseUrl,
    client,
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

async function waitingStep(bindingRef?: string) {
  const project = await setup({ scan: true });
  const { start, projectId, context, asOwner, actor, baseUrl } = project;
  let restored = false;
  const itemId = (await start("first")).resultingRef?.id;
  if (!validateItemId(itemId)) expect.unreachable();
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
  if (!guide) expect.unreachable();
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
  if (!(validateAssignmentId(assignmentId) && validateCommandId(commandId))) expect.unreachable();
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
  if (!("stepId" in created)) expect.unreachable();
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
          timeout: 30_000,
        },
      )
    ).stdout;
  const report = (commandId: string, expectedRevision: string, outcome: "done" | "failed" | "unsure") => {
    if (!validateCommandId(commandId)) expect.unreachable();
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

async function slotProject() {
  const project = await setup();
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
    if (!validateItemId(itemId)) expect.unreachable();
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
      if ((await admit()).variant !== "unavailable") expect.unreachable();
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

const accepting: RelayTargets = {
  decideItemEnd: () => "cancelled",
  canAbandon: async () => true,
  check: async () => "absent",
  dispatch: async () => "delivered",
  inspect: async () => ({ state: "open" }),
  publishWake: async () => {},
};

/** One item whose workflow no longer answers, and the owner's cancels of it. */
async function lostItem(startReply: "delivered" | "uncertain" | "target_rejected" = "delivered") {
  const project = await setup();
  const { start, owner, context, projectId, asOwner } = project;
  const ref = (await start("one")).resultingRef;
  const id = ref?.id;
  if (!(validateItemId(id) && ref?.provenanceRef)) expect.unreachable();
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
  const neverAsked: RelayTargets["inspect"] = async () => expect.unreachable("only a cancel asks");
  expect<unknown>((await relay(neverAsked))?.state).toBe(
    { delivered: "delivered", uncertain: "pending", target_rejected: "pending" }[startReply],
  );
  const cancel = async (name: string, reason?: string) => {
    const { revision } = await owner.getWorkStatus(id);
    if (!(validateCommandId(name) && revision)) expect.unreachable();
    const { disposition } = await owner.cancelWork(id, {
      commandId: name,
      schemaId: "urn:factory:work:CancelWork:1",
      expectedRevision: revision,
      payload: { target: { variant: "item" }, ...(reason && { reason }) },
    });
    if (disposition !== "accepted") expect.unreachable();
  };
  return { ...project, id, relay, cancel, intakeId: ref.provenanceRef };
}

async function afterOutage() {
  const project = await setup();
  const { start, asOwner, context } = project;
  const id = (await start("one")).resultingRef?.id;
  if (!validateItemId(id)) expect.unreachable();
  const first = await relayOnce(context, { ...accepting, check: async () => "uncertain" });
  if (first?.outcome !== "never_sent") expect.unreachable();
  await asOwner("update public.outbox set next_try=now() where target_ref=$1", [id]);
  return { ...project, id };
}

const acceptMissing = (id: string) => `End ${id} even though its workflows may still run and publish`;

function talkCli(baseUrl: string, state: string, ...args: string[]) {
  return execFileSync(process.execPath, [fileURLToPath(new URL("../../cli/src/main.ts", import.meta.url)), ...args], {
    encoding: "utf8",
    stdio: "pipe",
    env: { FACTORY_STATE_DIR: state, FACTORY_API_URL: baseUrl, FACTORY_TOKEN: "token-owner" },
  });
}

// Seed a posted question to exercise the API independently of the writer.
async function postedQuestion(text: string, options: string[]) {
  const s = await setup({ scan: true });
  const { projectId, asOwner, owner } = s;
  const { itemId, runId, assignmentId, logicalTurn } = await startRun(s, "writer", { writing: "b".repeat(40) });
  const read = () => owner.getWriterConversation(itemId);
  const scope = { itemId, pipelineId: itemId, runId };
  expect(await read()).toStrictEqual({ ...scope, revision: "0", reviewedThrough: 0, entries: [] });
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

async function awaitingDirection(opened?: Awaited<ReturnType<typeof setup>>) {
  const project = opened ?? (await setup({ scan: true }));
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
  if (!(result.variant === "brief" && result.expectedRevision)) expect.unreachable();
  const { expectedRevision } = result;
  const command = (commandId: string) => {
    if (!validateCommandId(commandId)) expect.unreachable();
    return {
      commandId,
      schemaId: "urn:factory:work:SubmitDirection:1" as const,
      expectedRevision,
      payload: { traversalId: result.brief.traversalId, resultDigest: result.resultDigest, choice: "2" as const },
    };
  };
  return { ...project, itemId, command, complete };
}

describe("items", () => {
  afterEach(closeLiveProjects);

  afterEach(() => closeFixtures());

  it("keeps an offline takeover after the service restarts and releases the ticket's place", async () => {
    const project = await lostItem();
    const { id, context, db, projectId, asOwner, intakeId } = project;
    await recordAdmission(context, intakeId, { variant: "admitted", repository: "repo", baseRevision: "base" });
    const { runId } = await startRun(project, "offline", { item: id.slice("item-".length) });
    await asOwner(
      "insert into public.stage_turns values ($1,$2,'traversal-offline','agent',1,false,true,now(),'claim',now(),null)",
      [projectId, id],
    );
    await closeFixtures(); // Stop the API before the owner takes over.
    const scope = await db.resolveScope(principal(`owner-${projectId}`), projectId);
    if (!scope.ok) expect.unreachable();
    const home = privateRoot();
    const data = join(home, "data");
    const workspace = join(data, "projects", projectId, "runs", runId, "workspace");
    await mkdir(join(workspace, ".git"), { recursive: true });
    await writeFile(join(workspace, "uncommitted"), "unfinished work");
    await mkdir(join(data, projectId, "host"), { recursive: true });
    const runs = await readTogether(scope.value, (read) => read.workRuns(id));
    const {
      folders: [kept],
    } = await keepOfflineWork(home, data, projectId, id, runs);
    const signal = AbortSignal.timeout(10_000);
    const inspect = async () => ({ state: "closed" as const, runs: [runId] });
    const ending = await confirmLost(scope.value, id, false, inspect, {
      signal,
      canAbandon: undefined,
      reports: undefined,
    });
    const commandId = "offline-takeover";
    if (!kept || typeof ending === "string" || !validateCommandId(commandId)) expect.unreachable();
    let closed = false;
    const receipt = await takeOverWork(
      scope.value,
      {
        commandId,
        operationName: "TakeOverWork",
        target: id,
        preconditions: {},
        payload: {},
        originalSchemaId: "urn:factory:work:TakeOverWork:1",
        causation: { variant: "root", correlationId: commandId },
        servingBuild: "test",
      },
      {
        item: ending,
        close: async () => {
          closed = true;
        },
      },
    );
    expect(closed).toBe(true);
    expect(receipt.disposition).toBe("applied");

    const restarted = await setup({}, project);
    await recoverStageTurns(context, {
      inspect,
      signal,
      clean: async () => true,
      probe: async () => {},
      report: (line) => expect.unreachable(line),
    });
    expect((await restarted.owner.getWorkStatus(id)).status).toBe("taken_over");
    expect((await readRunState(context, runId))?.state.tag).toBe("cancelled");
    expect(await hasOpenItems(context)).toBe(false);
    expect((await restarted.start("again")).decline?.recovery).toEqual({
      variant: "ref",
      recoveryRef: "ticket_taken_over",
    });
    await rm(workspace, { recursive: true });
    expect(await readFile(join(kept.path, "uncommitted"), "utf8")).toBe("unfinished work");
  });

  it("takes over running work through its cancellation and replays the handoff", async () => {
    const { projectId, context, actor, owner, member, client, start, asOwner } = await setup({ scan: true });
    const id = (await start("first")).resultingRef?.id;
    const commandId = "take-active";
    if (!validateItemId(id) || !validateCommandId(commandId)) expect.unreachable();
    expect((await relayOnce(context, accepting, undefined, "dispatch"))?.state).toBe("delivered");
    await asOwner(
      `insert into public.items_projection values ($1,$2,'task','running',0,'{"variant":"stable"}','manifest','[]',1,'origin',null)`,
      [projectId, id],
    );
    const agent = client("takeover");
    const command = { commandId, schemaId: "urn:factory:work:TakeOverWork:1" as const, payload: {} };
    await expect(member.takeOverWork(id, command)).rejects.toMatchObject(problem("access_denied"));
    expect(await relayOnce(context, accepting, undefined, "dispatch")).toBeNull();

    const started = await agent.takeOverWork(id, command);
    expect(started.disposition).toBe("accepted");
    expect(await agent.takeOverWork(id, command)).toEqual(started);
    expect((await owner.getWorkStatus(id)).status).toBe("running");

    let key: string | undefined;
    expect(
      (
        await relayOnce(
          context,
          {
            ...accepting,
            dispatch: async ({ dedupeKey, payload }) => {
              expect(payload).toMatchObject({
                variant: "cancel",
                commandKey: dedupeKey,
                itemId: id,
                expectedRevision: "1",
              });
              key = dedupeKey;
              return { variant: "applied", operationRef: dedupeKey };
            },
          },
          undefined,
          "dispatch",
        )
      )?.state,
    ).toBe("delivered");
    expect(await agent.getCommand(commandId)).toEqual(started);
    const commandKey = key;
    if (!commandKey) expect.unreachable("The cancellation must have a delivery key");
    const move = (fromState: "running" | "stopping", toState: "stopping" | "cancelled", effectSeq: number) => {
      const eventId = `takeover-${toState}`;
      const causation = { variant: "command" as const, correlationId: commandId, commandId };
      return recordItemTransition(
        context,
        {
          projectId,
          itemId: id,
          workflowId: `wi/${id}`,
          effectSeq,
          fromState,
          toState,
          commandKey,
        },
        {},
        {
          eventId,
          contexts: [{ kind: "item", id }],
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
    };
    await move("running", "stopping", 1);
    expect((await owner.getWorkStatus(id)).status).toBe("stopping");
    await move("stopping", "cancelled", 2);

    const receipt = await agent.getCommand(commandId);
    expect(receipt.disposition).toBe("applied");
    const handoffs: unknown[] = [];
    expect(await agent.takeOverWork(id, command, { onTakeoverDetails: (handoff) => handoffs.push(handoff) })).toEqual(
      receipt,
    );
    const status = await owner.getWorkStatus(id);
    expect(status.status).toBe("taken_over");
    expect(handoffs).toMatchObject([{ actor: { kind: "agent", name: "outside-agent" }, at: status.lastTransitionAt }]);
  });

  for (const end of ["cancelled", "failed"]) {
    it(`an authorized caller can take over a ${end} item and keep its publication`, async () => {
      const { projectId, context, owner, member, stranger, unverified, client, start, asOwner } = await setup({
        scan: true,
      });
      const ref = (await start("first")).resultingRef;
      const id = ref?.id;
      if (!validateItemId(id) || !ref?.provenanceRef) expect.unreachable();
      const take = (who: typeof owner, commandId: string, call?: Parameters<typeof owner.takeOverWork>[2]) => {
        if (!validateCommandId(commandId)) expect.unreachable();
        return who.takeOverWork(id, { commandId, schemaId: "urn:factory:work:TakeOverWork:1", payload: {} }, call);
      };
      expect((await take(owner, "early")).decline?.recovery).toEqual({
        variant: "ref",
        recoveryRef: "takeover_requires_end",
      });
      await recordAdmission(context, ref.provenanceRef, {
        variant: "admitted",
        repository: "repo",
        baseRevision: "base",
      });
      await asOwner(
        `update public.intakes set ticket=ticket || '{"tracker":{"teamId":"team","stateId":"working"}}'::jsonb where item_id=$1`,
        [id],
      );
      await asOwner(
        `insert into public.items_projection values ($1,$2,'task',$3,0,'{"variant":"stable"}','manifest','[]',1,'origin','old_reason')`,
        [projectId, id, end],
      );
      for (const who of [member, stranger, unverified, client("chat")])
        await expect(take(who, "forbidden")).rejects.toMatchObject(problem("access_denied"));
      expect((await owner.getWorkStatus(id)).status).toBe(end);
      expect((await owner.getWorkReason(id)).endReason).toBe("old_reason");
      const [pending] = await trackerUpdates(context);
      if (pending?.desired !== "unstarted") expect.unreachable();
      await asOwner(
        `insert into public.operations values ($1,'publish','publish','digest',$2,'in_progress','digest','{}')`,
        [projectId, JSON.stringify({ scope: { itemId: id }, effectClass: "open_pr" })],
      );
      expect((await take(owner, "shipping")).decline?.recovery).toEqual({
        variant: "ref",
        recoveryRef: "takeover_pending_shipment",
      });
      await asOwner("update public.operations set state='complete' where project_id=$1 and operation_id='publish'", [
        projectId,
      ]);
      await asOwner(
        `insert into public.steps values ($1,'publish','open',1,'{"action":"open_pr"}','{"tag":"verified"}')`,
        [projectId],
      );
      const sweep = async () => {
        const operations: string[] = [];
        await recoverStageTurns(context, {
          signal: new AbortController().signal,
          inspect: async () => expect.unreachable(),
          clean: async () => true,
          probe: async (operation) => {
            operations.push(operation);
          },
          report: (line) => expect.unreachable(line),
        });
        return operations;
      };
      expect(await sweep()).toEqual(["publish"]);
      if (end === "cancelled") {
        // The tracker confirmed both the original start and the ordinary cancellation.
        await asOwner(
          `insert into public.tracker_updates
            select project_id,item_id,intake_id,'started','ready','working','confirmed',null,1,1
            from public.intakes where item_id=$1`,
          [id],
        );
        await asOwner(
          `update public.tracker_updates set state='confirmed',target_state_id='ready',confirmation=2
          where item_id=$1 and desired='unstarted'`,
          [id],
        );
      }
      const caller = end === "cancelled" ? client("takeover") : owner;
      const details: unknown[] = [];
      const actors: unknown[] = [];
      const receipt = await take(caller, "take", { onTakeoverDetails: (detail) => details.push(detail) });
      expect(receipt.disposition).toBe("applied");
      const status = await member.getWorkStatus(id, { onTakeoverActors: (rows) => actors.push(...rows) });
      if (end === "cancelled") {
        expect(receipt.actor).toMatchObject({ kind: "client", via: "outside-agent" });
        expect(details).toMatchObject([
          { actor: { kind: "agent", name: "outside-agent" }, at: status.lastTransitionAt },
        ]);
        expect(actors).toEqual([{ kind: "agent", name: "outside-agent" }]);
      } else expect(actors).toEqual([{ kind: "owner" }]);
      expect(status.status).toBe("taken_over");
      expect(status.lastTransitionAt).toBeDefined();
      expect(await take(caller, "take")).toEqual(receipt);
      expect((await take(owner, "repeat")).disposition).toBe("applied");
      expect(await owner.getWorkStatus(id)).toEqual(status);
      expect(await owner.getWorkReason(id)).toEqual({ projectId, itemId: id });
      expect((await owner.getWorkProgress(id)).waitsFor).toBeUndefined();
      expect((await owner.getWorkTiming(id)).status).toBe("taken_over");
      const page = await member.listWork({});
      expect(page.items[0]?.status).toEqual(status);
      expect(page.items[0]?.reason).toEqual({ projectId, itemId: id });
      const [restart] = await trackerUpdates(context);
      if (restart?.desired !== "started") expect.unreachable();
      expect(restart.expectedStateId).toBe(end === "cancelled" ? "ready" : "working");
      const observed = {
        ...restart,
        stateId: restart.expectedStateId,
        authorized: true,
        states: [{ teamId: "team", id: "working", category: "started" as const, name: "In Progress" }],
      };
      const move = await observeTrackerUpdate(context, restart, observed);
      if (end === "cancelled") expect(move).toEqual({ issueId: restart.issueId, stateId: "working" });
      else expect(move).toBeUndefined();
      expect((await start("again")).decline?.recovery).toEqual({ variant: "ref", recoveryRef: "ticket_taken_over" });
      const { working, takenOver } = await readTogether(context, (read) =>
        read.ticketsAtWork(restart.connectorInstanceId),
      );
      expect(working.has(restart.issueId)).toBe(false);
      expect(takenOver.has(restart.issueId)).toBe(true);
      const tries = await readTogether(context, (read) =>
        read.lastTryStates(restart.connectorInstanceId, [restart.issueId, "never-tried"]),
      );
      expect<string | null | undefined>(tries.get(restart.issueId)).toBe(end);
      expect(tries.size).toBe(1);
      if (end === "failed") {
        const [again] = await trackerUpdates(context);
        if (!again) expect.unreachable();
        expect(await observeTrackerUpdate(context, again, { ...observed, stateId: "done" })).toBeUndefined();
        expect(
          await observeTrackerUpdate(context, again, {
            ...observed,
            stateId: "ready",
            states: [...observed.states, { teamId: "team", id: "ready", category: "unstarted", name: "Todo" }],
          }),
        ).toEqual({ issueId: restart.issueId, stateId: "working" });
      }
      // The fixture still lists this ticket as Todo.
      expect((await member.getTicketQueue()).answer?.list.tickets[0]?.state).toBe("started");
      expect(
        await observeTrackerUpdate(context, pending, {
          ...pending,
          stateId: "working",
          authorized: true,
          states: [{ teamId: "team", id: "ready", category: "unstarted", name: "Todo" }],
        }),
      ).toBeUndefined();
      expect(await sweep()).toEqual([]);
      expect(await readTogether(context, (read) => read.canClosePublication("publish"))).toBe(false);
    });
  }
  // Why: a drain must account for starts beyond the first page, even while the relay still has them all.
  it("only the owner can drain and reopen admission, and a replay cannot close it again", async () => {
    const { projectId, owner, member, unverified, stranger, start, asOwner } = await setup({ scan: true });
    const change = (client: typeof owner, id: string, draining: boolean, expectedRevision?: string) => {
      if (!validateCommandId(id)) expect.unreachable();
      return client.drainAdmission({
        commandId: id,
        schemaId: "urn:factory:intake:DrainAdmission:1",
        payload: { draining },
        ...(expectedRevision !== undefined && { expectedRevision }),
      });
    };
    await expect(stranger.getAdmission()).rejects.toMatchObject(problem("access_denied"));
    await expect(change(member, "close", true)).rejects.toMatchObject(problem("access_denied"));
    await expect(change(unverified, "close", true)).rejects.toMatchObject(problem("access_denied"));
    await expect(change(owner, "protected-command", true)).rejects.toMatchObject(problem("quarantined"));
    await expect(change(owner, "close", true, "0")).rejects.toMatchObject(problem("invalid_request"));

    await asOwner(
      "insert into public.admission_policy (project_id,mode,max_open,revision,draining) values ($1,'manual',30,1,false)",
      [projectId],
    );
    const ids: string[] = [];
    for (let i = 0; i < 30; i++) {
      const item = (await start(`start-${i}`, `EX-${100 + i}`)).resultingRef;
      if (!(item?.kind === "item")) expect.unreachable();
      ids.push(item.id);
    }
    const receipt = await change(owner, "close", true);
    if (receipt.resultingRef?.revision !== "2") expect.unreachable();
    expect(await owner.getCommand("close")).toStrictEqual(receipt);
    await expect(change(owner, "close", false)).rejects.toMatchObject(problem("IDEMPOTENCY_CONFLICT"));
    const admission = await member.getAdmission();
    expect<readonly string[]>(admission.activeItemIds.toSorted()).toStrictEqual(ids.toSorted());
    const policy = { projectId, mode: "manual", maxOpen: 30, activeItemIds: admission.activeItemIds };
    expect<unknown>(admission).toStrictEqual({ ...policy, draining: true, revision: 2 });
    expect((await start("later")).decline?.recovery).toStrictEqual({
      variant: "ref",
      recoveryRef: "admission_draining",
    });
    await expect(change(member, "abort", false)).rejects.toMatchObject(problem("access_denied"));
    await change(owner, "abort", false);
    expect(await change(owner, "close", true)).toStrictEqual(receipt);
    expect<unknown>(await owner.getAdmission()).toStrictEqual({ ...policy, draining: false, revision: 3 });
  });

  // Why: this command lets the factory start tickets without the owner, so nobody else may give it.
  it("only the owner switches automatic starts on, sets how many may be open and switches them off", async () => {
    const { projectId, owner, member, unverified, client } = await setup({ scan: true });
    const set = (who: typeof owner, id: string, mode: "manual" | "auto", maxOpen: number) => {
      if (!validateCommandId(id)) expect.unreachable();
      return who.setAdmission({
        commandId: id,
        schemaId: "urn:factory:intake:SetAdmission:1",
        payload: { mode, maxOpen },
      });
    };
    for (const other of [member, unverified, client("chat")])
      await expect(set(other, "on", "auto", 3)).rejects.toMatchObject(problem("access_denied"));
    // This login is withdrawn while its request is under way.
    await expect(set(client("leaving"), "on", "auto", 3)).rejects.toMatchObject(problem("unauthenticated"));
    const policy = { projectId, draining: false, activeItemIds: [] };
    expect(await owner.getAdmission()).toStrictEqual({ ...policy, mode: "manual", maxOpen: 1, revision: 0 });

    const receipt = await set(owner, "on", "auto", 3);
    if (receipt.disposition !== "applied") expect.unreachable();
    expect(await member.getAdmission()).toStrictEqual({ ...policy, mode: "auto", maxOpen: 3, revision: 1 });
    await set(owner, "off", "manual", 3);
    // A repeat gives the first receipt and doesn't switch it on again.
    expect(await set(owner, "on", "auto", 3)).toStrictEqual(receipt);
    expect(await owner.getAdmission()).toStrictEqual({ ...policy, mode: "manual", maxOpen: 3, revision: 2 });
  });

  // Only the assignee may read the stored guide. The terminal must give a way forward while no task exists.
  it("a private repository denial reaches the owner through steps and text status", async () => {
    const { owner, member, projectId, asOwner, stepId, itemId, cli, context } = await waitingStep();
    expect(await ticketsBeforeRestart(context, false)).toMatchObject({ waitingFor: [], staysOpen: [{ itemId }] });
    expect(await asOwner("select step_id from public.human_steps where setup ? 'ownerId'")).toStrictEqual([]);
    const view = await owner.getHumanStepDetails(stepId);
    expect(view.view).toStrictEqual(await owner.getHumanStep(stepId));
    expect([view.revision, view.latestNotice?.notice, view.view.nextCheckAt]).toStrictEqual(["2", "instructions", now]);
    expect((await owner.listHumanSteps({ itemId })).items.map((s) => s.stepId)).toStrictEqual([stepId]);
    const other = "another";
    if (!validateItemId(other)) expect.unreachable();
    expect((await owner.listHumanSteps({ itemId: other })).items).toStrictEqual([]);
    await expect(member.getHumanStepDetails(stepId)).rejects.toMatchObject(problem("access_denied"));
    await expect(member.getHumanStep(stepId)).rejects.toMatchObject(problem("access_denied"));
    // A chat of the owner reads the owner's step, and the terminal offers it no report.
    expect(await cli("chat", "steps", "show", stepId)).toMatch(/gh auth login/);
    expect(await cli("chat", "steps", "show", stepId)).not.toMatch(/steps report/);
    await expect(member.listHumanSteps()).rejects.toMatchObject(problem("access_denied"));
    expect(await cli("member", "status", itemId)).toMatch(/The ticket is accepted\./);
    if (!(await cli("owner", "steps", "list")).includes(`--project ${projectId} steps show ${stepId}`))
      expect.unreachable();
    for (const text of [await cli("owner", "steps", "show", stepId), await cli("owner", "status", itemId)]) {
      expect(text).toMatch(/gh auth login --hostname github.com --web/);
      expect(text).toMatch(/missing or inaccessible/);
      expect(text).toMatch(/No reply is needed/);
      if (!text.includes(`--project ${projectId} cancel ${itemId}`)) expect.unreachable();
      if (!text.includes(`--project ${projectId} steps report ${stepId} done --revision ${view.revision}`))
        expect.unreachable();
      expect(text).not.toMatch(/check that the factory's worker runs/);
    }
    expect(await cli("owner", "status", itemId, "--json")).not.toMatch(/github|human_step|gh auth/i);
    // An unreadable step still needs a warning.
    await asOwner(`update public.human_steps set progress='{"nextCheckAt":"invalid"}' where step_id=$1`, [stepId]);
    expect(await cli("owner", "status", itemId)).toMatch(/could not check for a step/);
  });

  // The file may disappear, be replaced, or still describe the previous boot. None should spend a tracker read.
  it("only the current private readiness file permits a new start", async () => {
    const { env, publish } = boot();
    const { start, trackerReads, projectId, owner } = await setup({ env });
    const refused = (id: string) => expect(start(id)).rejects.toMatchObject(problem("access_denied"));
    await refused("missing");
    await expect(owner.getTicket("EX-1")).rejects.toMatchObject(problem("access_denied"));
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
    expect((await owner.getTicket("EX-1")).answer).toStrictEqual({ variant: "refusal", reason: "project_not_ready" });
    expect((await start("early")).decline).toStrictEqual({
      code: "unroutable",
      recovery: { variant: "ref", recoveryRef: "project_not_ready" },
    });
    expect(await trackerReads()).toBe(0);
    publish([projectId]);
    const receipt = await start("served");
    if (receipt.disposition !== "applied") expect.unreachable();
    publish([]);
    expect(await start("served")).toStrictEqual(receipt);
    expect(await owner.getCommand("served")).toStrictEqual(receipt);
    expect(await trackerReads()).toBe(1);
  });

  it("an inactive project keeps its receipts without asking the tracker", async () => {
    const { start, trackerReads, projectId, asOwner } = await setup();
    const old = await start("closed", "EX-3");
    for (const lifecycle of [3, 4]) {
      await asOwner("update public.projects set lifecycle=$1 where id=$2", [lifecycle, projectId]);
      await expect(start("inactive")).rejects.toMatchObject(problem("unroutable"));
      expect(await start("closed", "EX-3")).toStrictEqual(old);
    }
    expect(await trackerReads()).toBe(1);
  });

  // Archiving makes even a decline read-only. Both writes must still give the caller an HTTP answer.
  for (const ticket of ["EX-1", "EX-3"]) {
    it(`archiving during the tracker read returns unroutable for ${ticket}`, async () => {
      const { start, owner } = await setup({ env: { ARCHIVE_ON_READ: "1" } });
      await expect(start("archiving", ticket)).rejects.toMatchObject(problem("unroutable"));
      await expect(owner.getCommand("archiving")).rejects.toMatchObject(problem("access_denied"));
    });
  }

  // Unlike the queue, a preview spends a tracker read and reveals the full text.
  it("only the owner in person can preview a ticket", async () => {
    const { owner, member, stranger, unverified, trackerReads } = await setup();
    for (const client of [member, stranger, unverified])
      await expect(client.getTicket("EX-1")).rejects.toMatchObject(problem("access_denied"));
    expect(await trackerReads()).toBe(0);
    expect((await owner.getTicket("EX-3")).answer).toStrictEqual({ variant: "refusal", reason: "closed_ticket" });
    expect((await owner.getTicket("EX-4")).answer).toStrictEqual({ variant: "refusal", reason: "timeout" });
  });

  it("a preview is refused if its project setup was removed during the tracker read", async () => {
    const { owner, trackerReads } = await setup();
    expect((await owner.getTicket("EX-10")).answer).toStrictEqual({
      variant: "refusal",
      reason: "project_changed",
    });
    expect(await trackerReads()).toBe(1);
  });

  // A stale start must leave the project free, and its receipt must survive later edits.
  it("a ticket that changed after it was shown is not started", async () => {
    const { owner, start, trackerReads } = await setup();
    const { answer } = await owner.getTicket("EX-8");
    if (!(answer.variant === "ticket")) expect.unreachable();
    const submit = (revision: string) => start("seen", "EX-8", "owner", undefined, revision);
    const receipt = await submit(answer.revision);
    if (receipt.disposition !== "declined") expect.unreachable();
    expect(receipt.decline).toStrictEqual({
      code: "stale_revision",
      recovery: { variant: "ref", recoveryRef: "ticket_changed" },
    });
    expect((await owner.listWork()).items).toStrictEqual([]);
    const fresh = (await owner.getTicket("EX-8")).answer;
    if (!(fresh.variant === "ticket" && fresh.description === "Edited")) expect.unreachable();
    expect(await submit(answer.revision)).toStrictEqual(receipt);
    await expect(submit(fresh.revision)).rejects.toMatchObject(problem("IDEMPOTENCY_CONFLICT"));
    expect(await trackerReads()).toBe(3);
    if ((await start("another")).disposition !== "applied") expect.unreachable();
  });

  // The list title loses the end. Intake must use the full text, also on a retry after a timeout.
  it("start stores the shown text after a label change and replays without another read", async () => {
    const { owner, start, trackerReads, context } = await setup();
    const submit = (revision: string) => start("same", "EX-9", "owner", undefined, revision);
    await expect(submit("no-digest")).rejects.toMatchObject(problem("invalid_request"));
    expect(await trackerReads()).toBe(0);
    const { answer } = await owner.getTicket("EX-9");
    if (!(answer.variant === "ticket")) expect.unreachable();
    expect(answer.title).toBe("Title".repeat(110));
    expect(answer.comments).toStrictEqual(["first", "second"]);
    if (answer.labels.untrusted !== true) expect.unreachable();
    await expect(submit(answer.revision)).rejects.toMatchObject(problem("POLICY_STORE_UNAVAILABLE"));
    const receipt = await submit(answer.revision);
    const id = receipt.resultingRef?.id;
    if (!validateItemId(id)) expect.unreachable();
    const stored = await readItemIntake(context, id);
    if (!stored) expect.unreachable();
    expect(stored.ticket.tracker).toStrictEqual({ teamId: "team-1", stateId: "state" });
    expect(stored.ticket.objective.labels).toStrictEqual(answer.labels);
    const { text } = stored.ticket.objective;
    const data: { title: { text: string }; description: { text: string }; comments: { text: string }[] } = JSON.parse(
      text.slice(text.indexOf("\n") + 1),
    );
    expect([data.title.text, data.description.text, data.comments.map((comment) => comment.text)]).toStrictEqual([
      answer.title,
      answer.description,
      answer.comments,
    ]);
    expect(await submit(answer.revision)).toStrictEqual(receipt);
    expect(await trackerReads()).toBe(3);
  });

  // Why: an identifier still needs the exact check. A timeout on a reason must leave the command retryable.
  it("exact checks cover identifiers and a pattern scan timeout can be retried", async () => {
    const { start, owner } = await setup({ scan: true });
    await expect(start("protected-command")).rejects.toMatchObject(problem("quarantined"));
    await expect(start("token-owner")).rejects.toMatchObject(problem("quarantined"));
    const id = (await start("first")).resultingRef?.id;
    if (!validateItemId(id)) expect.unreachable();
    const commandId = "retry";
    if (!validateCommandId(commandId)) expect.unreachable();
    const cancel = (reason?: string) =>
      owner.cancelWork(id, {
        commandId,
        schemaId: "urn:factory:work:CancelWork:1",
        expectedRevision: "0",
        payload: { target: { variant: "item" }, ...(reason && { reason }) },
      });
    await expect(cancel("pause")).rejects.toThrow(
      expect.toSatisfy(
        (error) => error instanceof ApiError && error.problem.code === "scan_timeout" && error.problem.retryable,
      ),
    );
    if ((await cancel()).disposition !== "accepted") expect.unreachable();
  });

  // Knowing the owner's identity is insufficient. A retry from another device must leave the first writer on record.
  it("a start records the verified channel with the original actor", async () => {
    const { start, asOwner, projectId } = await setup();
    await expect(start("unverified", "EX-1", "unverified")).rejects.toMatchObject(problem("access_denied"));
    const receipt = await start("first", "EX-1", "phone");
    expect(await start("first")).toStrictEqual(receipt);
    expect(
      await asOwner(
        `select r.receipt->'actor' as actor, c.channel, c.xmin=r.xmin as together
       from public.command_receipts r join public.command_channels c using (project_id,command_key)
       where r.command_id='first'`,
      ),
    ).toStrictEqual([{ actor: principal(`owner-${projectId}`).actor, channel: "ios", together: true }]);
  });

  // Why: the owner's grant is the authority, and the record must still say that a chat acted, on no verified channel.
  it("a chat of the owner starts a ticket in its own name and reads what the owner reads", async () => {
    const { client, start, owner, asOwner, projectId } = await setup({ scan: true });
    const chat = client("chat");
    const receipt = await start("by-chat", "EX-1", "chat");
    if (receipt.disposition !== "applied") expect.unreachable();
    expect(await start("by-chat", "EX-1", "chat")).toStrictEqual(receipt);
    expect(
      await asOwner(
        `select r.receipt->'actor' as actor, c.channel from public.command_receipts r
       left join public.command_channels c using (project_id,command_key) where r.command_id='by-chat'`,
      ),
    ).toStrictEqual([{ actor: chatOf(principal(`owner-${projectId}`)).actor, channel: null }]);
    const id = receipt.resultingRef?.id;
    const commandId = "by-chat";
    if (!(validateItemId(id) && validateCommandId(commandId))) expect.unreachable();
    expect(await chat.getCommand(commandId)).toStrictEqual(receipt);
    // It is no command of the owner, and the owner's commands are none of its own.
    await expect(owner.getCommand(commandId)).rejects.toMatchObject(problem("access_denied"));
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
      expect(seen, String(read)).toStrictEqual(own);
      // Acting for a member opens nothing: only the owner's own grant counts.
      await expect(read(client("chat-of-member")), String(read)).rejects.toMatchObject(problem("access_denied"));
    }
    if ((await chat.getTicket("EX-2")).answer.variant !== "ticket") expect.unreachable();
    await expect(start("by-other-chat", "EX-2", "chat-of-member")).rejects.toMatchObject(problem("access_denied"));
  });

  // Why: the tracker can take a minute to answer. Whoever withdraws a login meanwhile must not find a ticket started.
  it("a login withdrawn while the tracker answers starts nothing", async () => {
    const { start, asOwner, trackerReads } = await setup();
    await expect(start("left", "EX-1", "leaving")).rejects.toMatchObject(problem("unauthenticated"));
    await expect(start("chat-left", "EX-2", "leaving-chat")).rejects.toMatchObject(problem("unauthenticated"));
    expect(await trackerReads()).toBe(2);
    expect(await asOwner("select command_id from public.command_receipts")).toStrictEqual([]);
    expect(await asOwner("select intake_id from public.intakes")).toStrictEqual([]);
  });

  // Why: the list of operations is one lock. With it open by mistake, each command must still ask for the owner in person.
  it("without the list, a chat's command on work, talk, steps or starts still finds no owner", async () => {
    const project = await waitingStep();
    const { projectId, stepId, report } = project;
    const caller = principal(`owner-${projectId}`);
    const research = await awaitingDirection(project);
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
      PauseWork: [itemId, command("pause", {})],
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
    expect(await call(chatOf(caller))).toStrictEqual(names.map(() => ({})));
    expect(await stored()).toStrictEqual(before);
    // The same input is good, so it was the caller that was refused.
    const answers = (await call(caller)).map(({ value, code }, index) => [names[index], value?.disposition ?? code]);
    expect(answers).toStrictEqual([
      ["CancelWork", "accepted"],
      ["DrainAdmission", "applied"],
      ["HumanReport", "applied"],
      ["PauseWork", "accepted"],
      ["ResumeWork", "accepted"],
      ["SetAdmission", "applied"],
      ["StopWork", "accepted"],
      ["SubmitDirection", "applied"],
      ["SubmitSteer", "applied"],
    ]);
  });

  // Why: this is all the owner sees of a start. Two items for one ticket, or another tenant's item, must not come of it.
  it("a ticket starts once, and only its project sees it", async () => {
    const { start, owner, stranger } = await setup();
    // The tracker gave no answer. That must not settle the command, so its repeat gets one.
    await expect(start("slow", "EX-4")).rejects.toMatchObject(problem("POLICY_STORE_UNAVAILABLE"));
    const [one, two] = await Promise.all([start("one"), start("two")]);
    const id = one.resultingRef?.id ?? "";
    expect(id).toMatch(/^item-/);
    if (two.resultingRef?.id !== id) expect.unreachable();
    expect([one, two].map(({ resultingRef }) => resultingRef?.kind).sort()).toStrictEqual(["item", "running_item"]);

    // The tracker would fail a third read of the ticket.
    expect(await start("one")).toStrictEqual(one);
    await expect(start("one", "EX-2")).rejects.toMatchObject(problem("IDEMPOTENCY_CONFLICT"));
    expect(await owner.getCommand("one")).toStrictEqual(one);

    expect((await start("three", "EX-3")).decline?.recovery).toStrictEqual({
      variant: "ref",
      recoveryRef: "closed_ticket",
    });
    expect((await start("four", "EX-2")).decline?.recovery).toStrictEqual({
      variant: "ref",
      recoveryRef: `open_item:${id}`,
    });

    expect((await start("slow", "EX-4")).decline?.recovery).toStrictEqual({
      variant: "ref",
      recoveryRef: `open_item:${id}`,
    });

    const status = await owner.getWorkStatus(id);
    expect([status.status, status.revision, status.tasks.variant]).toStrictEqual(["received", "0", "unknown"]);
    expect((await owner.getResult(id)).result).toStrictEqual({ variant: "none" });
    await expect(owner.getResult("item-unknown")).rejects.toMatchObject(problem("access_denied"));
    // Without a time nobody could tell a start of a moment ago from one that no worker takes up.
    const waited = Date.now() - Date.parse(status.lastTransitionAt ?? "");
    if (!(waited >= 0 && waited < 60_000)) expect.unreachable(status.lastTransitionAt);
    for (const hidden of [
      () => stranger.getWorkStatus(id),
      () => stranger.getCommand("one"),
      () => start("five", "EX-1", "stranger"),
      () => owner.getWorkStatus("item-none"),
    ])
      await expect(hidden).rejects.toMatchObject(problem("access_denied"));
  });

  // Why: titles in a tracker can be private, so only those who may see the project get them. The workspace stays unnamed.
  it("a member sees the tracker's tickets, and a stranger does not", async () => {
    const { member, stranger } = await setup();
    const { source, answer } = await member.getTicketQueue();
    expect([source, answer?.list.tickets.map(({ key }) => key)]).toStrictEqual(["tracker", ["EX-1", "EX-2"]]);
    await expect(stranger.getTicketQueue({ refresh: "now" })).rejects.toMatchObject(problem("access_denied"));
  });

  // Why: the tracker can still call a ticket "to do" that the factory works on, and a person would start it again.
  it("a ticket is started as long as its item can do something, whatever the tracker last said", async () => {
    const { open, member, asOwner, projectId } = await slotProject();
    // Another project has the same tracker and the same tickets.
    const other = await setup();
    const statesFor = async (who: typeof member) =>
      (await who.getTicketQueue()).answer?.list.tickets.map(({ key, state }) => `${key} ${state}`);
    /** EX-2 is never started, so whatever happens to EX-1 leaves it as it is. */
    const expectState = async (state: string, about?: string) =>
      expect(await statesFor(member), about).toStrictEqual([`EX-1 ${state}`, "EX-2 unstarted"]);
    await expectState("unstarted");
    const { itemId, become } = await open("one", "EX-1");
    // The tracker's answer is still the one from before the start.
    await expectState("started");
    expect(await statesFor(other.member)).toStrictEqual(["EX-1 unstarted", "EX-2 unstarted"]);
    for (const [status, shown] of [
      ["running", "started"],
      ["stopping", "started"],
      ["delivered", "unstarted"],
      ["failed", "unstarted"],
      ["cancelled", "unstarted"],
      ["closed", "unstarted"],
    ] as const) {
      await become(status);
      await expectState(shown, status);
    }
    // A tracker rename leaves the original key on the intake.
    await become("running");
    await asOwner(
      `update public.intakes set ticket=jsonb_set(ticket,'{identifier}','"OLD-1"') where project_id=$1 and item_id=$2`,
      [projectId, itemId],
    );
    await expectState("started", "a renamed ticket stays in progress");
    // Another tracker can have a ticket with the same source ID.
    await asOwner(
      `update public.intakes set connector_id='tracker:other',
     record=replace(record::text,'"tracker:workspace-1"','"tracker:other"')::jsonb
     where project_id=$1 and item_id=$2`,
      [projectId, itemId],
    );
    await expectState("unstarted");
  });

  // The active route forgets the first visits after a return. Their stage names and times must survive.
  it("the owner sees every pass of an item that never reported a checkpoint", async () => {
    const { start, owner, member, unverified, client, projectId, context, actor, asOwner } = await setup({
      scan: true,
    });
    const itemId = (await start("one")).resultingRef?.id;
    if (!validateItemId(itemId)) expect.unreachable();
    expect(await owner.getWorkPath(itemId)).toStrictEqual({ projectId, itemId, passes: [] });
    await expect(owner.getWorkPath("item-unknown")).rejects.toMatchObject(problem("access_denied"));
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
      await expect(caller.getWorkPath(itemId)).rejects.toMatchObject(problem("access_denied"));
    const path = await owner.getWorkPath(itemId);
    const times = await asOwner(
      "select queued_at,released_at from public.stage_turns where item_id=$1 order by sequence",
      [itemId],
    );
    expect(times.length).toBe(names.length);
    expect<unknown>(path.passes).toStrictEqual(
      times.map(({ queued_at, released_at }, index) => {
        if (!(queued_at instanceof Date)) expect.unreachable();
        if (!(index === 2 ? released_at === null : released_at instanceof Date)) expect.unreachable();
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

  // Why: a person must see which test failed, and only as long as the last finished commit fails.
  it("the work path gives the failed check of the last finished commit", async () => {
    const { owner, ...project } = await setup({ scan: true });
    const { projectId, asOwner } = project;
    const command = "pnpm run check:changed";
    const output = "(fail) store > keeps order [5000.10ms]";
    const { itemId, runId } = await startRun(project, "checked");
    const finish = async (head: string, exitCode: number, check: object = { command }) => {
      const summary = {
        repository: "repo",
        baseRevision: "b".repeat(40),
        headRevision: head,
        truncated: false,
        files: [],
        diffRef: "diff",
        diffDigest: digest("diff"),
        commitCount: 1,
        labels: clean,
        checks: [
          { command: "bun test ticket.test.ts", end: { variant: "exited", exitCode: 1 }, output: "Not the factory's" },
          { ...check, end: { variant: "exited", exitCode }, ...(exitCode && { output }) },
        ],
      };
      await asOwner("insert into public.change_summaries values ($1,$2,$3,$4,$5)", [
        projectId,
        itemId,
        head,
        Buffer.alloc(32),
        JSON.stringify(summary),
      ]);
      await asOwner("update public.runs set head_revision=$3 where project_id=$1 and run_id=$2", [
        projectId,
        runId,
        head,
      ]);
    };
    expect((await owner.getWorkPath(itemId)).failedCheck).toBeUndefined();
    await finish("a".repeat(40), 1);
    expect((await owner.getWorkPath(itemId)).failedCheck).toStrictEqual({ command, output });
    await finish("c".repeat(40), 0);
    expect((await owner.getWorkPath(itemId)).failedCheck).toBeUndefined();
    await finish("d".repeat(40), 1, { command: "make test", place: "machine", fromSettings: true });
    expect((await owner.getWorkPath(itemId)).failedCheck).toStrictEqual({ command: "make test", output });
  });

  // A claim can come long after stage entry. Readers need its own time and must never see the claim ID.
  it("delivery order shows the claim and only the project's eligible delivery turns", async () => {
    const { projectId, context, actor, owner, member, client, stranger, asOwner } = await setup();
    const empty = { projectId, holder: { variant: "none" }, next: { variant: "ordered", itemIds: [] } };
    expect<unknown>(await owner.getDeliveryOrder()).toStrictEqual(empty);
    await expect(stranger.getDeliveryOrder()).rejects.toMatchObject(problem("access_denied"));
    for (const id of ["first", "agent", "third", "second"]) {
      if (!validateItemId(id)) expect.unreachable();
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
    expect(await takeStageTurn(context, { itemId: "first", traversalId: "first", claimId: "private" })).toBe("granted");
    const [claim] = await asOwner("select claimed_at from public.stage_turns where claim_id='private'");
    if (!(claim?.claimed_at instanceof Date)) expect.unreachable();
    const holder = { variant: "held", itemId: "first", stageId: "publish", claimedAt: claim.claimed_at.toISOString() };
    const next = { variant: "ordered", itemIds: ["third", "second"] };
    for (const who of [owner, member, client("chat")])
      expect<unknown>(await who.getDeliveryOrder()).toStrictEqual({ projectId, holder, next });
    expect(await takeStageTurn(context, { itemId: "third", traversalId: "third", claimId: "other" })).toBe("waiting");
  });

  // Why: the exact end and the wait for CI are what the owner acts on, and a cancel must reach the workflow as asked.
  it("status and reason follow the stored item, and stop, resume and cancel are handed to its workflow", async () => {
    const { start, owner, context, projectId, actor, asOwner } = await setup();
    const id = (await start("one")).resultingRef?.id;
    if (!validateItemId(id)) expect.unreachable();
    let effectSeq = 0;
    const move = (
      change: Pick<TransitionRecordRequest, "fromState" | "toState"> & Partial<TransitionRecordRequest>,
    ) => {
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
    expect([work.status, work.revision, work.stage?.stageId]).toStrictEqual(["running", "2", "ship"]);
    // The owner sees since when: the time of the last move, not of one before it.
    const [last] = await asOwner(
      "select committed_at as at from public.fact_feed where project_id=$1 and event_id='move-2'",
      [projectId],
    );
    if (!(last?.at instanceof Date)) expect.unreachable();
    expect(work.lastTransitionAt).toBe(last.at.toISOString());
    expect(await owner.getWorkReason(id)).toStrictEqual({ projectId, itemId: id, ciWaitUntil });

    const [stopId, resumeId, cancelId, runId]: unknown[] = ["stop-1", "resume-1", "cancel-1", "run-1"];
    if (!(validateCommandId(stopId) && validateCommandId(resumeId) && validateCommandId(cancelId)))
      expect.unreachable();
    if (!validateRunId(runId)) expect.unreachable();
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
    if (resumed.disposition !== "accepted") expect.unreachable();
    const cancelled = await owner.cancelWork(id, {
      commandId: cancelId,
      schemaId: "urn:factory:work:CancelWork:1",
      expectedRevision: "2",
      payload: { target: { variant: "item" }, reason: "not needed any more" },
    });
    expect([stopped.disposition, cancelled.disposition]).toStrictEqual(["accepted", "accepted"]);
    const rows = await asOwner(
      "select dedupe_key as key, payload, preconditions from public.outbox where project_id=$1 and receipt_key is not null",
      [projectId],
    );
    const sent = (variant: string) => rows.find((row) => JSON.stringify(row.payload).includes(`"${variant}"`));
    const common = { projectId, itemId: id };
    expect(sent("stop")?.payload).toStrictEqual({ variant: "stop", commandKey: sent("stop")?.key, runId, ...common });
    expect(sent("resume")?.payload).toStrictEqual({
      variant: "resume",
      commandKey: sent("resume")?.key,
      expectedRevision: "2",
      runId,
      ...common,
    });
    expect(sent("cancel")?.payload).toStrictEqual({
      variant: "cancel",
      commandKey: sent("cancel")?.key,
      expectedRevision: "2",
      reasonRef: "owner_cancelled",
      ...common,
    });
    expect(sent("cancel")?.preconditions).toStrictEqual({ expectedRevision: "2", reason: "not needed any more" });

    // Before its start has arrived, an item has no workflow, and a command would be refused for good.
    const relay = async () => {
      let sent: string | undefined;
      const targets = {
        ...accepting,
        dispatch: async ({ contract }: { contract: string }) => {
          sent = contract;
          return contract.includes("OwnerCommand") ? ("uncertain" as const) : ("delivered" as const);
        },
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
    expect(await relay()).toBe(undefined);
    await retryStart("0");
    expect(await relay()).toBe("urn:factory:pipeline:BoundIntakeSignal:1");
    expect(await relay()).toBe("urn:factory:pipeline:OwnerCommand:1");

    await move({ fromState: "running", toState: "failed", reasonRef: "ci_wait_exhausted" });
    if ((await owner.getWorkStatus(id)).status !== "failed") expect.unreachable();
    expect(await owner.getWorkReason(id)).toStrictEqual({
      projectId,
      itemId: id,
      endReason: "ci_wait_exhausted",
    });
  });

  // Why: a run that waits for its first slot isn't linked to its item yet. The owner would see an item that does nothing.
  it("the progress of an item says that its next run waits for a slot, until it has one or ends", async () => {
    const { open, owner, member, stranger, context } = await slotProject();
    const { itemId: id, ask, become, nothing, waits } = await open("one", "EX-1");
    expect<unknown>(await owner.getWorkProgress(id)).toStrictEqual(nothing);
    await ask(1);
    await become("running");
    expect<unknown>(await owner.getWorkProgress(id)).toStrictEqual(waits);
    expect<unknown>(await member.getWorkProgress(id)).toStrictEqual(waits);
    const admit = await ask(2);
    expect<unknown>(await owner.getWorkProgress(id)).toStrictEqual(waits);
    await recordCapacityPool(context, {
      poolId: "pool",
      hostId: "host",
      profileId: "profile",
      provider: "local",
      providerAccountRef: "account",
      totalSlots: 1,
      updatedAt: now,
    });
    // An update that is about to stop the factory waits for a granted slot, before a run is linked to the ticket.
    expect((await ticketsBeforeRestart(context, true)).waitingFor).toStrictEqual([]);
    if ((await admit()).variant !== "granted") expect.unreachable();
    expect((await ticketsBeforeRestart(context, true)).waitingFor).toMatchObject([{ itemId: id }]);
    // The request of the first attempt is still stored. Nobody waits for it any more.
    expect<unknown>(await owner.getWorkProgress(id)).toStrictEqual(nothing);
    for (const hidden of [stranger.getWorkProgress(id), owner.getWorkProgress("item-none")])
      await expect(hidden).rejects.toMatchObject(problem("access_denied"));
  });

  // Why: a run that breaks while storage is away can neither give its slot back nor store its end. The host has one slot, so
  // every other ticket would wait for it for ever. While the item is still there, the run may be, too.
  for (const over of ["ends", "goes on to another stage"] as const)
    it(`a broken run loses its slot once its item ${over}, and not before`, async () => {
      const { open, slotOf, context, projectId, asOwner } = await slotProject();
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
      if ((await admit()).variant !== "granted") expect.unreachable();
      for (const status of ["running", "stopping"]) {
        await one.become(status);
        expect<unknown>(await next()).toStrictEqual({ variant: "unavailable", reason: "no_slot", heldBy: ["run-one"] });
      }
      await (over === "ends" ? one.become("failed") : at("next-stage"));
      if (over === "ends") {
        await asOwner(
          "insert into public.stage_turns values ($1,$2,'stage','agent',1,false,true,now(),'claim',now(),null)",
          [projectId, one.itemId],
        );
        expect<unknown>(await next()).toStrictEqual({ variant: "unavailable", reason: "no_slot", heldBy: ["run-one"] });
        await asOwner("update public.stage_turns set active=false,released_at=now() where item_id=$1", [one.itemId]);
      }
      if ((await next()).variant !== "granted") expect.unreachable();
    });

  // Why: a run stores its end before its host is clean. A parallel task of the item must not start beside what it left.
  it("a run that ended without giving its slot back keeps it also from the next run of its item", async () => {
    const { open, slotOf, context, projectId, asOwner } = await slotProject();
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
    await asOwner(
      "insert into public.stage_turns values ($1,$2,'stage','agent',1,false,true,now(),'claim',now(),null)",
      [projectId, one.itemId],
    );
    if ((await admit()).variant !== "granted") expect.unreachable();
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
    expect<unknown>(await again.admit()).toStrictEqual(taken);
    await asOwner(
      `update public.run_fences set run_state='{"tag":"completed","runId":"run-one"}' where project_id=$1 and run_id='run-one'`,
      [projectId],
    );
    expect<unknown>(await again.admit()).toStrictEqual(taken);
  });

  // Why: even a valid file in the store must stay private and must belong to this visit.
  it("only the verified owner can read a matching research artifact on the active traversal", async () => {
    const { owner, member, stranger, unverified, baseUrl, ...project } = await setup({ scan: true });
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
    expect(await read()).toStrictEqual({ variant: "none" });
    expect((await owner.getResearchResult(itemId)).result).toStrictEqual({ variant: "none" });
    await workType("research");
    await route("brief", "traversal-brief");
    expect(await read()).toStrictEqual({ variant: "unavailable" });
    for (const summary of withheld) {
      await checkpoint(digest(briefOf(projectId, summary)));
      expect(await read(), summary).toStrictEqual({ variant: "unavailable" });
    }
    const resultDigest = digest(brief);
    await checkpoint(resultDigest);
    expect<unknown>(await read()).toStrictEqual({ variant: "brief", brief, labels, resultDigest });
    const response = await fetch(`${baseUrl}/v1/projects/${projectId}/items/${itemId}/result`, {
      headers: { authorization: "Bearer token-owner" },
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toStrictEqual({
      projectId,
      itemId,
      result: { variant: "brief", brief, labels, resultDigest },
    });
    for (const who of [member, stranger, unverified])
      await expect(who.getResult(itemId)).rejects.toMatchObject(problem("access_denied"));
    for (const tag of ["cancelled", "failed"]) {
      await finish(tag);
      expect(await read()).toStrictEqual({ variant: "none" });
    }
    await finish("completed");
    await route("brief", "next");
    expect(await read()).toStrictEqual({ variant: "none" });
    await startRun(project, "replacement", { item: "brief", traversal: "brief" });
    // Starting a run puts its item on a build stage.
    await route("brief", "traversal-brief");
    expect(await read()).toStrictEqual({ variant: "none" });
  });

  // Why: runtime selection can be the only trace of a review that failed before assembly.
  it("status reports no review when selection never led to a session", async () => {
    const project = await slotProject();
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
    expect((await owner.getWorkReview(itemId)).review).toStrictEqual({ variant: "none" });
  });

  // Why: a reviewer that broke keeps its last state. The owner would wait for an answer that never comes.
  it("a review is under way only while its item is in that stage", async () => {
    const { owner, member, stranger, ...project } = await setup();
    const headRevision = "a".repeat(40);
    const { itemId } = await startRun(project, "work");
    expect((await owner.getWorkReview(itemId)).review).toStrictEqual({ variant: "none" });
    const review = await startRun(project, "review", { item: "work", reviews: headRevision });
    const running = { variant: "running", runId: review.runId, headRevision };
    for (const who of [owner, member]) expect<unknown>((await who.getWorkReview(itemId)).review).toStrictEqual(running);
    // An item can end in this stage, too. It stays there, and so does its broken run.
    const become = (status: string) =>
      project.asOwner("update public.items_projection set status=$3 where project_id=$1 and item_id=$2", [
        project.projectId,
        itemId,
        status,
      ]);
    await become("failed");
    expect((await owner.getWorkReview(itemId)).review).toStrictEqual({ ...running, variant: "unanswered" });
    await become("running");
    expect<unknown>((await owner.getWorkReview(itemId)).review).toStrictEqual(running);
    // The item has gone on, and another run of it is no review.
    await startRun(project, "ship", { item: "work" });
    expect((await owner.getWorkReview(itemId)).review).toStrictEqual({ ...running, variant: "unanswered" });
    for (const hidden of [stranger.getWorkReview(itemId), owner.getWorkReview("item-none")])
      await expect(hidden).rejects.toMatchObject(problem("access_denied"));
  });

  it("status retains the run identities of a finished item across profile changes", async () => {
    const { owner, member, stranger, ...project } = await setup();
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
    expect<unknown>(await owner.getWorkRuns(itemId)).toStrictEqual(expected);
    // A later launch in the same project pins a different model for the same profile.
    await startRun(project, "history-next-ticket", { provider: "starling", model: "starling-v3" });
    expect<unknown>(await member.getWorkRuns(itemId)).toStrictEqual(expected);
    await expect(stranger.getWorkRuns(itemId)).rejects.toMatchObject(problem("access_denied"));
    await expect(owner.getWorkRuns("item-none")).rejects.toMatchObject(problem("access_denied"));
  });

  // Why: an answer that didn't count would look like one that the owner can count on.
  it("an answer is shown only if its run completed and the item went on from there", async () => {
    const { owner, ...project } = await setup();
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
    const shows = async (review: object) =>
      expect<unknown>((await owner.getWorkReview(itemId)).review).toStrictEqual(review);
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

  it("reads three review runs in order after two returns replace the route", async () => {
    const { owner, member, stranger, ...project } = await setup({ scan: true });
    const { projectId, asOwner } = project;
    const item = "three-reviews";
    async function recordReview(name: string, index: number) {
      const headRevision = String(index + 1).repeat(40);
      const { runId, logicalTurn } = await startRun(project, name, { item, reviews: headRevision });
      // The fixture assembles the run directly. Record the start fact that normally precedes assembly.
      const eventId = `start-${runId}`;
      const causation = { variant: "root", correlationId: eventId } as const;
      await recordRunTransition(
        project.context,
        {
          projectId,
          runId,
          workflowId: `run/${runId}`,
          effectSeq: 1,
          causation,
          fromState: "requested",
          toState: "provisioning",
        },
        () => ({ event: { type: "slots_granted" } as const }),
        testRunRules,
        {
          eventId,
          contexts: [{ kind: "run", id: runId }],
          labels: clean,
          provenance: project.provenance(eventId, clean),
          causation,
          servingBuild: "test",
        },
      );
      const reasons =
        index === 2
          ? []
          : [
              {
                code: index === 0 ? "not_the_ticket" : "weaker_test",
                text: `Objection ${index + 1}`,
                paths: ["file.ts"],
              },
            ];
      const said = {
        headRevision,
        diffDigest: digest("diff"),
        answer: reasons.length ? "ask_owner" : "approve",
        summary: `Read revision ${index + 1}`,
        reasons,
        lookedAt: [],
      };
      await asOwner(
        `update public.turns set reserved=false,checkpoint_id='checkpoint-'||run_id,command_digest=$3,checkpoint=$4
         where project_id=$1 and run_id=$2 and logical_turn_seq=$5`,
        [
          projectId,
          runId,
          Buffer.alloc(32),
          JSON.stringify({ review: { schemaVersion: 1, ...said } }),
          logicalTurn.logicalTurnSeq,
        ],
      );
      await asOwner(
        'update public.run_fences set run_state=\'{"tag":"completed"}\' where project_id=$1 and run_id=$2',
        [projectId, runId],
      );
      return { variant: "answered", runId, ...said };
    }
    // Deliberately use run IDs that sort differently from their start order.
    const saved = [
      await recordReview("z-first", 0),
      await recordReview("m-second", 1),
      await recordReview("a-third", 2),
    ];
    const itemId = `item-${item}`;
    const expected = saved.map(({ reasons, ...review }) => ({
      ...review,
      reasons: reasons.map((reason) => ({ ...reason, settledBy: saved.at(-1)?.runId })),
    }));
    for (const who of [owner, member])
      expect<unknown>(await who.getWorkReviewHistory(itemId)).toStrictEqual({
        projectId,
        itemId,
        untrusted: true,
        reviews: expected,
      });
    const runs = (await owner.getWorkRuns(itemId)).runs;
    for (const { runId } of expected) expect(runs).toContainEqual(expect.objectContaining({ runId, part: "reviewed" }));
    await expect(stranger.getWorkReviewHistory(itemId)).rejects.toMatchObject(problem("access_denied"));
    await expect(owner.getWorkReviewHistory("item-none")).rejects.toMatchObject(problem("access_denied"));
  });

  // Why: a single approval of a big change must not count, and an objection must not get lost behind an approval.
  it("the reviews of a big change count together", async () => {
    const { owner: _, ...project } = await setup();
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
      if (found?.answer?.answer !== answer) expect.unreachable();
      expect(found?.answer?.reasons.map(({ text }) => text) ?? []).toStrictEqual(texts);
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
    expect([both?.runId, both?.other?.runId]).toStrictEqual([correctness.runId, design.runId]);
    expect(both?.answer?.lookedAt).toStrictEqual([correctness.runId, design.runId]);
    await says(design, "It leaks.");
    expect((await counts("ask_owner", "It leaks."))?.runId).toBe(design.runId);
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
    expect(await codes()).toStrictEqual(new Set(["unsure", "private_text"]));
    await asOwner(
      `insert into public.turn_meter
      (project_id,run_id,generation,attempt_id,logical_turn_seq,snapshot_id,decided_at,decision,not_launched)
     select t.project_id,t.run_id,t.generation,t.attempt_id,t.logical_turn_seq,
       (select snapshot_id from public.settings_snapshots where project_id=$1 limit 1),now(),'allow',true
     from public.turns t where t.project_id=$1 and t.run_id=$2`,
      [projectId, correctness.runId],
    );
    if (!(await codes()).has("private_text")) expect.unreachable();
  });

  // A reviewer may finish just before revocation. A failed replacement in the same pass must hide its vote.
  for (const revoked of [true, false])
    it(`an unassembled replacement hides a completed review (revoked: ${revoked})`, async () => {
      const project = await slotProject();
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
      expect<unknown>((await stored())?.answer).toStrictEqual(review);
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
        expect(await stored()).toBe(null);
      } else expect(await readTogether(context, (read) => read.selectedRun(itemId, traversalId))).toBe(runId);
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
      expect(await readTogether(context, (read) => read.selectedRun(itemId, traversalId))).toBe(id);
      expect(await stored()).toBe(null);
    });

  // Why: a run that was killed keeps its request. The next item must not seem to wait because of it.
  it("a run that an ended item left behind doesn't count for the next item", async () => {
    const { open, owner } = await slotProject();
    const ended = await open("one", "EX-1");
    await ended.ask(1);
    await ended.become("failed");
    const next = await open("two", "EX-2");
    await next.become("running");
    expect<unknown>(await owner.getWorkProgress(next.itemId)).toStrictEqual(next.nothing);
    await next.ask(1);
    expect<unknown>(await owner.getWorkProgress(next.itemId)).toStrictEqual(next.waits);
  });

  // Why: the run of a cancelled item takes its request back a moment later. Until then the item seemed to wait to start.
  it("a cancelled item waits for no slot", async () => {
    const { open, owner } = await slotProject();
    const item = await open("one", "EX-1");
    await item.ask(1);
    await item.become("stopping");
    expect<unknown>(await owner.getWorkProgress(item.itemId)).toStrictEqual(item.nothing);
  });

  // Why: this list is the only way to find an item without its ID. It must miss none, and show nobody else's.
  it("the list shows every open item before paging the ended items of its own project", async () => {
    const service = await setup();
    const { start, owner, member, stranger, projectId, asOwner } = service;
    expect(await owner.listWork()).toStrictEqual({ projectId, items: [] });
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
    if ((await start("again", "EX-5")).resultingRef?.kind !== "running_item") expect.unreachable();
    // The open ticket is older than both ended tickets, which have the same timestamp.
    await asOwner(
      "update public.intakes set received_at=case when item_id=$3 then $2::timestamptz else $2::timestamptz + interval '1 minute' end where project_id=$1",
      [projectId, now, ids[0]],
    );

    let openCount = 0;
    const { items, next } = await member.listWork({}, { onWorkListOpenCount: (count) => (openCount = count) });
    expect(items.slice(0, openCount).map(({ status }) => status.itemId)).toEqual(
      (await member.getAdmission()).activeItemIds,
    );
    if (next !== undefined) expect.unreachable();
    expect<unknown>([items[0]?.status.itemId, items.length]).toStrictEqual([ids[0], 3]);
    expect<unknown>(new Set(items.map(({ status }) => status.itemId))).toStrictEqual(new Set(ids));
    expect([items[0]?.ticket.key, items[0]?.ticket.title, items[0]?.ticket.labels.untrusted]).toStrictEqual([
      "EX-5",
      "Title",
      true,
    ]);
    expect(items.map(({ status }) => status.status)).toStrictEqual(["received", "failed", "failed"]);
    for (const { status, reason, progress } of items) {
      expect(status).toStrictEqual(await owner.getWorkStatus(status.itemId));
      expect(reason).toStrictEqual(await owner.getWorkReason(status.itemId));
      expect(progress).toStrictEqual(await owner.getWorkProgress(status.itemId));
    }

    const cursor = await workPages(owner);

    // Someone with rights in another project sees only that one, and a cursor of this one means nothing there.
    const other = await setup();
    await other.start("elsewhere");
    const elsewhere = await other.owner.listWork();
    if (elsewhere.items.length !== 1) expect.unreachable();
    if (ids.includes(elsewhere.items[0]?.status.itemId ?? "")) expect.unreachable();
    expect(await owner.listWork()).toStrictEqual({ projectId, items });
    if (!cursor) expect.unreachable();
    await expect(other.owner.listWork({ cursor })).rejects.toMatchObject(problem("invalid_request"));

    // An item from before titles were kept still has its place.
    await asOwner("update public.intakes set ticket=ticket-'title' where project_id=$1", [projectId]);
    if ((await owner.listWork({ limit: 1 })).items[0]?.ticket.title !== undefined) expect.unreachable();
    await expect(stranger.listWork()).rejects.toMatchObject(problem("access_denied"));
    const encoded = (text: string) => Buffer.from(text).toString("base64url");
    // The last one decodes to a good item ID all the same.
    for (const wrong of [encoded("item-none"), encoded("\0"), `${cursor}A`])
      await expect(owner.listWork({ cursor: wrong })).rejects.toMatchObject(problem("invalid_request"));

    await asOwner(
      `insert into public.items_projection values ($1,$2,'task','running',0,'{"variant":"stable"}','manifest','[]',1,'origin',null)`,
      [projectId, ids[0]],
    );
    // A new service has neither seen these tickets in the queue nor kept an earlier tracker answer.
    const restarted = await setup({}, service);
    const linked = await restarted.member.listWorkWithTicketUrls();
    expect(linked.items.map(({ ticket, status }) => [ticket.key, status.status, ticket.url]).sort()).toStrictEqual([
      ["EX-1", "failed", "https://tracker.example/issue/41/original"],
      ["EX-2", "failed", undefined],
      ["EX-5", "running", "https://tracker.example/issue/93/current"],
    ]);
    expect(linked.items.find(({ ticket }) => ticket.key === "EX-2")?.ticket).not.toHaveProperty("url");
    expect(await restarted.trackerReads()).toBe(0);
    expect(items.every(({ ticket }) => !("url" in ticket))).toBe(true);
  });

  // Why: clients tell by this number whether a delivered change was sent back. A lost return would make it look flawless.
  it("the list counts every stage that a delivered item entered, returns included", async () => {
    const { start, owner, member, context, projectId, actor } = await setup({ defaultWorkType: "ticket_with_review" });
    const causation = { variant: "root", correlationId: "corr" } as const;
    const straight = ["implement", "review", "ship"];
    const routes = {
      "EX-1": straight,
      "EX-2": ["implement", "review", ...straight],
      "EX-5": [...straight, ...straight],
    };
    for (const [ticket, stages] of Object.entries(routes)) {
      const itemId = (await start(`start-${ticket}`, ticket)).resultingRef?.id;
      if (!validateItemId(itemId)) expect.unreachable();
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
      expect(
        (await who.listWork()).items.map(({ ticket, status }) => [
          ticket.key,
          status.status,
          status.workTypeId,
          status.stage?.stageId,
          status.stage?.traversalSeq,
        ]),
      ).toStrictEqual(
        Object.entries(routes)
          .map(([key, stages]) => [key, "closed", "ticket_with_review", "ship", stages.length])
          .toReversed(),
      );
  });

  // Why: nothing goes on after a stop until a person acts. Without a word of that, the item looks as if it were at work.
  it("the progress of an item says that a stopped run waits to be let go on", async () => {
    const project = await setup();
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
      expect((await owner.listWork()).items[0]?.progress.waitsFor).toStrictEqual(waitsFor);
      return waitsFor?.kind;
    };
    expect(await kind("idle")).toBe(undefined);
    expect(await kind("stopped")).toBe("resume");
    await asOwner("update public.items_projection set status='stopping' where item_id=$1", [id]);
    expect(await kind("stopped")).toBe(undefined);
  });

  // A server that never answers a read must never get a send, even after several attempts.
  it("an outage before the first send keeps the ticket and warns after a minute", async () => {
    const { start, asOwner, context, owner } = await setup();
    const id = (await start("one")).resultingRef?.id;
    if (!validateItemId(id)) expect.unreachable();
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
    if ((await relayOnce(context, offline))?.state !== "pending") expect.unreachable();
    await asOwner("update public.outbox set next_try=now() where target_ref=$1", [id]);
    // The relay's own deadline can win the race with a read that doesn't answer.
    const late = Promise.withResolvers<"absent">();
    const stalled = await relayOnce(context, { ...offline, check: () => late.promise }, 1000);
    if (stalled?.state !== "pending") expect.unreachable();
    late.resolve("absent");
    expect(await hasOpenItems(context)).toBe(true);
    await asOwner("update public.outbox set created_at=now()-interval '1 day',next_try=now() where target_ref=$1", [
      id,
    ]);
    const expired = await relayOnce(context, offline);
    if (sends !== 0) expect.unreachable();
    expect(expired?.state).toBe("pending");
    expect((await owner.getWorkStatus(id)).status).toBe("received");
    if ((await owner.getWorkReason(id)).endReason !== "start_not_delivered") expect.unreachable();
    expect(await hasOpenItems(context)).toBe(true);
    if ((await start("again")).resultingRef?.kind !== "running_item") expect.unreachable();
  });

  it("a refusal of the first send after an outage keeps the ticket", async () => {
    const { start, context } = await afterOutage();
    const refused = await relayOnce(context, { ...accepting, dispatch: async () => "target_rejected" });
    if (refused?.state !== "pending") expect.unreachable();
    expect(await hasOpenItems(context)).toBe(true);
    if ((await start("again")).resultingRef?.kind !== "running_item") expect.unreachable();
  });

  it("a lost reply to the first send after an outage keeps the ticket after a day", async () => {
    const { start, context, asOwner, id } = await afterOutage();
    const sent = await relayOnce(context, { ...accepting, dispatch: async () => "uncertain" });
    if (sent?.state !== "pending") expect.unreachable();
    await asOwner("update public.outbox set created_at=now()-interval '1 day',next_try=now() where target_ref=$1", [
      id,
    ]);
    if ((await relayOnce(context, accepting))?.state !== "delivered") expect.unreachable();
    expect(await hasOpenItems(context)).toBe(true);
    if ((await start("again")).resultingRef?.id !== id) expect.unreachable();
  });

  // A send may land just before the process dies. No later claimant may inherit the old proof.
  it("a lost claim after an outage leaves the start uncertain", async () => {
    const { context, asOwner, id } = await afterOutage();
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
    if (lost?.state !== "lost_claim") expect.unreachable();
    if ((await relayOnce(context, accepting))?.state !== "delivered") expect.unreachable();
    expect(await hasOpenItems(context)).toBe(true);
  });

  it("an old first claim delivers and clears the warning", async () => {
    const { start, asOwner, context, owner } = await setup();
    const id = (await start("one")).resultingRef?.id;
    if (!validateItemId(id)) expect.unreachable();
    await asOwner("update public.outbox set created_at=now()-interval '1 day' where target_ref=$1", [id]);
    expect((await owner.getWorkReason(id)).endReason).toBe("start_not_delivered");
    expect((await relayOnce(context, accepting))?.state).toBe("delivered");
    expect((await owner.getWorkReason(id)).endReason).toBeUndefined();
  });

  it("a refusal on retry cannot rule out an earlier send", async () => {
    const { id, context, owner, asOwner } = await lostItem("uncertain");
    await asOwner("update public.outbox set next_try=now() where target_ref=$1", [id]);
    const refused = await relayOnce(context, { ...accepting, dispatch: async () => "target_rejected" });
    expect([refused?.attempt, refused?.state]).toStrictEqual([2, "pending"]);
    if ((await owner.getWorkStatus(id)).status !== "received") expect.unreachable();
    expect(await hasOpenItems(context)).toBe(true);
  });

  for (const outcome of ["target_rejected", "dismissed"] as const) {
    it(`cancel skips the search for an already ended start (${outcome})`, async () => {
      const { id, intakeId, owner, context, cancel, relay, asOwner } = await lostItem(
        outcome === "dismissed" ? "delivered" : outcome,
      );
      if (outcome === "dismissed")
        await recordAdmission(context, intakeId, { variant: "dismissed", reason: "closed_ticket" });
      else await asOwner("update public.outbox set state=3 where target_ref=$1", [id]);
      if ((await owner.getWorkStatus(id)).status !== "failed") expect.unreachable();
      await cancel("end");
      if ((await relay(async () => ({ state: "missing" })))?.outcome !== "target_not_found") expect.unreachable();
    });
  }

  it("an accepted cancel ends a repeatedly refused start and prevents a late send", async () => {
    const { id, context, owner, cancel, asOwner, relay } = await lostItem("target_rejected");
    expect((await relay(accepting.inspect))?.state).toBe("pending");
    await asOwner("update public.outbox set created_at=now()-interval '1 minute',next_try=now() where target_ref=$1", [
      id,
    ]);
    let sends = 0;
    const targets: RelayTargets = {
      ...accepting,
      inspect: async () => ({ state: "missing" }),
      dispatch: async ({ contract }) => {
        if (contract.includes("OwnerCommand")) return "target_not_found";
        sends++;
        return "target_rejected";
      },
    };
    const late = await relayOnce(context, {
      ...targets,
      async check() {
        await cancel("accept", acceptMissing(id));
        expect(await relayOnce(context, targets, undefined, "dispatch")).toBeNull();
        await asOwner(
          "update public.outbox set claim_until=now(),next_try=now()+interval '1 hour' where target_ref=$1 and claim_id is not null",
          [id],
        );
        expect((await relayOnce(context, targets, undefined, "dispatch"))?.outcome).toBe("applied");
        return "absent";
      },
    });
    expect(late?.state).toBe("lost_claim");
    expect((await owner.getWorkStatus(id)).status).toBe("cancelled");
    await asOwner("update public.outbox set next_try=now() where target_ref=$1", [id]);
    expect((await relayOnce(context, targets, undefined, "dispatch"))?.state).toBe("dead");
    expect(sends).toBe(0);
  });

  // A start can reach Temporal and lose its reply before the item stores its first transition.
  it("an unacknowledged start keeps the ticket until the owner can settle it", async () => {
    const { id, relay, cancel, start, owner, context, asOwner } = await lostItem("uncertain");
    await cancel("early");
    await asOwner(
      `update public.outbox set created_at=now()-interval '1 day',
        next_try=case when receipt_key is null then now() else now()+interval '1 hour' end where target_ref=$1`,
      [id],
    );
    const expired = await relayOnce(context, {
      ...accepting,
      check: async () => {
        throw new Error("History unavailable");
      },
    });
    if (expired?.state !== "pending") expect.unreachable();
    await asOwner("update public.outbox set next_try=now() where id=$1", [expired.id]);
    expect((await relayOnce(context, { ...accepting, check: async () => "duplicate" }))?.state).toBe("delivered");
    const again = (await start("again")).resultingRef;
    expect([again?.kind, again?.id]).toStrictEqual(["running_item", id]);
    const other = await start("other", "EX-2");
    expect(other.decline?.recovery).toStrictEqual({ variant: "ref", recoveryRef: `open_item:${id}` });
    expect(await hasOpenItems(context)).toBe(true);
    const queue = (await owner.getTicketQueue()).answer?.list.tickets;
    if (queue?.find((ticket) => ticket.key === "EX-1")?.state !== "started") expect.unreachable();
    if ((await owner.getWorkStatus(id)).status !== "received") expect.unreachable();

    // No fact or acknowledged delivery ties this start to a server, even after retention.
    const missing: RelayTargets["inspect"] = async () => ({ state: "missing" });
    expect((await relay(missing))?.outcome).toBe("retry_exhausted");
    await asOwner("update public.outbox set next_try=now()-interval '8 days' where id=$1", [expired.id]);
    await cancel("late");
    if ((await relay(missing))?.outcome !== "workflow_missing") expect.unreachable();
    expect(await hasOpenItems(context)).toBe(true);
    await cancel("accept", acceptMissing(id));
    if ((await relay(missing))?.state !== "delivered") expect.unreachable();
    if ((await owner.getWorkReason(id)).endReason !== "workflow_end_unproven") expect.unreachable();
    expect(await hasOpenItems(context)).toBe(false);
    if ((await start("next", "EX-2")).resultingRef?.kind !== "item") expect.unreachable();
  });

  // A closed workflow and stopped run cannot prove whether the merge landed.
  it("a lost item waits for its runs to close and keeps the ticket until shipment settles", async () => {
    const project = await lostItem();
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
      if ((await relay(inspect))?.state !== "pending") expect.unreachable();
      const { decline } = await start(name, "EX-2");
      expect(decline?.recovery).toStrictEqual({ variant: "ref", recoveryRef: `open_item:${id}` });
      if ((await owner.getCommand("cancel")).disposition !== "accepted") expect.unreachable();
    };
    await still(async () => {
      throw new Error("offline");
    }, "two");
    await still(async ({ kind }) => (kind === "run" ? { state: "open" } : closed), "three");

    if ((await relay(async () => closed))?.state !== "delivered") expect.unreachable();
    if ((await owner.getCommand("cancel")).disposition !== "applied") expect.unreachable();
    if ((await owner.getWorkStatus(id)).status !== "cancelled") expect.unreachable();
    expect((await owner.getWorkReason(id)).endReason).toBe(`workflow_gone_while_shipping:${operation}`);
    const run = await readRunState(context, fence.runId);
    // A late turn of the attempt finds the run stopped.
    expect([run?.state.tag, run?.reason, run?.active]).toStrictEqual(["cancelled", "stop", false]);
    if (run?.turn !== null) expect.unreachable();
    // Other tests use the same database, and one of them starts a run with this name.
    const tokens = await asOwner(
      "select from public.run_tokens where bound_project_id=$1 and run_id=$2 and revoked_at is null",
      [projectId, fence.runId],
    );
    if (tokens.length !== 0) expect.unreachable();
    expect((await readAdmission(context)).activeItemIds).toStrictEqual([id]);
    if ((await start("four", "EX-5")).disposition !== "declined") expect.unreachable();
    if ((await start("again")).resultingRef?.id !== id) expect.unreachable();
  });

  // History can expire before cancellation or between the recorded end and cleanup.
  for (const expired of ["before", "after"] as const)
    it(`history missing ${expired} cancellation needs one owner acceptance and a clean host`, async () => {
      const project = await lostItem();
      const { id, relay, cancel, context, projectId, asOwner, start } = project;
      const { fence } = await startRun(project, "lost", { item: id.slice("item-".length) });
      await asOwner(
        "insert into public.stage_turns values ($1,$2,'traversal-lost','agent',1,false,true,now(),'claim',now(),null)",
        [projectId, id],
      );
      const missing = async () => ({ state: "missing" }) as const;
      const closed = async () => ({ state: "closed", runs: [fence.runId] }) as const;
      await cancel("end", expired === "before" ? acceptMissing(id) : undefined);
      if ((await relay(expired === "before" ? missing : closed))?.state !== "delivered") expect.unreachable();
      if ((await readRunState(context, fence.runId))?.turn !== null) expect.unreachable();
      const sweep = async (clean: boolean) => {
        await recoverStageTurns(context, {
          signal: new AbortController().signal,
          inspect: missing,
          clean: async () => clean,
          probe: async () => expect.unreachable(),
          report: () => {},
        });
        return hasOpenItems(context);
      };
      if (expired === "after") {
        expect(await sweep(true)).toBe(true);
        await cancel("ordinary");
        if ((await relay(missing))?.outcome !== "workflow_missing") expect.unreachable();
        if ((await project.owner.getWorkProgress(id)).waitsFor?.kind !== "workflow_missing") expect.unreachable();
        await cancel("accept", acceptMissing(id));
        if ((await relay(missing))?.state !== "delivered") expect.unreachable();
        if ((await project.owner.getWorkProgress(id)).waitsFor !== undefined) expect.unreachable();
      }
      expect(await sweep(false)).toBe(true);
      expect((await readAdmission(context)).activeItemIds).toStrictEqual([id]);
      if ((await start("again")).resultingRef?.id !== id) expect.unreachable();
      expect(await sweep(true)).toBe(false);
    });

  // The same missing answer follows a change of server, a wipe and normal expiry on the original server.
  it("a missing item stays open even when the last confirmed delivery predates retention", async () => {
    const project = await lostItem();
    const { id, relay, cancel, owner, context, projectId, asOwner } = project;
    const original = new Set([id]);
    const server =
      (items: Set<string>): RelayTargets["inspect"] =>
      async (target) => ({ state: target.kind === "work_item" && items.has(target.itemId) ? "open" : "missing" });
    await asOwner("update public.outbox set delivered_at=delivered_at-interval '8 days' where project_id=$1", [
      projectId,
    ]);
    const sweep = (inspect: Parameters<typeof recoverStageTurns>[1]["inspect"]) =>
      recoverStageTurns(context, {
        inspect,
        signal: new AbortController().signal,
        clean: async () => true,
        probe: async () => {},
        report: () => {},
      });
    await sweep(async () => ({ state: "missing" }));
    expect((await owner.getWorkProgress(id)).waitsFor?.kind).toBe("workflow_missing");
    expect(await relayOnce(context, accepting)).toBeNull();
    const closed = async () => ({ state: "closed", execution: "lost", runs: [] }) as const;
    await sweep(closed);
    await sweep(closed);
    expect((await relayOnce(context, accepting))?.state).toBe("delivered");
    expect(await relayOnce(context, accepting)).toBeNull();
    expect((await owner.getWorkProgress(id)).waitsFor).toBeUndefined();
    await cancel("other");
    if ((await relay(server(new Set())))?.outcome !== "workflow_missing") expect.unreachable();
    expect((await owner.getCommand("other")).decline).toStrictEqual({
      code: "unroutable",
      recovery: { variant: "ref", recoveryRef: "workflow_missing" },
    });
    if ((await owner.getWorkProgress(id)).waitsFor?.kind !== "workflow_missing") expect.unreachable();
    if ((await owner.listWork()).items[0]?.progress.waitsFor?.kind !== "workflow_missing") expect.unreachable();
    // A sign of life invalidates the offer to end this revision.
    await startRun(project, "back", { item: id.slice("item-".length) });
    // The queued restart is said until the next look finds nothing that stands still.
    expect((await owner.getWorkProgress(id)).waitsFor).toMatchObject({ kind: "standstill", reason: "restart" });
    await noteStandstills(context, new Map([[id, null]]));
    if ((await owner.getWorkProgress(id)).waitsFor !== undefined) expect.unreachable();
    await cancel("original");
    if ((await relay(server(original)))?.state !== "pending") expect.unreachable();
    original.clear();
    if ((await relay(server(original)))?.outcome !== "workflow_missing") expect.unreachable();
    expect(await hasOpenItems(context)).toBe(true);
    await cancel("accept", acceptMissing(id));
    if ((await relay(server(original)))?.state !== "delivered") expect.unreachable();
    if ((await owner.getWorkReason(id)).endReason !== "workflow_end_unproven") expect.unreachable();
    expect(await hasOpenItems(context)).toBe(false);
    if ((await owner.getWorkProgress(id)).waitsFor !== undefined) expect.unreachable();
  });

  it("a missing run needs its own proof even when the item workflow closed", async () => {
    const { id, relay, cancel, owner, context, projectId, asOwner } = await lostItem();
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
    if ((await relay(missingRun))?.outcome !== "workflow_missing") expect.unreachable();
    if ((await owner.getWorkStatus(id)).status !== "received") expect.unreachable();
    await cancel("accept", acceptMissing(id));
    // An open child still blocks recovery when the parent history is gone.
    if ((await relay(async ({ kind }) => ({ state: kind === "run" ? "open" : "missing" })))?.state !== "pending")
      expect.unreachable();
    await asOwner(
      `insert into public.items_projection values ($1,'other','task','running',0,'{}',null,'[]',1,'start')`,
      [projectId],
    );
    const missing = async () => ({ state: "missing" }) as const;
    if ((await relay(missing))?.state !== "pending") expect.unreachable();
    await asOwner("update public.items_projection set status='closed' where item_id='other'");
    if ((await relay(missing))?.state !== "delivered") expect.unreachable();
    if ((await owner.getWorkReason(id)).endReason !== "workflow_end_unproven") expect.unreachable();
    if ((await readRunState(context, runId))?.state.tag !== "cancelled") expect.unreachable();
  });

  it("only the owner in person can read project spend and only for their own project", async () => {
    const { client, owner, member, unverified, start } = await setup();
    const other = await openProject();
    const itemId = (await start("first")).resultingRef?.id;
    if (!validateItemId(itemId)) expect.unreachable();
    for (const caller of [member, unverified, client("program"), client("owner", other.projectId)])
      await expect(caller.getProjectSpend()).rejects.toMatchObject(problem("access_denied"));
    const report = await owner.getProjectSpend();
    if (report.tickets[0]?.starts[0]?.itemId !== itemId) expect.unreachable();
    if (report.omitted !== undefined) expect.unreachable();
    if (report.total.pricedUsd !== null) expect.unreachable();
  });

  it("project spend shows the newest tickets and unlinked starts and counts omitted usage in its month", async () => {
    const project = await setup();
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
    expect([tickets.length, unlinked.length, omitted]).toStrictEqual([500, 500, 3]);
    expect<unknown>(tickets[0]?.starts.map((s) => s.itemId)).toStrictEqual(["item-1", "item-502"]);
    if (tickets.at(-1)?.sourceObjectId !== "source-3") expect.unreachable();
    expect<unknown>([unlinked[0]?.itemId, unlinked.at(-1)?.itemId]).toStrictEqual(["extra-502", "extra-3"]);
    if (total.pendingAttempts !== 1) expect.unreachable();
    expect(months).toStrictEqual([{ month: "2026-01", total }]);
  });

  // An estimate can be an upper bound on the priced part while the project still has gaps.
  it("project spend keeps gaps separate and prices a late report in its admission month", async () => {
    const project = await setup();
    const { owner, context, asOwner, start } = project;
    const id = (await start("first")).resultingRef?.id;
    if (!validateItemId(id)) expect.unreachable();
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
    if (pending.total.pendingAttempts !== 1) expect.unreachable();
    if (pending.total.unpricedAttempts !== 1) expect.unreachable();
    if (pending.total.pricedUsd !== null) expect.unreachable();
    expect(pending.unlinked[0]?.itemId).toBe(other.itemId);
    if (pending.unlinked[0]?.total.unpricedAttempts !== 1) expect.unreachable();
    await run.replace();
    const missing = (await owner.getProjectSpend()).tickets[0]?.total;
    if (!missing) expect.unreachable();
    expect([missing.pendingAttempts, missing.missingAttempts, missing.tokens, missing.pricedUsd]).toStrictEqual([
      0,
      1,
      null,
      null,
    ]);

    await count(run, 250_000);
    const report = await owner.getProjectSpend();
    expect(report.total).toStrictEqual({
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
    if (!ticket) expect.unreachable();
    if (ticket.ticketIdentifier !== "EX-1") expect.unreachable();
    const [first] = ticket.starts;
    if (!first) expect.unreachable();
    if (first.tryNumber !== 1) expect.unreachable();
    expect(first.limit).toStrictEqual({ unit: "USD", amount: "1.00", hard: true });
    if (first.state !== "reached") expect.unreachable();
    expect(first.crossed).toStrictEqual([0.5, 1]);
    expect(first.total).toStrictEqual(ticket.total);
    if (ticket.total.atMost !== true) expect.unreachable();
    if (ticket.total.pricedUsd !== "1.00") expect.unreachable();
    expect(first.months).toStrictEqual([{ month: "2026-01", total: ticket.total }]);
    expect(ticket.months).toStrictEqual(first.months);
    expect(report.months.find(({ month }) => month === "2026-01")).toStrictEqual(first.months[0]);
    expect(JSON.stringify(report)).not.toMatch(/Title|Body|objective|claude|effort/);
  });

  // Why: time and tokens are what the owner pays with. Another item's, a member's look or a wait must not get in.
  it("only the owner reads and removes handoffs, and a question about a ticket has one, too", async () => {
    const project = await setup({ scan: true });
    const { owner, member, context, asOwner, projectId, start } = project;
    const run = await startRun(project, "cut", { item: "used" });
    const { runId, itemId } = run;
    await fenceAttempt(context, { projectId, runId, requestId: "cut", variant: "stop" }, testRunRules);
    const { handoffs } = await owner.listHandoffs({ itemId });
    expect(handoffs).toMatchObject([
      { runId, author: "factory", result: "interrupted", facts: { runState: "requested" } },
    ]);
    // Its turn never reported what it used, so its cost is not known.
    expect(handoffs[0]?.facts).not.toHaveProperty("pricedUsd");
    await expect(member.listHandoffs({ itemId })).rejects.toMatchObject({ problem: { code: "access_denied" } });
    await expect(owner.listHandoffs({ words: " " })).rejects.toThrow("Invalid request");

    const asked = (await start("chat")).resultingRef?.id;
    if (!validateItemId(asked)) expect.unreachable();
    // The workflow has not stored the item of the start yet.
    expect(await asOwner("select from public.items_projection where item_id=$1", [asked])).toHaveLength(0);
    const store = await ticketChatStore((await openOwner(project)).context, asked);
    if (!store) expect.unreachable();
    const ask = async (commandId: string) => {
      if (!validateCommandId(commandId)) expect.unreachable();
      const { started } = await store.begin({
        commandId,
        operationName: "AskTicket",
        target: asked,
        preconditions: {},
        payload: { text: "Why?" },
        originalSchemaId: "urn:factory:human-desk:AskTicket:1",
        causation: { variant: "root", correlationId: commandId },
        servingBuild: "test",
      });
      if (!started) expect.unreachable();
      return started.turn;
    };
    const turn = await ask("first");
    // Nothing claims an end while the agent can still answer.
    expect((await owner.listHandoffs({ itemId: asked })).handoffs).toStrictEqual([]);
    await store.complete({ ...turn, answer: "Because." }, null);
    const answered = (await owner.listHandoffs({ itemId: asked, role: "question" })).handoffs;
    expect(answered).toMatchObject([{ programStart: turn.id, typeOfWork: "question", result: "done" }]);
    await ask("second");
    await asOwner("update public.handoffs set recorded_at=now()-interval '1 second' where recorded_at>now()");
    expect((await owner.listHandoffs({ itemId: asked, result: "interrupted" })).handoffs).toHaveLength(1);

    const commandId = "remove";
    if (!validateCommandId(commandId) || !handoffs[0]) expect.unreachable();
    // The factory's own words hold no text that could be removed.
    const receipt = await owner.removeHandoff(itemId, {
      commandId,
      schemaId: "urn:factory:session:RemoveHandoff:1",
      payload: { handoffId: handoffs[0].handoffId },
    });
    expect(receipt.disposition).toBe("declined");
  });

  it("the owner sees agent time and tokens of an item, and how many turns have none", async () => {
    const project = await setup();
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
    const slot = (
      id: string,
      run: typeof one,
      granted: string | null,
      released: string | null,
      reason: string | null,
    ) =>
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
    if (!(seconds >= 4200 && seconds < 4260)) expect.unreachable(String(seconds));
    expect(
      ["turns", "turns_without_tokens", "new_input_tokens", "cached_input_tokens", "output_tokens"].map(quantity),
    ).toStrictEqual([2, 1, 30, 2000, 27]);
    // No cost is recorded. That must never look like a cost of zero.
    expect([spend.totalsByCurrency, spend.completeness, spend.gaps]).toStrictEqual([
      [],
      "incomplete",
      ["unavailable_cost"],
    ]);
    if (spend.unavailableComponents.length !== 2) expect.unreachable();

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
      if (!(ended >= 3900 && ended < 3960)) expect.unreachable(String(ended));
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
    if (!((quantitiesByUnit.find(({ unit }) => unit === "agent_seconds")?.quantity ?? 0) >= 4200)) expect.unreachable();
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

    await expect(member.getSpend(one.itemId, "own")).rejects.toMatchObject(problem("access_denied"));
    await expect(owner.getSpend("item-none", "own")).rejects.toMatchObject(problem("access_denied"));
    await ownSpendOnly(owner, one.itemId);
  });

  // Why: where the time went is the owner's to see, like what it cost.
  it("only the owner sees where the time of an item went", async () => {
    const { owner, member, start } = await setup();
    const itemId = (await start("first")).resultingRef?.id;
    if (!validateItemId(itemId)) expect.unreachable();
    const timing = await owner.getWorkTiming(itemId);
    expect([timing.itemId, timing.status, timing.coverage]).toStrictEqual([itemId, "received", "none"]);
    expect(timing.buckets).toStrictEqual([{ kind: "other", ms: timing.totalMs }]);
    await expect(member.getWorkTiming(itemId)).rejects.toMatchObject(problem("access_denied"));
  });

  // Why: a member may look. What spends the owner's money or ends the owner's work is the owner's to decide.
  it("a member reads items and can't start, stop, resume or cancel one", async () => {
    const { start, member } = await setup();
    const id = (await start("one")).resultingRef?.id ?? "";
    if ((await member.getWorkStatus(id)).status !== "received") expect.unreachable();
    const [commandId, runId]: unknown[] = ["by-member", "run-1"];
    if (!(validateCommandId(commandId) && validateRunId(runId))) expect.unreachable();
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
      await expect(command).rejects.toMatchObject(problem("access_denied"));
  });

  it("an own work type keeps the role, tools and merge policy it started with", async () => {
    const root = await mkdtemp(join(tmpdir(), "factory-own-type-"));
    fixtureCleanups.push(() => rm(root, { recursive: true, force: true }));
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
    if (!original) expect.unreachable();
    expect(original.stageBindings.find(({ stageId }) => stageId === "review")?.primaryRole).toBe("validator");

    const { db, context, projectId, actor } = await projectWithRelease();
    const intake = await itemSource(projectId, undefined, root);
    serveSdk({ clientAuth: clientAuth(projectId), visibleProjects: () => [{ projectId, name: "test" }] }, [
      ...intakeBindings({
        db,
        servingBuild: "test",
        ready: (id) => id === projectId,
        researchAvailable: true,
        source: async () => intake,
      }),
      ...spendBindings(db),
    ]);
    const owner = createClient({ baseUrl: memoryUrl, token: "token-owner", projectId, onDeprecation: () => {} });
    const start = (commandId: string, ticketRef: string, workType: string) => {
      if (!validateCommandId(commandId)) expect.unreachable();
      return owner.submitIntake({
        commandId,
        schemaId: "urn:factory:intake:SubmitIntake:1",
        payload: { ticketRef, workType },
      });
    };
    const broken = start("broken-type", "EX-1", "broken");
    await expect(broken).rejects.toBeInstanceOf(ApiError);
    await expect(broken).rejects.toMatchObject({
      problem: {
        title: `Own work type "broken" can't be used because the file does not match the work type format.`,
      },
    });
    const itemId = (await start("own-type", "EX-6", "docs")).resultingRef?.id;
    if (!validateItemId(itemId)) expect.unreachable();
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
    expect(edited[0]?.mergePolicy).toBe("ship_gate");
    expect(edited[0]?.workTypeTools).toStrictEqual(["usage_get"]);
    expect(edited[0]?.stageBindings.find(({ stageId }) => stageId === "review")).toBeUndefined();
    const resolved = (shipped: typeof packs.workTypes) =>
      readTogether(context, (read) => read.itemWorkType(itemId, "docs", shipped));
    expect(await resolved([...packs.workTypes, ...edited])).toStrictEqual({ own: true, entry: original });

    await rm(file);
    expect((await load()).entries).toStrictEqual([]);
    expect(await resolved(packs.workTypes)).toStrictEqual({ own: true, entry: original });
    const spend = await owner.getProjectSpend();
    expect(spend.tickets[0]?.starts[0]?.limit).toStrictEqual({ unit: "tokens", amount: "42000", hard: false });
  });

  // Why: a start may pick another released work type, as long as it never weakens the project's review or changes an open item's type.
  it("a start picks a released work type without weakening review or changing an open item's type", async () => {
    const { start, context, projectId, asOwner, trackerReads } = await setup();
    const storedCount = async (query: typeof asOwner) =>
      Number((await query("select count(*)::int as n from public.intakes"))[0]?.n ?? 0);

    // Neither rejected selection reads the tracker or stores an intake.
    expect((await start("unknown", "EX-1", "owner", "missing")).decline?.recovery).toStrictEqual({
      variant: "ref",
      recoveryRef: "unsupported_work_type",
    });
    expect((await start("unreleased", "EX-1", "owner", "secret_incident")).decline?.recovery).toStrictEqual({
      variant: "ref",
      recoveryRef: "unsupported_work_type",
    });
    expect(await trackerReads()).toBe(0);
    expect(await storedCount(asOwner)).toBe(0);

    // An explicit released type with stronger review starts and pins that definition.
    const reviewed = await start("reviewed", "EX-6", "owner", "ticket_with_review");
    const firstId = reviewed.resultingRef?.id;
    if (!(reviewed.resultingRef?.kind === "item" && validateItemId(firstId))) expect.unreachable();
    if ((await readItemIntake(context, firstId))?.workType !== "ticket_with_review") expect.unreachable();
    const [dispatched] = await asOwner(
      "select preconditions->'start'->'workDefinition'->>'typeId' as type, preconditions->'start'->'stagePlans' ? 'review' as has_review from public.outbox where project_id=$1 and target_ref=$2",
      [projectId, firstId],
    );
    expect(dispatched).toStrictEqual({ type: "ticket_with_review", has_review: true });

    // A duplicate start with the same type names the running item; another type (explicit or default) is refused naming the open item.
    const same = await start("same", "EX-6", "owner", "ticket_with_review");
    expect(same.resultingRef && [same.resultingRef.kind, same.resultingRef.id]).toStrictEqual([
      "running_item",
      firstId,
    ]);
    const intakesBeforeMismatch = await storedCount(asOwner);
    for (const [cmd, chosen] of [
      ["mismatch-explicit", "ticket_without_validation"],
      ["mismatch-default", undefined],
    ] as const) {
      const mismatch = await start(cmd, "EX-6", "owner", chosen);
      if (mismatch.disposition !== "declined") expect.unreachable();
      expect(mismatch.decline?.recovery).toStrictEqual({
        variant: "ref",
        recoveryRef: `work_type_mismatch:${firstId}`,
      });
    }
    expect(await storedCount(asOwner)).toBe(intakesBeforeMismatch);
    if ((await readItemIntake(context, firstId))?.workType !== "ticket_with_review") expect.unreachable();

    // Once the item ends, the next start is a new try that may take the project's default work type.
    await asOwner(
      `insert into public.items_projection values ($1,$2,'ticket_with_review','closed',0,'{"variant":"stable"}','manifest','[]',1,'origin')`,
      [projectId, firstId],
    );
    const next = await start("default-next", "EX-6");
    const secondId = next.resultingRef?.id;
    if (!(next.resultingRef?.kind === "item" && validateItemId(secondId) && secondId !== firstId)) expect.unreachable();
    if ((await readItemIntake(context, secondId))?.workType !== "ticket_without_validation") expect.unreachable();

    // On a project that requires review, choosing an unreviewed change type is refused before reading the ticket.
    const strict = await setup({ defaultWorkType: "ticket_with_review" });
    expect(
      (await strict.start("downgrade", "EX-1", "owner", "ticket_without_validation")).decline?.recovery,
    ).toStrictEqual({
      variant: "ref",
      recoveryRef: "review_weakened",
    });
    expect(await strict.trackerReads()).toBe(0);
    expect(await storedCount(strict.asOwner)).toBe(0);
    // A mismatch, even under a renamed key, must find the second open ticket too.
    await strict.asOwner("insert into public.admission_policy values ($1,'manual',2,1,false)", [strict.projectId]);
    if ((await strict.start("another", "EX-2")).disposition !== "applied") expect.unreachable();
    const strictDefault = await strict.start("strict-default", "EX-1");
    const strictId = strictDefault.resultingRef?.id;
    if (!(strictDefault.resultingRef?.kind === "item" && validateItemId(strictId))) expect.unreachable();
    if ((await readItemIntake(strict.context, strictId))?.workType !== "ticket_with_review") expect.unreachable();
    const readsBeforeTimeout = await strict.trackerReads();
    const tryDowngrade = () => strict.start("retry-downgrade", "EX-4", "owner", "ticket_without_validation");
    await expect(tryDowngrade()).rejects.toMatchObject(problem("POLICY_STORE_UNAVAILABLE"));
    expect((await tryDowngrade()).decline?.recovery).toStrictEqual({ variant: "ref", recoveryRef: "review_weakened" });
    expect(await strict.trackerReads()).toBe(readsBeforeTimeout + 2);

    expect(
      (await strict.start("downgrade", "EX-1", "owner", "ticket_without_validation")).decline?.recovery,
    ).toStrictEqual({
      variant: "ref",
      recoveryRef: "review_weakened",
    });
    for (const ticketRef of ["EX-1", "EX-7"])
      expect(
        (await strict.start(`duplicate-downgrade-${ticketRef}`, ticketRef, "owner", "ticket_without_validation"))
          .decline?.recovery,
      ).toStrictEqual({ variant: "ref", recoveryRef: `work_type_mismatch:${strictId}` });
    expect(await storedCount(strict.asOwner)).toBe(2);
  });

  // Why: matching the installed packs is insufficient once the active release has been revoked.
  it("a default start refuses a revoked active release before reading the tracker", async () => {
    const { context, release, start, trackerReads } = await setup();
    await revokeRuntimeRelease(
      context,
      { workflowId: "revoke", effectSeq: 0 },
      { releaseId: release.releaseId, reason: "broken", revokedAt: new Date().toISOString() },
    );
    expect((await start("revoked-release")).decline?.recovery).toStrictEqual({
      variant: "ref",
      recoveryRef: "work_type_release_mismatch",
    });
    expect(await trackerReads()).toBe(0);
  });

  // Closing admission must win even after the tracker answered, while the start is waiting for its lock.
  it("a waiting start checks readiness under the start lock", async () => {
    const { env, publish } = boot();
    const { start, trackerReads, projectId, owner } = await setup({ env });
    publish([projectId]);
    const operator = await operatorClient();
    try {
      await operator.query("begin");
      await operator.query("select pg_advisory_xact_lock(hashtextextended($1, 3))", [projectId]);
      const pending = start("draining");
      await waiting(operator, 1);
      expect(await trackerReads()).toBe(1);
      publish([]);
      await operator.query("commit");
      const receipt = await pending;
      expect(receipt.decline).toStrictEqual({
        code: "unroutable",
        recovery: { variant: "ref", recoveryRef: "project_not_ready" },
      });
      expect((await owner.listWork()).items).toStrictEqual([]);
      publish([projectId]);
      expect(await start("draining")).toStrictEqual(receipt);
      if ((await start("later")).disposition !== "applied") expect.unreachable();
    } finally {
      await operator.end();
    }
  });

  // Why: activation must wait for a start that already checked its release and is still storing the intake.
  it("release activation cannot overtake a start that checked its release", async () => {
    const { context, projectId, start } = await setup();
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
      const refused = expect(
        recordRuntimeRelease(context, { workflowId: "next-release", effectSeq: 0 }, aRelease({ releaseId: "second" })),
      ).rejects.toThrow(/Changing the active release while items are open/);
      // Keep both promise rejections observable after releasing the start.
      const outcomes = Promise.all([started, refused]);
      void outcomes.catch(() => {});
      await waiting(operator, 2);
      await operator.query("rollback");
      if ((await outcomes)[0].disposition !== "applied") expect.unreachable();
    } finally {
      await operator.end();
    }
  });

  // A refused remark must leave no receipt or citation. A lost terminal reply must never make a second remark.
  it("only the owner can steer the writer, and the terminal recovers the original receipt", async () => {
    const s = await setup({ scan: true });
    const { itemId, runId } = await startRun(s, "writing", { writing: "b".repeat(40) });
    const { owner, member } = s;
    const send = (text: string, client = owner, commandId = "remark") => {
      if (!validateCommandId(commandId)) expect.unreachable();
      return client.submitSteer(itemId, {
        commandId,
        expectedRevision: "0",
        schemaId: "urn:factory:work:SubmitSteer:1",
        payload: { variant: "direct", text, target: { variant: "run", runId }, reviewedThrough: 0 },
      });
    };
    await expect(send("change", s.unverified)).rejects.toMatchObject(problem("access_denied"));
    await expect(member.getWriterTalk(itemId)).rejects.toMatchObject(problem("access_denied"));
    await expect(send("protected-command", member)).rejects.toMatchObject(problem("access_denied"));
    await expect(send("pause")).rejects.toThrow(
      expect.toSatisfy(
        (error) => error instanceof ApiError && error.problem.code === "scan_timeout" && error.problem.retryable,
      ),
    );
    const wrapped = Buffer.from("token-owner").toString("base64").replace(/.{8}/g, "$&\n");
    for (const text of ["protected-command", "pattern-hit", "token-owner", wrapped]) {
      await expect(send(text)).rejects.toMatchObject(problem("quarantined"));
    }
    expect(await s.asOwner("select citation_id from public.citations")).toStrictEqual([]);
    expect(await owner.getWriterTalk(itemId)).toStrictEqual({ itemId, runId, revision: "0", entries: [] });
    const root = await mkdtemp(join(tmpdir(), "factory-talk-"));
    let state = root;
    fixtureCleanups.push(() => rm(root, { recursive: true, force: true }));
    const cli = (...args: string[]) => talkCli(s.baseUrl, state, ...args);
    const text = "Keep the old spelling.\x1b[2J";
    const steer = () => cli("steer", itemId, text, "--command-id", "remark");
    expect(steer()).toMatch(/Recorded/);
    expect(steer()).toMatch(/Already recorded/);
    state = join(root, "fresh");
    expect(steer()).toMatch(/Already recorded/);
    const shown = cli("talk", itemId);
    expect(shown).toMatch(/Keep the old spelling.*Waiting for the next writer turn/);
    if (shown.includes("\x1b")) expect.unreachable();
    if ((await owner.getWriterTalk(itemId)).entries.length !== 1) expect.unreachable();
    await expect(send("different")).rejects.toMatchObject(problem("IDEMPOTENCY_CONFLICT"));
    if ((await send("late", owner, "late")).decline?.code !== "stale_revision") expect.unreachable();
    expect(() => cli("steer", itemId, "late", "--command-id", "late")).toThrow(/declined: stale_revision/);
    await s.asOwner("update public.items_projection set status='delivered' where item_id=$1", [itemId]);
    expect(cli("talk", itemId)).toMatch(/Keep the old spelling.*Not received/);
    const review = await startRun(s, "reading", { reviews: "a".repeat(40) });
    if ((await owner.getWriterTalk(review.itemId)).runId !== undefined) expect.unreachable();
  });

  it("the owner sees the writer's choices while idle and the selected option in order with remarks", async () => {
    const text = "Warn?\nYou\x1b[2J";
    const options = ["No", "Yes\u202e"];
    const { client, owner, member, unverified, stranger, baseUrl, scope, read, asOwner, waitUntil } =
      await postedQuestion(text, options);
    const { itemId, runId } = scope;
    for (const client of [member, unverified, stranger])
      await expect(client.getWriterConversation(itemId)).rejects.toMatchObject(problem("access_denied"));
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
    expect<unknown>(await read()).toStrictEqual({ ...scope, revision: "1", reviewedThrough: 1, entries: [question] });
    expect(await client("chat").getWriterConversation(itemId)).toStrictEqual(await read());
    const state = await mkdtemp(join(tmpdir(), "factory-conversation-"));
    fixtureCleanups.push(() => rm(state, { recursive: true, force: true }));
    const cli = (...args: string[]) => talkCli(baseUrl, state, ...args);
    expect(cli("status", itemId)).toMatch(/^The writer has a question for you\.\nNext: .*\n {2}.*talk item-writer/m);
    const shown = cli("talk", itemId);
    if (!shown.includes('Writer  "Warn?\\nYou\\u001b[2J"\n  1  "No"\n  2  "Yes\\u{202e}"')) expect.unreachable();
    if (!shown.includes(`Question ask. Waiting for you until ${waitUntil}.`)) expect.unreachable();
    // A separate remark advances the conversation but leaves the question revision intact.
    const post = async (commandId: string, text: string, sequence: number) => {
      if (!validateCommandId(commandId)) expect.unreachable();
      const receipt = await owner.submitSteer(itemId, {
        commandId,
        expectedRevision: String(sequence),
        schemaId: "urn:factory:work:SubmitSteer:1",
        payload: { variant: "direct", text, target: { variant: "run", runId }, reviewedThrough: sequence },
      });
      if (!receipt.resultingRef) expect.unreachable();
      return receipt.resultingRef.id;
    };
    const id = await post("remark", "Keep it", 1);
    const command = ["answer", itemId, "ask", "2", "--command-id", "selection"];
    expect(cli(...command)).toMatch(/Recorded/);
    const answerId = (await owner.getCommand("selection")).resultingRef?.id;
    if (!answerId) expect.unreachable();
    expect(cli(...command)).toMatch(/Recorded/);
    expect(JSON.parse(cli("talk", itemId, "--json"))).toStrictEqual({
      ...scope,
      revision: "3",
      reviewedThrough: 3,
      entries: [
        { ...question, state: "answered", answerId },
        { variant: "remark", sequence: 2, runId, id, text: "Keep it", state: "pending" },
        { variant: "answer", sequence: 3, runId, id: answerId, state: "pending", askId: "ask", optionId: "o2" },
      ],
    });
    expect(cli("talk", itemId)).toMatch(
      /Question ask\. Answered\.\nYou {2}"Keep it".*\nYou chose option 2 for question ask\./,
    );
    expect(cli("status", itemId)).not.toMatch(/talk item-writer/);
    // Fill the wire text limit. The answer cites an option without repeating its text.
    const remaining = 65536 - Buffer.byteLength(`${options.join("")}Keep it`);
    await asOwner("update public.messages set body=jsonb_set(body,'{body,value,data,text}',to_jsonb(repeat('x',$1)))", [
      remaining,
    ]);
    if ((await read()).entries.length !== 3) expect.unreachable();
    await asOwner("update public.asks set respondent_id='another'");
    await expect(read()).rejects.toMatchObject(problem("access_denied"));
  });

  it("a conversation with unsafe options or too much UTF-8 text is withheld as a whole", async () => {
    const { read, asOwner } = await postedQuestion("Warn?", ["No", "pattern-hit"]);
    const withheld = () => expect(read()).rejects.toMatchObject(problem("POLICY_STORE_UNAVAILABLE"));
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
    if ((await read()).entries.length !== 1) expect.unreachable();
    await replace(exact, "Yes");
    await withheld();
  });

  // A pasted credential must not reach the receipt, the report history or a delivery.
  it("step reports reject extra text and protected IDs before writing", async () => {
    const { owner, unverified, member, projectId, baseUrl, stepId, report, asOwner, cli } = await waitingStep();
    const input = report("claim", "2", "done");
    for (const client of [unverified, member])
      await expect(client.humanReport(stepId, input)).rejects.toMatchObject(problem("access_denied"));
    await expect(owner.humanReport(stepId, report("protected-command", "2", "failed"))).rejects.toMatchObject(
      problem("quarantined"),
    );
    const secret = "private-browser-code";
    for (const field of ["text", "output", "note"]) {
      const body = { ...input, payload: { ...input.payload, [field]: secret } };
      await expect(owner.humanReport(stepId, body)).rejects.toThrow(TypeError);
      const response = await fetch(`${baseUrl}/v1/projects/${projectId}/human-steps/${stepId}/reports`, {
        method: "POST",
        headers: { authorization: "Bearer token-owner", "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (response.status !== 400) expect.unreachable();
      if ((await response.text()).includes(secret)) expect.unreachable();
    }
    await expect(cli("owner", "steps", "report", stepId, "done", secret)).rejects.toMatchObject({
      code: 2,
      stderr: expect.stringMatching(/^(?![\s\S]*private-browser-code)/),
    });
    expect(await asOwner("select command_id from public.command_receipts where command_id<>'first'")).toStrictEqual([]);
    expect((await owner.getHumanStep(stepId)).reports.items).toStrictEqual([]);
    expect(await asOwner("select 1 from public.outbox where target_ref=$1", [stepId])).toStrictEqual([]);
  });

  // The two lock orders must both leave an unjudged report late. Only a guide check can close the step.
  it("step reports replay the first receipt and judgment and stay local after closure", async () => {
    const { owner, projectId, stepId, scope, report, asOwner, desk, cli, restore, context } = await waitingStep();
    const read = () => owner.getHumanStepDetails(stepId);
    const send = (input: ReturnType<typeof report>) => owner.humanReport(stepId, input);
    const first = report("first-report", "2", "done");
    const [one, two] = await Promise.all([send(first), send(first)]);
    expect(one).toStrictEqual(two);
    if (one.disposition !== "applied") expect.unreachable();
    await expect(send(report("first-report", "2", "failed"))).rejects.toMatchObject(problem("IDEMPOTENCY_CONFLICT"));
    await expect(send(report("stale", "2", "done"))).rejects.toMatchObject(problem("stale_revision"));
    const pending = await read();
    if (pending.view.state !== "with_human") expect.unreachable();
    expect<unknown>(pending.view.reports.items.map((r) => [r.reportId, r.text, r.disposition])).toStrictEqual([
      [one.resultingRef?.id, "done", "pending"],
    ]);
    expect(
      await asOwner(
        `select o.payload,r.xmin=o.xmin and r.xmin=s.xmin as together
      from public.step_reports s join public.outbox o on o.dedupe_key=s.report_id
      join public.command_receipts r on r.command_key::text=s.report_id where s.step_id=$1`,
        [stepId],
      ),
    ).toStrictEqual([
      { payload: { projectId, stepId, reportId: one.resultingRef?.id, outcome: "done" }, together: true },
    ]);
    await expect(cli("owner", "steps", "report", stepId, "failed", "--revision", "2")).rejects.toMatchObject({
      code: 1,
      stderr: expect.stringMatching(/stale_revision.*steps show/),
    });
    expect(await cli("owner", "steps", "report", stepId, "failed")).toMatch(/Report recorded/);
    const [second, original] = (await read()).view.reports.items;
    if (!(original && second)) expect.unreachable();
    const relay = (targets: RelayTargets) => relayOnce(context, targets, undefined, "dispatch");
    if ((await relay(accepting))?.state !== "delivered") expect.unreachable(); // Item start
    if ((await relay(accepting))?.state !== "delivered") expect.unreachable(); // First report
    // A missing workflow still needs attention while the report is pending.
    const missing = await relay({ ...accepting, dispatch: async () => "target_not_found" });
    if (missing?.state !== "dead") expect.unreachable();
    const judge = desk["humanDesk.recordReport.v1"];
    const claim = { projectId, stepId, reportId: original.reportId };
    const accepted = { reportSeq: 1, disposition: "accepted" };
    expect<unknown>(await judge({ ...claim, disposition: "accepted" })).toStrictEqual(accepted);
    expect<unknown>(await judge({ ...claim, disposition: "report_while_checking" })).toStrictEqual(accepted);
    expect(await judge({ ...claim, reportId: second.reportId, disposition: "report_while_checking" })).toStrictEqual({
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
    await expect(close(original.reportId, now, 2)).rejects.toMatchObject(refused);
    restore();
    const proof = await desk["humanDesk.observeStep.v1"]({ scope, stepId, observationSeq: 2 });
    if (!(proof.variant === "met")) expect.unreachable();
    await expect(close(proof.evidenceRef, proof.observedAt, 1)).rejects.toMatchObject(refused);
    // The third signal races closure after the relay has claimed it.
    const late = await relay({
      ...accepting,
      async dispatch(intent) {
        expect<unknown>(intent.dedupeKey).toBe(before.resultingRef?.id);
        await close(proof.evidenceRef, proof.observedAt, 2);
        return "target_not_found";
      },
    });
    if (late?.state !== "delivered") expect.unreachable();
    await asOwner(
      `update public.intakes set record=record || '{"disposition":"dismissed","rejectionRef":"access_lost_again"}'`,
    );
    const finished = await relay({ ...accepting, dispatch: async () => "target_rejected" });
    if (finished?.state !== "delivered") expect.unreachable();
    expect(await asOwner("select id from public.outbox where kind=1 and state<>2")).toStrictEqual([{ id: missing.id }]);
    expect(await send(first)).toStrictEqual(one);
    expect(await send(report("after", (await read()).revision, "done")).then((r) => r.disposition)).toStrictEqual(
      "applied",
    );
    const closed = await read();
    if (closed.view.state !== "done") expect.unreachable();
    expect(closed.view.reports.items.map((r) => [r.text, r.disposition])).toStrictEqual([
      ["done", "late_report"],
      ["unsure", "late_report"],
      ["failed", "report_while_checking"],
      ["done", "accepted"],
    ]);
    expect(closed.view.reports.items[1]?.reportId).toBe(before.resultingRef?.id);
    if ((await asOwner("select 1 from public.outbox where target_ref=$1", [stepId])).length !== 3) expect.unreachable();
    if ((await cli("owner", "steps", "show", stepId)).match(/late_report/g)?.length !== 2) expect.unreachable();
    // One full page of newer reports must leave all four earlier reports reachable.
    await asOwner(
      `insert into public.step_reports(project_id,step_id,report_id,revision,outcome,received_at,disposition)
     select $1,$2,'older-page-'||n,n,'done',clock_timestamp(),'late_report' from generate_series(100,199) n`,
      [projectId, stepId],
    );
    const { items, nextCursor } = (await read()).view.reports;
    if (items.length !== 100) expect.unreachable();
    if (!nextCursor) expect.unreachable();
    expect((await owner.getHumanStep(stepId, { cursor: nextCursor })).reports).toStrictEqual(closed.view.reports);
    await asOwner("update public.human_steps set owner_key=sha256('another'::bytea) where step_id=$1", [stepId]);
    await expect(send(first)).rejects.toMatchObject(problem("access_denied"));
  });

  // Why: each code host names its own step. The request only says that access to the repository is missing.
  it("a step opens and closes under the name that another code host's guide gives", async () => {
    const { owner, desk, stepId, scope, restore } = await waitingStep("forge_read");
    const { view } = await owner.getHumanStepDetails(stepId);
    expect(view.recipe).toStrictEqual({ variant: "connector_setup", bindingRef: "forge_read" });
    restore();
    const proof = await desk["humanDesk.observeStep.v1"]({ scope, stepId, observationSeq: 2 });
    if (!(proof.variant === "met")) expect.unreachable();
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
    if ((await owner.getHumanStep(stepId)).state !== "done") expect.unreachable();
  });

  // Why: starting research under a reviewed project must never spend a writer run.
  it("research starts two read-only stages with a research objective", async () => {
    const { start, context, asOwner, projectId } = await setup({ defaultWorkType: "ticket_with_review", scan: true });
    const first = await start("read", "EX-1", "owner", "research");
    const itemId = first.resultingRef?.id;
    if (!itemId) expect.unreachable(JSON.stringify(first.decline));
    expect((await readItemIntake(context, itemId))?.ticket.objective.text ?? "").toMatch(/^Research the ticket/);
    const [dispatched] = await asOwner(
      "select preconditions->'start'->'stagePlans' as plans from public.outbox where project_id=$1 and target_ref=$2",
      [projectId, itemId],
    );
    expect(Object.keys(dispatched?.plans ?? {}).sort()).toStrictEqual(["brief", "investigate", "review"]);
    expect(dispatched?.plans).toMatchObject({ review: { tasks: [], gates: [] } });
    const plans = JSON.stringify(dispatched?.plans);
    if (plans.match(/"roleMode":"code"/g)?.length !== 2) expect.unreachable();
    if (plans.match(/"provider":"claude"/g)?.length !== 2) expect.unreachable();
  });

  // A retry with the same command ID must still be able to apply the choice.
  it("research direction leaves no receipt during file and scanner outages", async () => {
    const { itemId, owner, command, resultFault } = await awaitingDirection();
    const submit = () => owner.submitDirection(itemId, command("choose"));
    for (const fault of ["io", "timeout", "scan_failed"]) {
      await resultFault(fault);
      await expect(submit()).rejects.toMatchObject(
        problem(fault === "timeout" ? "scan_timeout" : "POLICY_STORE_UNAVAILABLE"),
      );
      await expect(owner.getCommand("choose")).rejects.toMatchObject(problem("access_denied"));
    }
    await resultFault("");
    if ((await submit()).disposition !== "applied") expect.unreachable();
  });

  // The owner already saw the brief before the scanner started withholding it.
  it("research direction can decline a withheld brief but cannot select its text", async () => {
    const { itemId, owner, command, resultFault } = await awaitingDirection();
    await resultFault("withhold");
    expect((await owner.getResearchResult(itemId)).result).toStrictEqual({ variant: "unavailable" });
    if ((await owner.submitDirection(itemId, command("choose"))).decline?.code !== "invalid_request")
      expect.unreachable();
    const decline = command("stop");
    const answer = await owner.submitDirection(itemId, {
      ...decline,
      payload: { ...decline.payload, choice: "decline" },
    });
    if (answer.disposition !== "applied") expect.unreachable();
  });

  // Why: only a verified owner may answer the exact brief and a lost response must survive a change of stage.
  it("research direction is bound once and the report replaces the brief", async () => {
    const project = await awaitingDirection();
    const { owner, member, unverified, itemId, command, complete, projectId, asOwner } = project;
    const submit = command("choose");
    for (const client of [member, unverified])
      await expect(client.submitDirection(itemId, submit)).rejects.toMatchObject(problem("access_denied"));
    if (
      (await owner.submitDirection(itemId, { ...command("old"), expectedRevision: "0" })).decline?.code !==
      "stale_revision"
    )
      expect.unreachable();
    if (
      (
        await owner.submitDirection(itemId, {
          ...command("wrong"),
          payload: { ...submit.payload, resultDigest: digest("other") },
        })
      ).decline?.code !== "stale_revision"
    )
      expect.unreachable();
    if (
      (await owner.submitDirection(itemId, { ...command("outside"), payload: { ...submit.payload, choice: "3" } }))
        .decline?.code !== "invalid_request"
    )
      expect.unreachable();
    const applied = await owner.submitDirection(itemId, submit);
    if (applied.disposition !== "applied") expect.unreachable();
    if ((await owner.submitDirection(itemId, command("again"))).decline?.code !== "stale_revision")
      expect.unreachable();
    await startRun(project, "report", { item: "brief" });
    await complete("investigate", reportOf(projectId));
    expect(await owner.submitDirection(itemId, submit)).toStrictEqual(applied);
    const report = (await owner.getResearchResult(itemId)).result;
    if (!(report.variant === "report")) expect.unreachable();
    expect<unknown>(report.report).toStrictEqual(reportOf(projectId));
    expect(
      await asOwner(
        "select payload from public.outbox where project_id=$1 and contract='urn:factory:pipeline:DirectionReceived:1'",
        [projectId],
      ),
    ).toStrictEqual([{ payload: { projectId, itemId, traversalId: submit.payload.traversalId } }]);
  });

  // Why: a kind added later must not deliver a report that nobody can read.
  it("a report is read by the item's route, whatever its kind is called", async () => {
    const project = await setup({ scan: true });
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
    expect<unknown>(await read("survey", "investigate")).toStrictEqual({
      variant: "report",
      report,
      labels,
      resultDigest,
    });
    // A stage that changes the repository stores a result too.
    expect(await read("ticket_with_review", "implement")).toStrictEqual({ variant: "none" });
  });

  // A foreign or stale screen cannot select anything. A retry of the command that won must keep its receipt.
  it("only the owner can answer once with the reviewed question, pipeline and option", async () => {
    const {
      owner,
      member,
      unverified,
      client,
      context,
      assignmentId,
      read,
      scope: { itemId, runId },
    } = await postedQuestion("Keep both?", ["One", "Both"]);
    const original = await read();
    const send = (
      id: string,
      expectedRevision = "v1",
      optionId = "o2",
      who = owner,
      pipeline: string = itemId,
      replyTo = "ask",
    ) => {
      if (!validateCommandId(id)) expect.unreachable();
      return who.answerAsk(pipeline, {
        commandId: id,
        expectedRevision,
        schemaId: "urn:factory:human-desk:AnswerAsk:1",
        payload: { askId: "ask", replyTo, choice: { variant: "option", optionId } },
      });
    };
    const other = await setup();
    for (const denied of [member, unverified, client("chat"), client("owner", other.projectId)])
      await expect(send("denied", "v1", "o2", denied)).rejects.toMatchObject(problem("access_denied"));
    // An owner authenticated in a second project cannot reach the first project's item there either.
    if ((await send("foreign", "v1", "o2", other.owner)).decline?.code !== "unroutable") expect.unreachable();
    if ((await send("revision", "other")).decline?.code !== "stale_revision") expect.unreachable();
    if ((await send("option", "v1", "o3")).decline?.code !== "invalid_request") expect.unreachable();
    if ((await send("pipeline", "v1", "o1", owner, "elsewhere")).decline?.code !== "unroutable") expect.unreachable();
    await expect(send("wrong", "v1", "o1", owner, itemId, "different")).rejects.toMatchObject(
      problem("invalid_request"),
    );
    const commandId = "text";
    if (!validateCommandId(commandId)) expect.unreachable();
    await expect(
      owner.answerAsk(itemId, {
        commandId,
        expectedRevision: "v1",
        schemaId: "urn:factory:human-desk:AnswerAsk:1",
        payload: { askId: "ask", replyTo: "ask", choice: { variant: "text", text: "Both" } },
      }),
    ).rejects.toMatchObject(problem("invalid_request"));
    expect(await read()).toStrictEqual(original);
    const [first, retry] = await Promise.all([send("answer"), send("answer")]);
    if (first.disposition !== "applied") expect.unreachable();
    expect(retry).toStrictEqual(first);
    expect(first.actor.actorId).toBe(`owner-${first.projectId}`);
    await expect(send("answer", "v1", "o1")).rejects.toMatchObject(problem("IDEMPOTENCY_CONFLICT"));
    if ((await send("again")).decline?.code !== "stale_revision") expect.unreachable();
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
    expect(await relayOnce(context, targets, undefined, "dispatch")).toBe(null);
    expect(wakes).toStrictEqual([
      {
        target: runId,
        contract: "urn:factory:session:MailboxWakeup:1",
        payload: { projectId: first.projectId, recipientAssignmentId: assignmentId, eventId: first.resultingRef?.id },
      },
    ]);
    expect((await read()).entries.map((e) => e.variant)).toStrictEqual(["question", "answer"]);
  });

  // A late click can beat the workflow timer to storage. A replacement can also leave a stale card on screen.
  for (const expired of [true, false])
    it(`answer refuses a question that ${expired ? "expired" : "lost its writer"} without changing it`, async () => {
      const {
        owner,
        asOwner,
        read,
        scope: { itemId },
      } = await postedQuestion("Keep both?", ["One", "Both"]);
      if (expired) await asOwner("update public.asks set wait_until=opened_at");
      else await asOwner("update public.run_fences set terminal=true");
      const before = await read();
      const commandId = "late";
      if (!validateCommandId(commandId)) expect.unreachable();
      const result = await owner.answerAsk(itemId, {
        commandId,
        expectedRevision: "v1",
        schemaId: "urn:factory:human-desk:AnswerAsk:1",
        payload: { askId: "ask", replyTo: "ask", choice: { variant: "option", optionId: "o2" } },
      });
      expect(result.decline?.recovery).toStrictEqual({
        variant: "ref",
        recoveryRef: expired ? "question_expired" : "question_replaced",
      });
      expect(await read()).toStrictEqual(before);
    });
});
