// The real broker and gate activities on PostgreSQL with a fake code host. Run by packages/platform-db/tests/postgres.sh.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { before, beforeEach, type TestContext, test } from "node:test";
import { fsArtifactStore } from "@acharapakha/factory-connectors/artifacts-fs";
import {
  type ActorRef,
  type ClientPrincipal,
  type GateAssessmentInput,
  validateApprovalEvidenceBundle,
  validateApprovalResponse,
  validateAssignmentId,
  validateCommandId,
  validateCriticalMark,
  validateDigest,
  validateId,
  validateItemId,
  validateLabels,
  validateProjectId,
  validateStageRequest,
} from "@acharapakha/factory-contracts";
import { approvalScopeDigest, digest, digestBytes, stepScopeDigest } from "@acharapakha/factory-contracts/digest";
import type { Instant } from "@acharapakha/factory-contracts/kernel";
import {
  answerFoundPush,
  type BrokerDependencies,
  type BrokerStore,
  brokerActivities,
  brokerStore,
  closeForJoin,
  readFailedMerge,
  readPublication,
  readRecovery,
  readShipment,
  recoverShipment,
} from "@acharapakha/factory-features/broker/activities";
import {
  type AutomaticFinding,
  approvalActivities,
  captureCitation,
  closeItemApprovals,
  readAutomaticReturn,
  recordAutomaticReturn,
} from "@acharapakha/factory-features/human-desk/activities";
import { approvalApi, programApprovalHolds } from "@acharapakha/factory-features/human-desk/api";
import { trackerUpdates } from "@acharapakha/factory-features/intake/api";
import { pipelineActivities } from "@acharapakha/factory-features/pipeline/activities";
import {
  acceptedLookup,
  type JoinOutcome,
  lastJoin,
  type ShipSource,
  shipActivities,
  shipStore,
} from "@acharapakha/factory-features/ship/activities";
import {
  acceptCommand,
  keepShipRecord,
  listStageTurns,
  openRepositories,
  readApproval,
  readTogether,
  recordApproval,
  recordSnapshot,
  recoverStageTurns,
  takeStageTurn,
} from "@acharapakha/factory-platform-db";
import { startRun } from "@acharapakha/factory-platform-db/live-run";
import { openDirectory } from "@acharapakha/factory-platform-db/provision";
import { approvalPolicy, resolveTestSettings } from "@acharapakha/factory-testkit";
import { operatorClient } from "@acharapakha/factory-testkit/postgres";

const projectId = "5a000000-0000-4000-8000-000000000001";
const head = "1".repeat(40);
const base = "2".repeat(40);
const merged = "3".repeat(40);
const at = Date.now();
const checkedAt = new Date(at).toISOString();
const repo = { owner: "org", name: "repo", defaultBranch: "main" };
const labels = { untrusted: true, sensitive: false, uSources: ["text"], sSources: [] };
const control: ActorRef = { instanceId: "local", actorId: "control", kind: "service" };
const owner: ClientPrincipal = {
  kind: "client",
  actor: { instanceId: "local", actorId: "ship-owner", kind: "human" },
  origin: "human",
  verifiedOwnerChannel: true,
  channel: "cli",
  principalScopeId: "ship-owner",
  accountId: "account",
  sessionId: "session",
  clientId: "cli",
};
const probes = {
  git_push: "ref_equals_sha",
  open_pr: "pr_exists_matching",
  update_pr: "pr_matches_digest",
  merge: "pr_merged_at_sha",
} as const;

/** The times the GitHub connector declares. */
const settleTimes = { git_push: "5m", open_pr: "5m", update_pr: "never", merge: "5m" } as const;

/** The commits of the change and of its target branch. A join moves both. */
interface Tip {
  head: string;
  base: string;
}

/**
 * A code host with one branch and one pull request. Opening the pull request works, but its answer gets lost.
 * With `lateMerge` so does the answer to the merge, which makes that commit.
 */
function fakeHost(branch: string, tip: Tip, lateMerge?: string, pushed?: string) {
  const mergeCommitSha = lateMerge ?? merged;
  const sent: string[] = [];
  let ref: string | null = pushed ?? null;
  type Text = Pick<
    Parameters<BrokerDependencies["host"]["openPr"]>[0],
    "title" | "body" | "expectedRepresentationDigest"
  >;
  let pr: Text | null = pushed
    ? { title: "Original", body: "", expectedRepresentationDigest: digest("original") }
    : null;
  let landed: ReturnType<typeof digest> | null = null;
  let isMerged = false;
  let isClosed = false;
  const checks = { failed: false, pending: false, at };
  const pull = { head: pushed, base: undefined as string | undefined };
  const absent = (probe: "ref_equals_sha" | "pr_exists_matching" | "pr_merged_at_sha") =>
    ({
      ok: true,
      result: { variant: "absent", authoritative: true, observedAt: at, evidence: { probe, observedAtMs: at } },
    }) as const;
  const evidence = () => ({
    prNumber: 7,
    baseRef: "main",
    headSha: tip.head,
    representationDigest: pr?.expectedRepresentationDigest ?? landed ?? digest("nothing"),
    observedAtMs: at,
  });
  const noQueue = async (): Promise<never> => {
    throw new Error("No merge queue");
  };
  const headChecks = () =>
    ({
      status: "known",
      checks: {
        headSha: tip.head,
        overall: checks.pending ? "pending" : checks.failed ? "failed" : ref ? "green" : "none",
        entries: ref
          ? [
              {
                name: "test",
                kind: "check_run",
                status: "completed",
                ...(checks.failed && { appId: 1, checkRunId: 5, suiteId: 6 }),
                conclusion: checks.failed ? "failure" : "success",
              } as const,
            ]
          : [],
      },
    }) as const;
  const host: BrokerDependencies["host"] = {
    manifest: () =>
      (["git_push", "open_pr", "update_pr", "merge"] as const).map((effectClass) => ({
        effectClass,
        reach_floor: "outside",
        shipping: effectClass === "merge",
        tier: effectClass === "merge" ? "T3" : "T1",
        caller_controlled: [],
        live_facts: [],
        triggers_executor: { probe: "workflow_triggers_for_ref", on_unknown: "outside" },
        absenceAuthoritativeAfter: settleTimes[effectClass],
        probe: probes[effectClass],
      })),
    // The target branch itself is fine: a failed check is the change's own fault.
    getChecks: async (_repo, headSha) => ({
      ok: true,
      value: headSha === tip.head ? headChecks().checks : { headSha, overall: "green", entries: [] },
    }),
    liveFacts: async ({ prNumber }) => ({
      ok: true,
      value: {
        checkedAtMs: checks.at,
        repo_visibility: { status: "known", visibility: "private", ownerType: "Organization", defaultBranch: "main" },
        ref_state: ref ? { status: "known", state: "present", sha: ref } : { status: "known", state: "absent" },
        base_ref: { status: "known", state: "present", sha: isMerged ? mergeCommitSha : tip.base },
        branch_protection: { status: "unknown", reason: "missing_permission" },
        headIncludesBase: {
          status: "known",
          headSha: tip.head,
          baseSha: isMerged ? mergeCommitSha : tip.base,
          baseBranch: "main",
          includesBase: !isMerged,
        },
        checks_on_head: headChecks(),
        pr_state:
          prNumber && pr
            ? {
                status: "known",
                pr: {
                  prNumber,
                  state: isMerged || isClosed ? "closed" : "open",
                  merged: isMerged,
                  draft: false,
                  headRef: branch,
                  headSha: pull.head ?? ref ?? tip.head,
                  baseRef: "main",
                  baseSha: pull.base ?? tip.base,
                  title: pr.title,
                  body: pr.body,
                  representationDigest: pr.expectedRepresentationDigest,
                },
              }
            : { status: "not_applicable" },
      },
    }),
    render: ({ payload }) => ({
      ok: true,
      value: { ...payload, safe: true, stripped: [], digest: digest({ ...payload }) },
    }),
    pushBranch: async ({ headSha, expectedOldSha }) => {
      if (ref !== expectedOldSha)
        return { ok: false, error: { kind: "precondition_failed", expected: "absent", actual: "different" } };
      sent.push("push");
      ref = headSha;
      return { ok: true, value: { branch, headSha, previousSha: expectedOldSha } };
    },
    openPr: async (input) => {
      sent.push("pr");
      pr = input;
      throw new Error("connection reset");
    },
    updatePr: async (input) => {
      if (input.prNumber === 7 && input.expectedPreviousRepresentationDigest === pr?.expectedRepresentationDigest) {
        sent.push("update");
        pr = input;
      }
      throw new Error("connection reset");
    },
    closePr: async ({ prNumber, expectedHeadSha }) => {
      assert.equal(prNumber, 7);
      assert.equal(ref, expectedHeadSha);
      assert.ok(pr && !isMerged && !isClosed);
      isClosed = true;
      return { ok: true, value: undefined };
    },
    mergeRule: async () => ({ ok: true, value: { requiresMergeQueue: false } }),
    readQueue: noQueue,
    enqueuePr: noQueue,
    dequeuePr: noQueue,
    mergePr: async ({ expectedPrRepresentationDigest: representationDigest }) => {
      sent.push("merge");
      isMerged = true;
      if (lateMerge) throw new Error("connection reset");
      return {
        ok: true,
        value: {
          prNumber: 7,
          merged: true,
          mergeCommitSha,
          firstParentSha: tip.base,
          headSha: tip.head,
          baseRef: "main",
          representationDigest,
        },
      };
    },
    probeRef: async () =>
      ref === null
        ? absent("ref_equals_sha")
        : {
            ok: true,
            result: {
              variant: "present_matching",
              targetId: `refs/heads/${branch}`,
              evidence: { probe: "ref_equals_sha", branch, headSha: ref, observedAtMs: at },
            },
          },
    probePr: async () =>
      pr === null && landed === null
        ? absent("pr_exists_matching")
        : {
            ok: true,
            result: {
              variant: "present_matching",
              targetId: "org/repo#7",
              evidence: {
                probe: pushed || sent.includes("update") ? "pr_matches_digest" : "pr_exists_matching",
                ...evidence(),
              },
            },
          },
    probeMerge: async () =>
      !isMerged
        ? absent("pr_merged_at_sha")
        : {
            ok: true,
            result: {
              variant: "present_matching",
              targetId: "org/repo#7",
              evidence: {
                probe: "pr_merged_at_sha",
                merged: true,
                mergeCommitSha,
                firstParentSha: tip.base,
                ...evidence(),
              },
            },
          },
  };
  /** The request of a dead worker lands: the pull request is there, and nobody here sent it. */
  const land = (representationDigest: ReturnType<typeof digest>) => {
    landed = representationDigest;
  };
  /** Git outlived its worker, and its push lands. */
  const landPush = () => {
    ref = tip.head;
  };
  return { host, sent, land, landPush, checks, pull };
}

function shipSource(branch: string, tip: Tip): ShipSource {
  const destination = (targetRef: string) => ({
    targetRef,
    connectorInstanceId: "host",
    audience: "team",
    reach: "outside" as const,
    shipping: true,
    triggersExecutor: "unknown" as const,
    factsRevision: "config",
    // Each look at the destinations has its own time, as in the worker.
    checkedAt: new Date().toISOString(),
  });
  return {
    repository: "repo",
    repo,
    branch,
    baseBranch: "main",
    baseRevision: tip.base,
    headRevision: tip.head,
    expectedOldRevision: null,
    openPr: null,
    mergeMethod: "merge",
    textVisibility: { branch: "public", title: "public", body: "public" },
    prDigest: digest("pr"),
    destinations: { push: destination("topic"), pr: destination("review"), merge: destination("base") },
  };
}

/** Runs one statement as the owner of the schema in this project. */
async function asOperator(text: string, values: readonly unknown[]) {
  const client = await operatorClient();
  try {
    await client.query(`set app.project_id='${projectId}'`);
    return (await client.query(text, [...values])).rows;
  } finally {
    await client.end();
  }
}
/** More items like the seeded ones, copied before a test changes these. */
// All tests share the project, and some leave a write with an unknown result. No merge is sent beside one.
beforeEach(() =>
  asOperator("update public.step_invocations set state='released' where project_id=$1 and state='reserved'", [
    projectId,
  ]),
);

before(async () => {
  for (const table of ["items_projection", "change_summaries"])
    for (const itemId of [
      "item-program",
      "item-publication",
      "item-review-return",
      "item-not-started",
      "item-no-turn",
      "item-resumed",
      "item-spend-limit",
      "item-spend-unknown",
      "item-objection",
      "item-favourable",
      "item-outlives",
      "item-carry",
      "item-scope",
      "item-used",
      "item-late-withdraw",
      "item-before",
      "item-republish",
      "item-text",
      "item-policy",
      "item-withdraw",
      "item-resolved",
      "item-denied",
      "item-first-line",
      "red",
      "returned",
      "twice",
      "joined",
      "joined-late",
      "joined-push",
      "joined-again-push",
      "joined-again-pr",
      "joined-again-merge",
      "joined-back",
      "joined-next",
      "joined-twice-push",
      "joined-twice-merge",
      "crossed",
      "sent-back",
      "rejected",
      "ci-duplicate",
      "ci-wrong",
      "ci-joined",
      "ci-own-join",
      "ci-clash",
      "ci-other-head",
      "ci-changed",
      "ci-withheld",
      "ci-replay",
      "ci-full",
      "ci-finding",
      "ci-open",
      "ci-existing",
      "ci-closed",
      "ci-cancel",
      "ci-first",
      "ci-owner",
      "ci-last",
      "ci-old-owner",
      "ci-old-last",
      "ci-late",
      "ci-moved",
      "ci-reserved",
      "ci-proof",
      "ci-private",
      "pushed",
      "lost-merge",
      "recheck-merge",
      "absent-merge",
      "recover-merge",
      "waiting-merge",
      "planned-only",
      "base-moved",
      "after-move",
      "merge-refused",
      "early-absence",
      "refused-write",
      "refused-last",
      "first-owner",
      "found-approved",
      "found-other",
      "found-gone",
      "found-revoked",
      "found-denied",
      "found-forbidden",
      "found-twice",
      "found-late",
      "found-unsure",
      "questions-only",
      "changed-tools",
    ])
      await asOperator(
        `insert into public.${table} select (jsonb_populate_record(t, jsonb_build_object('item_id', $1::text))).* from public.${table} t where item_id='shipped'`,
        [itemId],
      );
});

function instant(value: number): value is Instant {
  return Number.isSafeInteger(value) && value >= 0;
}

type Verdict = Awaited<ReturnType<ReturnType<typeof shipActivities>["gate.assess.v1"]>>;
type Asked = Pick<Extract<Verdict, { variant: "owner_required" }>, "approvalScope" | "assessmentRef">;

/** What the gate and the broker are told of a change, and its commits. Without one the commits say it all. */
interface Lookup {
  readonly tip: Tip;
  readonly pushed?: string;
  look(): { source: ShipSource; input: Awaited<ReturnType<Parameters<typeof brokerStore>[1]["resolve"]>> };
}

async function factory(
  t: TestContext,
  itemId: string,
  lateMerge?: string,
  lookup?: Lookup,
  initial = resolveTestSettings,
) {
  const branch = `factory/${itemId}`;
  const tip: Tip = lookup ? { ...lookup.tip } : { head, base };
  /** What a join of the change makes, and how often one was made. */
  const joins = {
    closed: 0,
    made: 0,
    refusal: "",
    outcome: (): JoinOutcome | Promise<JoinOutcome> => ({ variant: "unmoved" }),
  };
  const password = process.env.FACTORY_APP_PASSWORD;
  assert.ok(password);
  const ready = { open: true };
  const db = openRepositories({
    host: "127.0.0.1",
    port: Number(process.env.POSTGRES_PORT),
    database: "factory",
    password: { revealText: () => password },
    max: 3,
    ready,
  });
  t.after(() => db.close());
  const scope = async (who: ActorRef | ClientPrincipal) => {
    const found = await db.resolveScope(who, projectId);
    assert.ok(found.ok);
    return found.value;
  };
  const [service, desk] = [await scope(control), await scope(owner)];
  const machineId = `machine-${itemId}`;
  await recordSnapshot(
    service,
    { workflowId: machineId, effectSeq: 1, machineId, resolvedAt: checkedAt, labels, provenanceRef: "settings" },
    { scope: { projectId: service.projectId }, applyPoint: "next_session" },
    initial,
  );
  const { host, sent, land, landPush, checks, pull } = fakeHost(branch, tip, lateMerge, lookup?.pushed);
  // Runs after a commit of the broker, where a crash or another writer can come in between.
  // `body` stands in for an operation record that no longer decodes.
  // `waited` moves the clock of the broker on. `access` is what the rules say.
  const after: {
    commit?: () => Promise<unknown>;
    body?: object;
    access?: "acl_deny";
    published?: boolean;
    bodyText?: string;
    policy?: string;
    glob?: string;
    updatedFrom?: { expectedOldRevision: string; expectedPreviousRepresentationDigest: ReturnType<typeof digest> };
    waited: number;
  } = { waited: 0 };
  const comparison = { available: true };
  const sourceFor = () => ({
    ...shipSource(branch, tip),
    ...(after.updatedFrom && { openPr: 7, ...after.updatedFrom }),
  });
  const gateStore = shipStore(service, {
    closeForJoin: (input) => {
      joins.closed += 1;
      return closeForJoin(probes, input);
    },
    source: async () => ({
      ...(lookup?.look().source ?? sourceFor()),
      ...(after.published && { openPr: 7, expectedOldRevision: tip.head }),
    }),
    join: async () => {
      if (joins.refusal) return { variant: "refused", reason: joins.refusal };
      return async () => {
        joins.made += 1;
        return joins.outcome();
      };
    },
    async facts(_input, source, read, firstFailed) {
      const settings = await read.settingsSnapshot(machineId);
      assert.ok(settings);
      const diffDigest = `sha256:${createHash("sha256").update("diff").digest("hex")}`;
      assert.ok(validateDigest(diffDigest));
      const ref = {
        projectId: service.projectId,
        id: "diff",
        kind: "diff",
        schemaId: "urn:factory:ship:ChangeSummary:1",
        provenanceRef: "origin",
        labels,
      };
      return {
        mirrorPath: "/checked/mirror",
        changeSet: { headRevision: source.headRevision, labels },
        policy: {
          version: after.policy ?? String(settings.snapshot.policyVersion),
          protectedPaths: [],
          oneWayPaths: [],
        },
        settings: { snapshotId: settings.snapshotId, policy: "always_ask", mergePolicy: "ship_gate" },
        validation: { status: "missing" },
        declaredScope: { globs: [after.glob ?? "src/**"], contractTests: [], evidenceRefs: [] },
        mayReturn: itemId.startsWith("ci-") || itemId === "item-program" || itemId === "item-review-return",
        amendments: [],
        justifications: [],
        actor: control,
        critical: {
          files: [{ path: "src/a.ts", change: "changed" }],
          paths: [],
          ownSources: ["text"],
          commands: [],
          ...(firstFailed &&
            comparison.available && { afterRed: { headRevision: firstFailed.headRevision, paths: [] } }),
        },
        evidence: [{ variant: "diff", digest: diffDigest, ref }],
      };
    },
    privateText: async () => ({ ticketNamed: [], privatePaths: [] }),
    shipment: (body) => readShipment(after.body ?? body),
  });
  const gate = shipActivities(gateStore, host, undefined, undefined, {
    system: "host",
    async getChecks(repo, sha) {
      assert.deepEqual([repo, sha], [{ owner: "org", name: "repo" }, merged]);
      return { ok: true, value: { headSha: sha, overall: "green", entries: [] } };
    },
  });
  const stored = brokerStore(service, {
    async resolve(proposal, read) {
      // Proves that a resolver can read the item on the operation's own transaction.
      const { traversalId } = proposal.scope;
      assert.equal((await read.item(itemId))?.route.at(-1)?.traversalId, traversalId);
      if (lookup) return lookup.look().input;
      const { repository, textVisibility, prDigest, destinations, ...source } = sourceFor();
      return {
        ...source,
        destination: "inside",
        title: "Title",
        body: after.bodyText ?? "Body",
        ...(itemId.startsWith("item-") && {
          published: { commits: [{ id: tip.head, message: "Change" }], ticketNamed: [], privatePaths: [] },
        }),
        requiredChecks: ["test"],
        labels,
        provenanceDigest: digest("origin"),
        mirror: { path: "/checked/mirror", headSha: tip.head },
      };
    },
    async access(_request, _decision, read) {
      const settings = await read.settingsSnapshot(machineId);
      const policyRevision = String(settings?.snapshot.policyVersion);
      const { access = "allow" } = after;
      return { identity: "valid", access, policyRevision, revocationClear: true, approverEligible: true };
    },
  });
  const store: BrokerStore = {
    async transaction(id, work) {
      const answer = await stored.transaction(id, work);
      const { commit } = after;
      delete after.commit;
      await commit?.();
      return answer;
    },
  };
  const probes = {
    store,
    host,
    connectorInstanceId: "host",
    repositories: [repo],
    clock: {
      now: () => {
        const time = Date.now() + after.waited;
        assert.ok(instant(time));
        return time;
      },
    },
  };
  const broker = brokerActivities(probes);

  const request = { projectId, itemId, traversalId: "pass", stageId: "ship", requestId: `plan-${itemId}` };
  assert.ok(validateStageRequest(request));
  const { proposal, mergeStepId } = await gate["gate.planShip.v1"](request);
  const { operationKey } = proposal;
  const { operationId } = await broker["effect.propose.v1"](proposal);
  assert.ok(operationId);
  const assess = (previousApprovalId?: GateAssessmentInput["previousApprovalId"]) =>
    gate["gate.assess.v1"]({
      ...{ gateKind: "ship", scope: proposal.scope, operationKey },
      ...(previousApprovalId === undefined ? {} : { previousApprovalId }),
    });
  const verdict = await assess();
  assert.ok(verdict.variant === "owner_required", JSON.stringify(verdict));
  const asked: Asked = verdict;
  const { approvalScope: approved } = verdict;
  const { approvalId } = approved;

  let effectSeq = 0;
  const atDesk = (write: Parameters<typeof recordApproval>[3]) =>
    recordApproval(
      desk,
      { workflowId: `desk-${itemId}`, effectSeq: ++effectSeq, operation: "approval", input: effectSeq },
      approvalPolicy,
      write,
      owner,
    );
  // The desk opens the question from the stored assessment, never from what a workflow passes on.
  async function approve({ approvalScope: approved, assessmentRef }: Asked = asked) {
    const assessed = await readTogether(desk, (read) => read.shipRecord("assessment", assessmentRef));
    const { bundle, bindingDigest } = Object(assessed?.body);
    assert.ok(validateApprovalEvidenceBundle(bundle) && validateDigest(bindingDigest));
    const { approvalId, scopeDigest: expectedDigest } = approved;
    const stepUpEvidenceRef = `challenge-${approvalId}`;
    const commandId = `approve-${approvalId}`;
    assert.ok(validateCommandId(commandId));
    await atDesk(async ({ area }) => {
      await area.open({ scope: approved, bindingDigest, bundle, waiter: { kind: "item", itemId } });
      await area.issue(stepUpEvidenceRef, { variant: "approval", approvalId, expectedDigest });
      return { result: true };
    });
    await atDesk(async ({ area }) => ({
      result: await area.decide(
        { commandId, approvalId, decision: "approve", expectedDigest, stepUpEvidenceRef },
        true,
        { challengeId: stepUpEvidenceRef, approvalId, aggregateDigest: expectedDigest, method: "recovery" },
      ),
    }));
  }
  let attempts = 0;
  const dispatch = (stepId: string, { approvalScope: approved }: Asked = asked, id = operationId) => {
    const { approvalId } = approved;
    const stepScopeDigest = approved.steps.find((s) => s.stepId === stepId)?.stepScopeDigest;
    assert.ok(stepScopeDigest);
    return broker["effect.dispatch.v1"]({
      operationId: id,
      operationKey: approved.steps[0]?.operationKey ?? operationKey,
      stepId,
      scope: proposal.scope,
      dispatchAttemptId: `try-${itemId}-${++attempts}`,
      approval: { approvalId, stepScopeDigest },
    });
  };
  const probe = async (stepId: string, from: "observed" | "reconciling", id = operationId) => {
    const found = await broker["effect.probe.v1"]({ operationId: id, stepId, scope: proposal.scope, from });
    assert.ok("variant" in found && found.variant === "present_matching");
    return found.evidenceRef;
  };
  const operation = () =>
    readTogether(service, async (read) => {
      const effect = await read.effect(operationId);
      assert.ok(effect);
      return { state: effect.state, ...readShipment(effect.body) };
    });
  /** The approved pull request appears. */
  const appear = () =>
    stored.transaction(operationId, async ({ operation }) => {
      const approved = operation?.steps.find(({ facts }) => facts.stepId === "pr")?.rendered;
      assert.ok(approved);
      land(approved.digest);
    });
  return {
    ...{
      appear,
      db,
      landPush,
      after,
      approvalId,
      approve,
      assess,
      atDesk,
      broker,
      brokerStore: stored,
      recover: (ctx = service, id = operationId) => recoverShipment({ ...probes, context: ctx }, id),
      answer: (answer: "accept" | "by-hand", commit: string, ctx = desk) =>
        answerFoundPush({ ...probes, context: ctx }, operationId, { answer, commit }),
      found: async () => (await readRecovery(desk, operationId)).found,
      observations: async () => (await readRecovery(desk, operationId)).observations,
      desk,
      dispatch,
      gate,
      gateStore,
    },
    ...{ host, joins, tip, checks, pull, comparison },
    ...{ mergeStepId, operation, operationId, probe, proposal, ready, request, sent, service, verdict },
  };
}

const refused = (...details: string[]) => ({ code: "invalid_request", nonRetryable: true, details });

async function failDelivery(service: Awaited<ReturnType<typeof factory>>["service"], item: string) {
  assert.ok(validateItemId(item));
  const pipeline = pipelineActivities({
    context: service,
    producer: control,
    servingBuild: "test",
    closeApprovals: (id) => closeItemApprovals(service, id),
  });
  await pipeline["pipeline.recordTransition.v1"]({
    projectId: service.projectId,
    itemId: item,
    workflowId: `wi/${item}`,
    effectSeq: 1,
    fromState: "running",
    toState: "failed",
    expectedRevision: 1,
    causation: { variant: "root", correlationId: "failed" },
  });
}

// These claims must run before the other tests leave unrelated operations in this project.
test("the sweep frees the delivery turn after the base moved before the merge", async (t) => {
  const item = "base-moved";
  const next = "after-move";
  const f = await factory(t, item);
  for (const id of [item, next])
    await asOperator(
      `insert into public.stage_turns
      select $1,$2,'pass','delivery',coalesce(max(sequence),0)+1,false,true,now(),null,null,null from public.stage_turns`,
      [projectId, id],
    );
  const claim = (itemId: string) => takeStageTurn(f.service, { itemId, traversalId: "pass", claimId: "ship" });
  assert.equal(await claim(item), "granted");
  await shipToMerge(f);
  const { liveFacts } = f.host;
  f.host.liveFacts = async (target) => {
    const read = await liveFacts(target);
    if (!read.ok) return read;
    return { ok: true, value: { ...read.value, base_ref: { status: "known", state: "present", sha: foreign } } };
  };
  assert.equal((await f.dispatch("merge")).recoveryRef, "base_moved");
  await assert.rejects(f.recover(), /item_not_ended/);
  await failDelivery(f.service, item);
  const stored = () => readTogether(f.service, async (read) => (await read.effect(f.operationId))?.body);
  const before = await stored();
  const moved = f.host.liveFacts;
  f.host.liveFacts = async () => {
    throw new Error("offline");
  };
  assert.equal(await f.recover(), "pending");
  assert.deepEqual(await stored(), before);
  assert.equal(await claim(next), "waiting");
  f.host.liveFacts = moved;
  f.checks.at += MINUTE;
  await recoverStageTurns(f.service, {
    signal: new AbortController().signal,
    inspect: async (w) =>
      w.kind === "work_item" && w.itemId === next ? { state: "open" } : { state: "closed", runs: [] },
    report: (line) => assert.fail(line),
    clean: async () => assert.fail("delivery does not occupy a host"),
    probe: async (id) => {
      assert.equal(id, f.operationId);
      assert.equal(await f.recover(), "settled");
    },
  });
  assert.equal((await f.operation()).state, "abandoned");
  const resolution = await f.brokerStore.transaction(f.operationId, async (tx) => tx.operation?.resolution);
  assert.ok(resolution && !("owner" in resolution));
  assert.partialDeepStrictEqual(resolution, {
    factory: true,
    evidence: { checkedAtMs: f.checks.at, prNumber: 7, state: "open", merged: false, headSha: head },
  });
  assert.deepEqual(f.sent, ["push", "pr"]);
  assert.equal(await claim(next), "granted");
  await failDelivery(f.service, next);
});

// A closed pull request still proves what the factory left, unless someone merged it or changed the target.
test("a refused merge settles only against the same unmerged pull request and branch", async (t) => {
  const item = "merge-refused";
  const f = await factory(t, item);
  await shipToMerge(f);
  f.host.mergePr = async () => ({ ok: false, error: { kind: "permission_denied", reason: "refused" } });
  assert.equal((await f.dispatch("merge")).receiptState, "denied");
  await failDelivery(f.service, item);
  const before = await f.operation();
  const { liveFacts } = f.host;
  for (const [change, sha, outcome] of [
    [{ merged: true }, head, "needs_owner"],
    [{ prNumber: 8 }, head, "needs_owner"],
    [{ headSha: foreign }, head, "needs_owner"],
    [{ baseRef: "other" }, head, "needs_owner"],
    [{}, foreign, "needs_owner"],
    [{}, head, "settled"],
  ] as const) {
    f.host.liveFacts = async (target) => {
      const read = await liveFacts(target);
      if (!read.ok || read.value.pr_state.status !== "known") return read;
      const pr = { ...read.value.pr_state.pr, state: "closed" as const, ...change };
      const ref_state = { status: "known", state: "present", sha } as const;
      return { ok: true, value: { ...read.value, ref_state, pr_state: { status: "known", pr } } };
    };
    assert.equal(await f.recover(), outcome);
    if (outcome === "needs_owner") assert.deepEqual(await f.operation(), before);
  }
  assert.deepEqual(f.sent, ["push", "pr"]);
});

test("an abandoned merge needs matching evidence or authoritative absence", abandonedMerge);

test("a failed delivery with an unused approval gives the turn back when the approval closes", async (t) => {
  const item = "planned-only";
  const f = await factory(t, item);
  await f.approve();
  await asOperator(
    `insert into public.stage_turns
    select $1,$2,'pass','delivery',coalesce(max(sequence),0)+1,false,true,now(),'claim',now(),null from public.stage_turns`,
    [projectId, item],
  );
  await failDelivery(f.service, item);
  assert.equal(
    (await listStageTurns(f.service, "delivery")).some((t) => t.itemId === item),
    false,
  );
});

test("publication pins a separate source and assessment for the same stage request", async (t) => {
  const f = await factory(t, "item-publication");
  const plan = f.gate["gate.planPublication.v1"];
  const answer = await plan(f.request);
  assert.equal(answer.variant, "planned");
  const { proposal } = answer.plan;
  assert.notEqual(proposal.operationKey, f.proposal.operationKey);
  assert.deepEqual((await f.gate["gate.planShip.v1"](f.request)).proposal, f.proposal);
  assert.ok((await f.broker["effect.propose.v1"](proposal)).operationId);
  const again = await plan({ ...f.request, requestId: "publication-again" });
  assert.equal(again.variant, "planned");
  assert.deepEqual(again.plan.proposal.steps, proposal.steps);
  const result = await f.gate["gate.assess.v1"]({
    gateKind: "ship",
    scope: proposal.scope,
    operationKey: proposal.operationKey,
  });
  assert.equal(result.variant, "owner_required");
  assert.notEqual(result.approvalScope.approvalId, f.approvalId);
  assert.deepEqual(
    result.approvalScope.steps.map((step) => step.action),
    ["git_push", "open_pr"],
  );
  assert.deepEqual(await f.assess(), f.verdict);
  // The full operation of this stage sent nothing, so after the publication only the merge is left to plan.
  f.after.published = true;
  const finish = await f.gate["gate.planShip.v1"]({ ...f.request, requestId: "finish" });
  assert.deepEqual(
    finish.proposal.steps.map((step) => step.actionContract),
    ["merge"],
  );
  f.after.published = false;
  f.tip.head = merged;
  assert.deepEqual(await plan(f.request), answer);
  assert.deepEqual(await plan({ ...f.request, requestId: "no-summary" }), { variant: "not_now" });
  await assert.rejects(plan({ ...f.request, stageId: "build" }), { code: "IDEMPOTENCY_CONFLICT" });

  f.tip.head = head;
  const { operationId } = await f.broker["effect.propose.v1"](proposal);
  assert.ok(operationId);
  await f.approve(result);
  assert.equal((await f.dispatch("push", result, operationId)).receiptState, "observed");
  await f.probe("push", "observed", operationId);
  assert.equal((await f.dispatch("pr", result, operationId)).receiptState, "uncertain");
  await settle(f, "pr", operationId);

  const corrected = "e".repeat(40);
  await asOperator(
    `insert into public.change_summaries
      select project_id,item_id,$2::text,summary_digest,jsonb_set(body,'{headRevision}',to_jsonb($2::text))
      from public.change_summaries where item_id=$1 and head_revision=$3`,
    [f.request.itemId, corrected, head],
  );
  const current = await f.host.liveFacts({
    repo,
    branch: "factory/item-publication",
    baseBranch: "main",
    headSha: head,
    prNumber: 7,
    effectClass: "update_pr",
  });
  assert.ok(current.ok && current.value.pr_state.status === "known");
  f.after.updatedFrom = {
    expectedOldRevision: head,
    expectedPreviousRepresentationDigest: current.value.pr_state.pr.representationDigest,
  };
  f.tip.head = corrected;
  const next = await plan({ ...f.request, requestId: "corrected-publication" });
  assert.equal(next.variant, "planned");
  const update = next.plan.proposal;
  const proposed = await f.broker["effect.propose.v1"](update);
  assert.ok(proposed.operationId);
  const updated = await f.gate["gate.assess.v1"]({
    gateKind: "ship",
    scope: update.scope,
    operationKey: update.operationKey,
  });
  assert.equal(updated.variant, "owner_required");
  await f.approve(updated);
  assert.equal((await f.dispatch("push", updated, proposed.operationId)).receiptState, "observed");
  await f.probe("push", "observed", proposed.operationId);
  assert.equal((await f.dispatch("pr", updated, proposed.operationId)).receiptState, "uncertain");
  await settle(f, "pr", proposed.operationId);

  const { closePr, liveFacts } = f.host;
  let unreadable = true;
  f.host.liveFacts = async (target) => {
    if (unreadable) throw new Error("offline");
    return liveFacts(target);
  };
  let closes = 0;
  f.host.closePr = async (target) => {
    const reply = await closePr(target);
    assert.equal(target.expectedHeadSha, corrected);
    closes++;
    return reply;
  };
  const seen: string[] = [];
  const sweep = () =>
    recoverStageTurns(f.service, {
      signal: new AbortController().signal,
      inspect: async () => ({ state: "open" }),
      report: (line) => assert.fail(line),
      clean: async () => assert.fail("no turn to clean"),
      probe: async (id) => {
        if (id !== operationId) return;
        seen.push(id);
        assert.equal(await f.recover(f.service, id), "settled");
      },
    });
  await sweep();
  assert.deepEqual(seen, []);
  await failDelivery(f.service, f.request.itemId);
  await sweep();
  assert.equal(closes, 0);
  unreadable = false;
  await sweep();
  assert.equal(closes, 1);
  await sweep();
  assert.deepEqual(seen, [operationId, operationId]);
  assert.equal(closes, 1);
});

// Each activity commits on its own, so only the stored rows carry the approval, its uses and the proof to the end.
test("an approved change ships through the broker and the gate on PostgreSQL", async (t) => {
  const f = await factory(t, "shipped");
  const { proposal, operationId, approvalId, gate, broker } = f;
  // A repeated call reads its first answer. The same request ID for another stage is refused.
  assert.deepEqual((await gate["gate.planShip.v1"](f.request)).proposal, proposal);
  await assert.rejects(gate["gate.planShip.v1"]({ ...f.request, stageId: "build" }), { code: "IDEMPOTENCY_CONFLICT" });
  await assert.rejects(
    gate["gate.planShip.v1"]({ ...f.request, requestId: "stale", traversalId: "gone" }),
    refused("stage"),
  );
  // Neither a stopped item nor another project's name may leave a plan or an assessment in this project.
  const stopped = { ...f.request, itemId: "stopped", requestId: "stopped" };
  assert.ok(validateStageRequest(stopped));
  await assert.rejects(gate["gate.planShip.v1"](stopped), refused("stage"));
  const elsewhere = "50000000-0000-4000-8000-000000000005";
  assert.ok(validateProjectId(elsewhere));
  const foreign = { ...f.request, projectId: elsewhere, requestId: "foreign" };
  await assert.rejects(gate["gate.planShip.v1"](foreign), refused("projectId"));
  const named = { scope: { ...proposal.scope, projectId: elsewhere }, operationKey: proposal.operationKey };
  await assert.rejects(gate["gate.assess.v1"]({ gateKind: "ship", ...named }), refused("projectId"));
  await assert.rejects(
    gate["gate.recordAccepted.v1"]({ ...named, approvalId, mergeStepId: f.mergeStepId }),
    refused("projectId"),
  );
  // A stored record that no longer decodes stays that way, so the workflow must not retry.
  await keepShipRecord(f.service, "plan", "corrupt", async () => ({ body: {} }));
  await assert.rejects(gate["gate.planShip.v1"]({ ...f.request, requestId: "corrupt" }), refused("stored_plan"));
  f.after.body = {};
  await assert.rejects(f.assess(), refused("stored_operation"));
  delete f.after.body;
  assert.deepEqual(await f.assess(), f.verdict);
  await f.approve();

  await asOperator(
    `insert into public.stage_turns
    select $1,$2,'pass','delivery',coalesce(max(sequence),0)+1,false,true,now(),'claim',now(),null from public.stage_turns`,
    [f.request.projectId, "shipped"],
  );
  const holdsTurn = async () => (await listStageTurns(f.service, "delivery")).some((t) => t.itemId === "shipped");

  // The reservation already owns the push, even while the host still shows no branch.
  const publish = (requestId: string) => gate["gate.planPublication.v1"]({ ...f.request, requestId });
  assert.equal((await publish("before-reservation")).variant, "planned");
  f.after.commit = async () => {
    assert.equal((await f.operation()).state, "in_progress");
    assert.deepEqual(await publish("during-reservation"), { variant: "not_now" });
  };
  assert.equal((await f.dispatch("push")).receiptState, "observed");
  await f.probe("push", "observed");
  await assert.rejects(broker["effect.propose.v1"](proposal), refused("operation_already_started"));

  // The pull request was opened, but the answer got lost. Only the probe's stored evidence settles the use.
  assert.equal((await f.dispatch("pr")).receiptState, "uncertain");
  const probeEvidenceRef = await f.probe("pr", "reconciling");
  const settle = { variant: "probe", operationId, stepId: "pr", scope: proposal.scope, reconcileAttempt: 1 } as const;
  await assert.rejects(
    broker["effect.reconcile.v1"]({ ...settle, probeEvidenceRef: "invented" }),
    refused("probe_evidence_mismatch"),
  );
  const settled = await broker["effect.reconcile.v1"]({ ...settle, probeEvidenceRef });
  assert.equal(settled.receiptState, "verified");

  // The PR is now known, but this operation already owns the merge.
  f.after.published = true;
  const again = await gate["gate.planShip.v1"]({ ...f.request, requestId: "after-pr" });
  assert.deepEqual(again.proposal, { ...proposal, commandId: again.proposal.commandId });
  const pinned = await f.gateStore.readGate({
    gateKind: "ship",
    scope: proposal.scope,
    operationKey: proposal.operationKey,
  });
  assert.equal(pinned?.source.openPr, null);
  assert.deepEqual(pinned?.operation?.proposal, proposal);

  assert.equal((await f.dispatch("merge")).receiptState, "observed");
  const { scope, operationKey } = proposal;
  const acceptance = { scope, operationKey, approvalId, mergeStepId: f.mergeStepId };
  const accept = () => gate["gate.recordAccepted.v1"](acceptance);
  await assert.rejects(accept(), refused("operation"));
  await f.probe("merge", "observed");
  assert.deepEqual(f.sent, ["push", "pr", "merge"]);
  assert.equal((await readApproval(f.service, approvalId))?.state.tag, "consumed");
  assert.equal(await holdsTurn(), true);
  const revision = await accept();
  // The next delivery doesn't wait for this one's checks on the target branch.
  assert.equal(await holdsTurn(), false);
  assert.equal(revision.target.revision, merged);
  assert.equal(revision.integrityDecisionRef, approvalId);
  assert.deepEqual(revision.approver, owner.actor);
  assert.deepEqual(await accept(), revision);

  // The workflow knows only the reference. Another item naming it must not pass as merged.
  const { projectId, itemId, traversalId } = f.request;
  const verification = { projectId, itemId, traversalId, revisionRef: revision.revisionRef };
  assert.deepEqual(await gate["gate.verifyMain.v1"](verification), { variant: "passed" });
  const replay = shipActivities(f.gateStore, f.host);
  assert.deepEqual(await replay["gate.verifyMain.v1"](verification), { variant: "passed" });
  const isAccepted = acceptedLookup(f.service);
  const shipped = { ...f.request, acceptedRevisionRef: revision.revisionRef };
  assert.equal(await isAccepted(shipped), true);
  const another = "withdrawn";
  assert.ok(validateItemId(another));
  await assert.rejects(replay["gate.verifyMain.v1"]({ ...verification, itemId: another }), { code: "invalid_request" });
  for (const other of [
    { itemId: another },
    { traversalId: "earlier" },
    { projectId: elsewhere },
    { acceptedRevisionRef: "unknown" },
  ])
    assert.equal(await isAccepted({ ...shipped, ...other }), false, JSON.stringify(other));
  // An outage says nothing about the acceptance, so the caller tries again.
  f.ready.open = false;
  await assert.rejects(isAccepted(shipped), { code: "unavailable", final: false });
  f.ready.open = true;

  const revisionDigest = digest("corrupt");
  await keepShipRecord(f.service, "accepted", revisionDigest, async () => ({ body: {} }));
  await assert.rejects(
    f.gateStore.recordAccepted(acceptance, { ...revision, revisionDigest }),
    refused("stored_revision"),
  );
});

/** The owner cancels. The item is stopping from here on, and its approvals are closed. */
async function cancel(
  { desk, service, approvalId }: Awaited<ReturnType<typeof factory>>,
  item: string,
  cause = "item_cancelled",
) {
  const itemId: string = item;
  assert.ok(validateItemId(itemId));
  let commandKey: string | undefined;
  await acceptCommand(
    desk,
    {
      commandId: `cancel-${itemId}`,
      operationName: "CancelWork",
      target: itemId,
      preconditions: {},
      payload: {},
      originalSchemaId: "urn:factory:work:CancelWork:1",
      causation: { variant: "root", correlationId: `cancel-${itemId}` },
      servingBuild: "test",
    },
    (key) => {
      commandKey = key;
      return {
        contract: "urn:factory:pipeline:OwnerCommand:1",
        payload: { variant: "cancel", commandKey: key, projectId, itemId, reasonRef: "owner_cancelled" },
      };
    },
  );
  assert.ok(validateId(commandKey));
  const pipeline = pipelineActivities({
    context: service,
    producer: control,
    servingBuild: "test",
    closeApprovals: (id) => closeItemApprovals(service, id),
  });
  await pipeline["pipeline.recordTransition.v1"]({
    projectId: service.projectId,
    itemId,
    workflowId: `wi/${itemId}`,
    effectSeq: 1,
    fromState: "running",
    toState: "stopping",
    expectedRevision: 1,
    commandKey,
  });
  const { state } = (await readApproval(service, approvalId)) ?? {};
  assert.ok(state?.tag === "voided" && state.cause === cause);
  return { pipeline, commandKey, itemId };
}

async function shipToMerge(f: Awaited<ReturnType<typeof factory>>) {
  await f.approve();
  await f.dispatch("push");
  await f.probe("push", "observed");
  await f.dispatch("pr");
  await settle(f, "pr");
  const { scope, operationKey } = f.proposal;
  return () =>
    f.gate["gate.recordAccepted.v1"]({ scope, operationKey, approvalId: f.approvalId, mergeStepId: f.mergeStepId });
}

test("the approved merge survives releasing questions but a different tool invalidates it", async (t) => {
  // Each commit is accepted once in this database, and an earlier test accepted the usual one.
  const commit = "c".repeat(40);
  for (const item of ["questions-only", "changed-tools"]) {
    const machineId = `machine-${item}`;
    const tools = ["pipeline_ask"];
    const f = await factory(t, item, commit, undefined, (layers) =>
      resolveTestSettings({
        ...layers,
        project: { revision: 1, values: { "session.tools": tools, "policy.hard_deny": ["tool:pipeline_ask"] } },
      }),
    );
    const accept = await shipToMerge(f);
    const changed = item === "changed-tools";
    await recordSnapshot(
      f.service,
      {
        workflowId: machineId,
        effectSeq: 2,
        machineId,
        resolvedAt: checkedAt,
        labels,
        provenanceRef: "project-change",
      },
      { scope: { projectId: f.service.projectId }, applyPoint: "new_items" },
      (layers) =>
        resolveTestSettings({
          ...layers,
          project: {
            revision: 2,
            values: { "session.tools": changed ? [...tools, "other"] : tools, "policy.hard_deny": [] },
          },
        }),
    );
    const response = await f.dispatch("merge");
    if (changed) {
      assert.equal(response.receiptState, "denied");
      assert.equal((await readApproval(f.service, f.approvalId))?.state.tag, "voided");
    } else {
      assert.equal(response.receiptState, "uncertain");
      await settle(f, "merge");
      assert.equal((await accept()).target.revision, commit);
    }
  }
});

/** Proves a step whose answer got lost. */
async function settle(f: Awaited<ReturnType<typeof factory>>, stepId: string, operationId = f.operationId) {
  const probeEvidenceRef = await f.probe(stepId, "reconciling", operationId);
  const { proposal } = f;
  const settled = await f.broker["effect.reconcile.v1"]({
    ...{ variant: "probe", operationId, stepId, scope: proposal.scope, reconcileAttempt: 1, probeEvidenceRef },
  });
  assert.equal(settled.receiptState, "verified");
}

// Storage releases the use against the original allowed check, even though a later read ends the operation.
test("a late failed check and the released merge use are stored together", async (t) => {
  const f = await factory(t, "red");
  await shipToMerge(f);
  const { liveFacts, getChecks } = f.host;
  let red = true;
  const checks = {
    headSha: head,
    overall: "failed",
    entries: [{ name: "test", kind: "check_run", status: "completed", conclusion: "failure", checkRunId: 42 }],
  } as const;
  f.host.getChecks = async (repo, sha) => (sha === head && red ? { ok: true, value: checks } : getChecks(repo, sha));
  f.host.liveFacts = async (target) => {
    const read = await liveFacts(target);
    if (!read.ok || !red) return read;
    return {
      ok: true,
      value: { ...read.value, checkedAtMs: Date.now() + f.after.waited, checks_on_head: { status: "known", checks } },
    };
  };
  assert.equal((await f.dispatch("merge")).receiptState, "proposed");
  red = false;
  f.after.waited = 31 * 60_000;
  f.host.mergePr = async () => {
    red = true;
    return {
      ok: false,
      error: { kind: "precondition_failed", reason: "host_refused_merge", expected: "green", actual: "failed" },
    };
  };
  const denied = await f.dispatch("merge");
  assert.equal(denied.receiptState, "denied");
  assert.ok(denied.authStateRef);
  const key = {
    ...f.request,
    operationId: f.operationId,
    approvalId: f.approvalId,
    dispatchAttemptId: denied.authStateRef,
  };
  await f.brokerStore.transaction(f.operationId, async (tx) => {
    const grant = await tx.lockApproval(f.approvalId);
    assert.deepEqual(grant?.rows.map((row) => row.state).sort(), ["consumed", "consumed", "released"]);
    assert.equal(readFailedMerge(tx.operation, key)?.checks.entries[0]?.checkRunId, 42);
  });
});

// Why: the workflow stores the end of its wait with the item, and only the broker can hold a late ask to it.
test("a merge is not sent after the end that is stored with its item", async (t) => {
  const f = await factory(t, "too-late");
  await shipToMerge(f);
  const pipeline = pipelineActivities({
    context: f.service,
    producer: control,
    servingBuild: "test",
    closeApprovals: (id) => closeItemApprovals(f.service, id),
  });
  const wait = (effectSeq: number, ciWaitUntil?: string) =>
    pipeline["pipeline.recordTransition.v1"]({
      projectId: f.service.projectId,
      itemId: f.request.itemId,
      workflowId: `wi/${f.request.itemId}`,
      effectSeq,
      fromState: "running",
      toState: "running",
      expectedRevision: effectSeq,
      causation: { variant: "root", correlationId: "wait" },
      ...(ciWaitUntil !== undefined && { ciWaitUntil }),
    });
  const sent = f.sent.length;
  await wait(1, new Date(Date.now() - 1000).toISOString());
  assert.equal((await f.dispatch("merge")).receiptState, "proposed");
  assert.equal(f.sent.length, sent);
  await wait(2, new Date(Date.now() + 3_600_000).toISOString());
  assert.equal((await f.dispatch("merge")).receiptState, "observed");
});

// A worker may take over proof for an ended ticket, but it cannot decide for the owner or dispatch another merge.
async function abandonedMerge(t: TestContext) {
  for (const item of ["recheck-merge", "absent-merge", "early-absence", "first-owner", "recover-merge"]) {
    const f = await factory(t, item, merged);
    const queue = (id: string) =>
      asOperator(
        `insert into public.stage_turns
      select $1,$2,'pass','delivery',coalesce(max(sequence),0)+1,false,true,now(),null,null,null from public.stage_turns`,
        [projectId, id],
      );
    const claim = (itemId: string) => takeStageTurn(f.service, { itemId, traversalId: "pass", claimId: "ship" });
    await queue(item);
    assert.equal(await claim(item), "granted");
    await shipToMerge(f);
    assert.equal((await f.dispatch("merge")).receiptState, "uncertain");
    await assert.rejects(f.recover(), /item_not_ended/);
    if (item === "recover-merge") {
      await queue("waiting-merge");
      assert.equal(await claim("waiting-merge"), "waiting");
    }
    const { pipeline, commandKey, itemId } = await cancel(f, item);
    await pipeline["pipeline.recordTransition.v1"]({
      projectId: f.service.projectId,
      itemId,
      workflowId: `wi/${item}`,
      effectSeq: 2,
      fromState: "stopping",
      toState: "cancelled",
      expectedRevision: 2,
      commandKey,
    });
    const sweep = () =>
      recoverStageTurns(f.service, {
        signal: new AbortController().signal,
        inspect: async (w) =>
          w.kind === "work_item" && w.itemId === "waiting-merge" ? { state: "open" } : { state: "closed", runs: [] },
        report: (line) => assert.fail(line),
        clean: async () => assert.fail("delivery does not occupy a host"),
        probe: async (id) => {
          if (id === f.operationId) await f.recover();
        },
      });
    const held = async () => (await listStageTurns(f.service, "delivery")).some((t) => t.itemId === item && t.held);
    assert.ok(await held());
    const match = f.host.probeMerge;
    const absent = item !== "recover-merge" && item !== "recheck-merge";
    if (item === "early-absence" || item === "first-owner") {
      f.after.waited = 6 * MINUTE;
      if (item === "early-absence") {
        f.host.probeMerge = unmerged;
        assert.equal(await f.recover(), "needs_owner");
        // A late match contradicts the earlier absence.
        f.host.probeMerge = match;
        assert.equal(await f.recover(f.desk), "needs_owner");
        // Also when the connector no longer takes an absence as proof.
        const { manifest } = f.host;
        f.host.manifest = () => manifest().map((effect) => ({ ...effect, absenceAuthoritativeAfter: "never" }));
        assert.equal(await f.recover(f.desk), "needs_owner");
        f.host.manifest = manifest;
      }
      f.host.probeMerge = unmerged;
      const spies = (["probeRef", "probePr"] as const).map((name) => t.mock.method(f.host, name));
      assert.equal(await f.recover(f.desk), "settled");
      for (const spy of spies) assert.equal(spy.mock.callCount(), 0);
    } else if (item !== "recover-merge") {
      f.host.probeMerge = async () => {
        throw new Error("offline");
      };
      await sweep();
      assert.ok(await held());
      f.after.waited = 2 * 60 * 60_000;
      assert.equal(await f.recover(), "needs_owner");
      assert.equal(await f.recover(f.desk), "needs_owner");
      f.host.probeMerge = absent ? unmerged : match;
      assert.equal(await f.recover(), "needs_owner");
      assert.equal(await f.recover(f.desk), "settled");
    }
    if (item === "recover-merge") assert.equal(await claim("waiting-merge"), "waiting");
    await sweep();
    assert.equal(await held(), false);
    if (item === "recover-merge") assert.equal(await claim("waiting-merge"), "granted");
    assert.equal(await f.recover(), "settled");
    assert.equal((await f.operation()).state, absent ? "abandoned" : "complete");
    const uses = await asOperator(
      "select state from public.step_invocations where operation_id=$1 and step_id='merge'",
      [f.operationId],
    );
    assert.deepEqual(uses, [{ state: absent ? "released" : "consumed" }]);
    assert.deepEqual(f.sent, ["push", "pr", "merge"]);
  }
}

// Why: an update of a pull request can't be proved absent. After a refusal the ended ticket would keep its turn for ever.
test("the owner can end a ticket whose last write was refused and can't be proved absent", async (t) => {
  const item = "refused-write";
  const f = await factory(t, item);
  await f.approve();
  await f.dispatch("push");
  await f.probe("push", "observed");
  const { manifest } = f.host;
  f.host.manifest = () => manifest().map((effect) => ({ ...effect, absenceAuthoritativeAfter: "never" }));
  f.host.openPr = async () => ({
    ok: false,
    error: { kind: "precondition_failed", expected: "open", actual: "closed" },
  });
  assert.equal((await f.dispatch("pr")).receiptState, "denied");
  const { pipeline, commandKey, itemId } = await cancel(f, item);
  await pipeline["pipeline.recordTransition.v1"]({
    projectId: f.service.projectId,
    itemId,
    workflowId: `wi/${item}`,
    effectSeq: 2,
    fromState: "stopping",
    toState: "cancelled",
    expectedRevision: 2,
    commandKey,
  });
  assert.equal(await f.recover(), "needs_owner");
  assert.equal(await f.recover(f.desk), "settled");
  assert.deepEqual(f.sent, ["push"]);
});

// Why: two calls got no answer and were judged absent. The refusal of the third says nothing about them.
test("a refused last attempt does not hide an earlier merge that landed late", async (t) => {
  const f = await factory(t, "refused-last", merged);
  await shipToMerge(f);
  const { probeMerge, mergePr } = f.host;
  f.host.probeMerge = unmerged;
  const calls: Parameters<typeof mergePr>[0][] = [];
  f.host.mergePr = async (input) => {
    calls.push(input);
    throw new Error("connection reset");
  };
  for (const _ of [1, 2]) {
    assert.equal((await f.dispatch("merge")).receiptState, "uncertain");
    f.after.waited += 6 * MINUTE;
    const { operationId, proposal } = f;
    await f.broker["effect.probe.v1"]({ operationId, stepId: "merge", scope: proposal.scope, from: "reconciling" });
  }
  f.host.mergePr = async () => ({
    ok: false,
    error: { kind: "precondition_failed", expected: "open", actual: "closed" },
  });
  assert.equal((await f.dispatch("merge")).receiptState, "denied");
  const { pipeline, commandKey, itemId } = await cancel(f, "refused-last");
  await pipeline["pipeline.recordTransition.v1"]({
    projectId: f.service.projectId,
    itemId,
    workflowId: "wi/refused-last",
    effectSeq: 2,
    fromState: "stopping",
    toState: "cancelled",
    expectedRevision: 2,
    commandKey,
  });
  assert.equal(await f.recover(), "needs_owner");
  f.host.probeMerge = async () => {
    throw new Error("offline");
  };
  assert.equal(await f.recover(f.desk), "needs_owner");
  // The first call lands now, so the owner's answer records the merge.
  const [first] = calls;
  assert.ok(first);
  await assert.rejects(mergePr(first), /connection reset/);
  f.host.probeMerge = probeMerge;
  assert.equal(await f.recover(f.desk), "settled");
  const steps = await asOperator(
    "select receipt->>'tag' as tag from public.steps where operation_id=$1 and step_id='merge'",
    [f.operationId],
  );
  assert.deepEqual(steps, [{ tag: "verified" }]);
});

/** Cancels the item and lets its workflow end. */
async function endCancelled(f: Awaited<ReturnType<typeof factory>>, item: string, cause?: string) {
  const { pipeline, commandKey, itemId } = await cancel(f, item, cause);
  await pipeline["pipeline.recordTransition.v1"]({
    projectId: f.service.projectId,
    itemId,
    workflowId: `wi/${item}`,
    effectSeq: 2,
    fromState: "stopping",
    toState: "cancelled",
    expectedRevision: 2,
    commandKey,
  });
}

/** Reads the item's branch with this commit on it. */
const branchAt =
  (item: string, commit: string): BrokerDependencies["host"]["probeRef"] =>
  async () => {
    const targetId = `refs/heads/factory/${item}`;
    const evidence = { probe: "ref_equals_sha", branch: `factory/${item}`, headSha: commit, observedAtMs: at } as const;
    if (commit === head) return { ok: true, result: { variant: "present_matching", targetId, evidence } };
    const difference = {
      summary: "moved",
      mismatches: [{ field: "headSha", expected: head, actual: commit }],
    } as const;
    return { ok: true, result: { variant: "present_conflicting", targetId, evidence, difference } };
  };

/**
 * A push without an answer that a probe judged absent, on a ticket that was cancelled afterwards. With `revoked` the owner
 * took the approval back before that. With `denied` a rule refused the next attempt, with `forbidden` the code host did.
 */
async function givenUp(t: TestContext, item: string, no?: "revoked" | "denied" | "forbidden") {
  const f = await unsent(t, item, "push");
  f.after.waited = 6 * MINUTE;
  await f.look();
  if (no === "revoked") await f.atDesk(async ({ area }) => ({ result: await area.close(f.approvalId, "revoked") }));
  if (no === "denied") f.after.access = "acl_deny";
  if (no === "forbidden")
    f.host.pushBranch = async () => ({ ok: false, error: { kind: "permission_denied", reason: "rule" } });
  if (no) assert.equal((await f.dispatch("push")).receiptState, "denied");
  await endCancelled(f, item, no === "revoked" ? no : "item_cancelled");
  const directory = openDirectory({
    host: "127.0.0.1",
    port: Number(process.env.POSTGRES_PORT),
    database: "factory",
    password: { revealText: () => process.env.FACTORY_MIGRATOR_PASSWORD ?? "" },
    max: 1,
    ready: { open: true },
  });
  t.after(() => directory.close());
  // Only the owner of the installation may look at what blocks an archive.
  await asOperator(
    `insert into public.project_grants select principal_id,'00000000-0000-4000-8000-000000000000',grant_kind,state,revision
     from public.project_grants where target_project_id=$1 and grant_kind=1 on conflict do nothing`,
    [projectId],
  );
  /** Whether this operation keeps the project from being archived. */
  const blocks = async () => {
    const { blockers } = await directory.archivePreview({ projectId: f.service.projectId, owner: owner.actor });
    return blockers.some(({ kind, id }) => kind === "operation" && id === f.operationId);
  };
  const shows = (commit: string) => {
    f.host.probeRef = branchAt(item, commit);
  };
  const step = async () => {
    const [row] = await asOperator(
      `select s.receipt->>'tag' as tag,s.receipt->>'applied' as applied,o.body->'pushAnswer' as answer
       from public.steps s join public.operations o using(project_id,operation_id) where operation_id=$1 and step_id='push'`,
      [f.operationId],
    );
    return row;
  };
  return { ...f, absent: f.host.probeRef, blocks, shows, step };
}
const foreign = "9".repeat(40);

// Why: such a push kept its project from ever being archived, because nobody could say anything about it.
test("the owner can accept the approved push that landed after it was given up", async (t) => {
  const f = await givenUp(t, "found-approved");
  assert.equal(await f.recover(f.desk), "settled");
  assert.equal(await f.blocks(), false);
  assert.equal(await f.answer("by-hand", head), "nothing_to_answer");
  f.shows(head);
  const before = await f.observations();
  assert.equal(await f.recover(f.desk), "needs_owner");
  assert.equal(await f.observations(), before + 1);
  assert.equal(await f.blocks(), true);
  assert.deepEqual(await f.found(), {
    repository: "org/repo",
    branch: "factory/found-approved",
    commit: head,
    planned: head,
    acceptable: true,
  });
  await assert.rejects(f.answer("accept", head, f.service), /owner_required/);
  // Finding it must not hold up the deliveries of other tickets.
  assert.partialDeepStrictEqual(await f.step(), { tag: "proposed", answer: null });

  assert.equal(await f.answer("accept", head), "settled");
  const stored = await f.step();
  const answer = { answer: "accept", commit: head, owner: owner.actor };
  assert.partialDeepStrictEqual(stored, { tag: "verified", applied: "unknown", answer });
  assert.ok(Math.abs(Date.parse(Object(stored?.answer).at) - Date.now() - f.after.waited) < MINUTE);
  assert.equal(await f.blocks(), false);
  // A repeat changes nothing, whatever the branch shows by now.
  f.shows(foreign);
  assert.equal(await f.answer("accept", head), "settled");
  assert.equal(await f.answer("by-hand", head), "already_answered");
  assert.deepEqual(await f.step(), stored);
  assert.deepEqual(f.sent, []);
});

test("of two answers at once only one is stored", async (t) => {
  const f = await givenUp(t, "found-twice");
  f.shows(head);
  await f.recover(f.desk);
  const both = await Promise.all([f.answer("accept", head), f.answer("by-hand", head)]);
  assert.deepEqual(both.toSorted(), ["already_answered", "settled"]);
  const [tag, answer] = both[0] === "settled" ? ["verified", "accept"] : ["abandoned", "by-hand"];
  assert.partialDeepStrictEqual(await f.step(), { tag, answer: { answer } });
});

// Why: here no budget is left, so the step itself waits for the owner. A plain recheck adopted such a push unasked.
test("a recheck doesn't adopt a found push whose approval was taken back", async (t) => {
  const item = "found-late";
  const f = await unsent(t, item, "push");
  f.after.waited = 3 * 60 * MINUTE;
  await f.look();
  await f.atDesk(async ({ area }) => ({ result: await area.close(f.approvalId, "revoked") }));
  await endCancelled(f, item, "revoked");
  f.host.probeRef = branchAt(item, head);
  assert.equal(await f.recover(f.desk), "needs_owner");
  assert.equal(await f.answer("accept", head), "not_approved");
  assert.equal(await f.answer("by-hand", head), "settled");
});

// Why: accepting must never let a commit through that nobody approved.
test("another commit than the approved one can only be dealt with by hand", async (t) => {
  const f = await givenUp(t, "found-other");
  f.shows(foreign);
  assert.equal(await f.recover(f.desk), "needs_owner");
  assert.partialDeepStrictEqual(await f.found(), { commit: foreign, planned: head, acceptable: false });
  assert.equal(await f.answer("accept", foreign), "not_approved");
  assert.equal(await f.answer("accept", head), "changed");
  // The branch moves between the look and the answer.
  f.shows("8".repeat(40));
  assert.equal(await f.answer("by-hand", foreign), "changed");
  // What was shown last counts, so the owner has to look again first.
  f.shows(foreign);
  assert.equal(await f.answer("by-hand", foreign), "changed");
  assert.equal(await f.recover(f.desk), "needs_owner");
  assert.partialDeepStrictEqual(await f.step(), { tag: "proposed", answer: null });
  assert.equal(await f.answer("by-hand", foreign), "settled");
  assert.partialDeepStrictEqual(await f.step(), { tag: "abandoned", applied: "unknown", answer: { commit: foreign } });
  assert.equal(await f.blocks(), false);
  assert.equal(await f.recover(f.desk), "settled");
});

test("a found push whose branch is gone or can't be read is never accepted", async (t) => {
  const f = await givenUp(t, "found-gone");
  f.shows(head);
  assert.equal(await f.recover(f.desk), "needs_owner");
  f.host.probeRef = async () => {
    throw new Error("offline");
  };
  for (const word of ["accept", "by-hand"] as const) assert.equal(await f.answer(word, head), "unreadable");
  assert.equal(await f.blocks(), true);
  // The answer is about the commit that was shown, so another one has to be shown first.
  f.shows(foreign);
  assert.equal(await f.answer("by-hand", head), "changed");
  f.shows(head);
  assert.equal(await f.recover(f.desk), "needs_owner");
  f.host.probeRef = f.absent;
  assert.equal(await f.answer("accept", head), "changed");
  assert.partialDeepStrictEqual(await f.step(), { answer: null });
  f.shows(head);
  assert.equal(await f.recover(f.desk), "needs_owner");
  f.host.probeRef = f.absent;
  assert.equal(await f.answer("by-hand", head), "settled");
  assert.partialDeepStrictEqual(await f.step(), { tag: "abandoned", answer: { answer: "by-hand" } });
  assert.equal(await f.blocks(), false);
});

// Why: the commit of a plan is approved only while its approval stands and no rule spoke against it.
for (const [no, tag] of [
  ["revoked", "proposed"],
  ["denied", "denied"],
  ["forbidden", "proposed"],
] as const)
  test(`a found push whose approval was ${no} can only be dealt with by hand`, async (t) => {
    const f = await givenUp(t, `found-${no}`, no);
    f.shows(head);
    assert.equal(await f.recover(f.desk), "needs_owner");
    assert.partialDeepStrictEqual(await f.found(), { commit: head, planned: head, acceptable: false });
    assert.equal(await f.answer("accept", head), "not_approved");
    assert.partialDeepStrictEqual(await f.step(), { tag, answer: null });
    assert.equal(await f.answer("by-hand", head), "settled");
    assert.equal(await f.blocks(), false);
  });

// Why: here the use is still reserved and the ticket holds its turn. Both have to come free with the answer.
test("an answer about a push that was never given up spends its use and frees the turn", async (t) => {
  const item = "found-unsure";
  const f = await unsent(t, item, "push");
  await asOperator(
    `insert into public.stage_turns
    select $1,$2,'pass','delivery',coalesce(max(sequence),0)+1,false,true,now(),'claim',now(),null from public.stage_turns`,
    [projectId, item],
  );
  await endCancelled(f, item);
  f.host.probeRef = branchAt(item, foreign);
  const held = async () => (await listStageTurns(f.service, "delivery")).some((turn) => turn.itemId === item);
  const sweep = () =>
    recoverStageTurns(f.service, {
      signal: new AbortController().signal,
      // Earlier tests left turns of their own.
      inspect: async (w) =>
        w.kind === "work_item" && w.itemId === item ? { state: "closed", runs: [] } : { state: "open" },
      report: (line) => assert.fail(line),
      clean: async () => assert.fail("delivery does not occupy a host"),
      probe: async (id) => {
        if (id === f.operationId) assert.equal(await f.recover(), "needs_owner");
      },
    });
  // The worker may be stopped, so the owner's own look has to record the conflict as well.
  assert.equal(await f.recover(f.desk), "needs_owner");
  assert.partialDeepStrictEqual(await f.found(), { commit: foreign, acceptable: false });
  await sweep();
  assert.ok(await held());
  assert.equal(await f.answer("by-hand", foreign), "settled");
  assert.deepEqual(await f.uses(), ["consumed"]);
  await sweep();
  assert.equal(await held(), false);
});

// A moved base or closed pull request conflicts with the approval but proves the merge absent.
const unmerged = async () =>
  ({
    ok: true,
    result: {
      variant: "present_conflicting",
      targetId: "org/repo#7",
      evidence: { probe: "pr_merged_at_sha", merged: false, prNumber: 7, observedAtMs: at },
      difference: { summary: "closed", mismatches: [{ field: "merged", expected: "true", actual: "false" }] },
    },
  }) as const;

test("after a push, only a merge that may have landed keeps a failed ticket out of To Do", async (t) => {
  const pushed = await factory(t, "pushed");
  await shipToMerge(pushed);
  assert.deepEqual(pushed.sent, ["push", "pr"]);
  const lost = await factory(t, "lost-merge", merged);
  await shipToMerge(lost);
  assert.equal((await lost.dispatch("merge")).receiptState, "uncertain");
  await asOperator(
    `with ended as (
       update public.items_projection set status='failed' where project_id=$1 and item_id in ('pushed','lost-merge')
       returning project_id,item_id,work_type
     )
     insert into public.intakes select project_id,item_id,'tracker',item_id,1,item_id,work_type,
       '{"disposition":"admitted"}','{"tracker":{"teamId":"team","stateId":"working"}}','repo','base',now() from ended`,
    [projectId],
  );
  const updates = await trackerUpdates(pushed.service);
  assert.deepEqual(
    updates.map((u) => [u.itemId, u.desired]),
    [["pushed", "unstarted"]],
  );
});

// Why: the code is on the main branch. An item that ends as failed would hide that, and no later change could build on it.
test("a merge that was sent before the cancel is accepted once it is proved", async (t) => {
  const commit = "4".repeat(40);
  const f = await factory(t, "merged-late", commit);
  const accept = await shipToMerge(f);
  await f.dispatch("merge");
  await cancel(f, "merged-late");
  await assert.rejects(accept(), refused("operation"));
  await settle(f, "merge");
  const revision = await accept();
  assert.equal(revision.target.revision, commit);
  assert.equal(revision.integrityDecisionRef, f.approvalId);
  assert.deepEqual(revision.approver, owner.actor);
  assert.deepEqual(f.sent, ["push", "pr", "merge"]);
});

// Why: the exception for a sent merge must not let one through that the owner stopped in time.
test("a merge that was not sent before the cancel is neither sent nor accepted", async (t) => {
  const f = await factory(t, "never-merged");
  const accept = await shipToMerge(f);
  await cancel(f, "never-merged");
  assert.equal((await f.dispatch("merge")).receiptState, "denied");
  await assert.rejects(f.probe("merge", "reconciling"));
  await assert.rejects(accept(), refused("operation"));
  assert.deepEqual(f.sent, ["push", "pr"]);
});

// Why: whoever takes an approval back wants to decide again. The change must not end there, or wait for nobody.
test("a change whose approval was taken back before its first step is asked about again and then ships", async (t) => {
  const f = await factory(t, "asked-again");
  await f.approve();
  const { scopeDigest } = f.verdict.approvalScope;
  await f.atDesk(async ({ area }) => ({ result: await area.withdraw(f.approvalId, scopeDigest) }));
  // The workflow has not heard of it yet and asks for the step.
  const { receiptState, recoveryRef } = await f.dispatch("push");
  assert.deepEqual([receiptState, recoveryRef], ["denied", "approval_withdrawn"]);
  assert.deepEqual(f.sent, []);

  assert.deepEqual(await f.gate["gate.planPublication.v1"](f.request), { variant: "not_now" });
  const planned = await f.gate["gate.planShip.v1"]({ ...f.request, requestId: "plan-asked-again-2" });
  assert.equal(planned.proposal.operationKey, f.proposal.operationKey);
  assert.equal((await f.broker["effect.propose.v1"](planned.proposal)).operationId, f.operationId);
  const next = await f.assess(f.approvalId);
  assert.ok(next.variant === "owner_required", JSON.stringify(next));
  assert.notEqual(next.approvalScope.approvalId, f.approvalId);
  // No program may answer this one: the owner said no to the same change before.
  const { body } = (await readTogether(f.service, (read) => read.shipRecord("assessment", next.assessmentRef))) ?? {};
  assert.match(JSON.stringify(Object(body).mark), /"rule":"taken_back"/);

  await f.approve(next);
  assert.equal((await f.dispatch("push")).receiptState, "denied");
  assert.deepEqual(f.sent, []);
  assert.equal((await f.dispatch("push", next)).receiptState, "observed");
  assert.deepEqual(f.sent, ["push"]);
});

// Why: the owner wrote what should be different, so only they can say whether the next version does it. A pass after
// that has no approval before it that could carry their no on.
test("once the owner sent a change back, every later version of the ticket waits for them", async (t) => {
  const f = await factory(t, "corrected");
  const { scope: where, operationKey } = f.proposal;
  const asked = async () =>
    (await f.gateStore.readGate({ gateKind: "ship", scope: where, operationKey }))?.critical?.sentBack;
  assert.equal(await asked(), false);
  await keepShipRecord(f.service, "sent_back", "sent-back-before", async () => ({
    body: { approvalId: "sent-back-before", citationRef: "note", number: 1 },
    subjectId: "corrected",
  }));
  assert.equal(await asked(), true);
});

// The second failure must not hide edits made after the first. No comparison is different from an empty one.
test("the gate requires a comparison with the first failed head across two automatic returns", async (t) => {
  const f = await factory(t, "twice");
  const first = "4".repeat(40);
  for (const [index, headRevision] of [first, "5".repeat(40)].entries()) {
    const approvalId = `attempt-${index}`;
    await keepShipRecord(f.service, "automatic_return", approvalId, async () => ({
      subjectId: f.request.itemId,
      body: { ...f.request, approvalId, number: index + 1, baseRevision: base, headRevision },
    }));
  }
  const result = await f.assess();
  assert.equal(result.variant, "owner_required");
  const stored = await readTogether(f.service, (read) => read.shipRecord("assessment", result.assessmentRef));
  const body = stored?.body;
  assert.ok(typeof body === "object" && body && "mark" in body && validateCriticalMark(body.mark));
  const [hit] = body.mark.hits;
  assert.equal(hit?.rule, "changed_after_red_check");
  assert.ok(hit.reason.includes(first));
  f.comparison.available = false;
  assert.equal((await f.assess()).variant, "failed");
});

// The owner withdraws after the use was reserved and before the call. Nothing may leave, and the reason stays readable.
test("a void between the reservation and the call stops the send", async (t) => {
  const f = await factory(t, "withdrawn");
  await f.approve();
  f.after.commit = () => f.atDesk(async ({ area }) => ({ result: await area.close(f.approvalId, "revoked") }));
  assert.equal((await f.dispatch("push")).receiptState, "denied");
  assert.deepEqual(f.sent, []);
  const approval = await readApproval(f.service, f.approvalId);
  assert.ok(approval?.state.tag === "voided" && approval.voidedAt !== null);
  assert.equal(approval.state.cause, "revoked");
  // The next assessment of the same change has to know that the owner took it back, and the first one could not.
  const { scope: where, operationKey } = f.proposal;
  const taken = async (before?: string) => {
    const input = { gateKind: "ship" as const, scope: where, operationKey };
    const read = await f.gateStore.readGate(before === undefined ? input : { ...input, previousApprovalId: before });
    return read?.critical?.takenBack;
  };
  assert.deepEqual([await taken(), await taken(f.approvalId), await taken("approval-gone")], [false, true, "unknown"]);
  assert.equal((await f.operation()).state, "refused");
  assert.equal((await f.dispatch("push")).receiptState, "denied");
  assert.deepEqual(f.sent, []);

  // The use came back unspent.
  await f.brokerStore.transaction(f.operationId, async (tx) => {
    const grant = await tx.lockApproval(f.approvalId);
    assert.deepEqual(
      grant?.rows.map((row) => row.state),
      ["released"],
    );
  });

  // Only storage can tell that a proposal names another project. The workflow must not retry it.
  const elsewhere = "50000000-0000-4000-8000-000000000005";
  assert.ok(validateProjectId(elsewhere));
  const scope = { ...f.proposal.scope, projectId: elsewhere };
  const foreign = f.broker["effect.propose.v1"]({ ...f.proposal, operationKey: "another", scope });
  await assert.rejects(foreign, refused("invalid_request"));
});

const MINUTE = 60_000;

/** Ships up to the step. Its worker then dies after the use was reserved and before the call, and another one asks. */
async function unsent(t: TestContext, itemId: string, stepId: "push" | "pr" | "merge") {
  const f = await factory(t, itemId);
  const { scope } = f.proposal;
  const { operationId } = f;
  const settle = async (step: string) => {
    const probeEvidenceRef = await f.probe(step, "reconciling");
    const by = { variant: "probe", operationId, stepId: step, scope, reconcileAttempt: 1, probeEvidenceRef } as const;
    assert.equal((await f.broker["effect.reconcile.v1"](by)).receiptState, "verified");
  };
  await f.approve();
  for (const before of (["push", "pr"] as const).slice(0, ["push", "pr", "merge"].indexOf(stepId))) {
    await f.dispatch(before);
    if (before === "push") await f.probe(before, "observed");
    else await settle(before);
  }
  const sent = [...f.sent];
  f.after.commit = () => Promise.reject(new Error("killed"));
  await assert.rejects(f.dispatch(stepId), /killed/);
  const look = () => f.broker["effect.probe.v1"]({ operationId, stepId, scope, from: "reconciling" });
  const uses = () =>
    f.brokerStore.transaction(operationId, async (tx) =>
      (await tx.lockApproval(f.approvalId))?.rows.map(({ state }) => state).sort(),
    );
  return { ...f, look, before: sent, settle, uses };
}
const spent = (count: number) => Array.from({ length: count }, () => "consumed");

// Nothing left the worker, so the host has nothing to find. Only stored rows can tell that from a lost answer: the use
// stays reserved until the connector's time is over, and then the step is sent once under the same approval.
for (const [stepId, before] of [
  ["push", 0],
  ["pr", 1],
  ["merge", 2],
] as const) {
  test(`a worker that dies before the ${stepId} call leaves a step that is sent once`, async (t) => {
    const f = await unsent(t, `unsent-${stepId}`, stepId);
    const early = await f.look();
    assert.ok("variant" in early && early.variant === "absent" && !early.authoritative);
    assert.deepEqual(await f.uses(), [...spent(before), "reserved"]);
    f.after.waited = 5 * MINUTE;
    const proof = await f.look();
    assert.ok("variant" in proof && proof.variant === "absent" && proof.authoritative);
    assert.deepEqual(await f.look(), proof);
    assert.deepEqual(await f.uses(), [...spent(before), "released"]);
    assert.deepEqual(f.sent, f.before);
    await f.dispatch(stepId);
    if (stepId === "pr") await f.settle(stepId);
    else await f.probe(stepId, "observed");
    assert.deepEqual(f.sent, [...f.before, stepId]);
    assert.deepEqual(await f.uses(), spent(before + 1));
  });
}

// Git can go on without its worker and land after the proof. The lease lets no second push through, and the approved
// commit is then adopted under the same approval.
test("a push that lands between the proof and the second push is adopted", async (t) => {
  const f = await unsent(t, "push-landed", "push");
  f.after.waited = 5 * MINUTE;
  await f.look();
  assert.deepEqual(await f.uses(), ["released"]);
  f.after.commit = async () => f.landPush();
  assert.equal((await f.dispatch("push")).receiptState, "uncertain");
  await f.settle("push");
  assert.deepEqual(f.sent, []);
  assert.deepEqual(await f.uses(), ["consumed"]);
  // Even a verified pull request cannot make the worker give up a push found late.
  await f.dispatch("pr");
  await f.settle("pr");
  await endCancelled(f, "push-landed");
  assert.equal(await f.recover(), "needs_owner");
});

// A request that lands late is the approved write. It is taken over, and a second one never goes out.
test("a pull request that appears before the settle time is adopted", async (t) => {
  const f = await unsent(t, "landed", "pr");
  await f.look();
  f.after.waited = 4 * MINUTE;
  await f.appear();
  await f.settle("pr");
  f.after.waited = 10 * MINUTE;
  assert.equal((await f.dispatch("pr")).receiptState, "denied");
  assert.deepEqual(f.sent, f.before);
  assert.deepEqual(await f.uses(), spent(2));
});

// The owner takes the approval back while the absence is being proved. The use is released, but nothing goes out.
test("an approval voided during the wait stops the second attempt", async (t) => {
  const f = await unsent(t, "revoked", "pr");
  await f.look();
  await f.atDesk(async ({ area }) => ({ result: await area.close(f.approvalId, "revoked") }));
  f.after.waited = 5 * MINUTE;
  await f.look();
  assert.deepEqual(await f.uses(), [...spent(1), "released"]);
  assert.equal((await f.dispatch("pr")).receiptState, "denied");
  assert.deepEqual(f.sent, f.before);
});

/** A remark acknowledged by a finished writer. The delivery queue is now empty. */
async function receivedRemark({ desk, request: { itemId } }: Awaited<ReturnType<typeof factory>>) {
  const id = `remark-${itemId}`;
  const clean = { untrusted: false, sensitive: false, uSources: [], sSources: [] };
  await captureCitation(
    desk,
    { workflowId: id, effectSeq: 1 },
    {
      citationId: id,
      projectId,
      itemId,
      kind: "owner_verbatim",
      channel: "cli",
      authenticatedOwnerChannel: true,
      actor: owner.actor,
      text: "Keep the old command.",
      receivedAt: checkedAt,
      labels: clean,
      provenanceRef: id,
    },
    {
      provenanceId: id,
      sourceKind: "owner_verbatim",
      producer: owner.actor,
      parentRefs: [],
      observedAt: checkedAt,
      labels: clean,
    },
  );
  await asOperator("insert into public.attempts values ($1,$2,1,$2)", [projectId, id]);
  await asOperator("insert into public.run_fences values ($1,$2,1,null,$2,'stop',true,'{\"tag\":\"completed\"}',2)", [
    projectId,
    id,
  ]);
  await asOperator("insert into public.runs values ($1,$2,$3,'work',$2,'provider',$4)", [projectId, id, itemId, head]);
  await asOperator("insert into public.turns values ($1,$2,1,$2,1,$2,'[]',false,null,$2)", [projectId, id]);
  await asOperator("insert into public.owner_remarks values ($1,$2,$3,1,$2,$2,1)", [projectId, id, itemId]);
  return id;
}

// Why: main moves after the owner took an approval back. The joined commit is another change, but their no was to the
// same work. And a crash after the join must neither make a second one nor leave a commit without its summary.
test("a joined change is stored once with its summary, needs a new approval and remembers the owner's no", async (t) => {
  const f = await factory(t, "joined");
  const remark = await receivedRemark(f);
  const first = await f.assess();
  assert.ok(first.variant === "owner_required" && first.reasons.includes("steer_unresolved"));
  await f.approve(first);
  const { approvalId, scopeDigest } = first.approvalScope;
  await f.atDesk(async ({ area }) => ({ result: await area.withdraw(approvalId, scopeDigest) }));

  const { itemId } = f.request;
  const [joinedHead, newBase] = ["5".repeat(40), "6".repeat(40)];
  const old = await readTogether(f.service, (read) => read.changeSummary(itemId, head));
  assert.ok(old);
  const discarded: string[] = [];
  const joined = (headRevision: string, commitCount = 1): JoinOutcome => ({
    ...{ variant: "joined", from: head, previousBase: base, mirror: `joined.${headRevision.slice(0, 4)}` },
    summary: { ...old, headRevision, baseRevision: newBase, commitCount },
    discard: async () => void discarded.push(headRevision),
  });
  f.joins.outcome = () => joined(joinedHead);
  const status = (now: string) =>
    asOperator("update public.items_projection set status=$2 where item_id=$1", [itemId, now]);
  // The owner stops the item while Git is at work. The join is kept for the resume.
  await status("paused");
  const request = { ...f.request, requestId: "join-first", number: 1 };
  const answer = { variant: "joined", headRevision: joinedHead, baseRevision: newBase };
  assert.deepEqual(await f.gate["gate.joinBase.v1"](request), answer);
  await status("running");
  // The worker died before Temporal heard of it. The branch moved on, and still the first commit counts.
  f.joins.outcome = () => joined("7".repeat(40));
  assert.deepEqual(await f.gate["gate.joinBase.v1"](request), answer);
  assert.equal(f.joins.made, 1);
  await assert.rejects(f.gate["gate.joinBase.v1"]({ ...request, stageId: "build" }), { code: "IDEMPOTENCY_CONFLICT" });
  // Two attempts of one join end at the same time. One commit counts, and only its copy stays.
  const twice = { ...request, requestId: "join-twice", number: 2 };
  const heads = ["8".repeat(40), "9".repeat(40)];
  const waiting = heads.map((each) => joined(each));
  // Neither join ends before both have begun. A later one would find the first one stored and make none.
  const bothBegan = Promise.withResolvers<void>();
  f.joins.outcome = async () => {
    const made = waiting.shift() ?? assert.fail("a third join");
    if (!waiting.length) bothBegan.resolve();
    await bothBegan.promise;
    return made;
  };
  const [one, other] = await Promise.all([twice, twice].map((each) => f.gate["gate.joinBase.v1"](each)));
  assert.deepEqual(one, other);
  assert.ok(one?.variant === "joined");
  assert.deepEqual(
    discarded,
    heads.filter((each) => each !== one.headRevision),
  );
  // Nothing but the storage keeps two joins from one number.
  f.joins.outcome = () => joined("a".repeat(40));
  await assert.rejects(f.gate["gate.joinBase.v1"]({ ...twice, requestId: "join-else" }), {
    code: "IDEMPOTENCY_CONFLICT",
  });
  // The join failed by time and ended the ticket, but its worker went on. What it made comes too late.
  f.joins.outcome = async () => {
    await status("failed");
    return joined("b".repeat(40));
  };
  await assert.rejects(f.gate["gate.joinBase.v1"]({ ...request, requestId: "join-late", number: 4 }), refused("stage"));
  await status("running");
  const summaryOf = (revision: string) => readTogether(f.service, (read) => read.changeSummary(itemId, revision));
  assert.equal((await summaryOf(joinedHead))?.baseRevision, newBase);

  // Another summary of the same commit is refused, and then there is no record of that join either.
  f.joins.outcome = () => joined(joinedHead, 3);
  const second = { ...request, requestId: "join-second", number: 3 };
  await assert.rejects(f.gate["gate.joinBase.v1"](second));
  const stored = await readTogether(f.service, async (read) => ({
    joins: (await read.shipRecords("joined", itemId)).length,
    last: await lastJoin(read, request),
  }));
  assert.equal(stored.joins, 2);
  assert.equal(stored.last?.headRevision, one.headRevision);
  assert.equal(stored.last?.previousBase, base);

  Object.assign(f.tip, { head: joinedHead, base: newBase });
  const { proposal } = await f.gate["gate.planShip.v1"]({ ...f.request, requestId: "plan-joined-2" });
  assert.notEqual(proposal.operationKey, f.proposal.operationKey);
  await f.broker["effect.propose.v1"](proposal);
  const verdict = await f.gate["gate.assess.v1"]({
    ...{ gateKind: "ship", scope: proposal.scope, operationKey: proposal.operationKey },
    previousApprovalId: approvalId,
  });
  assert.ok(verdict.variant === "owner_required", JSON.stringify(verdict));
  assert.notEqual(verdict.approvalScope.approvalId, approvalId);
  assert.notEqual(verdict.approvalScope.scopeDigest, scopeDigest);
  const { body } =
    (await readTogether(f.service, (read) => read.shipRecord("assessment", verdict.assessmentRef))) ?? {};
  assert.match(JSON.stringify(Object(body).mark), /"rule":"taken_back"/);
  assert.match(JSON.stringify(Object(body).mark), new RegExp(`steer_unresolved: ${remark}`));
  assert.doesNotMatch(JSON.stringify(body), /Keep the old command/);
});

/** Asks the worker's own binding what ships, in a process of its own, because only the worker's programs may import it. */
const LOOKUP = `
  import { openRepositories, readTogether } from "@acharapakha/factory-platform-db";
  import { shipping } from "./src/bindings/shipping.ts";
  const { port, projectId, itemId, service, dataRoot, finished } = JSON.parse(process.env.GIVEN);
  const db = openRepositories({
    host: "127.0.0.1", port, database: "factory", max: 1, ready: { open: true },
    password: { revealText: () => process.env.FACTORY_APP_PASSWORD },
  });
  const scope = await db.resolveScope(service, projectId);
  if (!scope.ok) throw new Error(scope.error);
  const resolver = shipping({
    accountEmails: async () => ["reader@example.org"], scanner: { scan: async () => ({ ok: true, value: [] }) },
    projectId, dataRoot, service, machineId: "machine", workTypes: [], criticalPaths: [], passthrough: false, writes: () => true,
    repository: {
      repoId: "repo", baseRef: "main", connectorInstanceId: "host", place: { repo: { owner: "org", name: "repo" } },
    },
  });
  const at = { itemId, traversalId: "pass" };
  const found = await readTogether(scope.value, async (stored) => {
    // Many records tell of the run that finished the change. Here only its commit counts, and the rest is as stored.
    const read = {
      ...stored,
      intake: async () => ({
        repository: "repo", baseRevision: finished.base, record: { sourceObject: { sourceObjectId: "id" } },
        ticket: { identifier: "EX-1", objective: { labels: { uSources: [] } } },
      }),
      traversalRuns: async () => [{ runId: "run", assignmentId: "writer", phase: "completed", headRevision: finished.head }],
      runResult: async () => "finished",
    };
    return { source: await resolver.source(at, read), input: await resolver.resolve({ scope: at }, read) };
  });
  console.log(JSON.stringify(found));
  await db.close();
`;

/** A change, the target branch that moved beside it, and both joined, with the copies that the worker keeps of them. */
function repositories(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "factory-joined-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const work = join(root, "work");
  mkdirSync(work);
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      ["-c", "user.name=a", "-c", "user.email=a@example.org", "-c", "commit.gpgsign=false", ...args],
      {
        cwd: work,
        env: { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: "1" },
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      },
    ).trim();
  const commit = (file: string) => {
    writeFileSync(join(work, file), `${file}\n`);
    git("add", file);
    git("commit", "-qm", `Add ${file}`);
    return git("rev-parse", "HEAD");
  };
  git("init", "-qb", "main", "--object-format=sha1");
  const began = commit("start");
  git("switch", "-qc", "change");
  const finished = commit("change");
  git("switch", "-q", "main");
  const moved = commit("other");
  git("switch", "-q", "change");
  git("merge", "-q", "--no-edit", "main");
  const joined = git("rev-parse", "HEAD");
  git("switch", "-qc", "correction", finished);
  const corrected = commit("correction");
  const mirror = "joined.copy";
  for (const copy of [join("host", "finished.git"), join("joined", mirror)]) {
    const path = join(root, projectId, copy);
    mkdirSync(join(path, ".."), { recursive: true });
    cpSync(join(work, ".git"), path, { recursive: true });
  }
  return { root, mirror, corrected, finished: { head: finished, base: began }, joined: { head: joined, base: moved } };
}

async function lookup(itemId: string, root: string, finished: Tip): Promise<Lookup> {
  await summaryOn(itemId, finished);
  await asOperator("update public.items_projection set route=$2 where item_id=$1", [
    itemId,
    JSON.stringify([
      { stageId: "build", traversalId: "work" },
      { stageId: "ship", traversalId: "pass" },
    ]),
  ]);
  const given = { port: Number(process.env.POSTGRES_PORT), projectId, itemId, service: control };
  return {
    tip: finished,
    look: () =>
      JSON.parse(
        execFileSync(process.execPath, ["--input-type=module", "--eval", LOOKUP], {
          cwd: new URL("../../", import.meta.url),
          env: {
            PATH: process.env.PATH,
            FACTORY_APP_PASSWORD: process.env.FACTORY_APP_PASSWORD,
            GIVEN: JSON.stringify({ ...given, dataRoot: root, finished }),
          },
          encoding: "utf8",
        }),
      ),
  };
}

// The push survives an intervening owner return. A lost update must settle against that same numbered pull request.
test("a fresh approval updates the returned pull request under its proved lease and text", async (t) => {
  const itemId = "returned";
  const { root, finished, corrected } = repositories(t);
  const proof = {
    projectId,
    itemId,
    traversalId: "red",
    assignmentId: "writer",
    number: 1,
    approvalId: "first",
    repo: { owner: repo.owner, name: repo.name },
    branch: "factory/returned",
    baseBranch: "main",
    baseRevision: finished.base,
    headRevision: finished.head,
    prNumber: 7,
    representationDigest: digest("original"),
  };
  await asOperator(
    `insert into public.ship_records values ($1,'automatic_return',$2,$3,$4), ($1,'sent_back','owner-return',$3,$5)`,
    [
      projectId,
      digest(["automatic_return", itemId, "red"]),
      itemId,
      proof,
      { approvalId: "second", number: 2, citationRef: "note" },
    ],
  );
  const change = await lookup(itemId, root, { head: corrected, base: finished.base });
  const f = await factory(t, itemId, undefined, { ...change, pushed: finished.head });
  const [push, pr] = f.verdict.approvalScope.steps;
  assert.equal(push?.targetRef.revision, finished.head);
  assert.equal(pr?.action, "update_pr");
  assert.equal(pr.targetRef.object, "org/repo#7");
  assert.equal(pr.artifactRevision, corrected);
  // The worker can refuse before Git starts. The refusal must leave no join record for a later pass.
  f.joins.refusal = "base_moved_after_push";
  assert.deepEqual(await f.gate["gate.joinBase.v1"]({ ...f.request, requestId: "after-push", number: 1 }), {
    variant: "refused",
    reason: f.joins.refusal,
  });
  assert.deepEqual(await readTogether(f.service, (read) => read.shipRecords("joined", itemId)), []);
  await f.approve();
  await f.dispatch("push");
  await f.probe("push", "observed");
  assert.partialDeepStrictEqual(await f.dispatch("pr"), { receiptState: "proposed", recoveryRef: "host_unreadable" });
  assert.deepEqual(f.sent, ["push"]);
  f.pull.head = corrected;
  await f.dispatch("pr");
  await settle(f, "pr");
  assert.deepEqual(f.sent, ["push", "update"]);
});

// Why: a worker that stopped looking for the stored join would plan the agent's own commit again, and an approval that the
// owner gave for it would send it. The host here still takes that commit, so only the lookup can stop it.
test("after a join only the joined commit ships, and an approval of the commit before it sends nothing", async (t) => {
  const itemId = "joined-late";
  const { root, mirror, finished, joined } = repositories(t);
  const f = await factory(t, itemId, undefined, await lookup(itemId, root, finished));
  await f.approve();

  const summary = await readTogether(f.service, (read) => read.changeSummary(itemId, finished.head));
  assert.ok(summary);
  f.joins.outcome = () => ({
    ...{ variant: "joined", from: finished.head, previousBase: finished.base, mirror },
    summary: { ...summary, headRevision: joined.head, baseRevision: joined.base },
    discard: async () => assert.fail("the copy is in use"),
  });
  await f.gate["gate.joinBase.v1"]({ ...f.request, requestId: "join-late", number: 1 });

  assert.equal((await f.dispatch("push")).receiptState, "denied");
  assert.deepEqual(f.sent, []);
  Object.assign(f.tip, joined);
  const { proposal } = await f.gate["gate.planShip.v1"]({ ...f.request, requestId: "plan-joined-late-2" });
  assert.notEqual(proposal.operationKey, f.proposal.operationKey);
  await f.broker["effect.propose.v1"](proposal);
  const verdict = await f.gate["gate.assess.v1"]({
    ...{ gateKind: "ship", scope: proposal.scope, operationKey: proposal.operationKey },
    previousApprovalId: f.approvalId,
  });
  assert.ok(verdict.variant === "owner_required", JSON.stringify(verdict));
  assert.ok(verdict.approvalScope.steps.every((step) => step.artifactRevision === joined.head));
  // A second review drops the first ship pass from the route. The join stays with its writer, not with the next one.
  for (const writer of ["work", "correction"]) {
    await asOperator("update public.items_projection set route=$2 where item_id=$1", [
      itemId,
      JSON.stringify([
        { stageId: "build", traversalId: writer },
        { stageId: "review", traversalId: "review-again" },
        { stageId: "ship", traversalId: "ship-again" },
      ]),
    ]);
    const found = await readTogether(f.service, (read) => lastJoin(read, { itemId, traversalId: "ship-again" }));
    assert.equal(found?.headRevision, writer === "work" ? joined.head : undefined);
  }
});

const nextPass = (itemId: string) =>
  asOperator("update public.items_projection set route=$2 where item_id=$1", [
    itemId,
    JSON.stringify([{ stageId: "ship", traversalId: "next" }]),
  ]);

/** Joins a pushed change with a branch that moved before the merge, up to the approval of the joined commit. */
async function joinPushed(t: TestContext, itemId: string) {
  const { root, mirror, finished, joined } = repositories(t);
  const change = await lookup(itemId, root, finished);
  const f = await factory(t, itemId, "8".repeat(40), change);
  const original = change.look().input;
  await shipToMerge(f);
  f.pull.base = finished.base;
  f.tip.base = joined.base;
  assert.equal((await f.dispatch("merge")).recoveryRef, "base_moved");
  const summary = await readTogether(f.service, (read) => read.changeSummary(itemId, finished.head));
  assert.ok(summary);
  f.joins.outcome = async () => {
    assert.equal((await f.operation()).state, "abandoned");
    return {
      variant: "joined",
      from: finished.head,
      previousBase: finished.base,
      mirror,
      summary: { ...summary, headRevision: joined.head, baseRevision: joined.base, commitCount: 2 },
      discard: async () => assert.fail("the copy is in use"),
    };
  };
  const pushed = { operationId: f.operationId, approvalId: f.approvalId };
  const request = { ...f.request, requestId: `join-${itemId}`, number: 1, pushed };
  const joinBase = f.gate["gate.joinBase.v1"];
  assert.equal((await joinBase(request)).variant, "joined");
  assert.equal((await joinBase(request)).variant, "joined");
  assert.deepEqual(await joinBase({ ...request, number: 2, requestId: "again" }), {
    variant: "refused",
    reason: "base_moved_after_push",
  });
  assert.equal(f.joins.made, 1);
  assert.equal(f.joins.closed, 1);
  assert.equal((await f.dispatch("merge")).receiptState, "denied");
  Object.assign(f.tip, joined);
  assert.partialDeepStrictEqual(change.look().input, {
    expectedOldRevision: finished.head,
    openPr: 7,
    previousBaseSha: finished.base,
    title: original.title,
    body: original.body,
  });
  const { proposal, mergeStepId } = await f.gate["gate.planShip.v1"]({ ...f.request, requestId: `next-${itemId}` });
  const { scope, operationKey } = proposal;
  const { operationId } = await f.broker["effect.propose.v1"](proposal);
  assert.ok(operationId);
  const verdict = await f.gate["gate.assess.v1"]({
    gateKind: "ship",
    scope,
    operationKey,
    previousApprovalId: f.approvalId,
  });
  assert.ok(verdict.variant === "owner_required", JSON.stringify(verdict));
  const { approvalId } = verdict.approvalScope;
  assert.notEqual(approvalId, f.approvalId);
  await f.approve(verdict);
  const send = (step: string) => f.dispatch(step, verdict, operationId);
  const accept = () => f.gate["gate.recordAccepted.v1"]({ scope, operationKey, approvalId, mergeStepId });
  return { f, finished, joined, operationId, approvalId, send, accept };
}

test("a pushed change joins, waits for the new pull request base and merges under a new approval", async (t) => {
  const { f, joined, operationId, send, accept } = await joinPushed(t, "joined-push");
  assert.equal((await send("push")).receiptState, "observed");
  await f.probe("push", "observed", operationId);
  for (let i = 0; i < 2; i++) assert.equal((await send("pr")).recoveryRef, "host_unreadable");
  assert.deepEqual(f.sent, ["push", "pr", "push"]);
  f.pull.base = joined.base;
  assert.equal((await send("pr")).receiptState, "uncertain");
  await settle(f, "pr", operationId);
  assert.equal((await send("merge")).receiptState, "uncertain");
  await settle(f, "merge", operationId);
  await accept();
  assert.deepEqual(f.sent, ["push", "pr", "push", "update", "merge"]);
});

// Why: the next move can come on either side of the push. Only the latter advances the branch lease and
// needs another broker closure. Only an unspent approval can follow a clean join.
for (const step of ["push", "merge"] as const)
  test(`a second move at the ${step} joins from the last proved push`, async (t) => {
    const { f, finished, joined, operationId, approvalId, send } = await joinPushed(t, `joined-twice-${step}`);
    const { itemId } = f.request;
    const joinBase = f.gate["gate.joinBase.v1"];
    const request = { ...f.request, requestId: "again", number: 2 };
    const first = await readTogether(f.service, (read) => lastJoin(read, request));
    assert.ok(first?.pushed);
    if (step === "merge") {
      await send("push");
      // A dispatch without a proof cannot be skipped by asking for the same join as before a send.
      assert.deepEqual(await joinBase(request), { variant: "refused", reason: "base_moved_after_push" });
      await f.probe("push", "observed", operationId);
      f.pull.base = joined.base;
      await send("pr");
      await settle(f, "pr", operationId);
    }
    f.tip.base = foreign;
    assert.equal((await send(step)).recoveryRef, "base_moved");
    const summary = await readTogether(f.service, (read) => read.changeSummary(itemId, joined.head));
    assert.ok(summary);
    const headRevision = "7".repeat(40);
    f.joins.outcome = () => ({
      variant: "joined",
      from: finished.head,
      previousBase: joined.base,
      mirror: "second.copy",
      proof: { approved: joined.head, target: foreign, joined: headRevision },
      summary: { ...summary, headRevision, baseRevision: foreign },
      discard: async () => assert.fail("the copy is in use"),
    });
    const input = step === "merge" ? { ...request, pushed: { operationId, approvalId } } : request;
    const answer = { variant: "joined", headRevision, baseRevision: foreign };
    assert.deepEqual(await joinBase(input), answer);
    assert.deepEqual(await joinBase(input), answer);
    const last = await readTogether(f.service, (read) => lastJoin(read, request));
    assert.equal(last?.from, finished.head);
    if (step === "push") assert.deepEqual(last?.pushed, first.pushed);
    else assert.partialDeepStrictEqual(last?.pushed, { headRevision: joined.head, baseSha: joined.base, prNumber: 7 });
    assert.equal(f.joins.closed, step === "merge" ? 2 : 1);
    assert.equal(f.joins.made, 2);
    assert.equal((await readApproval(f.service, approvalId))?.state.tag, step === "push" ? "approved" : "voided");
    const operation = await readTogether(f.service, (read) => read.effect(operationId));
    assert.equal(operation?.state, step === "push" ? "planned" : "abandoned");
  });

// Why: the correction of a pushed change starts from the writer's work and cannot claim another pass's operation.
test("a later pass joins the correction and refuses a push from the previous pass", async (t) => {
  const { f } = await joinPushed(t, "joined-next");
  const joinBase = f.gate["gate.joinBase.v1"];
  await nextPass("joined-next");
  const next = { ...f.request, requestId: "later", number: 2, traversalId: "next" };
  const pushed = { operationId: f.operationId, approvalId: f.approvalId };
  assert.deepEqual(await joinBase({ ...next, pushed }), { variant: "refused", reason: "base_moved_after_push" });
  f.joins.outcome = () => ({ variant: "unmoved" });
  assert.deepEqual(await joinBase(next), { variant: "unmoved" });
});

// Why: even if the item ends before another join, nobody should have to free its place by hand. A move stops the push
// or the merge. A missing target also stops the update.
for (const [step, sent] of [
  ["push", []],
  ["pr", ["push"]],
  ["merge", ["push", "update"]],
] as const)
  test(`a joined push refused at ${step} for base_moved frees the place and leaves the pull request`, async (t) => {
    const item = `joined-again-${step}`;
    const { f, joined, operationId, send } = await joinPushed(t, item);
    if (step !== "push") {
      await send("push");
      await f.probe("push", "observed", operationId);
      f.pull.base = joined.base;
    }
    if (step === "merge") {
      await send("pr");
      await settle(f, "pr", operationId);
    }
    const { liveFacts } = f.host;
    f.host.liveFacts = async (target) => {
      const read = await liveFacts(target);
      if (!read.ok) return read;
      const base_ref =
        step === "pr"
          ? ({ status: "known", state: "absent" } as const)
          : ({ status: "known", state: "present", sha: foreign } as const);
      return { ok: true, value: { ...read.value, base_ref } };
    };
    assert.partialDeepStrictEqual(await send(step), { receiptState: "denied", recoveryRef: "base_moved" });
    await failDelivery(f.service, item);
    // An operation that sent nothing stays planned, and holds no place.
    const states = async () => {
      const find = "select operation_id,state from public.operations where proposal->'scope'->>'itemId'=$1";
      const found = new Map((await asOperator(find, [item])).map((row) => [row.operation_id, row.state]));
      return [found.size, found.get(f.operationId), found.get(operationId)];
    };
    assert.deepEqual(await states(), [2, "abandoned", step === "push" ? "planned" : "in_progress"]);
    assert.equal(await f.recover(f.service, operationId), "settled");
    assert.deepEqual(await states(), [2, "abandoned", step === "push" ? "planned" : "abandoned"]);
    assert.deepEqual(f.sent, ["push", "pr", ...sent]);
  });

/** A join stores its summary with it. Here it only has to be there. */
const summaryOn = (itemId: string, { head, base }: Tip) =>
  asOperator(
    `insert into public.change_summaries select (jsonb_populate_record(t, jsonb_build_object('head_revision', $2::text,
      'body', t.body || jsonb_build_object('headRevision', $2::text, 'baseRevision', $3::text)))).*
     from public.change_summaries t where item_id=$1`,
    [itemId, head, base],
  );

/** The gate and the desk of an item, for requests that come in any order. */
function asking(f: Awaited<ReturnType<typeof factory>>) {
  const [activity] = approvalActivities({
    context: async () => f.service,
    actor: control,
    servingBuild: "test",
    clock: {
      now: () => {
        const time = Date.now();
        assert.ok(instant(time));
        return time;
      },
    },
  });
  let plans = 0;
  /** Plans the change on `tip` and has the gate ask for an approval that follows `previous`. */
  return async (tip: Tip, previous?: string, traversalId: string = f.request.traversalId) => {
    Object.assign(f.tip, tip);
    plans += 1;
    const requestId = `plan-${f.request.itemId}-${traversalId}-${plans}`;
    assert.ok(validateId(traversalId));
    assert.ok(previous === undefined || validateId(previous));
    const { proposal } = await f.gate["gate.planShip.v1"]({ ...f.request, traversalId, requestId });
    const { operationId } = await f.broker["effect.propose.v1"](proposal);
    assert.ok(operationId);
    const verdict = await f.gate["gate.assess.v1"]({
      ...{ gateKind: "ship", scope: proposal.scope, operationKey: proposal.operationKey },
      ...(previous !== undefined && { previousApprovalId: previous }),
    });
    assert.ok(verdict.variant === "owner_required", JSON.stringify(verdict));
    const { approvalScope, assessmentRef: authorizationRef } = verdict;
    const input = { variant: "open", scope: proposal.scope, authorizationRef, proposalRef: operationId, approvalScope };
    const { body } = (await readTogether(f.service, (read) => read.shipRecord("assessment", authorizationRef))) ?? {};
    return {
      verdict,
      operationId,
      proposal,
      id: approvalScope.approvalId,
      mark: Object(body).mark,
      ask: () => activity.run(input as Parameters<typeof activity.run>[0]),
    };
  };
}

function deskCallers(f: Awaited<ReturnType<typeof factory>>) {
  const api = approvalApi({
    resolve: (principal, ref) =>
      ref === "_instance"
        ? Promise.resolve({ ok: true, value: f.desk })
        : f.db.resolveScope(principal, ref, owner.actor),
    owner: owner.actor,
    passthrough: () => true,
    criticalPaths: () => [],
    approvalCode: () => false,
    stepUp: async () => null,
    servingBuild: "test",
  });
  const projectId = f.service.projectId;
  const person = { principal: owner, projectId };
  const principal: ClientPrincipal = {
    kind: "client",
    actor: { instanceId: "local", actorId: "helper", kind: "client", via: "helper", onBehalfOf: owner.actor.actorId },
    origin: "connector",
    verifiedOwnerChannel: false,
    principalScopeId: "helper",
    accountId: "account",
    sessionId: "session",
    clientId: "helper",
  };
  const program = { principal, projectId };
  return { api, person, program };
}

// A program return remains a denial for its own pass. Only the matching note can be counted as ticket input.
test("a repair after a program return can be ordinary until the owner sends it back", async (t) => {
  const itemId = "item-program";
  const f = await factory(t, itemId);
  const { api, person, program } = deskCallers(f);
  const assess = asking(f);
  const first = await assess(f.tip);
  await first.ask();
  const back = async (id: string, caller: typeof program | typeof person) => {
    const card = await api.get(caller, id);
    assert.ok(card.ok);
    const commandId = `return-${id}`;
    assert.ok(validateCommandId(commandId));
    const result = await api.sendBack(caller, id, {
      commandId,
      schemaId: "urn:factory:human-desk:SendBackApproval:1",
      payload: { expectedDigest: card.value.scope.scopeDigest, note: "Check the retry" },
    });
    assert.ok(result.ok, JSON.stringify(result));
  };
  await back(first.id, program);
  const corrected = { head: merged, base };
  await summaryOn(itemId, corrected);
  const [note] = await readTogether(f.service, (read) => read.sentBack(itemId));
  assert.ok(note);
  const sources = (...extra: string[]) =>
    asOperator(
      "update public.change_summaries set body=jsonb_set(body,'{labels,uSources}',$3) where item_id=$1 and head_revision=$2",
      [itemId, merged, JSON.stringify(["text", note.citationRef, ...extra])],
    );
  await sources();
  // An old or inconsistent record must not grant an exception, even if the approval still names the program.
  for (const change of ["body - 'via'", `body || '{"via":"other"}'`]) {
    await asOperator(`update public.ship_records set body=${change} where kind='sent_back' and record_id=$1`, [
      first.id,
    ]);
    const unknown = await assess(corrected, first.id);
    assert.ok(validateCriticalMark(unknown.mark));
    assert.deepEqual(
      unknown.mark.hits.map(({ rule }) => rule),
      ["sent_back", "open_finding"],
    );
  }
  await asOperator(
    `update public.ship_records set body=body || '{"via":"helper"}' where kind='sent_back' and record_id=$1`,
    [first.id],
  );
  const same = await assess(corrected, first.id);
  await assert.rejects(Promise.resolve(same.ask()), refused("late_answer"));
  await nextPass(itemId);
  await sources("outside");
  const tainted = await assess(corrected, first.id, "next");
  assert.ok(validateCriticalMark(tainted.mark));
  assert.deepEqual(
    tainted.mark.hits.map(({ rule, subjects }) => ({ rule, subjects })),
    [{ rule: "open_finding", subjects: ["tainted_change: outside"] }],
  );
  await sources();
  const repair = await assess(corrected, first.id, "next");
  assert.deepEqual(repair.mark, { hits: [] });
  await repair.ask();
  await back(repair.id, person);
  const mixed = await assess({ head, base }, repair.id, "next");
  assert.ok(validateCriticalMark(mixed.mark));
  assert.deepEqual(
    mixed.mark.hits.map(({ rule }) => rule),
    ["sent_back"],
  );
});

// Why: the same decision has to reach the owner and refuse the delegated login, even on an otherwise ordinary change.
for (const [name, reason] of [
  ["not-started", /reviewer could not start/],
  ["no-turn", /reviewer could not start/],
  ["resumed", /reviewer could not start/],
  ["spend-limit", /spending limit stopped the review/],
  ["spend-unknown", /review stopped because usage is unknown/],
  ["objection", /reviewer raised an objection/],
  ["favourable", /raised no objection/],
] as const)
  test(`the approval covers the review of this change: ${name}`, async (t) => {
    const itemId = `item-${name}`;
    const f = await factory(t, itemId);
    const diffDigest = digestBytes(Buffer.from("diff"));
    if (name !== "not-started") {
      const { runId, logicalTurn, replace } = await startRun(
        { projectId: f.service.projectId, context: f.service, asOwner: asOperator },
        name,
        { reviews: head, diffDigest },
      );
      if (name === "no-turn") {
        await asOperator("delete from public.turn_reservations where project_id=$1 and assignment_id=$2", [
          f.service.projectId,
          name,
        ]);
        await asOperator("delete from public.turns where run_id=$1", [runId]);
      } else if (name === "spend-limit" || name === "spend-unknown" || name === "resumed") {
        await asOperator(
          `insert into public.turn_meter select project_id,run_id,generation,attempt_id,$2,snapshot_id,now(),$3,null
           from public.session_assemblies where run_id=$1`,
          [runId, logicalTurn.logicalTurnSeq, name === "resumed" ? "spend_limit" : name.replace("-", "_")],
        );
        if (name === "resumed") await replace();
        // Closing advances the fence even when there was no later attempt.
        await asOperator("update public.run_fences set generation=generation+1,attempt_id=null where run_id=$1", [
          runId,
        ]);
      } else {
        const objection = name === "objection";
        const review = {
          schemaVersion: 1,
          headRevision: head,
          diffDigest,
          answer: objection ? "ask_owner" : "approve",
          summary: "Read.",
          reasons: objection ? [{ code: "unsure", text: "Check it.", paths: [] }] : [],
          lookedAt: [],
        };
        await asOperator(
          `update public.turns set reserved=false,checkpoint_id='checkpoint-'||run_id,command_digest=$2,checkpoint=$3
          where run_id=$1`,
          [runId, Buffer.alloc(32), { review }],
        );
      }
      await asOperator("update public.run_fences set run_state=$2 where run_id=$1", [
        runId,
        { tag: name === "objection" || name === "favourable" ? "completed" : "failed" },
      ]);
    }
    const route = (pass: string) =>
      asOperator("update public.items_projection set route=$2 where item_id=$1", [
        itemId,
        JSON.stringify([
          { stageId: "review", traversalId: `traversal-${name}` },
          { stageId: "ship", traversalId: pass },
        ]),
      ]);
    await route("pass");
    const assess = asking(f);
    const approval = await assess(f.tip);
    await approval.ask();
    const { api, person, program } = deskCallers(f);
    const card = await api.get(person, approval.id);
    assert.ok(card.ok);
    assert.match(card.value.consequences.approve, reason);
    assert.equal(card.value.actions.length, 2);
    const delegated = await api.get(program, approval.id);
    assert.ok(delegated.ok);
    assert.equal(delegated.value.actions.length, 1);
    const commandId = `decision-${name}`;
    assert.ok(validateCommandId(commandId));
    const decision = {
      commandId,
      schemaId: "urn:factory:human-desk:SubmitApprovalDecision:1",
      payload: { expectedDigest: card.value.scope.scopeDigest, decision: "approve" as const },
    };
    // The offer of a decision isn't a clear review: without the rule's name, or with another one, it is refused.
    if (name !== "favourable")
      for (const checked of [undefined, ["stored_data"]]) {
        const payload = { ...decision.payload, ...(checked && { checked }) };
        const answer = await api.decide(program, approval.id, { ...decision, payload });
        assert.deepEqual(answer, { ok: false, error: "access_denied" });
      }
    // Neither a join within this pass nor a different pass can keep using the open approval.
    const joins = name === "favourable" || name === "objection" || name === "spend-limit";
    if (joins) {
      await keepShipRecord(f.service, "joined", itemId, async () => ({
        subjectId: itemId,
        body: {
          request: { traversalId: "pass", number: 1 },
          result: { variant: "joined", headRevision: merged, baseRevision: base },
          joined: { from: head, previousBase: base, baseRevision: base, headRevision: merged, mirror: "review.copy" },
        },
      }));
    } else await route("another");
    if (name === "favourable")
      assert.deepEqual(await api.decide(program, approval.id, decision), { ok: false, error: "stale_revision" });
    const stale = await api.get(person, approval.id);
    assert.ok(stale.ok);
    assert.deepEqual(stale.value.actions, []);
    assert.deepEqual(await api.decide(person, approval.id, decision, { challengeId: "unused", proof: "yes" }), {
      ok: false,
      error: "stale_revision",
    });
    if (joins) {
      const tip = { head: merged, base };
      await summaryOn(itemId, tip);
      const next = await assess(tip, approval.id);
      await next.ask();
      const joined = await api.get(person, next.id);
      assert.ok(joined.ok);
      assert.equal(joined.value.actions.length, 2);
      assert.equal(
        joined.value.bundle.items.some(({ ref }) => ref.kind === "agent_review"),
        false,
      );
      assert.match(
        joined.value.consequences.approve,
        name === "favourable" ? /joined with the target branch after its review/ : reason,
      );
      const payload = { ...decision.payload, expectedDigest: joined.value.scope.scopeDigest };
      assert.deepEqual(await api.decide(program, next.id, { ...decision, payload }), {
        ok: false,
        error: "access_denied",
      });
    }
  });

// Why: a revoked runtime makes the workflow forget an open approval, and main can go to another commit and back. The owner
// must never find two questions about one ticket, and an answer to the old one must not count.
test("an item never has two open approvals, whatever the order in which they are asked for", async (t) => {
  const f = await factory(t, "joined-back");
  const assess = asking(f);
  const stateOf = async (id: string) => {
    const approval = await readApproval(f.service, id);
    return approval && [approval.state.tag, "cause" in approval.state ? approval.state.cause : null];
  };
  const open = async () =>
    (
      await asOperator(
        "select approval_id from public.approvals where item_id=$1 and state in ('pending','approved') order by 1",
        [f.request.itemId],
      )
    ).map((row) => row.approval_id);
  const [here, there] = [
    { head, base },
    { head: "5".repeat(40), base: "6".repeat(40) },
  ];
  await summaryOn(f.request.itemId, there);

  const first = await assess(here);
  await first.ask();
  const lost = await assess(there);
  const second = await assess(there, first.id);
  await second.ask();
  assert.deepEqual(await stateOf(first.id), ["voided", "digest_changed"]);
  assert.deepEqual(await open(), [second.id]);
  // The request of a pass that was given up arrives late, and one that was answered is repeated. Neither opens again.
  await assert.rejects(Promise.resolve(lost.ask()), refused("approval_conflict"));
  assert.equal((await first.ask()).state, "voided");
  assert.deepEqual(await open(), [second.id]);

  // Main is back where it was. This is the first commit again, and still a new question.
  const third = await assess(here, second.id);
  assert.notEqual(third.id, first.id);
  await third.ask();
  assert.deepEqual(await open(), [third.id]);
  assert.equal((await readApproval(f.service, third.id))?.previousApprovalId, second.id);

  // The owner says no between the assessment and the request. This approval would not know of it, but the next one does.
  const unaware = await assess(there, third.id);
  await f.atDesk(async ({ area }) => ({ result: await area.close(third.id, "revoked") }));
  await assert.rejects(Promise.resolve(unaware.ask()), refused("late_answer"));
  assert.deepEqual(await open(), []);
  const fourth = await assess(there, third.id);
  assert.notEqual(fourth.id, unaware.id);
  await fourth.ask();
  assert.deepEqual(await open(), [fourth.id]);

  // A request that never arrived is still named by the next one. The one before it is closed all the same.
  const unasked = await assess(here, fourth.id);
  const fifth = await assess(there, unasked.id);
  await fifth.ask();
  assert.deepEqual(await open(), [fifth.id]);
  // It then arrives after all, and so does one that follows a request that never arrived. Both are older.
  await assert.rejects(Promise.resolve(unasked.ask()), refused("approval_conflict"));
  const missing = await assess(here, fifth.id);
  const late = await assess(there, missing.id);
  const newest = await assess(here, late.id);
  await newest.ask();
  await assert.rejects(Promise.resolve(late.ask()), refused("approval_conflict"));
  assert.deepEqual(await open(), [newest.id]);

  // All of them can have opened in one millisecond. The next one still follows the last, and not one that was replaced.
  await f.atDesk(async ({ area }) => ({ result: await area.close(newest.id, "revoked") }));
  await asOperator(
    "update public.approvals set opened_at=(select min(opened_at) from public.approvals where item_id=$1) where item_id=$1",
    [f.request.itemId],
  );
  const last = await assess(there, newest.id);
  await last.ask();
  assert.deepEqual(await open(), [last.id]);
  assert.equal((await readApproval(f.service, last.id))?.previousApprovalId, newest.id);
});

// Why: a revoked runtime doesn't stop a request that is already on its way. Whichever is stored first, only the newer one
// may stay open, and it must not be refused for ever because of the older one.
test("a request that is still on its way neither outlives the next one nor keeps it out", async (t) => {
  const f = await factory(t, "crossed");
  const assess = asking(f);
  const here = { head, base };
  let previous: string | undefined;
  for (const olderFirst of [true, false]) {
    const older = await assess(here, previous);
    const newer = await assess(here, older.id);
    const operator = await operatorClient();
    const answers: Promise<PromiseSettledResult<{ state: string }>[]>[] = [];
    try {
      await operator.query("begin");
      await operator.query(`set local app.project_id='${projectId}'`);
      await operator.query("select from public.items_projection where item_id=$1 for update", [f.request.itemId]);
      for (const { ask } of olderFirst ? [older, newer] : [newer, older]) {
        answers.push(Promise.allSettled([ask()]));
        const waiting = "select count(distinct pid)::int as n from pg_locks where not granted";
        const deadline = Date.now() + 3500;
        while ((await operator.query(waiting)).rows[0]?.n !== answers.length)
          assert.ok(Date.now() < deadline, "a request did not wait for the item");
      }
    } finally {
      await operator.query("commit");
      await operator.end();
    }
    const [first, second] = (await Promise.all(answers)).flat();
    assert.equal(first?.status, "fulfilled");
    assert.equal(second?.status, olderFirst ? "fulfilled" : "rejected");
    if (second?.status === "rejected")
      await assert.rejects(Promise.reject(second.reason), refused("approval_conflict"));
    const stored = await readApproval(f.service, older.id);
    assert.equal(stored?.state.tag, olderFirst ? "voided" : undefined);
    assert.equal((await readApproval(f.service, newer.id))?.state.tag, "pending");
    previous = newer.id;
  }
});

// Why: the owner answered while nobody listened. Asked again about the same work, they would think that it was changed.
// And whatever comes after their no, no program may answer it, also when it is another commit.
for (const kind of ["sent-back", "rejected"] as const)
  test(`a change that was ${kind} is not asked about again in its pass, and its no goes on to the next one`, async (t) => {
    const f = await factory(t, kind);
    const remark = await receivedRemark(f);
    const { itemId } = f.request;
    const [here, there] = [
      { head, base },
      { head: "5".repeat(40), base: "6".repeat(40) },
    ];
    await summaryOn(itemId, there);
    const assess = asking(f);
    const first = await assess(here);
    await first.ask();
    const unaware = await assess(there, first.id);
    const { scopeDigest } = (await readApproval(f.service, first.id))?.state.scope ?? assert.fail();
    const response = {
      commandId: `no-${first.id}`,
      approvalId: first.id,
      expectedDigest: scopeDigest,
      decision: "deny",
      citationRef: "words",
    };
    assert.ok(validateApprovalResponse(response));
    await f.atDesk(async ({ area }) => {
      if (kind === "sent-back") await area.sendBack(response, async () => true);
      else await area.decide(response, true);
      return { result: true };
    });
    await assert.rejects(Promise.resolve(unaware.ask()), refused("late_answer"));
    // This one was assessed with the answer. The pass that it belongs to is over all the same.
    const aware = await assess(there, unaware.id);
    await assert.rejects(Promise.resolve(aware.ask()), refused("late_answer"));

    const pass = `after-${kind}`;
    await asOperator("update public.items_projection set route=$2 where item_id=$1", [
      itemId,
      JSON.stringify([{ stageId: "ship", traversalId: pass }]),
    ]);
    const next = await assess(there, aware.id, pass);
    assert.equal((await next.ask()).state, "pending");
    // The request in between was never opened, so its assessment can't tell, and the one after must not claim to know.
    assert.match(JSON.stringify(next.mark), /"rule":"earlier_answer_unknown"/);
    assert.doesNotMatch(JSON.stringify(next.mark), /"rule":"taken_back"/);
    assert.match(JSON.stringify(next.mark), new RegExp(`steer_unresolved: ${remark}`));
  });

/** An item at its ship step whose completed review of the head gave `reasons`, or none. */
async function reviewed(
  t: TestContext,
  name: string,
  reasons: readonly { code: string; text: string; paths: string[] }[],
  open = true,
  lateMerge?: string,
) {
  const itemId = `item-${name}`;
  const f = await factory(t, itemId, lateMerge);
  const diffDigest = digestBytes(Buffer.from("diff"));
  const { runId, logicalTurn } = await startRun(
    { projectId: f.service.projectId, context: f.service, asOwner: asOperator },
    name,
    {
      reviews: head,
      diffDigest,
    },
  );
  const review = {
    schemaVersion: 1,
    headRevision: head,
    diffDigest,
    answer: reasons.length ? "ask_owner" : "approve",
    summary: "Read.",
    reasons,
    lookedAt: [],
  };
  const answers = (value: object) =>
    asOperator(
      `update public.turns set reserved=false,checkpoint_id='checkpoint-'||run_id,command_digest=$2,checkpoint=$3
      where run_id=$1`,
      [runId, Buffer.alloc(32), { review: value }],
    );
  await answers(review);
  await asOperator("update public.run_fences set run_state=$2 where run_id=$1", [runId, { tag: "completed" }]);
  await asOperator("update public.items_projection set route=$2 where item_id=$1", [
    itemId,
    JSON.stringify([
      { stageId: "review", traversalId: `traversal-${name}` },
      { stageId: "ship", traversalId: "pass" },
    ]),
  ]);
  const assess = asking(f);
  const approval = await assess(f.tip);
  if (open) await approval.ask();
  return {
    f,
    assess,
    itemId,
    runId,
    logicalTurnSeq: logicalTurn.logicalTurnSeq,
    review,
    answers,
    approval,
    ...deskCallers(f),
  };
}

test("a clean join before the first approval keeps the review and asks for the joined head", async (t) => {
  const { f, assess, itemId } = await reviewed(t, "before", [], false);
  const summary = await readTogether(f.service, (read) => read.changeSummary(itemId, head));
  assert.ok(summary);
  const joined = "7".repeat(40),
    target = "5".repeat(40);
  f.joins.outcome = () => ({
    variant: "joined",
    from: head,
    previousBase: f.tip.base,
    mirror: "joined.before",
    summary: { ...summary, headRevision: joined, baseRevision: target },
    proof: { approved: head, target, joined },
    discard: async () => {},
  });
  await f.gate["gate.joinBase.v1"]({ ...f.request, requestId: "join-before", number: 1 });
  const pass = await assess({ head: joined, base: target });
  assert.equal(pass.verdict.reviewAfterJoin, undefined);
  await pass.ask();
  const stored = await readApproval(f.service, pass.id);
  assert.ok(stored);
  assert.equal(stored.state.scope.steps.at(-1)?.artifactRevision, joined);
  assert.equal(await readTogether(f.service, (read) => programApprovalHolds(read, stored, [])), true);
});

for (const name of ["carry", "resolved", "denied", "text", "scope", "policy", "withdraw", "late-withdraw", "used"]) {
  test(`review and approval after the target moves: ${name}`, async (t) => {
    const { f, approval, itemId, assess } = await reviewed(t, name, [], true, "b".repeat(40));
    const { id, verdict } = approval;
    const expectedDigest = verdict.approvalScope.scopeDigest;
    const commandId = `answer-${name}`;
    assert.ok(validateCommandId(commandId));
    const stepUpEvidenceRef = `challenge-${name}`;
    await f.atDesk(async ({ area }) => {
      await area.issue(stepUpEvidenceRef, { variant: "approval", approvalId: id, expectedDigest });
      return { result: true };
    });
    await f.atDesk(async ({ area }) => ({
      result: await area.decide(
        {
          commandId,
          approvalId: id,
          decision: name === "denied" ? "deny" : "approve",
          expectedDigest,
          stepUpEvidenceRef,
        },
        true,
        { challengeId: stepUpEvidenceRef, approvalId: id, aggregateDigest: expectedDigest, method: "recovery" },
      ),
    }));
    const summary = await readTogether(f.service, (read) => read.changeSummary(itemId, head));
    assert.ok(summary);
    let pass = approval;
    for (const number of [1, 2]) {
      const target = String(4 + number).repeat(40);
      const joined = String(6 + number).repeat(40);
      const approved = f.tip.head;
      const previousBase = f.tip.base;
      const live = f.host.liveFacts;
      f.host.liveFacts = async (request) => {
        const facts = await live(request);
        if (facts.ok)
          return { ok: true, value: { ...facts.value, base_ref: { status: "known", state: "present", sha: target } } };
        return facts;
      };
      if (name !== "denied" && name !== "used")
        assert.equal((await f.dispatch("push", pass.verdict, pass.operationId)).recoveryRef, "base_moved");
      f.host.liveFacts = live;
      if (name === "used") {
        assert.equal((await f.dispatch("push", pass.verdict, pass.operationId)).receiptState, "observed");
        await f.probe("push", "observed", pass.operationId);
        // Even if the branch disappears and the same push would fit again, its use is spent.
        f.host.liveFacts = async (request) => {
          const facts = await live(request);
          return facts.ok
            ? { ok: true, value: { ...facts.value, ref_state: { status: "known", state: "absent" } } }
            : facts;
        };
      }
      f.joins.outcome = () => ({
        variant: "joined",
        from: head,
        previousBase,
        mirror: `joined.${name}.${number}`,
        summary: { ...summary, headRevision: joined, baseRevision: target },
        ...(name !== "resolved" && { proof: { approved, target, joined } }),
        discard: async () => {},
      });
      await f.gate["gate.joinBase.v1"]({ ...f.request, requestId: `join-${name}-${number}`, number });
      if (name === "withdraw")
        await f.atDesk(async ({ area }) => ({ result: await area.withdraw(id, expectedDigest) }));
      if (name === "scope") f.after.glob = "**";
      if (name === "policy") f.after.policy = "other";
      if (name === "text") f.after.bodyText = "Body!";
      pass = await assess({ head: joined, base: target }, id);
      if (name === "resolved") {
        assert.equal(pass.verdict.reviewAfterJoin, true);
        assert.notEqual(pass.id, id);
        return;
      }
      assert.equal(pass.verdict.reviewAfterJoin, undefined);
      if (name === "denied") {
        assert.notEqual(pass.id, id);
        await assert.rejects(Promise.resolve(pass.ask()), refused("late_answer"));
        assert.equal((await readApproval(f.service, id))?.state.tag, "denied");
        return;
      }
      if (name === "late-withdraw") {
        assert.equal(pass.id, id);
        await f.atDesk(async ({ area }) => ({ result: await area.withdraw(id, expectedDigest) }));
        const result = await f.dispatch("push", pass.verdict, pass.operationId);
        assert.equal(result.recoveryRef, "approval_withdrawn");
        assert.deepEqual(f.sent, []);
        return;
      }
      if (name !== "carry") {
        assert.notEqual(pass.id, id);
        if (name === "used") return;
        await pass.ask();
        assert.equal((await readApproval(f.service, id))?.state.tag, "voided");
        return;
      }
      assert.equal(pass.id, id);
      assert.equal(pass.verdict.approvalScope.steps.at(-1)?.artifactRevision, joined);
    }
    const {
      operationId,
      proposal: { scope, operationKey },
    } = pass;
    const send = (step: string) => f.dispatch(step, pass.verdict, operationId);
    assert.equal((await send("push")).receiptState, "observed");
    await f.probe("push", "observed", operationId);
    assert.equal((await send("pr")).receiptState, "uncertain");
    await settle(f, "pr", operationId);
    f.checks.pending = true;
    assert.equal((await send("merge")).receiptState, "proposed");
    f.checks.pending = false;
    assert.equal((await send("merge")).receiptState, "uncertain");
    await settle(f, "merge", operationId);
    const accepted = await f.gate["gate.recordAccepted.v1"]({
      scope,
      operationKey,
      approvalId: id,
      mergeStepId: "merge",
    });
    assert.equal(accepted.integrityDecisionRef, id);
    assert.ok(accepted.evidenceRefs.includes(pass.verdict.assessmentRef));
    assert.equal((await readApproval(f.service, id))?.state.tag, "consumed");
  });
}

test("the published change keeps its one merge approval through two clean updates", async (t) => {
  const f = await factory(t, "item-republish");
  const { itemId } = f.request;
  const summary = await readTogether(f.service, (read) => read.changeSummary(itemId, head));
  assert.ok(summary);
  const plan = asking(f);
  const publish = async (number: number, previousApprovalId?: string) => {
    const publication = await f.gate["gate.planPublication.v1"]({ ...f.request, requestId: `publish-${number}` });
    assert.equal(publication.variant, "planned");
    const { proposal } = publication.plan;
    const { operationId } = await f.broker["effect.propose.v1"](proposal);
    assert.ok(operationId);
    const verdict = await f.gate["gate.assess.v1"]({
      gateKind: "ship",
      scope: proposal.scope,
      operationKey: proposal.operationKey,
      ...(previousApprovalId && { previousApprovalId }),
    });
    assert.equal(verdict.variant, "owner_required");
    if (previousApprovalId) assert.equal(verdict.approvalScope.approvalId, previousApprovalId);
    else await f.approve(verdict);
    assert.equal((await f.dispatch("push", verdict, operationId)).receiptState, "observed");
    await f.probe("push", "observed", operationId);
    assert.equal((await f.dispatch("pr", verdict, operationId)).receiptState, "uncertain");
    await settle(f, "pr", operationId);
    const [latest] = await readTogether(f.service, (read) => read.publications(itemId));
    const pr = readPublication(latest?.body);
    assert.equal(pr?.headRevision, f.tip.head);
    assert.ok(pr);
    f.after.updatedFrom = {
      expectedOldRevision: pr.headRevision,
      expectedPreviousRepresentationDigest: pr.representationDigest,
    };
  };
  await publish(0);
  let merge = await plan(f.tip);
  assert.equal(merge.proposal.steps.length, 1);
  await f.approve(merge.verdict);
  const { id } = merge;
  for (const number of [1, 2]) {
    const { head: approved, base: previousBase } = f.tip;
    const joined = String(6 + number).repeat(40),
      target = String(4 + number).repeat(40);
    const live = f.host.liveFacts;
    f.host.liveFacts = async (request) => {
      const facts = await live(request);
      if (facts.ok)
        return { ok: true, value: { ...facts.value, base_ref: { status: "known", state: "present", sha: target } } };
      return facts;
    };
    assert.equal((await f.dispatch("merge", merge.verdict, merge.operationId)).recoveryRef, "base_moved");
    f.host.liveFacts = live;
    f.joins.outcome = () => ({
      variant: "joined",
      from: head,
      previousBase,
      mirror: `joined.split.${number}`,
      proof: { approved, target, joined },
      summary: { ...summary, headRevision: joined, baseRevision: target },
      discard: async () => {},
    });
    await f.gate["gate.joinBase.v1"]({ ...f.request, requestId: `split-${number}`, number });
    Object.assign(f.tip, { head: joined, base: target });
    await publish(number, id);
    merge = await plan(f.tip, id);
    assert.equal(merge.id, id);
  }
  assert.equal((await f.dispatch("merge", merge.verdict, merge.operationId)).receiptState, "observed");
  await f.probe("merge", "observed", merge.operationId);
  assert.equal((await readApproval(f.service, id))?.state.tag, "consumed");
  assert.deepEqual(f.sent, ["push", "pr", "push", "update", "push", "update", "merge"]);
});

// Why: a finished ticket ended because the reviewer's program was withdrawn while the merge waited for its checks. The
// review that the approval is bound to still stands then. Another answer to the same change doesn't.
test("a program's approval outlives the runtime of its review, but not another answer", async (t) => {
  const { f, runId, review, answers, approval, api, program } = await reviewed(t, "outlives", []);
  const { projectId } = f.service;
  const stored = async () => (await readApproval(f.service, approval.id)) ?? assert.fail();
  const holds = async () => {
    const given = await stored();
    return readTogether(f.service, (read) => programApprovalHolds(read, given, []));
  };
  const actions = async () => {
    const card = await api.get(program, approval.id);
    return card.ok ? card.value.actions.length : card.error;
  };
  assert.deepEqual([await actions(), await holds()], [1, true]);
  await asOperator("insert into public.runtime_releases values ($1,'outlived','outlived','{}','evidence',now())", [
    projectId,
  ]);
  await asOperator(
    `update public.session_assemblies set assembly=assembly || '{"runtimeManifestRef":"outlived"}' where run_id=$1`,
    [runId],
  );
  await asOperator("insert into public.runtime_revocations values ($1,'outlived','unsafe',now())", [projectId]);
  // Nobody can approve by such a review any more. What was approved by it before goes on.
  assert.deepEqual([await actions(), await holds()], [0, true]);
  await answers({ ...review, answer: "ask_owner", reasons: [{ code: "unsure", text: "Wrong.", paths: [] }] });
  assert.equal(await holds(), false);
});

// Why: an older mark says only that the reviewer objected. The owner decides about publishing private text, so the first
// line must say so. A question asks for an answer only while it is open.
test("the card's first line names a private objection and only an open question", async (t) => {
  const reasons = [{ code: "private_text", text: "A name.", paths: [] }];
  const { f, itemId, runId, logicalTurnSeq, approval, api, person } = await reviewed(t, "first-line", reasons);
  const { projectId } = f.service;
  const text = async () => {
    const card = await api.get(person, approval.id);
    assert.ok(card.ok);
    return card.value.consequences.approve;
  };
  const line = async () => (await text()).split("\n")[0] ?? "";
  const REASONS: Record<string, string> = { open_question: "The agent is waiting for your answer." };
  assert.match(await line(), /whether to publish private text/);
  const mark = (...rules: string[]) => ({
    hits: rules.map((rule) => ({ rule, reason: REASONS[rule] ?? "Look.", subjects: ["one"], subjectCount: 1 })),
  });
  const older = async (value: ReturnType<typeof mark>) => {
    await asOperator("update public.ship_records set body=jsonb_set(body,'{mark}',$2) where subject_id=$1", [
      approval.id,
      JSON.stringify(value),
    ]);
    const { bundle, state } = (await readApproval(f.service, approval.id)) ?? assert.fail();
    assert.ok(bundle);
    const items = bundle.items.map((item) =>
      item.ref.kind === "critical_mark" ? { ...item, digest: digest(value) } : item,
    );
    const evidence = { ...bundle, items };
    // The approval covers this evidence, as if the gate of that time had made it.
    const evidenceDigest = digest(JSON.parse(JSON.stringify(evidence)));
    const { scopeDigest: _, ...before } = state.scope;
    const steps = before.steps.map(({ stepScopeDigest: __, ...step }) => {
      const covered = { ...step, evidenceDigest };
      return { ...covered, stepScopeDigest: stepScopeDigest(covered) };
    });
    const scope = { ...before, evidenceDigest, steps };
    await asOperator("update public.approvals set bundle=$2,scope=$3 where approval_id=$1", [
      approval.id,
      JSON.stringify(evidence),
      JSON.stringify({ ...scope, scopeDigest: approvalScopeDigest(scope) }),
    ]);
  };
  await older(mark("review_objection"));
  assert.equal(await line(), "You decide whether to publish private text.");
  await older(mark("review_objection", "taken_back", "open_question"));
  const both = "You decide whether to reverse an earlier refusal or withdrawal and whether to publish private text.";
  assert.equal(await line(), both);
  await asOperator(
    `insert into public.staged_messages values
    ($1,'first-line',$2,1,'pipeline_ask',$3,'{"state":"posted","dispositionRef":"checkpoint"}')`,
    [projectId, logicalTurnSeq, Buffer.alloc(32)],
  );
  await asOperator("insert into public.messages values ($1,'ask','first-line',$2,1,$3,1,'{}')", [
    projectId,
    logicalTurnSeq,
    itemId,
  ]);
  await asOperator(
    `insert into public.asks(project_id,ask_id,run_id,assignment_id,logical_turn_seq,publication_slot,proposal,
    open,message_id,respondent_id,revision,opened_at,wait_until)
    values ($1,'ask',$2,'first-line',$3,1,'{}',true,'ask','owner','v1',now(),now()+interval '1 day')`,
    [projectId, runId, logicalTurnSeq],
  );
  assert.match(await line(), /open question in factory talk/);
  assert.match(await text(), /owner open_question: The agent is waiting for your answer/);
  await asOperator(
    "update public.asks set open=false,cancel_reason='item_cancelled',proof_ref='cancel' where project_id=$1",
    [projectId],
  );
  assert.equal(await line(), both);
  assert.doesNotMatch(await text(), /waiting for your answer|factory talk/);
  assert.match(await text(), /owner open_question: The agent had asked a question. It is closed now./);
  // An older mark gave an unknown answer the rule of a known no. Its words tell the two apart.
  REASONS.taken_back = "Nobody can tell whether you already said no to this change.";
  await older(mark("review_objection", "taken_back"));
  assert.match(await line(), /cannot tell if you refused this change before/);
  assert.doesNotMatch(await text(), /taken_back/);
});

/** Fail the approved head and let the broker's rerun window pass. Only the private proof reader is a stand-in. */
async function failedMerge(t: TestContext, itemId: string) {
  const f = await factory(t, itemId);
  await shipToMerge(f);
  f.checks.failed = true;
  assert.equal((await f.dispatch("merge")).receiptState, "proposed");
  await asOperator("update public.items_projection set ci_wait_until=now()+interval '1 hour' where item_id=$1", [
    itemId,
  ]);
  f.after.waited += 31 * MINUTE;
  f.checks.at = Date.now() + f.after.waited;
  assert.equal((await f.dispatch("merge")).receiptState, "denied");
  assert.equal((await f.operation()).state, "superseded_by_route");
  const { service, approvalId, operationId } = f;
  const request = { ...f.request, approvalId, operationId, dispatchAttemptId: `try-${itemId}-4` };
  const failed = { appId: 1, workflowId: 2, runId: 3, attempt: 1, jobId: 4, checkRunId: 5, suiteId: 6 };
  const assignmentId = `writer-${itemId}`;
  assert.ok(validateAssignmentId(assignmentId));
  const provenanceId = `check-${itemId}`;
  const finding: AutomaticFinding = {
    assignmentId,
    failed,
    passed: { ...failed, runId: 7, jobId: 8, checkRunId: 9, suiteId: 10 },
    stepNumber: 2,
    classification: "single_failure",
    digest: digest("failure"),
    size: 9,
    provenance: {
      provenanceId,
      sourceKind: "check",
      sourceObjectId: assignmentId,
      producer: control,
      parentRefs: [],
      observedAt: checkedAt,
      labels: { untrusted: true, sensitive: true, uSources: [provenanceId], sSources: [provenanceId] },
    },
  };
  const proof = {
    repo: { owner: repo.owner, name: repo.name },
    branch: `factory/${itemId}`,
    baseBranch: "main",
    baseRevision: base,
    headRevision: head,
    prNumber: 7,
    representationDigest: digest("pr"),
  };
  const mergeUse = async (state: "reserved" | "released") => {
    const merge = f.verdict.approvalScope.steps.find((step) => step.action === "merge");
    assert.ok(merge);
    await asOperator("insert into public.step_invocations values($1,$2,$3,$4,'merge',$5,$6)", [
      projectId,
      approvalId,
      merge.stepScopeDigest,
      operationId,
      state,
      request.dispatchAttemptId,
    ]);
  };
  const write = () =>
    recordAutomaticReturn(service, request, finding, async (_, body) =>
      readShipment(body).mergeDenied ? proof : null,
    );
  const history = () => readTogether(service, (read) => read.returns(itemId));
  const approval = () => readApproval(service, approvalId);
  return { f, request, finding, proof, mergeUse, write, history, approval };
}

/** Invoke the registered worker in its own process. A second delivery can finish during the first log read. */
const RETURN_WORKER = `
  import assert from "node:assert/strict";
  import { fsArtifactStore } from "@acharapakha/factory-connectors/artifacts-fs";
  import { openRepositories, keepShipRecord } from "@acharapakha/factory-platform-db";
  import { controlActivities } from "./src/bindings/activities.ts";
  const given = JSON.parse(process.env.GIVEN);
  const { port, request, service, root } = given;
  const { projectId, itemId } = request;
  const db = openRepositories({
    host: "127.0.0.1", port, database: "factory", max: 1, ready: { open: true },
    password: { revealText: () => process.env.FACTORY_APP_PASSWORD },
  });
  const scope = await db.resolveScope(service, projectId);
  assert.ok(scope.ok);
  const context = scope.value;
  const activitiesFor = (host, options = {}) => controlActivities({
    context, brokerContext: context, projectId, service, files: fsArtifactStore({ root }), host, dataRoot: root,
    packs: { workTypes: [], roles: [], shippedPacks: [] },
    repository: { repoId: "repo", baseRef: "main", connectorInstanceId: "host", place: { repo: { owner: "org", name: "repo" } } },
    ...options,
  });
`;

const RETURN_CI = `${RETURN_WORKER}
  const { failed, passed, extract, mode, head, base, from } = given;
  const join = () => keepShipRecord(context, "joined", itemId, async () => ({
    subjectId: itemId,
    body: {
      request: { traversalId: request.traversalId, number: 1 }, result: { variant: "joined" },
      joined: { from, previousBase: "previous", baseRevision: base, headRevision: head, mirror: "joined" },
    },
  }));
  let reads = 0;
  let second;
  const host = {
    async readCheckEvidence({ repo, headSha, baseSha, checks }, observe) {
      reads++;
      assert.deepEqual([repo.owner, repo.name, headSha, baseSha], ["org", "repo", head, base]);
      assert.equal(checks.entries[0].checkRunId, failed.checkRunId);
      if (mode === "changed") await join();
      if (reads === 1 && (mode === "duplicate" || mode === "withheld")) second = await run(request);
      if (mode === "withheld" && !second) return { kind: "unavailable", reason: "log_withheld" };
      const job = { ...failed, name: "test", conclusion: "failure" };
      observe([job, { ...job, attempt: 1, jobId: 11, checkRunId: 12 }], [{ ...passed, name: "test", conclusion: "success" }]);
      return { kind: "available", publicVisibility: true, failed, passed, extract, stepNumber: 2 };
    },
  };
  const activities = activitiesFor(host);
  const { run } = activities.find(({ name }) => name === "gate.returnCi.v1");
  if (mode === "joined" || mode === "own-join") await join();
  const answer = await run(request);
  if (second) assert.deepEqual(answer, second);
  assert.deepEqual(await run(request), answer);
  console.log(JSON.stringify({ answer, reads }));
  await db.close();
`;

async function completedWriter(itemId: string, assignmentId: string, written: string) {
  const record = {
    intakeId: itemId,
    bindingRef: "binding",
    disposition: "admitted",
    admittedItemId: itemId,
    sourceObject: { projectId, connectorInstanceId: "source", sourceObjectId: itemId },
    sourceEvent: {
      connectorInstanceId: "source",
      sourceEventId: itemId,
      sourceRevision: "one",
      observedAt: checkedAt,
      provenanceRef: "text",
    },
    contentRef: {
      projectId,
      kind: "source_content",
      id: itemId,
      schemaId: "urn:factory:common:Text:1",
      labels,
      provenanceRef: "text",
    },
  };
  await asOperator("insert into public.intakes values ($1,$2,'source',$2,1,$2,'task',$3,$4,'repo',$5,now())", [
    projectId,
    itemId,
    record,
    { identifier: itemId, objective: { text: "work", labels } },
    base,
  ]);
  await asOperator("insert into public.attempts values ($1,$2,1,$2)", [projectId, itemId]);
  await asOperator(`insert into public.run_fences values ($1,$2,1,$2,$2,'finished',true,'{"tag":"completed"}',1)`, [
    projectId,
    itemId,
  ]);
  if (written !== head) await summaryOn(itemId, { head: written, base });
  await asOperator("insert into public.runs values ($1,$2,$2,'work',$3,'agent',$4)", [
    projectId,
    itemId,
    assignmentId,
    written,
  ]);
  await asOperator("insert into public.turns values ($1,$2,1,$3,1,$3,'{}',false,null,$3,null,$4,null)", [
    projectId,
    assignmentId,
    itemId,
    { outcome: { turnOutcome: "result", resultRef: "journal" } },
  ]);
}

const RETURN_REVIEW = `${RETURN_WORKER}
  let scans = 0;
  const activities = activitiesFor({}, {
    packs: {
      workTypes: [{ definition: { typeId: "task" }, stageBindings: [{ stageId: "review", primaryRole: "reader" }] }],
      roles: [{ roleId: "reader", writeAccess: "read_only" }], shippedPacks: [],
    },
    accountEmails: async () => ["reader@example.org"],
    scanner: { scan: async () => { scans++; return { ok: true, value: [] }; } },
  });
  const { run } = activities.find(({ name }) => name === "gate.returnReview.v1");
  const answer = await run(request);
  assert.deepEqual(await run(request), answer);
  console.log(JSON.stringify({ answer, scans }));
  await db.close();
`;

test("the worker returns only current review objections, once per pass and twice per item", async (t) => {
  const item = "review-return";
  const itemId = `item-${item}`;
  const f = await factory(t, itemId);
  const assess = asking(f);
  const assignmentId = "writer-review";
  await completedWriter(itemId, assignmentId, head);
  const root = realpathSync(mkdtempSync(join(tmpdir(), "review-return-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const diffDigest = digestBytes(Buffer.from("diff"));
  for (const [index, outcome] of ["approve", "stale", "first", "second", "third"].entries()) {
    const name = `return-${index}`;
    const traversalId = `ship-${index}`;
    const reviews = outcome === "stale" ? "f".repeat(40) : head;
    const { runId } = await startRun(
      { projectId: f.service.projectId, context: f.service, asOwner: asOperator },
      name,
      { item, reviews, diffDigest },
    );
    const review = {
      schemaVersion: 1,
      headRevision: reviews,
      diffDigest,
      answer: outcome === "approve" ? "approve" : "ask_owner",
      summary: `Review ${index}`,
      reasons: outcome === "approve" ? [] : [{ code: "weaker_test", text: "Restore the assertion.", paths: [] }],
      lookedAt: [],
    };
    await asOperator(
      `update public.turns set reserved=false,checkpoint_id='checkpoint-'||run_id,command_digest=$2,checkpoint=$3
       where run_id=$1`,
      [runId, Buffer.alloc(32), { review }],
    );
    await asOperator("update public.run_fences set run_state=$2 where run_id=$1", [runId, { tag: "completed" }]);
    await asOperator("update public.items_projection set route=$2 where item_id=$1", [
      itemId,
      JSON.stringify([
        { stageId: "build", traversalId: "work" },
        { stageId: "review", traversalId: `traversal-${name}` },
        { stageId: "ship", traversalId },
      ]),
    ]);
    const { id: approvalId, ask } = await assess(f.tip, undefined, traversalId);
    const request = { ...f.request, traversalId, requestId: name, approvalId };
    const output = execFileSync(process.execPath, ["--input-type=module", "--eval", RETURN_REVIEW], {
      cwd: new URL("../../", import.meta.url),
      env: {
        PATH: process.env.PATH,
        FACTORY_APP_PASSWORD: process.env.FACTORY_APP_PASSWORD,
        GIVEN: JSON.stringify({ port: Number(process.env.POSTGRES_PORT), request, service: control, root }),
      },
      encoding: "utf8",
    });
    const { answer, scans }: { answer: unknown; scans: number } = JSON.parse(output);
    const ref = digest(["review_return", itemId, traversalId]);
    const stored = await readTogether(f.service, (read) => read.shipRecord("review_return", ref));
    const nodes = await asOperator("select labels,provenance_id from public.content_nodes where id=$1", [ref]);
    if (outcome === "approve" || outcome === "stale" || outcome === "third") {
      assert.deepEqual(answer, { variant: outcome === "third" ? "exhausted" : "not_needed" });
      assert.equal(stored, null);
      assert.deepEqual(nodes, []);
      if (outcome !== "third") assert.equal(scans, 0);
      else {
        await ask();
        const { api, person } = deskCallers(f);
        const says = async () => {
          const card = await api.get(person, approvalId);
          assert.ok(card.ok);
          assert.match(card.value.consequences.approve, /The reviewer still objects\. .* all 2 returns are used/);
        };
        await says();
        // The answer about the last return was lost, so this approval was asked for under the ID in its record.
        const moved = await asOperator(
          `update public.ship_records set body=jsonb_set(body,'{approvalId}',to_jsonb($2::text))
           where kind='review_return' and subject_id=$1 and body->>'number'='2' returning record_id`,
          [itemId, approvalId],
        );
        assert.equal(moved.length, 1);
        await says();
      }
      continue;
    }
    const number = outcome === "first" ? 1 : 2;
    assert.deepEqual(answer, { variant: "returned", ref, number });
    assert.equal(scans, 1);
    const text = JSON.stringify({ summary: review.summary, reasons: review.reasons, omittedReasons: 0 });
    const hash = digestBytes(Buffer.from(text));
    assert.deepEqual(stored?.body, {
      ...request,
      assignmentId,
      headRevision: head,
      diffDigest,
      number,
      artifactId: ref,
      digest: hash,
    });
    const file = await fsArtifactStore({ root }).get(projectId, hash);
    assert.ok(file.ok);
    assert.equal(Buffer.from(file.value).toString(), text);
    assert.equal(nodes.length, 1);
    const node = nodes[0];
    assert.ok(node && validateLabels(node.labels) && validateId(node.provenance_id));
    assert.ok(node.labels.untrusted && node.labels.uSources.includes(node.provenance_id));
  }
  assert.equal((await readTogether(f.service, (read) => read.returns(itemId))).length, 2);
});

async function returnCheck(t: TestContext, mode: string) {
  const itemId = `ci-${mode}`;
  const { f, request, finding, history, approval } = await failedMerge(t, itemId);
  const { assignmentId, passed } = finding;
  const failed = { ...finding.failed, attempt: 2 };
  const route = [
    { stageId: "build", traversalId: "work" },
    { stageId: "ship", traversalId: "pass" },
  ];
  await asOperator("update public.items_projection set route=$2 where item_id=$1", [itemId, JSON.stringify(route)]);
  const written = mode === "other-head" || mode === "own-join" ? "f".repeat(40) : head;
  await completedWriter(itemId, assignmentId, written);
  const root = realpathSync(mkdtempSync(join(tmpdir(), "check-log-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const extract = JSON.stringify({ job: "test", log: "private step output" });
  if (mode === "wrong") request.dispatchAttemptId = `try-${itemId}-3`;
  const output = execFileSync(process.execPath, ["--input-type=module", "--eval", RETURN_CI], {
    cwd: new URL("../../", import.meta.url),
    env: {
      PATH: process.env.PATH,
      FACTORY_APP_PASSWORD: process.env.FACTORY_APP_PASSWORD,
      GIVEN: JSON.stringify({
        port: Number(process.env.POSTGRES_PORT),
        request,
        service: control,
        root,
        failed,
        passed,
        extract,
        mode,
        head,
        base,
        from: mode === "own-join" ? written : "before",
      }),
    },
    encoding: "utf8",
  });
  const result: { answer: unknown; reads: number } = JSON.parse(output);
  return { f, request, failed, passed, history, approval, root, extract, ...result };
}

test("duplicate CI deliveries return one labelled finding to the completed writer", async (t) => {
  const { f, request, failed, passed, history, approval, root, extract, answer, reads } = await returnCheck(
    t,
    "duplicate",
  );
  const ref = digest(["automatic_return", request.itemId, request.traversalId]);
  assert.deepEqual(answer, { variant: "returned", ref, number: 1 });
  assert.equal(reads, 2);
  assert.equal((await history()).length, 1);
  assert.partialDeepStrictEqual((await approval())?.state, { tag: "voided", cause: "digest_changed" });
  const hash = digestBytes(Buffer.from(extract));
  const stored = await readTogether(f.service, (read) => read.shipRecord("automatic_return", ref));
  assert.deepEqual(stored?.body, {
    ...request,
    assignmentId: "writer-ci-duplicate",
    number: 1,
    artifactId: ref,
    digest: hash,
    classification: "repeated_failure",
    failed,
    passed,
    stepNumber: 2,
    branch: "factory/ci-duplicate",
    repo: { owner: "org", name: "repo" },
    baseBranch: "main",
    headRevision: head,
    baseRevision: base,
    prNumber: 7,
    representationDigest: digest({
      kind: "pr",
      head: "factory/ci-duplicate",
      base: "main",
      title: "Title",
      body: "Body",
    }),
  });
  const file = await fsArtifactStore({ root }).get(projectId, hash);
  assert.ok(file.ok);
  assert.equal(Buffer.from(file.value).toString(), extract);
  const [node] = await asOperator("select labels,provenance_id from public.content_nodes where id=$1", [ref]);
  assert.deepEqual(node?.labels, {
    untrusted: true,
    sensitive: true,
    uSources: [node?.provenance_id],
    sSources: [node?.provenance_id],
  });
});

// Why: most commits were joined with a target branch that moved. The stored join proves whose work the failed one holds.
test("a failed check sends a joined commit back to the writer of the change in it", async (t) => {
  const { request, history, answer } = await returnCheck(t, "own-join");
  const ref = digest(["automatic_return", request.itemId, request.traversalId]);
  assert.deepEqual(answer, { variant: "returned", ref, number: 1 });
  assert.equal((await history()).length, 1);
});

for (const [mode, reason, calls] of [
  ["wrong", "ci_evidence_changed", 0],
  ["joined", "ci_joined_head_unsupported", 0],
  ["other-head", "ci_joined_head_unsupported", 0],
  ["changed", "ci_joined_head_unsupported", 1],
  ["withheld", "ci_log_withheld", 2],
] as const) {
  test(`CI return stays refused on replay for ${mode} evidence`, async (t) => {
    const { answer, reads, history, approval } = await returnCheck(t, mode);
    assert.deepEqual(answer, { variant: "ineligible", reason });
    assert.equal(reads, calls);
    assert.deepEqual(await history(), []);
    assert.equal((await approval())?.state.tag, "approved");
  });
}

test("an invalid proof still rules out a return when the allowance is spent", async (t) => {
  const { f, request, finding } = await failedMerge(t, "ci-full");
  for (const number of [1, 2]) {
    const approvalId = `earlier-${number}`;
    await keepShipRecord(f.service, "sent_back", approvalId, async () => ({
      subjectId: request.itemId,
      body: { approvalId, citationRef: "note", number },
    }));
  }
  const changed = { variant: "ineligible", reason: "ci_evidence_changed" };
  assert.deepEqual(await recordAutomaticReturn(f.service, request, finding, async () => null), changed);
  assert.deepEqual(await readAutomaticReturn(f.service, request), changed);
});

// Why: the ticket ends there, and one that kept its place would hold up every other ticket.
test("a correction that clashes with the target branch keeps no place", async (t) => {
  const { f, request, write } = await failedMerge(t, "ci-clash");
  assert.equal((await write()).variant, "returned");
  await nextPass("ci-clash");
  const reason = "base_clash:src_a.ts";
  f.joins.outcome = () => ({ variant: "refused", reason, files: ["src/a.ts"] });
  const again = { ...f.request, traversalId: "next", requestId: "again", number: 1 };
  assert.deepEqual(await f.gate["gate.joinBase.v1"](again), { variant: "refused", reason });
  await failDelivery(f.service, request.itemId);
  const find = "select state from public.operations where proposal->'scope'->>'itemId'=$1";
  assert.deepEqual(await asOperator(find, [request.itemId]), [{ state: "superseded_by_route" }]);
});

test("an automatic return stores the finding even when the caller keeps only the result", async (t) => {
  const { f, request, finding, proof } = await failedMerge(t, "ci-finding");
  const ref = digest(["automatic_return", request.itemId, request.traversalId]);
  const number = await f.atDesk(async ({ area }) => {
    const { result } = await area.automaticReturn(request, ref, 2, finding, async () => proof);
    return { result };
  });
  assert.equal(number, 1);
  assert.deepEqual(await asOperator("select media_kind from public.artifacts where id=$1", [ref]), [
    { media_kind: "stage_finding" },
  ]);
});

test("opening an approval prevents locking an existing approval after the item", async (t) => {
  const existing = await factory(t, "ci-existing");
  await existing.approve();
  const f = await factory(t, "ci-open");
  await assert.rejects(
    f.atDesk(async ({ area }) => {
      const waiter = { kind: "item", itemId: f.request.itemId } as const;
      await area.open({ scope: f.verdict.approvalScope, waiter, bindingDigest: digest("binding") });
      return { result: await area.close(existing.approvalId, "revoked") };
    }),
    { code: "lock_order" },
  );
});

test("closing an approval prevents locking the operation afterwards", async (t) => {
  const { f, request, finding, proof } = await failedMerge(t, "ci-closed");
  await assert.rejects(
    f.atDesk(async ({ area }) => {
      await area.close(request.approvalId, "digest_changed");
      return area.automaticReturn(request, "late", 2, finding, async () => proof);
    }),
    { code: "lock_order" },
  );
});

// The artifact is appended after the approval and record. A bad append must leave the entire request retryable.
test("an automatic return rolls back with its finding and replays once after a lost reply", async (t) => {
  const { f, request, finding, proof, mergeUse, write, history, approval } = await failedMerge(t, "ci-replay");
  await mergeUse("released");
  const { service } = f;
  const { itemId, traversalId } = request;
  const ref = digest(["automatic_return", itemId, traversalId]);
  const prior = () => readAutomaticReturn(service, request);
  await assert.rejects(
    recordAutomaticReturn(service, request, { ...finding, size: -1 }, async () => proof),
    /Invalid artifact/,
  );
  assert.equal(await prior(), null);
  assert.deepEqual(await history(), []);
  assert.equal((await approval())?.state.tag, "approved");
  const result = { variant: "returned", ref, number: 1 };
  assert.deepEqual(await Promise.all([write(), write()]), [result, result]);
  assert.deepEqual(await prior(), result);
  await assert.rejects(readAutomaticReturn(service, { ...request, dispatchAttemptId: "another" }), {
    code: "IDEMPOTENCY_CONFLICT",
  });
  assert.deepEqual(await history(), [
    { kind: "automatic_return", recordId: ref, approvalId: request.approvalId, number: 1 },
  ]);
  assert.partialDeepStrictEqual((await approval())?.state, { tag: "voided", cause: "digest_changed" });
  const { provenance, size, ...evidence } = finding;
  const record = await readTogether(service, (read) => read.shipRecord("automatic_return", ref));
  assert.deepEqual(record?.body, { ...request, ...proof, ...evidence, number: 1, artifactId: ref });
  assert.deepEqual(
    await asOperator(
      "select a.media_kind,n.labels,p.record from public.artifacts a join public.content_nodes n using(project_id,kind,id,version) join public.provenance_records p using(project_id,provenance_id) where a.id=$1",
      [ref],
    ),
    [{ media_kind: "stage_finding", labels: provenance.labels, record: provenance }],
  );
  const uses = await f.brokerStore.transaction(
    f.operationId,
    async (tx) => (await tx.lockApproval(f.approvalId))?.rows,
  );
  assert.deepEqual(uses?.map((row) => row.state).sort(), [...spent(2), "released"]);
});

// Queue both writers before releasing the project labels. An item lock taken first would deadlock with a move.
async function raceReturns(itemId: string, first: () => Promise<unknown>, second: () => Promise<unknown>) {
  const operator = await operatorClient();
  const answers = [];
  try {
    await operator.query("begin");
    await operator.query(`set local app.project_id='${projectId}'`);
    await operator.query("select from public.label_heads where project_id=$1 for update", [projectId]);
    for (const call of [first, second]) {
      answers.push(Promise.allSettled([call()]));
      const deadline = Date.now() + 5000;
      const waiting = "select count(distinct pid)::int as n from pg_locks where not granted";
      while ((await operator.query(waiting)).rows[0]?.n !== answers.length)
        assert.ok(Date.now() < deadline, "the writers did not queue");
    }
    await operator.query("select from public.items_projection where item_id=$1 for update nowait", [itemId]);
  } finally {
    await operator.query("commit");
    await operator.end();
  }
  for (const answer of (await Promise.all(answers)).flat()) if (answer.status === "rejected") throw answer.reason;
}

for (const automaticFirst of [true, false]) {
  test(`a cancel ${automaticFirst ? "after" : "before"} an automatic return leaves the winner's void cause`, async (t) => {
    const item = automaticFirst ? "ci-first" : "ci-cancel";
    const { f, write, history } = await failedMerge(t, item);
    const stop = () => cancel(f, item, automaticFirst ? "digest_changed" : "item_cancelled");
    await raceReturns(item, automaticFirst ? write : stop, automaticFirst ? stop : write);
    assert.equal((await history()).length, automaticFirst ? 1 : 0);
    assert.equal((await write()).variant, automaticFirst ? "returned" : "ineligible");
    assert.equal((await readTogether(f.service, (read) => read.item(item)))?.status, "stopping");
  });

  // Normally the desk replaces the old pending approval. Even with both present the last return is spent once.
  test(`the ${automaticFirst ? "automatic" : "owner"} return takes the last place when it locks first`, async (t) => {
    const item = automaticFirst ? "ci-last" : "ci-owner";
    const pending = await factory(t, automaticFirst ? "ci-old-last" : "ci-old-owner");
    const older = await asking(pending)({ head, base });
    await older.ask();
    const { f, write, history, approval } = await failedMerge(t, item);
    await asOperator("update public.approvals set item_id=$1 where approval_id=$2", [item, older.id]);
    await keepShipRecord(f.service, "sent_back", `before-${item}`, async () => ({
      subjectId: item,
      body: { approvalId: `before-${item}`, citationRef: "note", number: 1 },
    }));
    const api = approvalApi({
      resolve: async () => ({ ok: true, value: f.desk }),
      owner: owner.actor,
      passthrough: () => false,
      criticalPaths: () => [],
      approvalCode: () => false,
      stepUp: async () => null,
      servingBuild: "test",
    });
    const expectedDigest = (await readApproval(f.service, older.id))?.state.scope.scopeDigest;
    const commandId = `return-${item}`;
    assert.ok(expectedDigest && validateCommandId(commandId));
    const send = async () => {
      const result = await api.sendBack({ principal: owner, projectId: f.service.projectId }, older.id, {
        commandId,
        schemaId: "urn:factory:human-desk:SendBackApproval:1",
        payload: { expectedDigest, note: "Fix this" },
      });
      assert.equal(result.ok, !automaticFirst);
      if (!result.ok) assert.equal(result.error, "invalid_request");
    };
    await raceReturns(item, automaticFirst ? write : send, automaticFirst ? send : write);
    assert.equal((await write()).variant, automaticFirst ? "returned" : "exhausted");
    assert.equal((await approval())?.state.tag, automaticFirst ? "voided" : "approved");
    assert.deepEqual(
      (await history()).map(({ kind, number }) => [kind, number]),
      [
        ["sent_back", 1],
        [automaticFirst ? "automatic_return" : "sent_back", 2],
      ],
    );
  });
}

test("a denied merge still needs current proof, protected evidence, a free merge use and time to return", async (t) => {
  for (const item of ["ci-late", "ci-moved", "ci-reserved", "ci-proof", "ci-private"]) {
    const { f, request, finding, mergeUse, write, history, approval } = await failedMerge(t, item);
    if (item === "ci-late") {
      await asOperator("update public.items_projection set ci_wait_until=now() where item_id=$1", [item]);
      // An expired request must still get its answer when no more evidence fits.
      await asOperator(
        `with source as (insert into public.provenance_records values ($1,'earlier',$3) returning *)
         insert into public.content_nodes
         select project_id,'artifact','earlier-'||n,1,sha256('text'),record->'labels',provenance_id,last_id,'item',$2,'[]'
         from source join public.label_heads using(project_id), generate_series(1,5000) n`,
        [projectId, item, { ...finding.provenance, provenanceId: "earlier" }],
      );
    }
    if (item === "ci-private") {
      finding.provenance.labels.sensitive = false;
      finding.provenance.labels.sSources = [];
    }
    if (item === "ci-moved")
      await asOperator("update public.items_projection set route=$2 where item_id=$1", [
        item,
        JSON.stringify([{ stageId: "ship", traversalId: "later" }]),
      ]);
    if (item === "ci-reserved") await mergeUse("reserved");
    const result =
      item === "ci-proof" ? await recordAutomaticReturn(f.service, request, finding, async () => null) : await write();
    assert.deepEqual(result, {
      variant: "ineligible",
      reason: item === "ci-late" ? "ci_wait_exhausted" : "ci_evidence_changed",
    });
    assert.equal((await approval())?.state.tag, "approved");
    assert.deepEqual(await history(), []);
  }
});
