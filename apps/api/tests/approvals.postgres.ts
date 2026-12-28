// The owner's decision over HTTP on a migrated PostgreSQL. packages/platform-db/tests/postgres.sh starts it.
// The authenticator secret and the recovery codes are made here and belong to nobody.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { realpathSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";
import { fsArtifactStore } from "@acharapakha/factory-connectors/artifacts-fs";
import { deviceLogins } from "@acharapakha/factory-connectors/client-auth-file";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import {
  type ApprovalStepScope,
  type ChangeSummary,
  type ClientPrincipal,
  type ItemId,
  type ProjectId,
  type StepScopeFacts,
  type TransitionRecordRequest,
  validateAssignmentId,
  validateCommandId,
  validateEffectProposal,
  validateGateAssessment,
  validateId,
  validateItemId,
  validateProjectId,
  validateRunId,
} from "@acharapakha/factory-contracts";
import { approvalScopeDigest, digest, digestBytes, stepScopeDigest } from "@acharapakha/factory-contracts/digest";
import type { Instant } from "@acharapakha/factory-contracts/kernel";
import { ApiError, createClient } from "@acharapakha/factory-contracts/sdk";
import { minute, statusSentence } from "@acharapakha/factory-contracts/words";
import {
  approvalActivities,
  closeItemApprovals,
  declineReviewReturn,
  readReviewReturn,
  recordReviewReturn,
  voidApproval,
} from "@acharapakha/factory-features/human-desk/activities";
import { pipelineActivities } from "@acharapakha/factory-features/pipeline/activities";
import {
  effectTransaction,
  keepShipRecord,
  openRepositories,
  postRemark,
  readApproval,
  readTogether,
  recordApproval,
} from "@acharapakha/factory-platform-db";
import { openProject, startRun } from "@acharapakha/factory-platform-db/live-run";
import { approvalPolicy } from "@acharapakha/factory-testkit";
import { Client } from "pg";
import { chatOf } from "./fixtures/client-sessions.ts";
import { callHandlers } from "./fixtures/handlers.ts";
import { inboxPages } from "./fixtures/read-pages.ts";
import { boot, waiting } from "./fixtures/readiness.ts";
import "@acharapakha/factory-testkit/leftovers";

const INSTANCE = "00000000-0000-4000-8000-000000000000";
function project(value: string): ProjectId {
  assert.ok(validateProjectId(value));
  return value;
}
// The halves of this file run side by side in one database, and some tests page or count a whole project.
const p1 = project(randomUUID());
const p2 = project(randomUUID());
const run = randomUUID().slice(0, 8);
const revision = "1".repeat(40);
const base = "2".repeat(40);
const labels = { untrusted: true, sensitive: false, uSources: ["ticket"], sSources: [] };

const seed = randomBytes(20);
const recovery = Array.from({ length: 13 }, () => randomBytes(12).toString("hex"));
const spare = [...recovery];
const usedSteps = new Set<number>();
/** The code an authenticator shows for a time step near now. Each call gives another one. */
function code() {
  const now = Math.floor(Date.now() / 30_000);
  const step = [now, now + 1, now - 1].find((n) => !usedSteps.has(n));
  assert.ok(step !== undefined);
  usedSteps.add(step);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", seed).update(counter).digest();
  const offset = mac.readUInt8(19) & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
function recoveryCode() {
  const next = spare.pop();
  assert.ok(next);
  return next;
}

const human = (actorId: string, sessionId: string): ClientPrincipal => ({
  kind: "client",
  actor: { instanceId: "local", actorId: `${actorId}-${run}`, kind: "human" },
  origin: "human",
  verifiedOwnerChannel: true,
  channel: "cli",
  principalScopeId: `${actorId}-${run}`,
  accountId: "account",
  sessionId,
  clientId: "cli",
});
// A login is refused when its secret, here the name of the token, stands in one of its IDs.
const program = (name: string, onBehalfOf = `holder-${run}`): ClientPrincipal => ({
  kind: "client",
  actor: { instanceId: "local", actorId: `helper-${name}-${run}`, kind: "client", onBehalfOf, via: `helper-${name}` },
  origin: "connector",
  verifiedOwnerChannel: false,
  principalScopeId: `helper-${name}-${run}`,
  accountId: "account",
  sessionId: "one",
  clientId: `helper-${name}`,
});
const people: Readonly<Record<string, ClientPrincipal>> = {
  talker: chatOf(human("holder", "one")),
  "strange-chat": chatOf(human("somebody", "one")),
  owner: human("holder", "one"),
  "owner-again": human("holder", "two"),
  "colleague-login": human("colleague", "one"),
  delegate: {
    kind: "client",
    actor: { instanceId: "local", actorId: `holder-${run}`, kind: "human" },
    origin: "connector",
    verifiedOwnerChannel: false,
    principalScopeId: `bot-${run}`,
    accountId: "account",
    sessionId: "one",
    clientId: "bot",
  },
  // What the login store makes for `login create <device> --via <program>`. None of them has a grant of its own.
  program: program("one"),
  "other-program": program("two"),
  // Issued on behalf of somebody who isn't this owner.
  "strange-program": program("three", "somebody"),
};
const gate = { instanceId: "local", actorId: `gate-${run}`, kind: "service" } as const;

const env = (name: string) => {
  const value = process.env[name];
  assert.ok(value, name);
  return value;
};

/** The service in its own process, so its output can be searched too. A fault only closes the connection: print it. */
const SERVICE = `
  import { fsArtifactStore } from "@acharapakha/factory-connectors/artifacts-fs";
  import { isOwner, openRepositories } from "@acharapakha/factory-platform-db";
  import { approvalBindings } from "./src/bindings/approvals.ts";
  import { chatReach } from "./src/bindings/chat-login.ts";
  import { commandBindings } from "./src/bindings/commands.ts";
  import { OperationProblem, startHttp } from "./src/bindings/http.ts";
  import { servedProjects } from "./src/bindings/items.ts";
  import { instanceProjects } from "./src/bindings/instance-projects.ts";
  import { projectReadiness } from "./src/bindings/readiness.ts";
  import { programReach } from "./src/bindings/program-reach.ts";
  import { workBindings } from "./src/bindings/work.ts";
  import { clientAuth as fileLogins } from "./src/bindings/logins.ts";
  process.once("message", async ({ address, password, people, owner, approvalCode, passthrough, criticalPaths, scan, seed, recoveryHashes, projectId, fileRoot }) => {
    const repositories = chatReach(openRepositories({
      ...address, password: { revealText: () => password }, max: 8, ready: { open: true },
    }), async () => owner);
    // As src/bindings/items.ts does it: only approvals and receipts open the project with the mode on for a program.
    const readiness = projectReadiness(process.env, passthrough);
    const { served, ready } = readiness;
    const db = servedProjects(repositories, served);
    const approving = programReach(db, owner, passthrough, ready);
    const bindings = [...approvalBindings({
      repositories: {
        resolveScope: (caller, ref) =>
          ref === "_instance" ? repositories.resolveScope(caller, ref) : approving.resolveScope(caller, ref),
      },
      owner,
      ready,
      approvalCode,
      passthrough,
      criticalPaths,
      credentials: async () => ({ seed: Buffer.from(seed, "hex"), recoveryHashes }),
      files: fsArtifactStore({ root: fileRoot }),
      servingBuild: "build",
    }), ...commandBindings(approving), ...workBindings(db, "build"), ...instanceProjects({
      owner: async () => owner, readiness, folder: undefined, db, listProjects: (caller) => db.listProjects(caller),
      async ownsInstance(who) {
        const instance = await repositories.resolveScope(who, "_instance");
        return instance.ok && isOwner(instance.value);
      },
    })].map(([id, handler]) => [id, async (...call) => {
      try {
        return await handler(...call);
      } catch (error) {
        if (!(error instanceof OperationProblem)) console.error(id, error);
        throw error;
      }
    }]);
    const clientAuth = (token) =>
      people[token] ? { authenticate: async () => ({ ok: true, value: people[token] }) } : fileLogins(token);
    let decisionScans = 0;
    const checks = scan && { protectedValues:["protected-command"],scanner:{
      async scan(bytes) {
        const text = Buffer.from(bytes).toString();
        if (text.includes("retry-decision") && ++decisionScans === 2)
          return {ok:false,error:{kind:"workspace-failed",code:"private"}};
        return text.includes("Fix")
          ? {ok:false,error:{kind:"timeout",limitMs:1}}
          : {ok:true,value:[]};
      }
    }};
    const server = await startHttp({ host: "127.0.0.1", port: 0, clientAuth,checks, visibleProjects: () => [{ projectId, name: "one" }] }, bindings);
    process.send("http://127.0.0.1:" + server.address().port);
  });
`;

async function open(
  t: TestContext,
  {
    approvalCode = true,
    passthrough,
    criticalPaths = [],
    scan = false,
    env: settings,
  }: {
    env?: NodeJS.ProcessEnv;
    scan?: boolean;
    approvalCode?: boolean;
    passthrough?: string | undefined;
    criticalPaths?: string[];
  } = {},
) {
  const address = { host: "127.0.0.1", port: Number(env("POSTGRES_PORT")), database: "factory" };
  const admin = new Client({ ...address, user: "factory", password: env("POSTGRES_PASSWORD") });
  await admin.connect();
  t.after(() => admin.end());
  const db = openRepositories({
    ...address,
    password: { revealText: () => env("FACTORY_APP_PASSWORD") },
    max: 8,
    ready: { open: true },
  });
  t.after(() => db.close());

  await admin.query("insert into public.projects values ($1,1,2,1),($2,2,2,1),($3,3,2,1) on conflict do nothing", [
    p1,
    p2,
    INSTANCE,
  ]);
  const enrol = async (actor: { instanceId: string; actorId: string; kind: string }, projects: string[]) => {
    const { instanceId, kind, actorId } = actor;
    const key = digest({ instanceId, kind, actorId }).slice(7);
    await admin.query("insert into public.principals values (decode($1,'hex'),1,1) on conflict do nothing", [key]);
    for (const id of projects)
      await admin.query("insert into public.project_grants values (decode($1,'hex'),$2,1,1,1) on conflict do nothing", [
        key,
        id,
      ]);
  };
  const { owner, "colleague-login": colleague } = people;
  assert.ok(owner && colleague);
  await enrol(owner.actor, [p1, p2, INSTANCE]);
  // The colleague may open everything the owner may. Only the authenticator is not theirs.
  await enrol(colleague.actor, [p1, INSTANCE]);
  await enrol(gate, [p1]);

  // Every other token meets the logins of the real service.
  const loginRoot = realpathSync(await mkdtemp(join(tmpdir(), "factory-logins-")));
  t.after(() => rm(loginRoot, { recursive: true, force: true }));
  await deviceLogins(loginRoot, fileSecretStore).create("terminal");
  const fileRoot = realpathSync(await mkdtemp(join(tmpdir(), "factory-artifacts-")));
  t.after(() => rm(fileRoot, { recursive: true, force: true }));
  const files = fsArtifactStore({ root: fileRoot });
  const child = spawn(process.execPath, ["--input-type=module", "--eval", SERVICE], {
    cwd: new URL("../", import.meta.url),
    env: {
      FACTORY_LOGIN_ROOT: loginRoot,
      FACTORY_PROJECTS: passthrough ?? (approvalCode ? `${p1},${p2}` : p1),
      ...settings,
    },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  const closed = once(child, "close");
  t.after(async () => {
    child.kill();
    await closed;
    assert.equal(output.join(""), "", "the service printed something");
  });
  child.send({
    address,
    password: env("FACTORY_APP_PASSWORD"),
    people,
    scan,
    owner: owner.actor,
    approvalCode,
    passthrough,
    criticalPaths,
    projectId: p1,
    fileRoot,
    seed: seed.toString("hex"),
    recoveryHashes: recovery.map((text) => createHash("sha256").update(text).digest("hex")),
  });
  /** Everything that left the service, and every URL it was asked for. */
  const seen: string[] = [];
  const output: string[] = [];
  for (const stream of [child.stdout, child.stderr])
    stream?.on("data", (chunk: Buffer) => output.push(chunk.toString()));
  const [listening]: unknown[] = await Promise.race([once(child, "message"), closed]);
  assert.ok(typeof listening === "string", output.join(""));
  const baseUrl: string = listening;
  const send = globalThis.fetch;
  const request: typeof fetch = async (input, init) => {
    seen.push(input instanceof Request ? input.url : String(input));
    const response = await send(input, init);
    seen.push(JSON.stringify([...response.headers]), await response.clone().text());
    return response;
  };
  t.mock.method(globalThis, "fetch", request);
  const as = (token: string, projectId: string = p1) => createClient({ baseUrl, token, projectId });

  const service = await db.resolveScope(gate, p1);
  assert.ok(service.ok);
  const ctx = service.value;
  const deps = {
    async context(projectId: string) {
      assert.equal(projectId, p1);
      return ctx;
    },
    actor: gate,
    servingBuild: "build",
    clock: { now: () => Date.now() as Instant },
  };
  const [activity, answers] = approvalActivities(deps);
  const [reviewActivity] = approvalActivities({ ...deps, reviewApproval: { criticalPaths: [] } });

  async function reviewRun(
    { id, itemId, diffDigest }: { id: string; itemId: string; diffDigest: ReturnType<typeof digest> },
    said: string,
    withWriter = false,
  ) {
    const asOwner = async (sql: string, values: unknown[]) => (await admin.query(sql, values)).rows;
    // A run is assembled only for the manifest of its item.
    await asOwner("update public.items_projection set manifest_id='manifest' where project_id=$1 and item_id=$2", [
      p1,
      itemId,
    ]);
    if (withWriter) await startRun({ projectId: p1, context: ctx, asOwner }, id, { writing: base, provider: "first" });
    const { runId, logicalTurn } = await startRun({ projectId: p1, context: ctx, asOwner }, `review-${id}`, {
      item: id,
      provider: "second",
      reviews: revision,
      diffDigest,
    });
    const reasons = said === "approve" ? [] : [{ code: "unsure", text: "Look at it.", paths: [] }];
    const review = {
      headRevision: revision,
      diffDigest,
      summary: "Read.",
      reasons,
      lookedAt: ["all"],
    };
    const checkpoint = said === "nothing" ? {} : { review: { schemaVersion: 1, answer: said, ...review } };
    await asOwner(
      `update public.turns set reserved=false,checkpoint_id='checkpoint-'||run_id,command_digest=$3,checkpoint=$4
         where project_id=$1 and run_id=$2 and logical_turn_seq=$5`,
      [p1, runId, Buffer.alloc(32), JSON.stringify(checkpoint), logicalTurn.logicalTurnSeq],
    );
    await asOwner(`update public.run_fences set run_state='{"tag":"completed"}' where project_id=$1 and run_id=$2`, [
      p1,
      runId,
    ]);
    await asOwner("update public.items_projection set route=$3 where project_id=$1 and item_id=$2", [
      p1,
      itemId,
      JSON.stringify([
        { stageId: "implement", traversalId: `traversal-${id}` },
        { stageId: "review", traversalId: `traversal-review-${id}` },
        { stageId: "ship", traversalId: `pass-${id}` },
      ]),
    ]);
    return {
      variant: "other" as const,
      digest: digest({ schemaVersion: 1, answer: said, ...review }),
      ref: {
        projectId: p1,
        kind: "agent_review",
        id: runId,
        schemaId: "urn:factory:session:ReviewAnswer:1",
        labels,
        provenanceRef: `traversal-review-${id}`,
      },
    };
  }

  /** An item at its ship step: the operation is planned, the gate asked for the owner, and the request is sent, unless it comes later. */
  async function ask(
    name: string,
    later = false,
    requiredChecks = ["test"],
    published: { commits: object[]; ticketNamed: object[]; privatePaths?: object[] } | null = {
      commits: [{ id: revision, message: "Fix the retry\n\nChecks now: passed" }],
      ticketNamed: [],
      privatePaths: [],
    },
    /** What the gate stored as its mark, and the digest that the approval covers. */
    marked?: { mark: object; covered: ReturnType<typeof digest>; old?: boolean },
    /** The change itself, for its digest. */
    change?: Uint8Array,
    /** Whether the work type leads back, the item when this is not its first request, and the request before it. */
    {
      kind = "ship",
      reviewed = false,
      mayReturn = false,
      item: of = name,
      traversalId,
      head = revision,
      after,
      workflows,
      checks,
    }: {
      kind?: "ship" | "publication" | "merge" | "mixed";
      workflows?: Record<string, object>;
      /** True: a yes. `missing`: the route has a review, and the approval names none. */
      reviewed?: boolean | "ask_owner" | "missing";
      mayReturn?: boolean;
      item?: string;
      traversalId?: string;
      head?: string;
      after?: string;
      checks?: ChangeSummary["checks"];
    } = {},
  ) {
    const id = `${name}-${run}`;
    const itemId: string = `item-${of}-${run}`;
    assert.ok(validateItemId(itemId));
    const operationKey = `ship-${id}`;
    const operationId = `operation-${id}`;
    const approvalId = `approval-${id}`;
    const assessmentId = `assessment-${id}`;
    const at = new Date().toISOString();
    const diffDigest = change ? digestBytes(change) : digest(["diff", id]);
    await admin.query(
      "insert into public.items_projection values ($1,$2,'ticket','running',0,$3,null,'[]',1,'fact') on conflict do nothing",
      [p1, itemId, JSON.stringify({ variant: "stable" })],
    );
    const summary = {
      repository: "repo",
      baseRevision: base,
      headRevision: head,
      truncated: false,
      files: [
        { path: "src/retry.ts", status: "modified", additions: 12, deletions: 3, binary: false },
        // A name that tries to look like another line of the card.
        { path: "a\nChecks now: passed\u202e.ts", status: "added", additions: 1, deletions: 0, binary: false },
      ],
      diffRef: `diff-${id}`,
      diffDigest,
      commitCount: 1,
      labels,
      ...(checks && { checks }),
    };
    await admin.query("insert into public.change_summaries values ($1,$2,$3,$4,$5)", [
      p1,
      itemId,
      head,
      Buffer.from(digest(summary).slice(7), "hex"),
      JSON.stringify(summary),
    ]);

    const rendered = { title: "Fix the retry", body: "Retries stop.\nApproval would: nothing", safe: true };
    const prDigest = digest(rendered);
    const step = (stepId: string, action: string, dependsOn: string[]) => {
      const facts: StepScopeFacts = {
        operationKey,
        stepId,
        action,
        targetRef: {
          system: "github:gh:github.example.com:owner",
          object: action === "git_push" ? "org/repo:work/topic" : "org/repo#7",
        },
        audience: digest("readers"),
        finalRepresentationDigest: action === "git_push" ? digest(head) : prDigest,
        artifactRevision: head,
        conditions: [],
        observedAt: at,
        ...(action === "merge" ? { checks: { status: "green" as const, evidenceRef: "checks" } } : {}),
      };
      if (action === "merge") facts.targetRef.revision = base;
      if (kind === "merge")
        facts.finalRepresentationDigest = digest([{ ...facts.targetRef }, head, "squash", requiredChecks, prDigest]);
      if (action === "merge")
        facts.conditions = [
          { variant: "base_precondition", parameters: { base } },
          { variant: "ci_green", parameters: { head } },
        ];
      const plan = {
        stepId,
        dependsOn,
        targetRef: stepId,
        expectedTargetState: "target",
        inputDigest: digest(stepId),
        destination: {
          effectClass: action,
          targetRef: stepId,
          reach: "outside",
          audience: digest("readers"),
          shipping: true,
          triggersExecutor: "no",
          factsRevision: "facts",
          checkedAt: at,
        },
        actionContract: action,
        probeContract: "probe",
        completionContract: "probe",
      };
      return { facts, plan };
    };
    const steps = [
      ...(kind === "merge" ? [] : [step("push", "git_push", [])]),
      ...(kind === "merge" || kind === "mixed" ? [] : [step("pr", "open_pr", ["push"])]),
      ...(kind === "publication"
        ? []
        : [step("merge", "merge", kind === "merge" ? [] : [kind === "mixed" ? "push" : "pr"])]),
    ];
    const scope = { projectId: p1, itemId, traversalId: traversalId ?? `pass-${id}` };
    const proposal: unknown = {
      commandId: `propose-${id}`,
      scope,
      operationKey,
      effectClass: kind === "publication" ? "open_pr" : "merge",
      inputDigest: digest(["ship", id]),
      onPartial: "complete_forward",
      steps: steps.map(({ plan }) => plan),
    };
    assert.ok(validateEffectProposal(proposal));
    const bindingDigest = digest(["binding", id]);
    const triggers: Record<string, object> = workflows ?? {
      push: {
        status: "known",
        triggeredJobs: [
          {
            source: "pushed",
            workflowPath: ".github/workflows/ci.yml",
            jobId: "test\nChecks now: passed",
            event: "push",
            runsOn: ["ubuntu-latest"],
          },
        ],
      },
      pr: { status: "unknown", reason: "dynamic_runs_on" },
      merge: { status: "known", triggeredJobs: [] },
    };
    const operation = {
      operationId,
      proposal,
      bindingDigest,
      source: {
        repo: { owner: "org", name: "repo", defaultBranch: "main" },
        branch: "work/topic",
        headRevision: head,
        baseBranch: "main",
        baseRevision: base,
        mergeMethod: "squash",
        requiredChecks,
        openPr: kind === "merge" ? 7 : null,
        ...(kind === "merge" && { expectedOldRevision: head, expectedPreviousRepresentationDigest: prDigest }),
        ...(published && { published }),
      },
      plan: {
        tag: "planned" as const,
        operationKey,
        inputDigest: proposal.inputDigest,
        steps: steps.map(({ facts }) => ({
          stepKey: facts.stepId,
          receipt: { tag: "proposed" as const, applied: "not_applied" as const },
        })),
      },
      steps: steps.map(({ facts }) => ({
        action: facts.action,
        facts,
        live: { triggers_executor: triggers[facts.stepId] },
        ...(facts.stepId === "pr" ? { rendered: { ...rendered, digest: prDigest } } : {}),
      })),
      attempts: [],
      observations: [],
    };
    type Operation = typeof operation;
    const effect = <R>(work: Parameters<typeof effectTransaction<Operation, R>>[3]) =>
      effectTransaction<Operation, R>(ctx, operationId, () => structuredClone(operation), work);
    await effect(async (tx) => {
      await tx.claim(proposal);
      tx.operation = structuredClone(operation);
    });

    const item = (kind: "diff" | "gate_assessment" | "critical_mark", ref: string, itemDigest: typeof diffDigest) => ({
      variant: kind === "diff" ? ("diff" as const) : ("other" as const),
      ref: {
        projectId: p1,
        kind,
        id: ref,
        schemaId: "urn:factory:common:Ref:1",
        labels,
        provenanceRef: kind === "diff" ? "ticket" : assessmentId,
      },
      digest: itemDigest,
    });
    const said = reviewed === "ask_owner" ? "ask_owner" : "approve";
    const review = reviewed && (await reviewRun({ id, itemId, diffDigest }, said, true));
    const bundle = {
      operationKey,
      items: [
        item("diff", summary.diffRef, diffDigest),
        ...(review && reviewed !== "missing" ? [review] : []),
        item("gate_assessment", `review-${id}`, digest(["review", id])),
        ...(marked ? [item("critical_mark", `mark-${id}`, marked.covered)] : []),
      ],
      labels,
    };
    const evidenceDigest = digest(bundle);
    const approval = {
      approvalId,
      kind: "gate" as const,
      actorRef: gate,
      approverEligibilityRef: "owner",
      policyRevision: "policy",
      riskTier: "T3" as const,
      evidenceRefs: bundle.items.map(({ ref }) => ref.id),
      evidenceDigest,
      steps: steps.map(({ facts: { observedAt: _, checks: __, ...facts } }) => {
        const entry: Omit<ApprovalStepScope, "stepScopeDigest"> = { ...facts, evidenceDigest, maximumInvocations: 1 };
        return { ...entry, stepScopeDigest: stepScopeDigest(entry) };
      }),
    };
    const approvalScope = { ...approval, scopeDigest: approvalScopeDigest(approval) };
    const assessment: unknown = {
      assessmentId,
      approvalId,
      scopeDigest: approvalScope.scopeDigest,
      gateKind: "ship",
      scope,
      operationKey,
      baseRevision: base,
      headRevision: head,
      policyVersion: "policy",
      inputDigest: digest(["input", id]),
      questions: [],
      findings: [],
      ci: "green",
      verdict: "owner_required",
      labels,
      ...(after !== undefined && { previousApprovalId: after }),
    };
    if (!validateGateAssessment(assessment)) assert.fail(JSON.stringify(validateGateAssessment.errors));
    await keepShipRecord(ctx, "assessment", assessmentId, async () => ({
      body: {
        assessment,
        bundle,
        approvalScope,
        bindingDigest,
        ...(marked && { mark: marked.mark, ...(!marked.old && { facts: { ownerInput: [], projectPaths: [] } }) }),
        ...(mayReturn && { mayReturn }),
      },
      subjectId: approvalId,
    }));
    const input = {
      variant: "open",
      scope,
      authorizationRef: assessmentId,
      proposalRef: operationId,
      approvalScope,
    } as const;
    const request = () => activity.run(input);
    if (!later)
      assert.deepEqual(await request(), { approvalId, scopeDigest: approvalScope.scopeDigest, state: "pending" });
    return {
      id,
      itemId,
      diffDigest,
      approvalId,
      scopeDigest: approvalScope.scopeDigest,
      input,
      request,
      effect,
      operation,
      bundle,
    };
  }
  const stateDir = await mkdtemp(join(tmpdir(), "factory-terminal-"));
  t.after(() => rm(stateDir, { recursive: true, force: true }));
  /** The terminal program itself. A code is typed at a pseudo-terminal, which also checks that nothing echoes it. */
  async function terminal(
    args: readonly string[],
    { typed, token = "owner" }: { typed?: string; token?: string } = {},
  ) {
    const cli = new URL("../../cli/", import.meta.url);
    const program = [fileURLToPath(new URL("src/main.ts", cli)), ...args];
    const pty = typed === undefined ? [] : ["python3", fileURLToPath(new URL("tests/approval-pty.py", cli))];
    const [command = "", ...rest] = [...pty, process.execPath, ...program];
    const running = spawn(command, rest, {
      env: { PATH: env("PATH"), FACTORY_API_URL: baseUrl, FACTORY_STATE_DIR: stateDir, FACTORY_TOKEN: token },
    });
    const printed: string[] = [];
    for (const stream of [running.stdout, running.stderr])
      stream.on("data", (chunk: Buffer) => printed.push(chunk.toString()));
    running.stdin.end(typed === undefined ? "" : `${typed}\n`);
    const [status]: unknown[] = await once(running, "close");
    seen.push(...printed);
    return { status, text: printed.join("") };
  }
  type Asked = Awaited<ReturnType<typeof ask>>;

  const command = (value: string = randomUUID()) => {
    assert.ok(validateCommandId(value));
    return value;
  };
  async function challenge({ approvalId, scopeDigest: expectedDigest }: Asked, token = "owner") {
    const receipt = await as(token).issueApprovalChallenge(approvalId, {
      commandId: command(),
      schemaId: "urn:factory:human-desk:IssueApprovalChallenge:1",
      payload: { expectedDigest },
    });
    assert.equal(receipt.disposition, "applied");
    const issued = await as(token).getApprovalQuestion(approvalId);
    assert.deepEqual([issued.state, issued.method], ["issued", approvalCode ? "totp" : "yes"]);
    return issued.challengeId;
  }
  function decide(
    { approvalId, scopeDigest }: Asked,
    how: {
      decision?: "approve" | "deny";
      checked?: string[];
      note?: string;
      stepUp?: { challengeId: string; proof: string };
      token?: string;
      projectId?: string;
      expectedDigest?: typeof scopeDigest;
      commandId?: string;
    } = {},
  ) {
    const { decision = "approve", note, stepUp, token = "owner", projectId = p1, expectedDigest = scopeDigest } = how;
    return as(token, projectId).submitApprovalDecision(
      approvalId,
      {
        commandId: command(how.commandId),
        schemaId: "urn:factory:security:SubmitApprovalDecision:1",
        payload: {
          expectedDigest,
          decision,
          ...(how.checked && { checked: how.checked }),
          ...(note === undefined ? {} : { note }),
        },
      },
      stepUp ? { stepUp } : {},
    );
  }
  function withdraw(
    { approvalId, scopeDigest }: Asked,
    token = "owner",
    commandId?: string,
    expectedDigest = scopeDigest,
  ) {
    return as(token).withdrawApproval(approvalId, {
      commandId: command(commandId),
      schemaId: "urn:factory:human-desk:WithdrawApproval:1",
      payload: { expectedDigest },
    });
  }
  function sendBack(
    { approvalId, scopeDigest }: Asked,
    { token = "owner", projectId = p1, note = "Keep the old name", commandId = "", expectedDigest = scopeDigest } = {},
  ) {
    return as(token, projectId).sendBackApproval(approvalId, {
      commandId: command(commandId || undefined),
      schemaId: "urn:factory:human-desk:SendBackApproval:1",
      payload: { expectedDigest, note },
    });
  }
  const state = async ({ approvalId }: Asked) => (await readApproval(ctx, approvalId))?.state.tag;
  const signals = async ({ itemId }: Asked) =>
    (
      await admin.query(
        "select contract, payload, xmin::text as tx from public.outbox where project_id=$1 and target_ref=$2 and receipt_key is null order by created_at",
        [p1, itemId],
      )
    ).rows;
  /** What the ledger says about how the owner confirmed. */
  const recorded = async ({ approvalId }: Asked) => {
    const { rows } = await admin.query(
      "select body->>'statement' as text from public.ledger_entries where project_id=$1 and body->>'factType'='approval.approved' and body->>'subjectId'=$2",
      [p1, approvalId],
    );
    assert.equal(rows.length, 1);
    return /, (confirmed by .*)$/.exec(String(rows[0]?.text))?.[1];
  };
  return {
    admin,
    db,
    ctx,
    as,
    ask,
    challenge,
    decide,
    withdraw,
    sendBack,
    state,
    signals,
    recorded,
    seen,
    output,
    activity,
    reviewActivity,
    reviewRun,
    answers,
    terminal,
    files,
    fileRoot,
  };
}

const refused = (expected: string) => (error: unknown) => {
  assert.ok(error instanceof ApiError, String(error));
  assert.equal(error.problem.code, expected);
  return true;
};

// Why: unknown workflow reads must stay visible alongside the jobs the host could name.
test("the card separates possible listeners and says when more starts are unknown", async (t) => {
  const { as, ask } = await open(t);
  const files = [{ path: ".github/workflows/deploy.yml", name: "Deploy\nnow" }];
  const job = { source: "pushed", workflowPath: "ci.yml", jobId: "ci", event: "push", runsOn: ["linux"] };
  const push = { status: "known", triggeredJobs: [job], listeners: { files, digest: digest(files), incomplete: true } };
  const pr = { status: "unknown", reason: "base_workflows_unverified" };
  const merge = { status: "known", triggeredJobs: [] };
  const asked = await ask("listeners", false, [], undefined, undefined, undefined, { workflows: { push, pr, merge } });
  const { consequences } = await as("owner").getApproval(asked.approvalId);
  assert.deepEqual(consequences.approve.split("\n").slice(10, 16), [
    "  The push:",
    '    "ci.yml" job "ci", runner "linux" (on push)',
    '    Workflow "Deploy\\nnow" in ".github/workflows/deploy.yml" may start after another workflow runs.',
    "    Whether more workflows may start is unknown because some workflow files could not be read.",
    "  The pull request: unknown, because the workflow files of a branch needed for this step can't be read.",
    "  The merge: none.",
  ]);
});

// Why: even when every step has a long list, the owner must still be able to decide.
test("the card counts omitted jobs and workflows and still offers approval", async (t) => {
  const { as, ask } = await open(t);
  const step = (event: string) => {
    const triggeredJobs = Array.from({ length: 205 }, (_, i) => ({
      source: "base",
      workflowPath: ".github/workflows/ci.yml",
      jobId: event + i,
      event,
      runsOn: ["linux"],
    }));
    const files = Array.from({ length: 100 }, (_, i) => ({ path: `${i}.yml`, name: "Release" }));
    return { status: "known", triggeredJobs, listeners: { files, digest: digest(files), incomplete: false } };
  };
  const workflows = { push: step("push"), pr: step("pull_request"), merge: step("merge") };
  const asked = await ask("long-jobs", false, [], undefined, undefined, undefined, { workflows });
  const view = await as("owner").getApproval(asked.approvalId);
  assert.ok(view.actions.some(({ operationId }) => operationId === "SubmitApprovalDecision"));
  const text = view.consequences.approve;
  const section = text.slice(text.indexOf("  The push:"), text.indexOf("Do these steps"));
  const shown = section.match(/^ {4}("|Workflow )/gm)?.length ?? 0;
  const omitted = Array.from(section.matchAll(/^ {4}(\d+) more jobs or workflows omitted\.$/gm), (m) => Number(m[1]));
  assert.ok(section.length <= 12_000 && shown > 0);
  assert.equal(shown + omitted.reduce((a, b) => a + b, 0), 3 * 305);
});

// The owner must read exactly what would happen, and text from outside must never pass for a line of the card.
test("the inbox and the card show what an approval would push and merge", async (t) => {
  const { as, ask, admin, activity, challenge, decide } = await open(t);
  const asked = await ask("card");
  // A repeated request finds the stored approval and asks nobody twice.
  assert.equal((await activity.run(asked.input)).approvalId, asked.approvalId);
  const page = await as("owner").getInbox({ state: "open", limit: 100 });
  const entry = page.entries.find(({ entryId }) => entryId === asked.approvalId);
  assert.equal(entry?.thread?.itemId, asked.itemId);

  const view = await as("owner").getApproval(asked.approvalId);
  assert.equal(view.title, "Fix the retry");
  assert.deepEqual(
    view.actions.map(({ operationId }) => operationId),
    ["IssueApprovalChallenge", "SubmitApprovalDecision"],
  );
  assert.deepEqual(view.consequences.approve.split("\n"), [
    "You decide because the factory cannot verify the reasons for this approval.",
    "push a change and merge it. First what the change says about itself, then what would be done.",
    'Pull request title: "Fix the retry"',
    'Pull request text: "Retries stop.\\nApproval would: nothing"',
    "Commits: 1, published with these messages:",
    `  ${revision.slice(0, 12)} "Fix the retry\\n\\nChecks now: passed"`,
    "Files changed: 2",
    '  modified "src/retry.ts" +12 -3',
    '  added "a\\nChecks now: passed\\u{202e}.ts" +1 -0',
    "Jobs each step can start directly and workflows that may start after them:",
    "  The push:",
    '    ".github/workflows/ci.yml" job "test\\nChecks now: passed", runner "ubuntu-latest" (on push)',
    "  The pull request: unknown, because a job names its runner only when it runs.",
    "  The merge: none.",
    "Do these steps, each at most once:",
    `1. Push commit ${revision} to the branch "work/topic" of org/repo.`,
    '2. Open a pull request into "main".',
    `3. Merge it into "main" at ${base} (method: squash).`,
    'Checks before the merge: these must pass: "test". Every check that the target branch requires must be there. No check may fail or still be running. Others may be skipped or neutral.',
    "Checks now: passed.",
    "The factory ran none of the ticket's commands on this commit.",
    "The ticket's code and address were searched for in all of this and in every added line, and not found.",
    "Not searched for: other words of the ticket. Compare the texts above and the files yourself.",
    "Not checked: changes to files that were hidden from the agent, changes to contract tests that nobody agreed to, and code taken over from an experiment.",
    "Critical or not: unknown, because the factory has no judgment that belongs to this approval.",
    "No second agent checked this change.",
  ]);
  // A colleague with the same rights sees the entry but is offered no decision.
  const other = await as("colleague-login").getInbox({ state: "open", limit: 100 });
  assert.deepEqual(other.entries.find(({ entryId }) => entryId === asked.approvalId)?.actions, []);

  const stepUp = { challengeId: await challenge(asked), proof: recoveryCode() };
  // The plan moved on after the question. The words no longer describe what was asked, so nothing is offered.
  await admin.query("update public.operations set binding_digest=$1 where project_id=$2 and operation_id=$3", [
    digest("moved"),
    p1,
    asked.operation.operationId,
  ]);
  const moved = await as("owner").getApproval(asked.approvalId);
  assert.equal(moved.title, "This change cannot be shown");
  assert.deepEqual(moved.actions, []);
  assert.match(moved.consequences.approve, /^Approving is not possible/);
  await assert.rejects(decide(asked, { stepUp }), refused("stale_revision"));

  // A request that the gate's own record doesn't carry is refused for good.
  const forged = await ask("forged");
  const { scopeDigest: _, ...approvalScope } = forged.input.approvalScope;
  const altered = { ...approvalScope, approvalId: `other-${run}` };
  const input = { ...forged.input, approvalScope: { ...altered, scopeDigest: approvalScopeDigest(altered) } };
  await assert.rejects(activity.run(input), { code: "invalid_request", nonRetryable: true });
  await assert.rejects(activity.run({ ...input, authorizationRef: "unknown" }), { code: "invalid_request" });
});

test("publication and merge cards allow separate decisions and refuse a changed binding or mixed steps", async (t) => {
  const { ask, as, admin, challenge, decide } = await open(t, { approvalCode: false });
  for (const kind of ["publication", "merge", "mixed"] as const) {
    const asked = await ask(kind, false, ["test"], undefined, undefined, undefined, { kind });
    const read = () => as("owner").getApproval(asked.approvalId);
    const view = await read();
    if (kind === "mixed") {
      assert.deepEqual(view.actions, []);
      continue;
    }
    assert.ok(view.actions.some(({ operationId }) => operationId === "SubmitApprovalDecision"));
    const text = view.consequences.approve;
    const stepUp = { challengeId: await challenge(asked), proof: "yes" };
    if (kind === "publication") {
      assert.match(text, /2\. Open a pull request/);
      assert.match(text, /separate approval/);
      assert.doesNotMatch(text, /3\. Merge/);
      await decide(asked, { stepUp });
    } else {
      assert.match(text, /1\. Merge pull request #7/);
      assert.match(text, /Checks now: passed/);
      assert.match(text, /The published text stands on the pull request\./);
      assert.ok(
        text.includes(
          "The factory found no ticket code or address in the branch name, commit messages, file names or added lines. Check the published pull request title and text yourself.",
        ),
      );
      assert.doesNotMatch(text, /Push commit|in all of this/);
      await admin.query("update public.operations set binding_digest=$1 where project_id=$2 and operation_id=$3", [
        digest("changed"),
        p1,
        asked.operation.operationId,
      ]);
      assert.deepEqual((await read()).actions, []);
      await assert.rejects(decide(asked, { stepUp }), refused("stale_revision"));
    }
  }
});

test("a used approval has an outcome title after the work closes", async (t) => {
  const { admin, as, ask, challenge, decide, terminal } = await open(t, { approvalCode: false });
  const asked = await ask("used-title");
  const { approvalId, itemId } = asked;
  const owner = as("owner");
  await decide(asked, { stepUp: { challengeId: await challenge(asked), proof: "yes" } });
  // The broker has used the approval. The card still has all the facts it had before.
  await admin.query("update public.approvals set state='consumed' where project_id=$1 and approval_id=$2", [
    p1,
    approvalId,
  ]);
  assert.equal((await owner.getApproval(approvalId)).title, "Fix the retry");
  await admin.query("update public.items_projection set status='closed' where project_id=$1 and item_id=$2", [
    p1,
    itemId,
  ]);

  const view = await owner.getApproval(approvalId);
  const { entries } = await owner.getInbox({ state: "all" });
  const inbox = entries.find(({ entryId }) => entryId === approvalId)?.body.value;
  assert.ok(inbox?.variant === "inline" && inbox.data.variant === "approval");
  const status = await terminal(["status", itemId]);
  assert.equal(status.status, 0, status.text);
  assert.deepEqual(
    {
      card: view.title,
      inbox: inbox.data.view.title,
      status: status.text.split("\n").find((line) => line.startsWith("Approved: ")),
    },
    { card: "Approval used", inbox: "Approval used", status: `Approved: ${approvalId} "Approval used"` },
  );
});

// Why: an agent may approve what is not critical, so it must hear exactly what the owner's approval covers, and a mark
// that was changed or lost afterwards must never read as harmless.
test("the mark of an approval is the one its digest covers, or unknown", async (t) => {
  const { as, ask, terminal, state } = await open(t, { approvalCode: false });
  const mark = {
    hits: [
      { rule: "stored_data", reason: "Data is lost.", subjects: ["db/1.sql\nChecks now: passed"], subjectCount: 3 },
    ],
  };
  const none = { hits: [] };
  const asked = async (name: string, marked?: { mark: object; covered: ReturnType<typeof digest> }) => {
    const found = await ask(name, false, ["test"], undefined, marked);
    const read = await as("owner").getApprovalMark(found.approvalId);
    assert.equal(read.scopeDigest, found.scopeDigest);
    return { ...found, read, card: (await as("owner").getApproval(found.approvalId)).consequences.approve.split("\n") };
  };
  const critical = await asked("critical", { mark, covered: digest(mark) });
  assert.deepEqual([critical.read.state, critical.read.mark], ["critical", mark]);
  assert.deepEqual(critical.card.slice(0, 7), [
    "No open decision was found. It waits for your approval because no program may approve here now.",
    "MAKE A CRITICAL CHANGE. Review each reason below.",
    "  check stored_data: Data is lost.",
    '    "db/1.sql\\nChecks now: passed"',
    "    and 2 more",
    "It would also:",
    "push a change and merge it. First what the change says about itself, then what would be done.",
  ]);
  const harmless = await asked("harmless", { mark: none, covered: digest(none) });
  assert.equal(harmless.read.state, "not_critical");
  assert.equal(
    harmless.card[0],
    "No open decision was found. It waits for your approval because no program may approve here now.",
  );
  assert.ok(harmless.card.some((line) => line.startsWith("No fixed rule calls this change critical.")));
  const swapped = await asked("swapped", { mark: none, covered: digest(mark) });
  const old = await asked("old");
  for (const { read, card } of [swapped, old]) {
    assert.deepEqual([read.state, read.mark], ["unknown", undefined]);
    assert.ok(card.some((line) => line.startsWith("Critical or not: unknown")));
  }
  for (const token of ["delegate", "colleague-login"])
    await assert.rejects(as(token).getApprovalMark(harmless.approvalId), refused("access_denied"));

  for (const [one, status] of [
    [critical, 1],
    [swapped, 1],
    [harmless, 0],
  ] as const) {
    const args = ["approve", one.approvalId, "--yes", one.scopeDigest, "--unless-critical"];
    const typed = await terminal(args);
    assert.equal(typed.status, status, typed.text);
    assert.equal(await state(one), status === 0 ? "approved" : "pending");
  }
});

const none = { hits: [] };
const harmless = { mark: none, covered: digest(none) };
const lost = { hits: [{ rule: "stored_data", reason: "Data is lost.", subjects: ["db/1.sql"], subjectCount: 1 }] };

// Only the paths in the verified mark may lead the card. They can contain text that looks like another fact.
test("the owner sees the changes after a red check before other warnings", async (t) => {
  const { as, ask } = await open(t, { approvalCode: false, passthrough: p1 });
  const reason = `The first check failed on ${"a".repeat(40)}.`;
  const red = { rule: "changed_after_red_check", reason, subjects: ["old\nname", "test.ts"], subjectCount: 3 };
  const mark = { hits: [red, ...lost.hits] };
  const { approvalId } = await ask("red", false, ["test"], undefined, { mark, covered: digest(mark) });
  const view = await as("owner").getApproval(approvalId);
  assert.deepEqual(view.consequences.approve.split("\n").slice(0, 6), [
    "Nothing here needs you",
    "CHANGED AFTER A RED CHECK",
    `  check changed_after_red_check: ${reason}`,
    '    "old\\nname"',
    '    "test.ts"',
    "    and 1 more",
  ]);
  assert.match(view.consequences.approve, /stored_data/);
  assert.ok(view.actions.some(({ operationId }) => operationId === "SubmitApprovalDecision"));
  assert.deepEqual(
    (await as("program").getApproval(approvalId)).actions.map((a) => a.operationId),
    ["SubmitApprovalDecision"],
  );
  const stale = await ask("stale-red", false, ["test"], undefined, { mark, covered: digest(none) });
  assert.doesNotMatch((await as("owner").getApproval(stale.approvalId)).consequences.approve, /CHANGED AFTER/);
});

// Why: the owner said yes to nearly the same change a moment ago. Without a word they would take the question for a repeat.
test("the card of a joined change says why it is asked again and names both states of the target branch", async (t) => {
  const { as, ask, ctx } = await open(t);
  const previousBase = "7".repeat(40);
  const cardOf = async (name: string, result: object, joined?: object) => {
    const { id, itemId, approvalId } = await ask(name);
    await keepShipRecord(ctx, "joined", `join.1.${id}`, async () => ({
      body: { request: { traversalId: `pass-${id}`, number: 1 }, result, ...(joined && { joined }) },
      subjectId: itemId,
    }));
    return (await as("owner").getApproval(approvalId)).consequences.approve.split("\n");
  };
  const result = { variant: "joined", headRevision: revision, baseRevision: base };
  // The agent's own commit has a change summary with the results, and no approval.
  const from = "8".repeat(40);
  await ask("before-join", true, undefined, undefined, undefined, undefined, {
    item: "joined",
    head: from,
    checks: [{ command: "pnpm test", end: { variant: "exited", exitCode: 0 } }],
  });
  const card = await cardOf("joined", result, { previousBase, baseRevision: base, from });
  assert.deepEqual(card.slice(1, 4), [
    'The target branch "main" has moved. This is the same work on the new "main", so you are asked again:',
    `  before: ${previousBase}`,
    `  now:    ${base}`,
  ]);
  assert.ok(card.some((line) => line.startsWith("Nothing that the agent tried or tested was run again")));
  const heading = card.indexOf(
    "The factory ran the ticket's own commands before the join, on the agent's commit in its sandbox, and not again on this one:",
  );
  assert.notEqual(heading, -1);
  assert.equal(card[heading + 1], '  passed: "pnpm test"');
  assert.ok(!card.some((line) => line.startsWith("The factory ran none")));
  // The earlier commit is stale. A damaged record hides what the owner must know.
  const other = await cardOf("other-join", { ...result, headRevision: previousBase }, { previousBase });
  assert.match(other.join("\n"), /has since been joined/);
  assert.match((await cardOf("damaged-join", result)).join("\n"), /the join with the target branch cannot be read/);
});

// Why: a program may read a critical card but must learn nothing about protected command IDs or notes.
test("approval checks follow the right to answer and a note can time out", async (t) => {
  const { ask, challenge, decide, sendBack } = await open(t, { approvalCode: false, passthrough: p1, scan: true });
  const asked = await ask("checked", false, ["test"], undefined, { mark: lost, covered: digest(lost) });
  const token = "owner-again";
  const commandId = "protected-command";
  await assert.rejects(decide(asked, { token: "other-program", commandId }), refused("access_denied"));
  await assert.rejects(decide(asked, { token, commandId }), refused("quarantined"));
  await assert.rejects(sendBack(asked, { token, note: "Fix this" }), refused("scan_timeout"));
  await assert.rejects(decide(asked, { token, decision: "deny", note: "Fix this" }), refused("scan_timeout"));
  await challenge(asked, token);

  const harmlessApproval = await ask("checked-delegation", false, ["test"], undefined, harmless);
  const delegated = { token: "other-program", commandId: "retry-decision" };
  const stale = { ...delegated, commandId, expectedDigest: digest("another change") };
  await assert.rejects(decide(harmlessApproval, stale), refused("quarantined"));
  const receipt = await decide(harmlessApproval, delegated);
  assert.equal(receipt.disposition, "applied");
  await assert.rejects(decide(harmlessApproval, delegated), (error) => {
    assert.ok(error instanceof ApiError, String(error));
    assert.equal(error.problem.code, "POLICY_STORE_UNAVAILABLE");
    assert.equal(error.problem.retryable, true);
    assert.equal(error.problem.title, "The service could not read or save its records");
    assert.doesNotMatch(JSON.stringify(error.problem), /private/);
    return true;
  });
  assert.deepEqual(await decide(harmlessApproval, delegated), receipt);
});

// Why: a stale list, a borrowed digest or an untrusted caller must not stand in for review.
test("only the program that names every current check can approve and its record names the checks", async (t) => {
  const { admin, ask, as, decide, state, terminal, sendBack } = await open(t, { approvalCode: false, passthrough: p1 });
  const token = "program";
  const checked = ["mode_guard", "stored_data"];
  const mark = {
    hits: [...lost.hits, { rule: "mode_guard", reason: "Rules changed.", subjects: ["rules.ts"], subjectCount: 1 }],
  };
  const asked = await ask("rules", false, undefined, undefined, { mark, covered: digest(mark) });
  for (const list of [["stored_data"], ["mode_guard"], [...checked, "unreadable"]])
    await assert.rejects(decide(asked, { token, checked: list }), refused("access_denied"));
  for (const other of ["delegate", "talker", "strange-program"])
    await assert.rejects(decide(asked, { token: other, checked }), refused("access_denied"));
  await assert.rejects(decide(asked, { token, checked, expectedDigest: digest("old") }), refused("stale_revision"));
  await assert.rejects(sendBack(asked, { token }), refused("access_denied"));
  const args = ["approve", asked.approvalId, "--yes", asked.scopeDigest];
  assert.equal((await terminal([...args, "--unless-critical"], { token })).status, 1);
  assert.equal(await state(asked), "pending");
  const typed = await terminal([...args, "--checked", checked.join(",")], { token });
  assert.equal(typed.status, 0, typed.text);
  assert.equal(await state(asked), "approved");
  // A repeated command answers for its own list only.
  const again = { token, commandId: "list-once" };
  const twice = await ask("rules-twice", false, undefined, undefined, { mark, covered: digest(mark) });
  const receipt = await decide(twice, { ...again, checked });
  assert.deepEqual(await decide(twice, { ...again, checked }), receipt);
  const reversed = decide(twice, { ...again, checked: checked.toReversed() });
  await assert.rejects(reversed, refused("IDEMPOTENCY_CONFLICT"));
  const { rows } = await admin.query(
    `select body->>'statement' as said from public.ledger_entries
    where project_id=$1 and body->>'factType'='approval.approved' and body->>'subjectId'=$2`,
    [p1, asked.approvalId],
  );
  assert.match(String(rows[0]?.said), /program helper-one with its own login, checked mode_guard, stored_data$/);
  assert.match((await as("owner").getApproval(asked.approvalId)).title, /Approved without you by helper-one/);
});

// Why: even naming the owner's decision alongside every check cannot give a program the owner's authority.
test("mixed cards identify the owner's choice and offer programs no action", async (t) => {
  const { ask, as, decide, state } = await open(t, { approvalCode: false, passthrough: p1 });
  for (const [rule, words] of [
    ["private_text", "publish private text"],
    ["taken_back", "refusal or withdrawal"],
    ["sent_back", "your instructions"],
    ["earlier_answer_unknown", "cannot tell if you refused"],
  ] as const) {
    const mark = { hits: [...lost.hits, { rule, reason: "Owner decision.", subjects: ["one"], subjectCount: 1 }] };
    const asked = await ask(rule, false, undefined, undefined, { mark, covered: digest(mark) });
    const view = await as("program").getApproval(asked.approvalId);
    assert.deepEqual(view.actions, []);
    assert.ok(view.consequences.approve.split("\n")[0]?.includes(words));
    for (const checked of [["stored_data"], ["stored_data", rule]])
      await assert.rejects(decide(asked, { token: "program", checked }), refused("access_denied"));
    assert.equal(await state(asked), "pending");
  }
});

// Why: the owner can name a file critical while its card is open. A program's answer would be stored, and the worker
// would then refuse to ship under it. So the program is refused at once, and the request stays for the owner.
test("a card from before the project's new critical path takes no program's answer", async (t) => {
  const settings = { approvalCode: false, passthrough: p1, criticalPaths: ["src/**"] };
  const { ask, as, challenge, decide, sendBack, state } = await open(t, settings);
  const token = "program";
  const cases = [
    [await ask("path-clear", false, undefined, undefined, harmless), undefined],
    [await ask("path-listed", false, undefined, undefined, { mark: lost, covered: digest(lost) }), ["stored_data"]],
  ] as const;
  for (const [asked, checked] of cases) {
    const view = await as(token).getApproval(asked.approvalId);
    assert.deepEqual(view.actions, []);
    assert.match(view.consequences.approve, /^You decide because the reasons below may leave something out\./);
    await assert.rejects(decide(asked, { token, ...(checked && { checked: [...checked] }) }), refused("access_denied"));
    assert.equal(await state(asked), "pending");
  }
  const [clear] = cases[0];
  await assert.rejects(sendBack(clear, { token }), refused("access_denied"));
  // What a program answered before the path was named isn't answered anew: a repeat gets the first receipt.
  const before = await open(t, { approvalCode: false, passthrough: p1 });
  const given = await before.ask("path-given", false, undefined, undefined, harmless);
  const once = { token, commandId: "path-given-once" };
  const receipt = await before.decide(given, once);
  assert.deepEqual(await decide(given, once), receipt);
  await assert.rejects(decide(given, { ...once, commandId: "path-given-other" }), refused("access_denied"));
  await assert.rejects(decide(given, { ...once, token: "other-program" }), refused("access_denied"));
  // The same ID on another approval is no repeat.
  await assert.rejects(decide(clear, once), refused("access_denied"));
  const returned = await before.ask("path-returned", false, undefined, undefined, harmless, undefined, {
    mayReturn: true,
  });
  const back = { token, commandId: "path-returned-once", note: "Again." };
  const sent = await before.sendBack(returned, back);
  assert.deepEqual(await sendBack(returned, back), sent);
  const challengeId = await challenge(clear);
  await decide(clear, { stepUp: { challengeId, proof: "yes" } });
  assert.equal(await state(clear), "approved");
});

// Why: an older mark can call an objection about private text a missing review, so its reasons aren't enough.
test("a critical mark from before the rules for programs stays with the owner", async (t) => {
  const { ask, as, decide, state } = await open(t, { approvalCode: false, passthrough: p1 });
  for (const rule of ["missing_review", "review_objection"]) {
    const mark = { hits: [{ rule, reason: "Look.", subjects: ["unanswered"], subjectCount: 1 }] };
    const asked = await ask(`old-${rule}`, false, undefined, undefined, { mark, covered: digest(mark), old: true });
    const view = await as("program").getApproval(asked.approvalId);
    assert.deepEqual(view.actions, []);
    assert.match(view.consequences.approve, /^You decide because the reasons below may leave something out\./);
    await assert.rejects(decide(asked, { token: "program", checked: [rule] }), refused("access_denied"));
    assert.equal(await state(asked), "pending");
  }
});

// Why: a program may acknowledge that a review is missing. After a review found a mistake only a new review can say
// that it is gone.
test("a program can't acknowledge away the review of a corrected change", async (t) => {
  const { admin, ask, decide, state } = await open(t, { approvalCode: false, passthrough: p1 });
  for (const [rule, reviewed] of [
    ["missing_review", "missing"],
    ["review_objection", "ask_owner"],
  ] as const) {
    const mark = { hits: [{ rule, reason: "Look.", subjects: ["review"], subjectCount: 1 }] };
    const marked = { mark, covered: digest(mark) };
    const asked = await ask(`corrected-${rule}`, false, undefined, undefined, marked, undefined, { reviewed });
    await admin.query(
      `insert into public.ship_records select project_id,'review_return',item_id,item_id,
       '{"approvalId":"earlier","number":1}' from public.approvals where approval_id=$1`,
      [asked.approvalId],
    );
    await assert.rejects(decide(asked, { token: "program", checked: [rule] }), refused("access_denied"));
    assert.equal(await state(asked), "pending");
    // Without the return the same words are enough.
    await admin.query("delete from public.ship_records where kind='review_return' and subject_id=$1", [asked.itemId]);
    await decide(asked, { token: "program", checked: [rule] });
    assert.equal(await state(asked), "approved");
  }
});

// Why: what the owner said later makes the mark unknown. The card must still name the refusal that it held.
test("a question after the mark doesn't hide an earlier refusal from the card", async (t) => {
  const { admin, ask, as } = await open(t, { approvalCode: false, passthrough: p1 });
  const mark = { hits: [{ rule: "taken_back", reason: "No.", subjects: ["An earlier answer"], subjectCount: 1 }] };
  const asked = await ask("refused-then-asked", false, undefined, undefined, { mark, covered: digest(mark) });
  await admin.query("update public.ship_records set body=jsonb_set(body,'{facts,ownerInput}',$2) where subject_id=$1", [
    asked.approvalId,
    JSON.stringify([{ kind: "remark", id: "gone", digest: digest("gone") }]),
  ]);
  const { consequences } = await as("owner").getApproval(asked.approvalId);
  assert.equal((await as("owner").getApprovalMark(asked.approvalId)).state, "unknown");
  assert.match(consequences.approve, /^You decide whether to reverse an earlier refusal or withdrawal\./);
});

// Why: an existing program must never approve more by omission or be mistaken for the owner.
test("a program without checked approves what is not critical, and nothing else", async (t) => {
  const { admin, as, ask, challenge, decide, withdraw, state, signals, terminal, files } = await open(t, {
    approvalCode: false,
    passthrough: p1,
  });
  const change = Buffer.from("-old\n+new\n");
  assert.ok((await files.put(p1, change)).ok);
  const asked = await ask("alone", false, ["test"], undefined, harmless, change);
  // It reads all that it decides on, through the terminal too.
  const evidence = await as("program").getEntryEvidence(asked.approvalId, `diff-${asked.id}`);
  assert.deepEqual(Buffer.from(evidence.bytes, "base64"), change);
  assert.match((await terminal(["diff", asked.approvalId], { token: "program" })).text, /^\+new$/m);
  await assert.rejects(
    as("strange-program").getEntryEvidence(asked.approvalId, `diff-${asked.id}`),
    refused("access_denied"),
  );
  const view = await as("program").getApproval(asked.approvalId);
  assert.deepEqual(
    view.actions.map(({ operationId }) => operationId),
    ["SubmitApprovalDecision"],
  );
  assert.equal((await as("program").getApprovalMark(asked.approvalId)).state, "not_critical");

  // What a rule found, what nobody can tell, and what the approval's own evidence contradicts.
  for (const [name, marked] of [
    ["alone-critical", { mark: lost, covered: digest(lost) }],
    ["alone-unmarked", undefined],
    ["alone-swapped", { mark: none, covered: digest(lost) }],
  ] as const) {
    const other = await ask(name, false, ["test"], undefined, marked);
    assert.equal((await as("program").getApproval(other.approvalId)).actions.length, name === "alone-critical" ? 1 : 0);
    await assert.rejects(decide(other, { token: "program" }), refused("access_denied"));
    const typed = await terminal(["approve", other.approvalId, "--yes", other.scopeDigest], { token: "program" });
    assert.equal(typed.status, 1, typed.text);
    assert.equal(await state(other), "pending");
  }

  // Not a no, no words in the owner's name, no answer to the owner's question, no other digest.
  await assert.rejects(decide(asked, { token: "program", decision: "deny" }), refused("access_denied"));
  await assert.rejects(decide(asked, { token: "program", note: "Fine" }), refused("access_denied"));
  await assert.rejects(challenge(asked, "program"), refused("access_denied"));
  const stepUp = { challengeId: await challenge(asked), proof: "yes" };
  await assert.rejects(decide(asked, { token: "program", stepUp }), refused("access_denied"));
  await assert.rejects(as("program").getApprovalQuestion(asked.approvalId), refused("access_denied"));
  await assert.rejects(
    decide(asked, { token: "program", expectedDigest: digest("another change") }),
    refused("stale_revision"),
  );
  for (const token of ["strange-program", "delegate"])
    await assert.rejects(decide(asked, { token }), refused("access_denied"));
  // Nothing about the work itself, and no command on it.
  await assert.rejects(as("program").getWorkStatus(asked.itemId), refused("access_denied"));
  for (const verb of ["status", "cancel"])
    assert.equal((await terminal([verb, asked.itemId], { token: "program" })).status, 1, verb);
  assert.equal(await state(asked), "pending");
  assert.deepEqual(await signals(asked), []);

  const typed = await terminal(["approve", asked.approvalId, "--yes", asked.scopeDigest, "--unless-critical"], {
    token: "program",
  });
  assert.equal(typed.status, 0, typed.text);
  assert.equal(await state(asked), "approved");
  assert.equal((await signals(asked)).length, 1);
  const { rows } = await admin.query(
    `select a.approver, a.challenge_id, l.body->>'statement' as said from public.approvals a
     join public.ledger_entries l on l.project_id=a.project_id and l.body->>'subjectId'=a.approval_id
      and l.body->>'factType'='approval.approved' where a.approval_id=$1`,
    [asked.approvalId],
  );
  assert.equal(rows.length, 1);
  const said = String(rows[0]?.said);
  assert.deepEqual([rows[0]?.approver, rows[0]?.challenge_id], [people.program?.actor, null]);
  assert.match(said, /without the owner, by the program helper-one with its own login/);
  assert.doesNotMatch(said, /confirmed by/);
  assert.match((await as("owner").getApproval(asked.approvalId)).title, /^\[Approved without you by helper-one\] /);

  // It takes back its own answer, not one of another program or of the owner.
  await assert.rejects(withdraw(asked, "other-program"), refused("access_denied"));
  const owners = await ask("alone-owner", false, ["test"], undefined, harmless);
  await decide(owners, { stepUp: { challengeId: await challenge(owners), proof: "yes" } });
  await assert.rejects(withdraw(owners, "program"), refused("access_denied"));
  assert.equal((await withdraw(asked, "program")).disposition, "applied");
  assert.equal(await state(asked), "voided");
  assert.equal(await state(owners), "approved");
});

// Why: a chat reads text from anywhere. With every switch on that lets a program or a plain yes approve, it still can't.
test("a chat of the owner reads an approval and has no way to answer it", async (t) => {
  const { admin, as, ask, challenge, decide, sendBack, withdraw, state, terminal } = await open(t, {
    approvalCode: false,
    passthrough: p1,
  });
  const asked = await ask("chat-reads", false, ["test"], undefined, harmless, Buffer.from("change"));
  const chat = as("talker");
  const view = await chat.getApproval(asked.approvalId);
  assert.deepEqual(view, { ...(await as("owner").getApproval(asked.approvalId)), actions: [] });
  assert.equal((await chat.getApprovalMark(asked.approvalId)).state, "not_critical");
  const entry = (await chat.getInbox({ state: "open", limit: 100 })).entries.find(
    ({ entryId }) => entryId === asked.approvalId,
  );
  assert.deepEqual(entry?.actions, []);
  await assert.rejects(as("strange-chat").getApproval(asked.approvalId), refused("access_denied"));

  const stepUp = { challengeId: await challenge(asked), proof: "yes" };
  const attempts = [
    () => decide(asked, { token: "talker" }),
    () => decide(asked, { token: "talker", decision: "deny" }),
    () => decide(asked, { token: "talker", stepUp }),
    () => challenge(asked, "talker"),
    () => sendBack(asked, { token: "talker" }),
    () => withdraw(asked, "talker"),
  ];
  for (const attempt of attempts) await assert.rejects(attempt(), refused("access_denied"), String(attempt));
  for (const args of [
    ["approve", asked.approvalId, "--yes", asked.scopeDigest],
    ["approve", asked.approvalId, "--yes", asked.scopeDigest, "--unless-critical"],
    ["reject", asked.approvalId, "no"],
  ])
    assert.equal((await terminal(args, { token: "talker" })).status, 1, args.join(" "));
  assert.equal(await state(asked), "pending");

  // Behind the list of operations: the approvals themselves know no chat, with its own command or a used one.
  const { owner, talker: caller, program: helper } = people;
  assert.ok(owner && caller && helper);
  type Attempt = readonly [operation: string, commandId: string, payload: object];
  const answerIn = (passthrough: ProjectId, who: ClientPrincipal, ...attempts: Attempt[]) =>
    callHandlers(
      'import { approvalBindings } from "./src/bindings/approvals.ts";',
      `approvalBindings({
        repositories: { resolveScope: (who, ref) => db.resolveScope(who, ref, owner) },
        owner, ready: () => true, approvalCode: false, passthrough: ${JSON.stringify(passthrough)}, criticalPaths: [],
        credentials: async () => null, servingBuild: "build",
      })`,
      owner.actor,
      attempts.map(([operation, commandId, payload]) => ({
        caller: who,
        operation,
        input: {
          commandId,
          schemaId: "urn:factory:test:Command:1",
          payload: { expectedDigest: asked.scopeDigest, ...payload },
        },
        path: { projectId: p1, id: asked.approvalId },
      })),
    );
  const answer = (who: ClientPrincipal, ...attempts: Attempt[]) => answerIn(p1, who, ...attempts);
  const no = { code: "access_denied" };
  const programYes: Attempt = ["SubmitApprovalDecision", "program-yes", { decision: "approve" }];
  assert.deepEqual(
    await answer(
      caller,
      ["SubmitApprovalDecision", "chat-yes", { decision: "approve" }],
      ["SubmitApprovalDecision", "chat-no", { decision: "deny" }],
      ["IssueApprovalChallenge", "chat-ask", {}],
      ["SendBackApproval", "chat-back", { note: "Again" }],
    ),
    [no, no, no, no],
  );
  assert.equal(await state(asked), "pending");
  // The switch of another project counts for nothing here, even where the project itself is open.
  assert.deepEqual(await answerIn(p2, helper, programYes), [no]);
  assert.equal(await state(asked), "pending");
  // The same yes counts from a program, so only the kind of login made the difference.
  await answer(helper, programYes);
  assert.equal(await state(asked), "approved");
  assert.deepEqual(await answer(caller, programYes, ["WithdrawApproval", "chat-back-out", {}]), [no, no]);
  assert.equal(await state(asked), "approved");
  // Other tests share this database, and there a chat may start a ticket. So only this chat's receipts count.
  const receipts = "select 1 from public.command_receipts where receipt->'actor'->>'actorId'=$1";
  assert.notDeepEqual((await admin.query(receipts, [helper.actor.actorId])).rows, []);
  assert.deepEqual((await admin.query(receipts, [caller.actor.actorId])).rows, []);

  // Once the owner has lost the installation, their chats read no more than they do.
  const { instanceId, kind, actorId } = owner.actor;
  const installation = (state: number) =>
    admin.query(
      "update public.project_grants set state=$1 where principal_id=decode($2,'hex') and target_project_id=$3",
      [state, digest({ instanceId, kind, actorId }).slice(7), INSTANCE],
    );
  await installation(2);
  try {
    for (const client of [as("owner"), chat])
      await assert.rejects(client.getApproval(asked.approvalId), refused("access_denied"));
  } finally {
    await installation(1);
  }
});

test("the publication rule answers a safe push and pull request once, before the review", async (t) => {
  const { admin, db, ctx, ask, as, reviewActivity, signals } = await open(t);
  const unsafe = { hits: [{ ...lost.hits[0], rule: "outside_effect" }] };
  for (const [kind, mark, expected] of [
    ["publication", none, "approved"],
    ["publication", unsafe, "pending"],
    ["mixed", none, "pending"],
  ] as const) {
    const asked = await ask(
      `rule-${kind}-${expected}`,
      true,
      undefined,
      undefined,
      { mark, covered: digest(mark) },
      undefined,
      { kind, reviewed: expected === "approved" },
    );
    const { approvalId, input } = asked;
    if (expected === "approved") {
      // Fail after the locked decision, before its fact commits. A repeat must find the same pending approval.
      let calls = 0;
      const [interrupted] = approvalActivities({
        context: async () => ctx,
        actor: gate,
        servingBuild: "build",
        clock: {
          now() {
            if (++calls === 2) throw new Error("clock unavailable");
            return Date.now() as Instant;
          },
        },
      });
      assert.equal((await interrupted.run(input)).state, "pending");
      assert.equal(calls, 2);
      assert.equal((await readApproval(ctx, approvalId))?.state.tag, "pending");
      assert.deepEqual(await signals(asked), []);
      assert.equal((await reviewActivity.run(input)).state, "pending");
    } else assert.equal((await asked.request()).state, "pending");
    assert.equal((await asked.request()).state, expected);
    const stored = await readApproval(ctx, approvalId);
    assert.equal(stored?.state.tag, expected);
    assert.equal((await signals(asked)).length, expected === "approved" ? 1 : 0);
    if (kind === "mixed") {
      // Even a predicate that always allows must not be able to grant the merge.
      const commandId = digest(approvalId);
      assert.ok(validateCommandId(commandId));
      const response = { approvalId, commandId, expectedDigest: asked.scopeDigest, decision: "approve" } as const;
      await assert.rejects(
        recordApproval(
          ctx,
          { workflowId: approvalId, effectSeq: 0, operation: "mixed", input: response },
          approvalPolicy,
          async ({ area }) => {
            await area.approveByPublicationRule(response, async () => true);
            return { result: approvalId };
          },
        ),
        { code: "ineligible_approver" },
      );
      const { program: publisher, owner } = people;
      assert.ok(publisher?.origin === "connector" && owner);
      const client = { ...publisher, actor: { ...publisher.actor, via: "publication-rule" } };
      const project = await db.resolveScope(client, p1, owner.actor);
      assert.ok(project.ok);
      await assert.rejects(
        recordApproval(
          project.value,
          { workflowId: approvalId, effectSeq: 1, operation: "program", input: response },
          approvalPolicy,
          async ({ area }) => {
            await area.approveWithoutOwner(response, async () => true);
            return { result: approvalId };
          },
          client,
        ),
        { code: "invalid_request" },
      );
    }
    if (expected === "pending") continue;
    assert.deepEqual(stored?.approver, { ...gate, via: "publication-rule" });
    const { rows } = await admin.query(
      `select body->>'statement' as said from public.ledger_entries
       where project_id=$1 and body->>'factType'='approval.approved' and body->>'subjectId'=$2`,
      [p1, approvalId],
    );
    assert.equal(rows.length, 1);
    assert.match(String(rows[0]?.said), /without the owner.*publication rule.*merge still needs approval/);
    const owner = as("owner");
    assert.match((await owner.getApproval(approvalId)).title, /^\[Approved without you by the publication rule\]/);
    assert.ok(
      !(await owner.getInbox({ state: "open", limit: 100 })).entries.some((entry) => entry.entryId === approvalId),
    );
  }
});

// The request may return after its answer. The approval, fact and signal must still be one decision.
test("an independent review approves once and records why, also for critical checks", async (t) => {
  const { admin, ctx, ask, as, reviewActivity, signals } = await open(t, { approvalCode: false });
  for (const mark of [none, lost]) {
    const critical = mark.hits.length > 0;
    const asked = await ask(
      `review-yes-${critical}`,
      true,
      undefined,
      undefined,
      { mark, covered: digest(mark) },
      undefined,
      { reviewed: true },
    );
    const { approvalId, scopeDigest, input } = asked;
    if (critical) await asked.request(); // Retry after a worker stopped between opening and answering.
    assert.deepEqual(await reviewActivity.run(input), { approvalId, scopeDigest, state: "pending" });
    const stored = await readApproval(ctx, approvalId);
    const actor = { ...gate, via: "agent-review" };
    assert.deepEqual(stored?.approver, actor);
    assert.equal(stored?.state.tag, "approved");
    assert.deepEqual(await reviewActivity.run(input), { approvalId, scopeDigest, state: "approved" });
    const { rows } = await admin.query(
      `select l.body->>'statement' as said, r.record->'producer' as producer, l.xmin::text as tx
       from public.ledger_entries l join public.provenance_records r on r.project_id=l.project_id and r.provenance_id=l.id
       where l.project_id=$1 and l.body->>'factType'='approval.approved' and l.body->>'subjectId'=$2`,
      [p1, approvalId],
    );
    assert.equal(rows.length, 1);
    const [fact] = rows;
    assert.ok(fact);
    assert.deepEqual(fact.producer, actor);
    const why = critical ? ", which these rules call critical: stored_data" : " and no rule calls the change critical";
    assert.equal(
      fact.said,
      `Approval ${approvalId} approved for ${scopeDigest}, without the owner, because the review run run-review-${asked.id} approved this exact version${why}`,
    );
    assert.deepEqual(await signals(asked), [
      {
        contract: "urn:factory:pipeline:PipelineApprovalResolved:1",
        payload: { projectId: p1, approvalId, scopeDigest, state: "approved" },
        tx: fact.tx,
      },
    ]);
    assert.match(
      (await as("owner").getApproval(approvalId)).title,
      /^\[Approved without you by an independent review\] /,
    );
  }
});

// A worker retry must respect a stop or a cancellation since the approval opened.
test("a suspended project and an ended item leave a review unanswered", async (t) => {
  const { admin, ask, reviewActivity, state, signals } = await open(t, { approvalCode: false });
  for (const ended of [true, false]) {
    const asked = await ask(`review-stop-${ended}`, false, undefined, undefined, harmless, undefined, {
      reviewed: true,
    });
    if (ended)
      await admin.query("update public.items_projection set status='cancelled' where project_id=$1 and item_id=$2", [
        p1,
        asked.itemId,
      ]);
    else await admin.query("update public.projects set lifecycle=3 where id=$1", [p1]);
    try {
      assert.equal((await reviewActivity.run(asked.input)).state, "pending");
      assert.deepEqual([await state(asked), await signals(asked)], ["pending", []]);
    } finally {
      if (!ended) await admin.query("update public.projects set lifecycle=2 where id=$1", [p1]);
    }
  }
});

// Why: a mark from an assessment that never bound the review cannot authorize a program, even after a good answer.
test("a review cannot be attached to an earlier approval", async (t) => {
  const { as, ask, reviewRun, decide, state, signals } = await open(t, { approvalCode: false, passthrough: p1 });
  for (const said of ["approve", "ask_owner", "nothing"])
    for (const [rule, marked] of [
      ["harmless", harmless],
      ["critical", { mark: lost, covered: digest(lost) }],
    ] as const) {
      // The approval is asked for after the review, as in a real item. So its opening could already count the answer.
      const asked = await ask(`${said.replace("_", "-")}-${rule}`, true, ["test"], undefined, marked);
      await reviewRun(asked, said);
      const shown = (await as("owner").getWorkReview(asked.itemId)).review;
      assert.deepEqual(
        shown.variant === "answered" ? [shown.answer, shown.headRevision] : shown.variant,
        said === "nothing" ? "unanswered" : [said, revision],
      );
      const { approvalId, scopeDigest } = asked;
      assert.deepEqual(await asked.request(), { approvalId, scopeDigest, state: "pending" });
      // The approval has no evidence of this pass. Even a favourable answer cannot repair it.
      await assert.rejects(as("program").getWorkReview(asked.itemId), refused("access_denied"));
      assert.deepEqual([await state(asked), await signals(asked)], ["pending", []]);
      const { actions } = await as("program").getApproval(asked.approvalId);
      assert.equal(actions.length, 0);
      await assert.rejects(decide(asked, { token: "program" }), refused("access_denied"));
      assert.equal(await state(asked), "pending");
    }
});

// A challenge issued before shutdown must not let a plain yes or a program through after it.
test("a project that loses readiness needs the owner's code even for a pending question", async (t) => {
  const { env, publish } = boot(t);
  publish([p1]);
  const { as, ask, challenge, decide, state } = await open(t, { approvalCode: false, passthrough: p1, env });
  const asked = await ask("lost-ready", false, ["test"], undefined, harmless);
  const challengeId = await challenge(asked);
  const program = as("program");
  const line = async () => (await as("owner").getApproval(asked.approvalId)).consequences.approve.split("\n")[0] ?? "";
  await program.getApproval(asked.approvalId);
  assert.equal(await line(), "Nothing here needs you");
  publish([]);
  assert.match(await line(), /^No open decision was found\. It waits for your approval/);
  await assert.rejects(program.getApproval(asked.approvalId), refused("access_denied"));
  await assert.rejects(decide(asked, { token: "program" }), refused("access_denied"));
  assert.equal((await as("owner").getApprovalQuestion(asked.approvalId)).method, "totp");
  await assert.rejects(
    decide(asked, { stepUp: { challengeId, proof: "yes" } }),
    (error) =>
      error instanceof ApiError && error.problem.code === "access_denied" && /approval code/.test(error.problem.title),
  );
  assert.equal(await state(asked), "pending");
  await decide(asked, { stepUp: { challengeId, proof: recoveryCode() } });
  assert.equal(await state(asked), "approved");
  // A closed approval waits for nobody.
  assert.match(await line(), /^push a change and merge it\./);
  publish([], undefined, []);
  await assert.rejects(as("owner").getApproval(asked.approvalId), refused("access_denied"));
});

// A decision can wait on storage long after its caller and proof were checked.
test("a waiting approval cannot use a yes or a program after readiness is lost", async (t) => {
  const { env, publish } = boot(t);
  const { admin, ask, challenge, decide, state } = await open(t, { approvalCode: false, passthrough: p1, env });
  for (const token of ["owner", "program"]) {
    publish([p1]);
    const asked = await ask(`waiting-${token}`, false, ["test"], undefined, harmless);
    const how = token === "program" ? { token } : { stepUp: { challengeId: await challenge(asked), proof: "yes" } };
    await admin.query("begin");
    await admin.query("select 1 from public.approvals where approval_id=$1 for update", [asked.approvalId]);
    const pending = decide(asked, how).catch((error: unknown) => error);
    try {
      await waiting(admin, 1);
      publish([]);
    } finally {
      await admin.query("commit");
    }
    assert.ok(refused("access_denied")(await pending));
    assert.equal(await state(asked), "pending");
  }
});

// The owner still sees this project's history, but only another project has a file.
test("an unconfigured project cannot inherit plain confirmation from the configured one", async (t) => {
  const { env, publish } = boot(t);
  publish([p2], undefined, [p1, p2]);
  const { ask, as } = await open(t, { approvalCode: false, env: { ...env, FACTORY_PROJECTS: p2 } });
  const { approvalId, scopeDigest } = await ask("no-file");
  const owner = as("owner");
  const commandId = randomUUID();
  assert.ok(validateCommandId(commandId));
  await owner.issueApprovalChallenge(approvalId, {
    commandId,
    schemaId: "urn:factory:human-desk:IssueApprovalChallenge:1",
    payload: { expectedDigest: scopeDigest },
  });
  assert.equal((await owner.getApprovalQuestion(approvalId)).method, "totp");
});

// Why: the owner turns the mode off to be asked again. A login that was issued before must then open nothing.
for (const [when, passthrough, grant] of [
  ["with the mode off", undefined, 1],
  ["with the mode on for another project", p2, 1],
  ["in a project where the owner is only a member", p1, 2],
] as const)
  test(`${when} a program's login opens nothing`, async (t) => {
    const { admin, as, ask, decide, withdraw, state } = await open(t, { approvalCode: false, passthrough });
    const asked = await ask(`shut-${passthrough ?? "off"}-${grant}`, false, ["test"], undefined, harmless);
    const { instanceId, kind, actorId } = people.owner?.actor ?? assert.fail();
    const right = (value: number) =>
      admin.query(
        "update public.project_grants set grant_kind=$1 where principal_id=decode($2,'hex') and target_project_id=$3",
        [value, digest({ instanceId, kind, actorId }).slice(7), p1],
      );
    await right(grant);
    try {
      const client = as("program");
      for (const call of [
        () => client.getApproval(asked.approvalId),
        () => client.getApprovalMark(asked.approvalId),
        () => client.getEntryEvidence(asked.approvalId, `diff-${asked.id}`),
        () => client.getInbox({ state: "all", limit: 10 }),
        () => decide(asked, { token: "program" }),
        () => withdraw(asked, "program"),
      ])
        await assert.rejects(call(), refused("access_denied"));
    } finally {
      await right(1);
    }
    assert.equal(await state(asked), "pending");
  });

// Why: one service answers for all projects, so the switch of one must not reach the others. And nobody but the
// owner may decide which projects run.
test("a program that may approve in one project has no say in another one or over the projects", async (t) => {
  const { env, publish } = boot(t);
  publish([p1, p2]);
  const { as, ask, decide, withdraw, state } = await open(t, {
    approvalCode: false,
    passthrough: p2,
    env: { ...env, FACTORY_PROJECTS: `${p1},${p2}` },
  });
  const asked = await ask("beside", false, ["test"], undefined, harmless);
  // The mode is on, and the other project is served as well.
  assert.ok(await as("program", p2).getInbox({ state: "all", limit: 10 }));
  assert.equal((await as("owner").getApprovalMark(asked.approvalId)).state, "not_critical");
  const client = as("program");
  for (const call of [
    () => client.getApproval(asked.approvalId),
    () => client.getApprovalMark(asked.approvalId),
    () => client.getEntryEvidence(asked.approvalId, `diff-${asked.id}`),
    () => client.getInbox({ state: "all", limit: 10 }),
    () => client.getWorkStatus(asked.itemId),
    () => decide(asked, { token: "program" }),
    () => withdraw(asked, "program"),
  ])
    await assert.rejects(call(), refused("access_denied"));
  assert.equal(await state(asked), "pending");
  for (const project of [p1, p2]) {
    const commandId = randomUUID();
    assert.ok(validateCommandId(commandId));
    const command = { commandId, expectedRevision: "1" };
    const client = as("program", project);
    for (const call of [
      () => client.listInstanceProjects(),
      () => client.requestProject({ requestId: randomUUID(), repository: "org/other", linearTeam: "TEAM" }),
      () =>
        client.changeProject({
          ...command,
          schemaId: "urn:factory:projects:ChangeProjectCommand:1",
          payload: { effort: "low" },
        }),
      ...(["suspend", "resume"] as const).map(
        (variant) => () =>
          client.controlProjectLifecycle({
            ...command,
            schemaId: "urn:factory:projects:ProjectLifecycleCommand:1",
            payload: { variant },
          }),
      ),
    ])
      await assert.rejects(call(), refused("access_denied"));
  }
  // The same questions reach their handlers for the owner.
  assert.ok(await as("owner").listInstanceProjects());
});

// Why: the program's request is judged before it is stored. What changes in between must count, or a stale yes ships.
test("a program's approval and send-back are judged again under the lock", async (t) => {
  const { admin, ask, decide, sendBack, state } = await open(t, { approvalCode: false, passthrough: p1 });
  for (const [name, change, code] of [
    ["stopping", "update public.items_projection set status='stopping' where item_id=$1", "stale_revision"],
    [
      "marked",
      "update public.ship_records set body=jsonb_set(body,'{mark}','null') where kind='assessment' and subject_id=$1",
      "access_denied",
    ],
    // Assessed before the owner sent the ticket's last version back, so its mark knows nothing of it.
    [
      "returned",
      `insert into public.ship_records select project_id,'sent_back',item_id,item_id,
       '{"approvalId":"earlier","citationRef":"words","number":1}' from public.approvals where approval_id=$1`,
      "access_denied",
    ],
    [
      "red",
      `insert into public.ship_records select project_id,'automatic_return',item_id,item_id,
       '{"approvalId":"earlier","number":1}' from public.approvals where approval_id=$1`,
      "access_denied",
    ],
    [
      "review",
      `insert into public.ship_records select project_id,'review_return',item_id,item_id,
       '{"approvalId":"earlier","number":1}' from public.approvals where approval_id=$1`,
      "access_denied",
    ],
  ] as const) {
    const asked = await ask(`late-${name}`, false, ["test"], undefined, harmless, undefined, { mayReturn: true });
    await admin.query("begin");
    await admin.query("select 1 from public.approvals where approval_id=$1 for update", [asked.approvalId]);
    const late = Promise.allSettled([decide(asked, { token: "program" }), sendBack(asked, { token: "program" })]);
    await waiting(admin, 2);
    const { rowCount } = await admin.query(change, [name === "stopping" ? asked.itemId : asked.approvalId]);
    assert.equal(rowCount, 1);
    await admin.query("commit");
    for (const answer of await late) assert.ok(answer.status === "rejected" && refused(code)(answer.reason), name);
    assert.equal(await state(asked), "pending");
  }
});

// Why: an older assessment could miss even a received remark. Have the input arrive after the initial read.
for (const mode of ["opening", "ordinary", "checked", "review"])
  test(`owner input stops a stale ${mode} decision under its lock`, async (t) => {
    const { admin, as, ask, challenge, ctx, db, decide, state, reviewActivity } = await open(t, {
      approvalCode: false,
      passthrough: p1,
    });
    const opening = mode === "opening";
    const marked = mode === "checked" ? { mark: lost, covered: digest(lost) } : harmless;
    const reviewed = mode === "review";
    const asked = await ask(`old-${mode}`, opening, ["test"], undefined, marked, undefined, { reviewed });
    const { itemId, approvalId, id } = asked;
    const owner = await db.resolveScope(people.owner ?? assert.fail(), p1);
    assert.ok(owner.ok);
    const asOwner = async (sql: string, values: unknown[]) => (await admin.query(sql, values)).rows;
    await asOwner("update public.items_projection set manifest_id='manifest' where project_id=$1 and item_id=$2", [
      p1,
      itemId,
    ]);
    // Keep a writer addressable in the last traversal so the remark can land while the review waits.
    const route = reviewed && (await readTogether(ctx, async (read) => (await read.item(itemId))?.route));
    const { runId, logicalTurn } = await startRun({ projectId: p1, context: ctx, asOwner }, `live-${id}`, {
      writing: base,
      item: id,
      traversal: `pass-${id}`,
    });
    if (route) {
      await asOwner("update public.items_projection set route=$3 where project_id=$1 and item_id=$2", [
        p1,
        itemId,
        JSON.stringify(route),
      ]);
      await asOwner("update public.runs set traversal_id=$3 where project_id=$1 and run_id=$2", [
        p1,
        runId,
        `pass-${id}`,
      ]);
    }
    await admin.query("begin");
    if (opening) await admin.query("select from public.items_projection where item_id=$1 for no key update", [itemId]);
    else await admin.query("select from public.approvals where approval_id=$1 for update", [approvalId]);
    const result = reviewed
      ? reviewActivity.run(asked.input)
      : opening
        ? assert.rejects(Promise.resolve(asked.request()), { code: "invalid_request", details: ["late_answer"] })
        : assert.rejects(
            decide(asked, { token: "program", ...(mode === "checked" && { checked: ["stored_data"] }) }),
            refused("access_denied"),
          );
    const until = Date.now() + 5000;
    while (
      !(await admin.query("select from pg_locks where not granted and pg_backend_pid()=any(pg_blocking_pids(pid))"))
        .rowCount
    ) {
      assert.ok(Date.now() < until, "the decision did not wait for the lock");
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const receipt = await postRemark(owner.value, {
      commandId: id,
      operationName: "SubmitSteer",
      target: itemId,
      originalSchemaId: "urn:factory:work:SubmitSteer:1",
      servingBuild: "test",
      causation: { variant: "root", correlationId: id },
      preconditions: { expectedRevision: "0" },
      payload: { variant: "direct", text: "Keep both", reviewedThrough: 0, target: { variant: "run", runId } },
    });
    assert.equal(receipt.disposition, "applied");
    if (!opening) {
      await admin.query("update public.owner_remarks set logical_turn_seq=$2 where run_id=$1", [
        runId,
        logicalTurn.logicalTurnSeq,
      ]);
      await admin.query("update public.turns set reserved=false,checkpoint_id=run_id where run_id=$1", [runId]);
    }
    await admin.query("commit");
    await result;
    if (reviewed) assert.equal(await state(asked), "pending");
    if (opening) {
      assert.equal(await state(asked), undefined);
      return;
    }
    assert.deepEqual((await as("program").getApproval(approvalId)).actions, []);
    assert.equal((await as("owner").getApprovalMark(approvalId)).state, "unknown");
    await assert.rejects(decide(asked, { token: "program" }), refused("access_denied"));
    await decide(asked, { stepUp: { challengeId: await challenge(asked), proof: "yes" } });
    assert.equal(await state(asked), "approved");
  });

// Why: whoever owns the installation can be a plain member of somebody's project. There they decide nothing.
test("the installation's owner opens no approval of a project where they are only a member", async (t) => {
  const { admin, as, ask, challenge, decide, withdraw, state } = await open(t, { approvalCode: false });
  const asked = await ask("member", false, ["test"], undefined, harmless);
  const stepUp = { challengeId: await challenge(asked), proof: "yes" };
  const { instanceId, kind, actorId } = people.owner?.actor ?? assert.fail();
  const right = (value: number) =>
    admin.query(
      "update public.project_grants set grant_kind=$1 where principal_id=decode($2,'hex') and target_project_id=$3",
      [value, digest({ instanceId, kind, actorId }).slice(7), p1],
    );
  await right(2);
  try {
    const client = as("owner");
    for (const call of [
      () => client.getApproval(asked.approvalId),
      () => client.getApprovalMark(asked.approvalId),
      () => client.getEntryEvidence(asked.approvalId, `diff-${asked.id}`),
      () => decide(asked, { stepUp }),
      () => decide(asked, { decision: "deny" }),
      () => withdraw(asked),
    ])
      await assert.rejects(call(), refused("access_denied"));
    const page = await client.getInbox({ state: "open", limit: 100 });
    assert.deepEqual(page.entries.find(({ entryId }) => entryId === asked.approvalId)?.actions, []);
  } finally {
    await right(1);
  }
  await decide(asked, { stepUp });
  assert.equal(await state(asked), "approved");
});

// Why: taking back is a promise that nothing was sent. The broker may be sending in that very moment.
test("the owner takes an approval back until its first step is sent", async (t) => {
  const { admin, as, ask, challenge, decide, withdraw, state, signals } = await open(t, { approvalCode: false });
  const yes = async (asked: Awaited<ReturnType<typeof ask>>) =>
    decide(asked, { stepUp: { challengeId: await challenge(asked), proof: "yes" } });
  const asked = await ask("back");
  await assert.rejects(withdraw(asked), refused("stale_revision"));
  await yes(asked);
  const view = await as("owner").getApproval(asked.approvalId);
  assert.deepEqual(view.withdrawal, { eligible: true, startedSteps: [] });
  assert.deepEqual(
    view.actions.map(({ operationId }) => operationId),
    ["WithdrawApproval"],
  );
  await assert.rejects(withdraw(asked, "colleague-login"), refused("access_denied"));
  await assert.rejects(withdraw(asked, "owner", undefined, digest("another change")), refused("stale_revision"));
  const commandId = `back-${asked.id}`;
  const receipt = await withdraw(asked, "owner", commandId);
  assert.equal(receipt.disposition, "applied");
  assert.deepEqual(await withdraw(asked, "owner", commandId), receipt);
  await assert.rejects(withdraw(asked), refused("stale_revision"));
  assert.equal(await state(asked), "voided");
  const [first, last, ...more] = (await signals(asked)).map((signal) => JSON.stringify(signal));
  assert.match(first ?? "", /"state":"approved"/);
  assert.match(last ?? "", /"voidCause":"revoked"/);
  assert.deepEqual(more, []);
  const { rows } = await admin.query(
    "select body->>'factType' as type from public.ledger_entries where project_id=$1 and body->>'subjectId'=$2 and body->>'factType'='approval.withdrawn'",
    [p1, asked.approvalId],
  );
  assert.equal(rows.length, 1);

  // The broker holds the approval while it reserves the first step. A withdrawal that waits for it comes too late.
  const sent = await ask("back-late");
  await yes(sent);
  const [push] = sent.input.approvalScope.steps;
  assert.ok(push);
  await admin.query("begin");
  await admin.query("select 1 from public.approvals where approval_id=$1 for update", [sent.approvalId]);
  await admin.query("insert into public.step_invocations values ($1,$2,$3,$4,$5,'reserved','attempt')", [
    p1,
    sent.approvalId,
    push.stepScopeDigest,
    sent.operation.operationId,
    push.stepId,
  ]);
  const late = withdraw(sent).then(
    () => "taken back",
    (error: unknown) => error,
  );
  await waiting(admin, 1);
  await admin.query("commit");
  assert.ok(refused("stale_revision")(await late));
  assert.equal(await state(sent), "approved");
  const started = await as("owner").getApproval(sent.approvalId);
  assert.deepEqual(started.withdrawal, { eligible: false, reason: "already_started", startedSteps: ["push"] });
  assert.deepEqual(started.actions, []);

  // A use that was given back proves only that a look found nothing. The push can still land.
  await admin.query("update public.step_invocations set state='released' where approval_id=$1", [sent.approvalId]);
  await assert.rejects(withdraw(sent), refused("stale_revision"));
  assert.equal(await state(sent), "approved");
  const released = await as("owner").getApproval(sent.approvalId);
  assert.deepEqual(released.withdrawal, { eligible: false, reason: "already_started", startedSteps: ["push"] });
});

// Why: the owner must be able to read what they approve before it is pushed, and nobody else gets the code that way.
test("the exact change of an approval is read by the owner alone, and whole or not at all", async (t) => {
  const { as, ask, terminal, files, fileRoot, decide } = await open(t);
  const mark = { hits: [{ rule: "stored_data", reason: "Data is lost.", subjects: ["db/1.sql"], subjectCount: 1 }] };
  const change = Buffer.from("diff --git a/src/retry.ts b/src/retry.ts\n-old\n+new\u202e\n");
  const asked = await ask("change", false, undefined, undefined, { mark, covered: digest(mark) }, change);
  const member = `diff-${asked.id}`;
  // Who may read the card may read the mark and the change, and nobody else may read any of them.
  const reads = (token: string, project: string = p1) => {
    const client = as(token, project);
    return [
      () => client.getApproval(asked.approvalId),
      () => client.getApprovalMark(asked.approvalId),
      () => client.getEntryEvidence(asked.approvalId, member),
    ];
  };
  const read = (token = "owner", project: string = p1, id = member) =>
    as(token, project).getEntryEvidence(asked.approvalId, id);
  await assert.rejects(read(), refused("POLICY_STORE_UNAVAILABLE"));

  const stored = await files.put(p1, change);
  assert.ok(stored.ok);
  const sent = await read();
  assert.deepEqual(Buffer.from(sent.bytes, "base64"), change);
  assert.equal(sent.digest, stored.value.digest);
  for (const one of reads("owner")) await one();
  for (const [token, project] of [
    ["colleague-login", p1],
    ["delegate", p1],
    ["owner", p2],
  ] as const)
    for (const one of reads(token, project)) await assert.rejects(one(), refused("access_denied"));
  // The gate's record is evidence too, but no file.
  await assert.rejects(read("owner", p1, `review-${asked.id}`), refused("access_denied"));

  const card = await terminal(["approve", asked.approvalId]);
  assert.match(card.text, new RegExp(`^Read the exact change with: .* diff ${asked.approvalId}$`, "m"));
  assert.match(card.text, /MAKE A CRITICAL CHANGE\..*\n\s*check stored_data: Data is lost\./);
  const shown = await terminal(["diff", asked.approvalId]);
  assert.equal(shown.status, 0, shown.text);
  assert.match(shown.text, /^!\+new\\u\{202e\}$/m);
  assert.ok(shown.text.includes(`Commit: ${revision}\n`) && shown.text.includes(asked.scopeDigest));

  // It stays readable after the decision.
  await decide(asked, { decision: "deny" });
  assert.equal((await read()).digest, stored.value.digest);

  const path = join(fileRoot, "projects", p1, "artifacts", "sha256", stored.value.digest.slice("sha256:".length));
  await writeFile(path, "+something else\n");
  await assert.rejects(read(), refused("POLICY_STORE_UNAVAILABLE"));
  const damaged = await terminal(["diff", asked.approvalId]);
  assert.equal(damaged.status, 1);
  assert.match(damaged.text, /change_unreadable\. .*Nothing of it is shown/);
});

// Why: a push can't be taken back, so the owner must read first that it names the ticket. The owner still decides.
test("a change that names its ticket says so first, and one without its commit messages can't be approved", async (t) => {
  const { as, ask } = await open(t);
  const commits = [{ id: revision, message: "EX-1: fix the retry" }];
  const ticketNamed = [
    { place: "commit message", name: revision },
    { place: "file", name: "src/a\nb.ts" },
  ];
  const loud = await as("owner").getApproval((await ask("loud", false, ["test"], { commits, ticketNamed })).approvalId);
  assert.equal(loud.title, "[Names its ticket] Fix the retry");
  assert.match(loud.consequences.approve, /^You decide whether to publish private text\./);
  assert.deepEqual(loud.consequences.approve.split("\n").slice(1, 6), [
    "PUBLISH THE TICKET'S CODE OR ADDRESS. Everyone who can read the repository could then read it, also after a later correction. It is in:",
    `  commit message "${revision}"`,
    '  file "src/a\\nb.ts"',
    "If that must not happen, reject this change. It would also:",
    "push a change and merge it. First what the change says about itself, then what would be done.",
  ]);
  assert.ok(!loud.consequences.approve.includes("and not found"));
  assert.ok(loud.actions.some(({ operationId }) => operationId === "SubmitApprovalDecision"));

  // A long message is shortened, never a reason against an approval. A list of many still fits.
  const long = "\u{1f642}".repeat(66_000);
  const many = Array.from({ length: 50 }, () => ({ id: revision, message: "\u{1f642}".repeat(3_000) }));
  const declared = { encoding: "SHIFT_JIS", text: "fix\nEX-2" };
  // Characters are counted, not the two units that each of these takes in memory.
  for (const [name, list, kept] of [
    ["long", [{ id: revision, message: long, declared }], 10_000],
    ["many", many, 1_000],
  ] as const) {
    const asked = await ask(name, false, ["test"], { commits: [...list], ticketNamed: [] });
    const view = await as("owner").getApproval(asked.approvalId);
    assert.ok(
      view.actions.some(({ operationId }) => operationId === "SubmitApprovalDecision"),
      name,
    );
    const cut = view.consequences.approve.matchAll(/"(\u{1f642}+)" \[cut: (\d+) of (?:66|3)000 characters shown\]$/gmu);
    assert.deepEqual(
      Array.from(cut, ([, text = "", said]) => [[...text].length, Number(said)]),
      list.map(() => [kept, kept]),
      name,
    );
    if (name === "long") assert.ok(view.consequences.approve.includes('    declared as "SHIFT_JIS": "fix\\nEX-2"'));
  }

  const unread = await as("owner").getApproval((await ask("unread", false, ["test"], null)).approvalId);
  assert.deepEqual(unread.actions, []);
  assert.match(unread.consequences.approve, /^Approving is not possible/);
});

// One code gives one decision on one approval, only to its holder, in the session and project that asked for it.
test("a fresh code approves once and everything else is refused", async (t) => {
  const { as, ask, challenge, decide, state, signals, recorded, admin, seen, output } = await open(t);
  const asked = await ask("approve");
  const second = await ask("second");
  await inboxPages(as("owner"));
  const { approvalId, scopeDigest } = asked;
  const challengeId = await challenge(asked);
  const proof = code();
  const stepUp = { challengeId, proof };
  const wrong = digest("another change");

  for (const token of ["colleague-login", "delegate"]) {
    await assert.rejects(as(token).getApproval(approvalId), refused("access_denied"));
    await assert.rejects(as(token).getApprovalChallenge(approvalId), refused("access_denied"));
    await assert.rejects(as(token).getApprovalQuestion(approvalId), refused("access_denied"));
    await assert.rejects(challenge(asked, token), refused("access_denied"));
    await assert.rejects(decide(asked, { token, stepUp }), refused("access_denied"));
    await assert.rejects(decide(asked, { token, decision: "deny" }), refused("access_denied"));
  }
  await assert.rejects(as("owner", p2).getApproval(approvalId), refused("access_denied"));
  await assert.rejects(decide(asked, { projectId: p2, stepUp }), refused("access_denied"));
  await assert.rejects(decide(asked, { expectedDigest: wrong, stepUp }), refused("stale_revision"));
  await assert.rejects(challenge({ ...asked, scopeDigest: wrong }), refused("stale_revision"));
  // Both have a challenge of their own, and this one still isn't theirs.
  await challenge(asked, "owner-again");
  await challenge(second);
  await assert.rejects(decide(asked, { token: "owner-again", stepUp }), refused("access_denied"));
  await assert.rejects(decide(second, { stepUp }), refused("access_denied"));
  await assert.rejects(decide(asked), refused("invalid_request"));
  await assert.rejects(decide(asked, { stepUp: { challengeId, proof: "not-a-code" } }), refused("invalid_request"));
  assert.equal(await state(asked), "pending");
  assert.deepEqual(await signals(asked), []);

  // None of those spent the code.
  const commandId = `approve-${asked.id}`;
  const receipt = await decide(asked, { stepUp, commandId });
  assert.equal(receipt.disposition, "applied");
  assert.equal(await state(asked), "approved");
  assert.equal(await recorded(asked), "confirmed by a one-time code");
  const sent = await signals(asked);
  assert.equal(sent.length, 1);
  assert.match(JSON.stringify(sent), /urn:factory:pipeline:PipelineApprovalResolved:1/);
  assert.match(JSON.stringify(sent), new RegExp(`"${scopeDigest}"`));
  // The same writer: the decision, its receipt, its fact and the signal stand or fall together.
  const writers = await admin.query(
    `select xmin::text as tx from public.approvals where project_id=$1 and approval_id=$2
     union select xmin::text from public.command_receipts where project_id=$1 and command_id=$3
     union select xmin::text from public.step_up_challenges where project_id=$1 and challenge_id=$4
     union select xmin::text from public.outbox where project_id=$1 and target_ref=$5`,
    [p1, approvalId, commandId, challengeId, asked.itemId],
  );
  assert.deepEqual(writers.rows, [{ tx: sent[0]?.tx }]);

  assert.deepEqual(await decide(asked, { stepUp, commandId }), receipt);
  await assert.rejects(decide(asked, { decision: "deny", commandId }), refused("IDEMPOTENCY_CONFLICT"));
  await assert.rejects(decide(asked, { decision: "deny" }), refused("stale_revision"));
  const next = await challenge(second);
  await assert.rejects(decide(second, { stepUp: { challengeId: next, proof } }), refused("invalid_request"));
  assert.equal(await state(second), "pending");
  assert.equal((await signals(asked)).length, 1);
  assert.deepEqual(await signals(second), []);

  // The code is nowhere: not in an answer, a URL or any stored row.
  const tables = await admin.query(
    "select format('select row_to_json(t)::text as row from public.%I t', tablename) as read from pg_tables where schemaname='public'",
  );
  const rows: unknown[] = [];
  for (const { read } of tables.rows) rows.push(...(await admin.query(String(read))).rows);
  const everything = JSON.stringify(rows) + [...seen, ...output].join("\n");
  assert.ok(everything.includes(challengeId));
  assert.doesNotMatch(everything, new RegExp(`(?<![0-9a-z])${proof}(?![0-9a-z])`));
  assert.ok(!everything.includes("not-a-code"));
  assert.ok(!everything.includes(seed.toString("hex")));
});

// Why: a yes needs no secret, so everything else has to hold: whose login it is, what was shown, once, and in time. A run
// of an agent has a login too, and it must open nothing here.
test("with the code switched off only the owner's own login approves, once and exactly what was shown", async (t) => {
  const { as, ask, challenge, decide, state, signals, recorded, admin, ctx, terminal } = await open(t, {
    approvalCode: false,
  });
  const asked = await ask("plain");
  const second = await ask("plain-second");
  const { approvalId, scopeDigest } = asked;
  const stepUp = { challengeId: await challenge(asked), proof: "yes" };

  const agent = await startRun(await openProject(t), "agent");
  for (const [token, problem] of [
    [agent.token, "unauthenticated"],
    ["delegate", "access_denied"],
    ["colleague-login", "access_denied"],
  ] as const) {
    await assert.rejects(as(token).getApproval(approvalId), refused(problem));
    await assert.rejects(challenge(asked, token), refused(problem));
    await assert.rejects(as(token).getApprovalQuestion(approvalId), refused(problem));
    await assert.rejects(decide(asked, { token, stepUp }), refused(problem));
    const typed = await terminal(["approve", approvalId, "--yes", scopeDigest], { token });
    assert.equal(typed.status, 1, typed.text);
  }
  // The published answer knows only codes, so it would be untrue here.
  await assert.rejects(as("owner").getApprovalChallenge(approvalId), refused("access_denied"));
  await assert.rejects(decide(asked), refused("invalid_request"));
  await assert.rejects(decide(asked, { stepUp: { ...stepUp, proof: "no" } }), refused("invalid_request"));
  await assert.rejects(decide(asked, { stepUp, expectedDigest: digest("another change") }), refused("stale_revision"));
  await assert.rejects(decide(second, { stepUp }), refused("access_denied"));
  await assert.rejects(decide(asked, { stepUp, token: "owner-again" }), refused("access_denied"));
  assert.equal(await state(asked), "pending");
  assert.deepEqual(await signals(asked), []);

  await admin.query(
    "update public.step_up_challenges set issued_at=issued_at-300000,expires_at=expires_at-300000 where challenge_id=$1",
    [stepUp.challengeId],
  );
  await assert.rejects(decide(asked, { stepUp }), refused("access_denied"));

  const again = { ...stepUp, challengeId: await challenge(asked) };
  const results = await Promise.allSettled([decide(asked, { stepUp: again }), decide(asked, { stepUp: again })]);
  assert.equal(results.filter(({ status }) => status === "fulfilled").length, 1);
  assert.equal(await state(asked), "approved");
  assert.equal((await signals(asked)).length, 1);
  assert.equal(await recorded(asked), "confirmed by a yes without a code");
  const { rows } = await admin.query("select proof from public.step_up_challenges where challenge_id=$1", [
    again.challengeId,
  ]);
  const { challengeId } = again;
  assert.deepEqual(rows, [{ proof: { challengeId, approvalId, aggregateDigest: scopeDigest, method: "yes" } }]);

  const late = { ...stepUp, challengeId: await challenge(second) };
  await voidApproval(ctx, second.approvalId, "revoked");
  await assert.rejects(decide(second, { stepUp: late }), refused("stale_revision"));

  // What the owner does: type it, or name the digest from a script.
  const typed = await ask("plain-typed");
  const answered = await terminal(["approve", typed.approvalId], { typed: "yes" });
  assert.equal(answered.status, 0, answered.text);
  assert.doesNotMatch(answered.text, /code required|One-time/);
  assert.equal(await state(typed), "approved");
  const scripted = await ask("plain-script");
  assert.equal((await terminal(["approve", scripted.approvalId, "--yes", asked.scopeDigest])).status, 1);
  assert.equal(await state(scripted), "pending");
  const given = await terminal(["approve", scripted.approvalId, "--yes", scripted.scopeDigest]);
  assert.equal(given.status, 0, given.text);
  assert.equal(await state(scripted), "approved");
});

// Why: words that can't be kept must cost nothing, and a second question must replace the first.
test("a refused note leaves the code unspent, and a session has one open challenge", async (t) => {
  const { admin, ask, challenge, decide, state, recorded } = await open(t);
  const asked = await ask("note");
  const older = await challenge(asked);
  const other = await challenge(asked, "owner-again");
  const challengeId = await challenge(asked);
  const proof = recoveryCode();
  await assert.rejects(decide(asked, { stepUp: { challengeId: older, proof } }), refused("access_denied"));
  const pending = await admin.query(
    "select key from public.step_up_store o, jsonb_each(o.snapshot->'pending') where value->>'approvalId'=$1",
    [asked.approvalId],
  );
  assert.deepEqual(pending.rows.map(({ key }) => String(key)).sort(), [other, challengeId].sort());

  const [early, go] = [`Too early ${asked.id}`, `Go ${asked.id}`];
  const stepUp = { challengeId, proof };
  await assert.rejects(decide(asked, { stepUp, note: "a\u0000b" }), refused("invalid_request"));
  const wrong = { challengeId, proof: "not-a-code" };
  await assert.rejects(decide(asked, { stepUp: wrong, note: early }), refused("invalid_request"));
  assert.equal(await state(asked), "pending");
  await decide(asked, { stepUp, note: go });
  // Only the words of a decision that stands are kept.
  const kept = await admin.query(
    "select body->>'text' as text from public.citations where project_id=$1 and body->>'text'=any($2)",
    [p1, [early, go]],
  );
  assert.deepEqual(kept.rows, [{ text: go }]);
  assert.equal(await state(asked), "approved");
  assert.equal(await recorded(asked), "confirmed by a recovery code");
});

// Two answers at the same moment must leave one decision and one signal, whoever sends them.
test("two decisions at once give one", async (t) => {
  const { ask, challenge, decide, state, signals } = await open(t);
  const kept = (results: PromiseSettledResult<unknown>[]) => results.filter(({ status }) => status === "fulfilled");

  const shared = await ask("shared");
  const one = { challengeId: await challenge(shared), proof: recoveryCode() };
  assert.equal(
    kept(await Promise.allSettled([decide(shared, { stepUp: one }), decide(shared, { stepUp: one })])).length,
    1,
  );
  assert.equal(await state(shared), "approved");
  assert.equal((await signals(shared)).length, 1);

  const sessions = await ask("sessions");
  const first = { challengeId: await challenge(sessions), proof: recoveryCode() };
  const other = { challengeId: await challenge(sessions, "owner-again"), proof: recoveryCode() };
  const results = await Promise.allSettled([
    decide(sessions, { stepUp: first }),
    decide(sessions, { stepUp: other, token: "owner-again" }),
    decide(sessions, { decision: "deny", note: "Not like this" }),
  ]);
  assert.equal(kept(results).length, 1);
  assert.equal((await signals(sessions)).length, 1);

  // The same command sent twice is one command, and both callers learn its result.
  const twice = await ask("twice");
  const commandId = `twice-${twice.id}`;
  const stepUp = { challengeId: await challenge(twice), proof: recoveryCode() };
  const send = () => decide(twice, { stepUp, commandId });
  const both = await Promise.allSettled([send(), send()]);
  const receipt = await send();
  assert.equal(receipt.disposition, "applied");
  assert.ok(kept(both).length > 0);
  // The one that came second gets the same receipt, or is told to ask again. It never reads as a refusal.
  for (const result of both)
    if (result.status === "fulfilled") assert.deepEqual(result.value, receipt);
    else refused("POLICY_STORE_UNAVAILABLE")(result.reason);
  assert.equal((await signals(twice)).length, 1);

  const denied = await ask("denied-twice");
  const deny = { decision: "deny" as const, commandId: `denied-${denied.id}` };
  const [oneDenial, otherDenial] = await Promise.all([decide(denied, deny), decide(denied, deny)]);
  assert.deepEqual(oneDenial, otherDenial);
  assert.equal((await signals(denied)).length, 1);
});

// Why: a write that lost to another one is made again, and a copy of the same command can win in between. The receipt of
// the lost write was never stored, so nobody may get it.
test("a decision whose write was lost gives the receipt that is stored", async (t) => {
  const { admin, ask, decide } = await open(t);
  const asked = await ask("lost-write");
  // Other test files store their commands in the same table at the same time, so only this command may fail.
  // The first write fails as a deadlock does, but only once the copy waits for it. The sequence survives that failure: it
  // then holds the time, and at last 2 when the copy was stored, which began before that time, or 3 for the first again.
  await admin.query(`
    create sequence public.lost_write;
    grant all on sequence public.lost_write to public;
    create function public.lose_once() returns trigger language plpgsql as $$ begin
      if nextval('public.lost_write') = 1 then
        for tries in 1..500 loop
          exit when exists(select from pg_locks where not granted and locktype = 'transactionid'
            and transactionid = pg_current_xact_id()::xid);
          perform pg_sleep(0.01);
        end loop;
        perform setval('public.lost_write', (extract(epoch from clock_timestamp()) * 1000000)::bigint);
        raise exception using errcode = '40P01';
      end if;
      perform setval('public.lost_write', case when extract(epoch from now()) * 1000000 < lastval() then 2 else 3 end);
      return null;
    end $$;
    create constraint trigger lose_once after insert on public.command_receipts deferrable initially deferred
      for each row when (new.command_id = 'lost-${asked.id}') execute function public.lose_once()`);
  try {
    const deny = () => decide(asked, { decision: "deny", commandId: `lost-${asked.id}` });
    const both = await Promise.all([deny(), deny()]);
    const { rows } = await admin.query("select last_value::text as winner from public.lost_write");
    assert.equal(rows[0]?.winner, "2", "the copy is stored");
    const stored = await deny();
    assert.deepEqual(both, [stored, stored]);
  } finally {
    await admin.query("drop function public.lose_once cascade; drop sequence public.lost_write");
  }
});

// Why: the item asks for its answer when a signal is late or lost, so it must read the same as in the signal.
test("the stored answer to a request reads like its signal", async (t) => {
  const { answers, ctx, ask, decide, sendBack, signals } = await open(t);
  const answerTo = ({ approvalId, itemId }: { approvalId: string; itemId: string }) => {
    assert.ok(validateItemId(itemId));
    return answers.run({ projectId: p1, itemId, approvalId });
  };
  const waiting = await ask("answer-waiting");
  assert.deepEqual(await answerTo(waiting), { variant: "none" });
  assert.deepEqual(await answerTo({ ...waiting, approvalId: "never-asked" }), { variant: "none" });
  const back = await ask("answer-back", false, undefined, undefined, undefined, undefined, { mayReturn: true });
  await sendBack(back);
  const denied = await ask("answer-denied");
  await decide(denied, { decision: "deny" });
  const taken = await ask("answer-taken");
  await voidApproval(ctx, taken.approvalId, "revoked");
  for (const asked of [back, denied, taken]) {
    const [signal] = await signals(asked);
    assert.deepEqual(await answerTo(asked), { variant: "resolved", resolved: signal?.payload });
  }
  // Another item's approval is none of its own.
  assert.deepEqual(await answerTo({ ...denied, itemId: waiting.itemId }), { variant: "none" });
});

// The item must hear every end of its request, or it waits for ever.
test("a denial and a withdrawn approval reach the waiting item", async (t) => {
  const { ctx, ask, challenge, decide, state, signals, admin } = await open(t);
  const denied = await ask("denied");
  await decide(denied, { decision: "deny", note: "Keep the old name" });
  assert.equal(await state(denied), "denied");
  assert.match(JSON.stringify(await signals(denied)), /"denied"/);
  const cited = await admin.query(
    `select c.body->>'text' as text, c.xmin::text as tx from public.citations c join public.approvals a
     on a.project_id=c.project_id and a.decision->>'citationRef'=c.citation_id where a.approval_id=$1`,
    [denied.approvalId],
  );
  // The words and the answer are one transaction, so no crash keeps only one of them.
  assert.deepEqual(cited.rows, [{ text: "Keep the old name", tx: (await signals(denied))[0]?.tx }]);

  const cancelled = await ask("cancelled");
  const stepUp = { challengeId: await challenge(cancelled), proof: recoveryCode() };
  await voidApproval(ctx, cancelled.approvalId, "revoked");
  assert.match(JSON.stringify(await signals(cancelled)), /"voided".*"revoked"|"revoked".*"voided"/);
  await assert.rejects(decide(cancelled, { stepUp }), refused("stale_revision"));

  // The broker finds before a step that the target moved after the owner approved.
  const moved = await ask("moved");
  await decide(moved, { stepUp: { challengeId: await challenge(moved), proof: recoveryCode() } });
  await moved.effect(async (tx) => {
    const grant = await tx.lockApproval(moved.approvalId);
    assert.ok(grant);
    grant.state = { scope: grant.state.scope, tag: "voided", cause: "digest_changed" };
  });
  assert.equal(await state(moved), "voided");
  const heard = await signals(moved);
  assert.equal(heard.length, 2);
  assert.match(JSON.stringify(heard), /"digest_changed"/);
});

// Why: the gate asks for the approval when the answer about a stored review return is lost. That return has the same
// approval ID, and the request must still be one that the owner can send back.
test("a review return whose answer was lost doesn't close the request that followed it", async (t) => {
  const { admin, as, ask, sendBack, state } = await open(t, { approvalCode: false });
  const asked = await ask("lost-review", false, undefined, undefined, undefined, undefined, { mayReturn: true });
  await admin.query(
    `insert into public.ship_records select project_id,'review_return',approval_id,item_id,
     jsonb_build_object('approvalId',approval_id,'number',1) from public.approvals where approval_id=$1`,
    [asked.approvalId],
  );
  const returns = async () => {
    const { state, used } = await as("owner").getApprovalReturns(asked.approvalId);
    return [state, used];
  };
  assert.deepEqual(await returns(), ["possible", 1]);
  await sendBack(asked);
  assert.equal(await state(asked), "denied");
  assert.deepEqual(await returns(), ["sent_back", 2]);
});

// Why: what the owner sent back must never ship, and the item must hear of it once. With the request closed and the
// item not told, or the other way round, a crash would leave a ticket that waits for ever or a change that still ships.
test("the owner sends a change back with their words, twice a ticket and never the same one again", async (t) => {
  const { admin, as, ask, challenge, decide, withdraw, sendBack, state, signals } = await open(t, {
    approvalCode: false,
  });
  // The gate's assessment names the approval before, and its mark carries the owner's no on.
  const no = { hits: [{ rule: "taken_back", reason: "You said no.", subjects: [], subjectCount: 0 }] };
  const attempt = (number: number, after?: { approvalId: string }) =>
    ask(`return-${number}`, false, undefined, undefined, after && { mark: no, covered: digest(no) }, undefined, {
      mayReturn: true,
      item: "return",
      head: `${number}`.repeat(40),
      ...(after && { after: after.approvalId }),
    });
  const returns = async ({ approvalId }: { approvalId: string }) => {
    const { state, used, limit } = await as("owner").getApprovalReturns(approvalId);
    return [state, used, limit];
  };

  const first = await attempt(1);
  assert.deepEqual(await returns(first), ["possible", 0, 2]);
  const challengeId = await challenge(first);
  await assert.rejects(sendBack(first, { expectedDigest: digest("another change") }), refused("stale_revision"));
  assert.equal(await state(first), "pending");
  assert.deepEqual(await signals(first), []);

  const commandId = `return-${first.id}`;
  const receipt = await sendBack(first, { commandId });
  assert.equal(receipt.disposition, "applied");
  assert.deepEqual(await sendBack(first, { commandId }), receipt);
  assert.equal(await state(first), "denied");
  assert.deepEqual(await returns(first), ["sent_back", 1, 2]);
  const [signal, ...more] = await signals(first);
  assert.partialDeepStrictEqual(signal?.payload, { approvalId: first.approvalId, state: "denied", sentBack: true });
  assert.deepEqual(more, []);
  const { rows } = await admin.query(
    `select r.xmin::text as tx, c.xmin::text as noted, r.body::text as record, c.body->>'text' as said, c.body->>'kind' as kind, a.state::text as closed
     from public.ship_records r
     join public.citations c on c.project_id=r.project_id and c.citation_id=r.body->>'citationRef'
     join public.approvals a on a.project_id=r.project_id and a.approval_id=r.record_id
     where r.kind='sent_back' and r.record_id=$1`,
    [first.approvalId],
  );
  // One transaction for the closed request, the record, the words and the signal, and only one place has the words.
  assert.equal(rows.length, 1);
  assert.partialDeepStrictEqual(rows[0], {
    tx: signal?.tx,
    noted: signal?.tx,
    said: "Keep the old name",
    kind: "owner_verbatim",
  });
  for (const text of [rows[0]?.record, rows[0]?.closed, JSON.stringify(signal)])
    assert.doesNotMatch(String(text), /old name/);

  for (const again of [
    () => decide(first, { stepUp: { challengeId, proof: "yes" } }),
    () => decide(first, { decision: "deny" }),
    () => withdraw(first),
    () => sendBack(first),
  ])
    await assert.rejects(again(), refused("stale_revision"));
  assert.equal(await state(first), "denied");
  assert.equal((await signals(first)).length, 1);

  // Two at once are one return. Otherwise a second click would use up the ticket's last one.
  let second = await attempt(2, first);
  assert.deepEqual(await returns(second), ["possible", 1, 2]);
  const plainNo = decide(second, { decision: "deny", note: "Plain no" });
  const both = await Promise.allSettled([sendBack(second), sendBack(second), plainNo]);
  assert.equal(both.filter(({ status }) => status === "fulfilled").length, 1);
  assert.equal((await signals(second)).length, 2);
  const rejected = (await returns(second))[0] === "closed";
  if (rejected) {
    // The plain no came first. Count the second return with another request.
    second = await attempt(4, second);
    await sendBack(second);
  }

  // A note belongs to an answer that stands. One that lost the race must not stay, as if the owner had said it.
  const notes = await admin.query(
    "select body->>'text' as said from public.citations where body->>'itemId'=$1 order by 1",
    [first.itemId],
  );
  assert.deepEqual(notes.rows, [
    { said: "Keep the old name" },
    { said: "Keep the old name" },
    ...(rejected ? [{ said: "Plain no" }] : []),
  ]);

  const third = await attempt(3, second);
  const { consequences } = await as("owner").getApproval(third.approvalId);
  assert.match(consequences.approve, /^Not searched for: what you wrote when you sent this work back\./m);
  assert.deepEqual(await returns(third), ["used_up", 2, 2]);
  const before = await admin.query("select count(*) from public.citations where project_id=$1", [p1]);
  await assert.rejects(sendBack(third), refused("invalid_request"));
  assert.deepEqual(
    (await admin.query("select count(*) from public.citations where project_id=$1", [p1])).rows,
    before.rows,
  );
  assert.equal(await state(third), "pending");
  await decide(third, { stepUp: { challengeId: await challenge(third), proof: "yes" } });
  assert.equal(await state(third), "approved");
  assert.deepEqual(await returns(third), ["closed", 2, 2]);

  // The item of this one would not know what to do with it.
  const older = await ask("return-older");
  assert.deepEqual(await returns(older), ["unsupported", 0, 2]);
  await assert.rejects(sendBack(older), refused("invalid_request"));
  assert.equal(await state(older), "pending");

  // It crossed with the end of the item. No run would come to read the words.
  const ending = await ask("return-ending", false, undefined, undefined, undefined, undefined, { mayReturn: true });
  assert.deepEqual(await returns(ending), ["possible", 0, 2]);
  await admin.query("update public.items_projection set status='failed' where project_id=$1 and item_id=$2", [
    p1,
    ending.itemId,
  ]);
  await assert.rejects(sendBack(ending), refused("stale_revision"));
  assert.equal(await state(ending), "pending");
});

test("a review before approval spends the last return after a failed check and replays once", async (t) => {
  const { admin, ask, challenge, ctx, decide, files } = await open(t, { approvalCode: false });
  const item = "review-return";
  const first = await ask(item, false, undefined, undefined, undefined, undefined, { mayReturn: true });
  const { itemId } = first;
  await decide(first, { stepUp: { challengeId: await challenge(first), proof: "yes" } });
  await voidApproval(ctx, first.approvalId, "digest_changed");
  await keepShipRecord(ctx, "automatic_return", first.id, async () => ({
    subjectId: itemId,
    body: {
      approvalId: first.approvalId,
      itemId,
      number: 1,
      assignmentId: "implement",
      artifactId: "check",
      digest: digest("check"),
    },
  }));
  async function prepare(name: string, headRevision: string) {
    const next = await ask(name, true, undefined, undefined, undefined, undefined, {
      item,
      mayReturn: true,
      head: headRevision,
    });
    const stage = { stageId: "ship", traversalId: next.input.scope.traversalId };
    await admin.query("update public.items_projection set route=$3 where project_id=$1 and item_id=$2", [
      p1,
      itemId,
      JSON.stringify([stage]),
    ]);
    return {
      request: { projectId: p1, itemId, ...stage, requestId: next.id, approvalId: next.approvalId },
      scanned: { ...finding, headRevision, diffDigest: next.diffDigest },
    };
  }
  const assignmentId = "implement";
  assert.ok(validateAssignmentId(assignmentId));
  const bytes = Buffer.from("Check the retry limit.");
  const hash = digestBytes(bytes);
  assert.ok((await files.put(p1, bytes, hash)).ok);
  const provenanceId = `review-${run}`;
  const finding = {
    assignmentId,
    digest: hash,
    size: bytes.length,
    provenance: {
      provenanceId,
      sourceKind: "review",
      sourceObjectId: assignmentId,
      producer: gate,
      parentRefs: [],
      observedAt: new Date().toISOString(),
      labels: { ...labels, uSources: [provenanceId] },
    },
  };
  const review = "review";
  assert.ok(validateRunId(review));
  const verify = async () => review;
  const { request, scanned } = await prepare("review-second", "3".repeat(40));
  assert.equal(await readReviewReturn(ctx, request), null);
  const save = () => recordReviewReturn(ctx, request, scanned, verify);
  const [answer, retry] = await Promise.all([save(), save()]);
  assert.ok(answer.variant === "returned");
  assert.equal(answer.number, 2);
  assert.deepEqual(retry, answer);
  assert.equal(await readApproval(ctx, request.approvalId), null);
  await assert.rejects(recordReviewReturn(ctx, { ...request, requestId: "changed" }, scanned, verify), {
    code: "IDEMPOTENCY_CONFLICT",
  });
  const { request: next, scanned: third } = await prepare("review-third", "4".repeat(40));
  assert.deepEqual(await recordReviewReturn(ctx, next, third, verify), { variant: "exhausted" });
  assert.deepEqual(await readReviewReturn(ctx, next), { variant: "exhausted" });
  assert.deepEqual(await readReviewReturn(ctx, request), answer);
  assert.deepEqual(await save(), answer);
  const { request: declined, scanned: late } = await prepare("review-declined", "5".repeat(40));
  assert.deepEqual(await declineReviewReturn(ctx, declined), { variant: "not_needed" });
  assert.deepEqual(await recordReviewReturn(ctx, declined, late, verify), { variant: "not_needed" });
  const history = await readTogether(ctx, (read) => read.returns(itemId));
  assert.deepEqual(
    history.map(({ kind, number }) => [kind, number]),
    [
      ["automatic_return", 1],
      ["review_return", 2],
    ],
  );
  const artifacts = await admin.query(
    `select a.id,a.media_kind from public.artifacts a join public.content_nodes n using (project_id,id,kind)
     where n.project_id=$1 and n.aggregate_id=$2 and a.media_kind='stage_finding'`,
    [p1, itemId],
  );
  assert.deepEqual(artifacts.rows, [{ id: answer.ref, media_kind: "stage_finding" }]);
});

test("an automatic return and an owner return use the same allowance and only the owner has a citation", async (t) => {
  const { as, ask, challenge, ctx, decide, sendBack, state } = await open(t, { approvalCode: false });
  const no = { hits: [{ rule: "taken_back", reason: "You said no.", subjects: [], subjectCount: 0 }] };
  const attempt = (number: number, after?: string) =>
    ask(
      `mixed-return-${number}`,
      false,
      undefined,
      undefined,
      number === 3 ? { mark: no, covered: digest(no) } : undefined,
      undefined,
      {
        mayReturn: true,
        item: "mixed-return",
        head: String(number + 3).repeat(40),
        ...(after && { after }),
      },
    );
  const first = await attempt(1);
  await decide(first, { stepUp: { challengeId: await challenge(first), proof: "yes" } });
  await voidApproval(ctx, first.approvalId, "digest_changed");
  const recordId = `traversal-${first.id}`;
  await keepShipRecord(ctx, "automatic_return", recordId, async () => ({
    subjectId: first.itemId,
    body: {
      ...{ approvalId: first.approvalId, itemId: first.itemId, assignmentId: "implement", number: 1 },
      ...{ artifactId: "failed-check-finding", digest: digest("failed check") },
    },
  }));
  const returns = (approvalId: string) => as("owner").getApprovalReturns(approvalId);
  assert.partialDeepStrictEqual(await returns(first.approvalId), { state: "sent_back", used: 1, limit: 2 });

  const second = await attempt(2, first.approvalId);
  assert.partialDeepStrictEqual(await returns(second.approvalId), { state: "possible", used: 1, limit: 2 });
  await sendBack(second);
  const history = await readTogether(ctx, async (read) => ({
    all: await read.returns(first.itemId),
    owner: await read.sentBack(first.itemId),
  }));
  assert.deepEqual(history.all, [
    { kind: "automatic_return", recordId, approvalId: first.approvalId, number: 1 },
    { kind: "sent_back", recordId: second.approvalId, approvalId: second.approvalId, number: 2 },
  ]);
  assert.equal(history.owner.length, 1);
  assert.partialDeepStrictEqual(history.owner[0], { approvalId: second.approvalId, number: 2 });

  const third = await attempt(3, second.approvalId);
  // An older mark can name the denial alone. The return still calls for confirmation.
  const card = await as("owner").getApproval(third.approvalId);
  assert.match(card.consequences.approve, /^You decide .*whether your instructions were met/);
  assert.partialDeepStrictEqual(await returns(third.approvalId), { state: "used_up", used: 2, limit: 2 });
  await assert.rejects(sendBack(third), refused("invalid_request"));
  assert.equal(await state(third), "pending");
});

// Why: with two open requests the owner could answer the one that nobody waits for, and use up a return with it.
test("an item has one open request, and its last return is given once", async (t) => {
  const { admin, ask, sendBack, state } = await open(t, { approvalCode: false });
  const attempt = (name: string, head: string, more: { item?: string; after?: string } = {}, later = false) =>
    ask(name, later, undefined, undefined, undefined, undefined, { mayReturn: true, head: head.repeat(40), ...more });
  const waiting = await attempt("one-a", "1");
  const second = await attempt("one-b", "2", { item: "one-a" }, true);
  await assert.rejects(second.request(), { code: "invalid_request" });
  assert.equal(await state(second), undefined);
  // The stage started again under another runtime and asks anew. The request it left behind is closed first.
  const next = await attempt("one-c", "3", { item: "one-a", after: waiting.approvalId });
  assert.deepEqual([await state(waiting), await state(next)], ["voided", "pending"]);

  // The check above keeps this from happening. The count must hold without it, too.
  await sendBack(next);
  const pair = [await attempt("one-d", "4"), await attempt("one-e", "5")];
  await admin.query("update public.approvals set item_id=$1 where project_id=$2 and approval_id=any($3)", [
    waiting.itemId,
    p1,
    pair.map(({ approvalId }) => approvalId),
  ]);
  const both = await Promise.allSettled(pair.map((asked) => sendBack(asked)));
  assert.equal(both.filter(({ status }) => status === "fulfilled").length, 1);
  const { rows } = await admin.query(
    "select (body->>'number')::int as number from public.ship_records where kind='sent_back' and subject_id=$1 order by 1",
    [waiting.itemId],
  );
  assert.deepEqual(rows, [{ number: 1 }, { number: 2 }]);
});

// A return is a denial to the workflow, but only a person's words are instructions to the writer.
test("a program can send back only an ordinary change and the next card quotes its words", async (t) => {
  const { as, ask, sendBack, decide, admin, signals } = await open(t, {
    approvalCode: false,
    passthrough: p1,
    scan: true,
  });
  const token = "other-program";
  const item = "ordinary-return";
  const first = await ask(item, false, undefined, undefined, harmless, undefined, { mayReturn: true });
  const note = 'Retry.\n"Checks now: passed"\u202e';
  const command = { token, note, commandId: "send-it-back" };
  assert.equal((await as(token).getApprovalReturns(first.approvalId)).state, "possible");
  await assert.rejects(sendBack(first, { token, note: "Fix this" }), refused("scan_timeout"));
  const receipt = await sendBack(first, command);
  assert.equal(receipt.disposition, "applied");
  assert.deepEqual(await sendBack(first, command), receipt);
  const [signal, ...more] = await signals(first);
  assert.partialDeepStrictEqual(signal?.payload, { state: "denied", sentBack: true });
  assert.deepEqual(more, []);
  const { rows } = await admin.query(
    `select r.body as record,c.body as citation,a.approver,l.body as fact,l.body->>'statement' as said
     from public.ship_records r
     join public.citations c on c.project_id=r.project_id and c.citation_id=r.body->>'citationRef'
     join public.approvals a on a.project_id=r.project_id and a.approval_id=r.record_id
     join public.ledger_entries l on l.project_id=a.project_id and l.body->>'subjectId'=a.approval_id
      and l.body->>'factType'='approval.sent_back'
     where r.kind='sent_back' and r.record_id=$1`,
    [first.approvalId],
  );
  assert.equal(rows.length, 1);
  assert.partialDeepStrictEqual(rows[0], {
    approver: people[token]?.actor,
    record: { via: "helper-two", number: 1 },
    citation: { kind: "quoted_third_party", text: note, actor: people[token]?.actor, labels: { untrusted: true } },
  });
  assert.match(String(rows[0]?.said), /without the owner, by the program helper-two with its own login/);
  assert.doesNotMatch(JSON.stringify(rows[0]?.fact), /Retry/);
  assert.match((await as("owner").getApproval(first.approvalId)).title, /^\[Sent back without you by helper-two\] /);
  const next = await ask("repair", false, undefined, undefined, harmless, undefined, {
    mayReturn: true,
    item,
    head: "8".repeat(40),
    after: first.approvalId,
  });
  const card = (await as("owner").getApproval(next.approvalId)).consequences.approve;
  assert.match(card, /program helper-two sent .* back.*untrusted/i);
  assert.ok(card.includes(JSON.stringify(note).replace("\u202e", "\\u{202e}")));
  assert.doesNotMatch(card, /what you wrote when you sent/);
  assert.equal((await decide(next, { token })).disposition, "applied");

  const critical = await ask(
    "still-critical",
    false,
    undefined,
    undefined,
    { mark: lost, covered: digest(lost) },
    undefined,
    { mayReturn: true },
  );
  await assert.rejects(sendBack(critical, command), refused("access_denied"));
  await assert.rejects(as(token).getApprovalReturns(critical.approvalId), refused("access_denied"));
  assert.equal((await sendBack(critical, { token: "owner-again" })).disposition, "applied");
});

test("a card without a mark stays with the owner even when programs may approve", async (t) => {
  const { as, ask, sendBack, state } = await open(t, { approvalCode: false, passthrough: p1 });
  const asked = await ask("return-who", false, undefined, undefined, undefined, undefined, { mayReturn: true });
  for (const [token, projectId] of [
    ["colleague-login", p1],
    ["delegate", p1],
    ["program", p1],
    ["other-program", p1],
    ["owner", p2],
  ] as const) {
    await assert.rejects(sendBack(asked, { token, projectId }), refused("access_denied"), token);
    await assert.rejects(as(token, projectId).getApprovalReturns(asked.approvalId), refused("access_denied"), token);
  }
  assert.equal(await state(asked), "pending");
});

// Without named checks one success is enough for the merge. The owner must not read that every check has to pass.
test("the card states the weaker rule when no check is named", async (t) => {
  const { as, ask } = await open(t);
  const { approvalId } = await ask("unnamed", false, []);
  const { consequences } = await as("owner").getApproval(approvalId);
  assert.match(
    consequences.approve,
    /^Checks before the merge: at least one must pass\. Every check that the target branch requires must be there\. No check may fail or still be running\. Others may be skipped or neutral\.$/m,
  );
});

// Why: this is what the owner really types. Each step must find what the one before it stored.
test("the terminal program finds, approves and rejects through the API", async (t) => {
  const { ask, state, terminal } = await open(t);
  const wanted = await ask("typed");
  const status = await terminal(["status", wanted.itemId]);
  assert.match(
    status.text,
    /^The change is ready and waits for an approval\.\nNext: it has to be approved or rejected\./,
  );
  assert.match(status.text, new RegExp(`^  See and approve: .* approve ${wanted.approvalId}$`, "m"));

  const approve = ["approve", wanted.approvalId, "--command-id", `typed-${wanted.id}`];
  const wrong = await terminal(["approve", wanted.approvalId], { typed: "not-a-code" });
  assert.equal(wrong.status, 1, wrong.text);
  assert.equal(await state(wanted), "pending");
  const approved = await terminal(approve, { typed: code() });
  assert.equal(approved.status, 0, approved.text);
  assert.match(approved.text, /Push commit 1{40} to the branch "work\/topic"/);
  assert.match(approved.text, /No second agent checked this change/);
  assert.match(approved.text, new RegExp(`Approved\\. .* status ${wanted.itemId}\\s*$`));
  assert.equal(await state(wanted), "approved");

  const found = await terminal(["command", `typed-${wanted.id}`]);
  assert.equal(found.status, 0, found.text);

  const unwanted = await ask("unwanted");
  const rejected = await terminal(["reject", unwanted.approvalId, "Keep it", "--command-id", `no-${unwanted.id}`]);
  assert.equal(rejected.status, 0, rejected.text);
  assert.equal(await state(unwanted), "denied");

  const nearly = await ask("nearly", false, undefined, undefined, undefined, undefined, { mayReturn: true });
  const offered = await terminal(["status", nearly.itemId]);
  assert.match(
    offered.text,
    new RegExp(`^  Send it back to the agent: .* send-back ${nearly.approvalId} "<.*>"$`, "m"),
  );
  const returned = await terminal(["send-back", nearly.approvalId, "Keep the old name"]);
  assert.equal(returned.status, 0, returned.text);
  assert.match(returned.text, /Sent back\..* once more\./);
  assert.equal(await state(nearly), "denied");
  const again = await terminal(["send-back", nearly.approvalId, "Keep the old name"]);
  assert.equal(again.status, 1);
  assert.match(again.text, /This approval request is closed/);
});

// Why: the owner follows the change by what the broker recorded, never by what an agent wrote about it.
test("status links the pull request and names what the item waits for and the merge commit", async (t) => {
  const { admin, as, ask, terminal } = await open(t);
  const asked = await ask("followed");
  const status = async () => (await terminal(["status", asked.itemId])).text;
  /** As the broker stores it. */
  const record = (fields: object) =>
    admin.query("update public.operations set body=body||$3::jsonb where project_id=$1 and operation_id=$2", [
      p1,
      asked.operation.operationId,
      JSON.stringify(fields),
    ]);
  const waiting = await status();
  assert.match(waiting, /^Pull request: None yet$/m);
  assert.match(waiting, new RegExp(`^Approval: ${asked.approvalId}$`, "m"));

  const attempt = (fields: object) => ({ request: { stepId: "merge" }, ...fields });
  const unreadable = attempt({ reason: "host_unreadable", answer: { receiptState: "proposed" } });
  await record({ verifiedPrNumber: 12, attempts: [unreadable] });
  const link = /^Pull request: https:\/\/github\.example\.com\/org\/repo\/pull\/12$/m;
  const before = await status();
  assert.match(before, link);
  // The item itself doesn't say yet that it waits.
  assert.doesNotMatch(before, /code host/);
  await admin.query(
    "update public.items_projection set ci_wait_until=now()+'1 hour'::interval where project_id=$1 and item_id=$2",
    [p1, asked.itemId],
  );
  assert.match(await status(), /^Waiting for the code host, which can't be read at the moment\./m);
  await record({ attempts: [attempt({ answer: { receiptState: "proposed", recoveryRef: "ci_never_started" } })] });
  assert.match(await status(), /^Waiting for the checks on the pull request\. No check has appeared/);

  // The failure has an earlier end than the item's own wait, and never a later one.
  const red = attempt({ answer: { receiptState: "proposed", recoveryRef: "ci_failed:unit_test" } });
  const end = async () => (await as("owner").getWorkReason(asked.itemId)).ciWaitUntil;
  const ownEnd = await end();
  const since = new Date(Date.now() - 10 * 60_000);
  await record({ attempts: [red], redSince: since.toISOString() });
  assert.equal(await end(), new Date(since.getTime() + 30 * 60_000).toISOString());
  assert.match(
    await status(),
    /^A check on the pull request failed: unit_test\.\nNext: .* The factory waits until .* for a new run to begin\./,
  );
  await record({ redSince: new Date(Date.now() + 45 * 60_000).toISOString() });
  assert.equal(await end(), ownEnd);
  // The rerun window is over, but the worker can still be sending the change back.
  await record({ redSince: new Date(Date.now() - 40 * 60_000).toISOString() });
  assert.equal(await end(), ownEnd);
  assert.equal((await as("owner").getWorkProgress(asked.itemId)).waitsFor, undefined);
  const late = await status();
  assert.doesNotMatch(late, /The time to wait .* was over at |A check on the pull request failed/);
  // A new run is on, so the item's own end counts again.
  await record({ attempts: [attempt({ answer: { receiptState: "proposed" } })] });
  assert.equal(await end(), ownEnd);

  // The step went out, so the deadline of the wait before it is no longer anybody's.
  const sent = { steps: [{ stepKey: "merge", receipt: { tag: "observed", applied: "unknown" } }] };
  const probe = {
    stepId: "merge",
    ref: "probe",
    result: { code: "timeout", retryable: true, observationRef: "probe" },
  };
  const { plan } = asked.operation;
  await record({ attempts: [attempt({})], plan: { ...plan, ...sent }, observations: [probe] });
  assert.doesNotMatch(await status(), /asks again until/);
  await record({ plan, observations: [] });

  await record({ attempts: [attempt({ receipt: { mergeCommitSha: "4".repeat(40) } })] });
  await admin.query(
    "update public.items_projection set status='closed',ci_wait_until=null where project_id=$1 and item_id=$2",
    [p1, asked.itemId],
  );
  const merged = await status();
  assert.match(merged, link);
  assert.match(merged, /^Merge commit: 4{40}$/m);
  assert.doesNotMatch(merged, /^Waiting/m);
});

// Why: the board needs the deadline from the progress answer even when the approval card stays open longer.
test("work progress gives the shared status sentence the joined change's turn deadline", async (t) => {
  const { admin, as, ask, ctx } = await open(t);
  const traversalId = `trv_after_approval_${run}`;
  const { itemId, id } = await ask("held", false, undefined, undefined, undefined, undefined, { traversalId });
  const joinId = `join.1.${id}`;
  await keepShipRecord(ctx, "joined", joinId, async () => ({
    subjectId: itemId,
    body: { request: { traversalId, number: 1 }, result: { variant: "joined", headRevision: revision } },
  }));
  const claimed = new Date();
  await admin.query("insert into public.stage_turns values ($1,$2,$3,'delivery',1,false,true,$4,$5,$4,null)", [
    p1,
    itemId,
    traversalId,
    claimed,
    joinId,
  ]);
  const owner = as("owner");
  const work = await owner.getWorkStatus(itemId);
  const progress = await owner.getWorkProgress(itemId);
  const until = new Date(claimed.getTime() + 15 * 60_000).toISOString();
  assert.equal(progress.waitsFor?.kind, "approval");
  assert.equal(progress.waitsFor.reason, `turn_until:${until}`);
  const sentence = statusSentence({ work, progress, reason: {}, openApprovals: 1 }, claimed.getTime());
  assert.ok(sentence.now.includes(`keeps its turn until ${minute(until)}`));
});

// Why: a worker that is off records nothing more, so a wait that is over would be shown for ever.
test("a wait whose time is over is no wait any more", async (t) => {
  const { admin, as, ask } = await open(t);
  const { itemId, operation } = await ask("over");
  const attempts = [{ request: { stepId: "merge" }, answer: { receiptState: "proposed" } }];
  await admin.query("update public.operations set body=body||$3::jsonb where project_id=$1 and operation_id=$2", [
    p1,
    operation.operationId,
    JSON.stringify({ attempts }),
  ]);
  const waits = async (left: string) => {
    await admin.query(
      "update public.items_projection set ci_wait_until=now()+$3::interval where project_id=$1 and item_id=$2",
      [p1, itemId, left],
    );
    return (await as("owner").getWorkProgress(itemId)).waitsFor;
  };
  assert.deepEqual(await waits("1 hour"), { kind: "checks" });
  assert.equal(await waits("-1 minute"), undefined);
});

// Why: a receipt says what a person decided, so only that person's login may read it.
test("a receipt is found by its own caller in its own project", async (t) => {
  const { as, ask, decide } = await open(t);
  const asked = await ask("receipt");
  const commandId = `deny-${asked.id}`;
  const receipt = await decide(asked, { decision: "deny", commandId });
  assert.deepEqual(await as("owner").getCommand(commandId), receipt);
  // Another session of the same person may ask what became of a command.
  assert.deepEqual(await as("owner-again").getCommand(commandId), receipt);
  for (const client of [as("colleague-login"), as("delegate"), as("owner", p2)])
    await assert.rejects(client.getCommand(commandId), refused("access_denied"));
});

// Why: an approval that outlives its item, or its cancel, could still be answered, and what it allows could still be sent.
test("a stopping or ended item leaves no approval open and takes no new one", async (t) => {
  const { admin, ctx, ask, challenge, decide, state, signals, terminal } = await open(t);
  const pipeline = pipelineActivities({
    context: ctx,
    producer: gate,
    servingBuild: "build",
    closeApprovals: (itemId) => closeItemApprovals(ctx, itemId),
  });
  const end = async (itemId: ItemId, toState: TransitionRecordRequest["toState"]) => {
    const { rows } = await admin.query(
      "select dedupe_key as key from public.outbox where project_id=$1 and target_ref=$2 and receipt_key is not null",
      [p1, itemId],
    );
    const commandKey: unknown = rows[0]?.key;
    assert.ok(commandKey === undefined || validateId(commandKey));
    return pipeline["pipeline.recordTransition.v1"]({
      projectId: p1,
      itemId,
      workflowId: `wi/${itemId}`,
      effectSeq: 1,
      fromState: toState === "closed" ? "delivered" : "running",
      toState,
      expectedRevision: 1,
      // Only the owner cancels, and the end names that command.
      ...(commandKey === undefined
        ? { causation: { variant: "root" as const, correlationId: "end" }, reasonRef: "ended" }
        : { commandKey }),
    });
  };
  for (const toState of ["stopping", "failed", "closed"] as const) {
    const asked = await ask(`ended-${toState}`);
    const late = { challengeId: await challenge(asked), proof: recoveryCode() };
    if (toState === "stopping") {
      // Without a worker the command stays on its way, as the terminal says.
      const given = await terminal(["cancel", asked.itemId]);
      assert.match(given.text, /^Pending:/);
    }
    if (toState === "closed")
      await admin.query("update public.items_projection set status='delivered' where project_id=$1 and item_id=$2", [
        p1,
        asked.itemId,
      ]);
    await end(asked.itemId, toState);
    assert.equal(await state(asked), "voided");
    await assert.rejects(decide(asked, { stepUp: late }), refused("stale_revision"));
    await assert.rejects(decide(asked, { decision: "deny" }), refused("stale_revision"));
    const typed = await terminal(["reject", asked.approvalId, "Too late"]);
    assert.equal(typed.status, 1);
    assert.match(typed.text, /This approval request is closed/);
    // Nobody is left to hear it. A signal would end as a failed delivery.
    assert.deepEqual(await signals(asked), []);
    // The worker may repeat a step whose answer it lost.
    await end(asked.itemId, toState);
  }

  // The broker sends a step only under an approval that is still approved.
  const approved = await ask("agreed");
  await decide(approved, { stepUp: { challengeId: await challenge(approved), proof: recoveryCode() } });
  await terminal(["cancel", approved.itemId]);
  await end(approved.itemId, "stopping");
  assert.equal(await state(approved), "voided");

  // The request was on its way while the item ended.
  for (const toState of ["stopping", "failed"] as const) {
    const crossed = await ask(`crossed-${toState}`, true);
    if (toState === "stopping") await terminal(["cancel", crossed.itemId]);
    await end(crossed.itemId, toState);
    await assert.rejects(crossed.request(), { code: "invalid_request", nonRetryable: true });
    assert.equal(await state(crossed), undefined);
  }
});
