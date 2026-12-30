import { expect } from "bun:test";
import {
  type AcceptedRevision,
  type BaseJoin,
  type GateAssessmentInput,
  type PublicationAnswer,
  type ShipPlan,
  type StageRequest,
  validateStageRequest,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { CodeHostLiveFacts, CodeHostLiveFactsTarget } from "@acharapakha/factory-ports/code-host";
import {
  type AssessmentRecord,
  type GateHost,
  type MergeSnapshot,
  type ShipSnapshot,
  type ShipSource,
  type ShipStore,
  shipActivities,
} from "../src/activities/index.ts";

export const head = "1".repeat(40);
export const base = "2".repeat(40);
export const merged = "3".repeat(40);
const checkedAt = "2026-12-22T10:00:00.000Z";
const labels = { untrusted: true, sensitive: false, uSources: ["text"], sSources: [] };
const request = { projectId: "project", itemId: "item", traversalId: "traversal", stageId: "ship", requestId: "req" };
if (!validateStageRequest(request)) expect.unreachable();
export const stage: StageRequest = request;

function destination(targetRef: string): ShipSource["destinations"]["push"] {
  return {
    targetRef,
    connectorInstanceId: "host",
    audience: "team",
    reach: "outside",
    shipping: true,
    triggersExecutor: "unknown",
    factsRevision: "config",
    checkedAt,
  };
}

function source(): ShipSource {
  return {
    repository: "repo",
    repo: { owner: "org", name: "repo" },
    branch: "topic",
    baseBranch: "main",
    baseRevision: base,
    headRevision: head,
    expectedOldRevision: null,
    openPr: null,
    mergeMethod: "merge",
    textVisibility: { branch: "public", title: "public", body: "public" },
    prDigest: digest("pr"),
    destinations: { push: destination("topic"), pr: destination("review"), merge: destination("base") },
  };
}

function liveFacts(): CodeHostLiveFacts {
  const unknown = { status: "unknown", reason: "missing_permission" } as const;
  return {
    checkedAtMs: 0,
    repo_visibility: unknown,
    ref_state: { status: "known", state: "absent" },
    base_ref: { status: "known", state: "present", sha: base },
    branch_protection: unknown,
    pr_state: { status: "not_applicable" },
    checks_on_head: { status: "known", checks: { headSha: head, overall: "none", entries: [] } },
    headIncludesBase: { status: "known", headSha: head, baseBranch: "main", baseSha: base, includesBase: true },
  };
}

export class Store implements ShipStore {
  source: ShipSource | null = source();
  plans = new Map<string, ShipPlan>();
  snapshot: ShipSnapshot | null = null;
  records = new Map<string, AssessmentRecord>();
  merge: MergeSnapshot | null = null;
  /** What the storing transaction sees, when it differs from the earlier reads. */
  stored: MergeSnapshot | null = null;
  saved: AcceptedRevision | null = null;
  live = liveFacts();
  targets: CodeHostLiveFactsTarget[] = [];
  pr: Awaited<ReturnType<NonNullable<GateHost["prStatus"]>>> = { ok: true, value: { state: "open" } };
  /** What happens while the pull request is read. */
  duringRead = () => {};
  firstParent = base;
  includesBase: boolean | null = true;
  queueRule?: Awaited<ReturnType<NonNullable<GateHost["mergeRule"]>>>;
  moveBase() {
    this.live = {
      ...this.live,
      base_ref: { status: "known", state: "present", sha: merged },
      headIncludesBase: { status: "known", headSha: head, baseBranch: "main", baseSha: merged, includesBase: false },
    };
  }
  run = shipActivities(this, {
    prStatus: async () => {
      this.duringRead();
      return this.pr;
    },
    firstParent: async () => this.firstParent,
    includesCommit: async (_repo: ShipSource["repo"], branch: string, before: string, after: string) => {
      expect([branch, before, after]).toStrictEqual(["main", base, merged]);
      return this.includesBase;
    },
    mergeRule: async () => this.queueRule ?? { ok: true, value: { requiresMergeQueue: false } },
    liveFacts: async (target) => {
      this.targets.push(target);
      return { ok: true, value: this.live };
    },
  });
  async closeConflictedMerge(): Promise<boolean> {
    return expect.unreachable();
  }
  async readPlannedMerge() {
    const { source, operation } = this.snapshot ?? {};
    return source && operation?.state === "planned" ? { source, proposal: operation.proposal } : null;
  }
  async plan(input: StageRequest, build: (source: ShipSource | null) => ShipPlan) {
    const plan = this.plans.get(input.requestId) ?? build(this.source);
    this.plans.set(input.requestId, plan);
    return plan;
  }
  publications = new Map<string, PublicationAnswer>();
  async publication(input: StageRequest, decide: Parameters<ShipStore["publication"]>[1]) {
    const answer = this.publications.get(input.requestId) ?? (await decide(this.source, () => this.readGate()));
    this.publications.set(input.requestId, answer);
    return answer;
  }
  async join(): Promise<BaseJoin> {
    return { variant: "unmoved" };
  }
  async readGate() {
    return this.snapshot;
  }
  async recordAssessment(record: AssessmentRecord) {
    const id = record.assessment.assessmentId;
    if (this.records.has(id)) expect(this.records.get(id)).toStrictEqual(record);
    this.records.set(id, structuredClone(record));
  }
  async readRepair() {
    return "waiting" as const;
  }
  async readMain() {
    return this.saved ? { scope: stage, target: this.saved.target, proof: null } : null;
  }
  async keepProof(_ref: string, body: unknown) {
    return body;
  }
  async readMerge() {
    return this.merge;
  }
  async recordAccepted(_input: unknown, value: AcceptedRevision, check?: (now: MergeSnapshot | null) => void) {
    check?.(structuredClone(this.stored ?? this.merge));
    this.saved ??= structuredClone(value);
    return this.saved;
  }
}

export async function fixture(overrides: Partial<ShipSource> = {}) {
  const store = new Store();
  if (!store.source) expect.unreachable();
  const source = { ...store.source, ...overrides };
  store.source = source;
  const { expectedOldRevision, openPr, baseRevision } = source;
  const pr = openPr === null ? "org/repo:topic->main" : `org/repo#${openPr}`;
  const { proposal, mergeStepId } = await store.run["gate.planShip.v1"](stage);
  const { scope, operationKey } = proposal;
  const input: GateAssessmentInput = { scope: { ...scope }, operationKey, gateKind: "ship" };
  if (!store.source) expect.unreachable();
  const diffDigest = digest("diff");
  const snapshot: ShipSnapshot = {
    source: store.source,
    mirrorPath: "/mirror",
    operation: { proposal, state: "planned", bindingDigest: digest("binding"), mergeDenied: false },
    steps: proposal.steps.map(({ stepId, actionContract }) => ({
      operationKey,
      stepId,
      action: actionContract,
      targetRef:
        stepId === "push"
          ? {
              system: "host",
              object: "org/repo:refs/heads/topic",
              ...(expectedOldRevision === null ? {} : { revision: expectedOldRevision }),
            }
          : { system: "host", object: pr, revision: stepId === "pr" ? head : baseRevision },
      audience: digest("audience"),
      finalRepresentationDigest: digest(stepId),
      artifactRevision: head,
      conditions:
        stepId === "merge"
          ? [
              { variant: "base_precondition", parameters: { base: baseRevision } },
              { variant: "ci_green", parameters: { head } },
            ]
          : [],
      observedAt: checkedAt,
    })),
    summary: {
      repository: "repo",
      headRevision: head,
      baseRevision,
      truncated: false,
      commitCount: 1,
      files: [{ path: "src/a.ts", status: "modified", additions: 1, deletions: 1, binary: false }],
      diffRef: "diff",
      diffDigest,
      labels,
    },
    changeSet: { headRevision: head, labels },
    policy: { version: "policy", protectedPaths: [], oneWayPaths: [] },
    settings: { snapshotId: "settings", policy: "always_ask", mergePolicy: "ship_gate" },
    validation: { status: "missing" },
    declaredScope: { globs: ["src/**"], contractTests: [], evidenceRefs: [] },
    reviewer: null,
    ownerInput: [],
    mayReturn: false,
    amendments: [],
    justifications: [],
    actor: { actorId: "gate", instanceId: "instance", kind: "service" },
    critical: {
      files: [{ path: "src/a.ts", change: "changed" }],
      paths: [],
      ownSources: ["text"],
      ticketNamed: [],
      privatePaths: [],
      takenBack: false,
      sentBack: false,
      commands: [],
    },
    evidence: [
      {
        variant: "diff",
        digest: diffDigest,
        ref: {
          projectId: stage.projectId,
          id: "diff",
          kind: "diff",
          schemaId: "urn:factory:ship:ChangeSummary:1",
          provenanceRef: "prov",
          labels: { ...labels, sensitive: true, sSources: ["private"] },
        },
      },
    ],
  };
  store.live = {
    ...store.live,
    headIncludesBase: { status: "known", headSha: head, baseBranch: "main", baseSha: baseRevision, includesBase: true },
    base_ref: { status: "known", state: "present", sha: baseRevision },
    ref_state:
      expectedOldRevision === null
        ? { status: "known", state: "absent" }
        : { status: "known", state: "present", sha: expectedOldRevision },
  };
  store.snapshot = snapshot;
  const assess = (request = input) => store.run["gate.assess.v1"](request);
  return { store, snapshot, assess, input, proposal, mergeStepId };
}

export async function completed(overrides: Partial<ShipSource> = {}) {
  const { store, assess, proposal, mergeStepId } = await fixture(overrides);
  const verdict = await assess();
  if (verdict.variant !== "owner_required") expect.unreachable();
  const { approvalScope } = verdict;
  const record = store.records.get(verdict.assessmentRef);
  if (!(record?.bundle && store.source)) expect.unreachable();
  const { approvalId } = approvalScope;
  const merge: MergeSnapshot & { completion: NonNullable<MergeSnapshot["completion"]> } = {
    proposal,
    source: store.source,
    state: "complete",
    approval: { tag: "consumed", scope: approvalScope },
    assessment: record.assessment,
    bundle: record.bundle,
    approver: { actorId: "owner", kind: "human", instanceId: "instance" },
    prNumber: 7,
    mergeTried: true,
    completion: {
      stepId: mergeStepId,
      approvalId,
      headRevision: head,
      baseBranch: "main",
      mergedRevision: merged,
      evidenceRef: "proof",
      firstParent: store.source.baseRevision,
    },
  };
  store.merge = merge;
  const input = { scope: proposal.scope, operationKey: proposal.operationKey, approvalId, mergeStepId };
  return { merge, store, input, accept: () => store.run["gate.recordAccepted.v1"](input) };
}
