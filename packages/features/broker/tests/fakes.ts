import { expect } from "bun:test";
import {
  type ApprovalScope,
  type ApprovalStepScope,
  type StepDispatchRequest,
  validateEffectProposal,
} from "@acharapakha/factory-contracts";
import { approvalScopeDigest, digest, stepScopeDigest } from "@acharapakha/factory-contracts/digest";
import type { Instant } from "@acharapakha/factory-contracts/kernel";
import {
  type ChecksSummary,
  CODE_HOST_EFFECT_CLASSES,
  type CodeHostEffectClass,
  type CodeHostLiveFacts,
  type CodeHostLiveFactsTarget,
  type CodeHostResult,
  type MergePrRequest,
  type OpenPrRequest,
  type PushBranchRequest,
  type UpdatePrRequest,
} from "@acharapakha/factory-ports/code-host";
import {
  type BrokerAccess,
  type BrokerApproval,
  type BrokerDependencies,
  type BrokerHost,
  type BrokerOperation,
  type BrokerStore,
  type BrokerTransaction,
  brokerActivities,
  type ShipSource,
} from "../src/activities/index.ts";

export const head = "1".repeat(40);
export const base = "2".repeat(40);
export const old = "3".repeat(40);
export const merged = "4".repeat(40);
const repo = { owner: "org", name: "repo", defaultBranch: "main" };
const defaultBranch = "factory/item";
const now = "2026-01-01T00:00:00.000Z";
const probes = {
  git_push: "ref_equals_sha",
  open_pr: "pr_exists_matching",
  update_pr: "pr_matches_digest",
  merge: "pr_merged_at_sha",
} as const;

function proposalFor(existing: boolean) {
  const step = (stepId: string, action: CodeHostEffectClass, dependsOn: string[]) => ({
    stepId,
    dependsOn,
    targetRef: stepId,
    expectedTargetState: "target",
    inputDigest: digest(stepId),
    destination: {
      effectClass: action,
      targetRef: stepId,
      reach: "local",
      audience: "caller",
      shipping: false,
      triggersExecutor: "no",
      factsRevision: "caller",
      checkedAt: now,
    },
    actionContract: action,
    probeContract: probes[action],
    completionContract: probes[action],
  });
  const proposal: unknown = {
    commandId: "cmd",
    scope: { projectId: "project", itemId: "item", traversalId: "pass" },
    operationKey: "ship",
    effectClass: "merge",
    inputDigest: digest("ship"),
    onPartial: "complete_forward",
    steps: [
      step("push", "git_push", []),
      step("pr", existing ? "update_pr" : "open_pr", ["push"]),
      step("merge", "merge", ["pr"]),
    ],
  };
  if (!validateEffectProposal(proposal)) expect.unreachable();
  return proposal;
}

function instant(value: number): value is Instant {
  return Number.isSafeInteger(value) && value >= 0;
}

export class Memory implements BrokerStore {
  operation: BrokerOperation | null = null;
  grant: BrokerApproval | null = null;
  waitsUntil: string | null = null;
  otherWrite = false;
  access: BrokerAccess = {
    identity: "valid",
    access: "allow",
    policyRevision: "policy",
    revocationClear: true,
    approverEligible: true,
  };
  source: ShipSource = {
    repo,
    destination: "inside",
    branch: defaultBranch,
    headRevision: head,
    baseBranch: "main",
    baseRevision: base,
    expectedOldRevision: null,
    title: "Title",
    body: "Body",
    mergeMethod: "merge",
    requiredChecks: ["test"],
    labels: { untrusted: true, sensitive: true, uSources: ["source"], sSources: ["repo"] },
    provenanceDigest: digest("origin"),
    openPr: null,
    mirror: { path: "/checked/mirror", headSha: head },
  };
  private queue = Promise.resolve();
  private commands = new Map<string, string>();
  failCommit = false;
  /** As a resolver that makes the text itself. Otherwise the text is always the source's. */
  keepsText = false;
  /** What reading the change fails with. */
  unreadable?: Error;
  afterCommit?: () => Promise<void>;

  async transaction<T>(id: string, work: (tx: BrokerTransaction) => Promise<T>) {
    const next = Promise.withResolvers<void>();
    const prior = this.queue;
    this.queue = next.promise;
    await prior;
    try {
      const commands = new Map(this.commands);
      const grant = structuredClone(this.grant);
      const tx: BrokerTransaction = {
        operation: structuredClone(this.operation?.operationId === id ? this.operation : null),
        claim: async ({ commandId }) => {
          if (commands.has(commandId) && commands.get(commandId) !== id) throw new Error("idempotency_conflict");
          commands.set(commandId, id);
        },
        resolve: async (_proposal, recorded) => {
          if (this.unreadable) throw this.unreadable;
          const text = this.keepsText && recorded ? { title: recorded.title, body: recorded.body } : {};
          return structuredClone({ ...this.source, ...text });
        },
        lockApproval: async (approvalId) => (grant?.state.scope.approvalId === approvalId ? grant : null),
        access: async () => this.access,
        waitsUntil: async () => this.waitsUntil,
        otherWrite: async () => this.otherWrite,
      };
      const answer = await work(tx);
      if (this.failCommit) {
        this.failCommit = false;
        throw new Error("commit_failed");
      }
      // As in the database, where a step of an approval has one row.
      const used = grant?.rows.map((row) => row.stepScopeDigest) ?? [];
      expect(new Set(used).size).toBe(used.length);
      // As in the database, where only an attempt that wasn't stored before may reserve.
      const fresh = grant?.rows.some(
        ({ state, stepScopeDigest }) =>
          state === "reserved" &&
          !this.grant?.rows.some((row) => row.stepScopeDigest === stepScopeDigest && row.state === "reserved"),
      );
      const allowed = tx.operation?.attempts.findLast(({ check }) => check?.result === "allowed")?.request;
      if (fresh && this.operation?.attempts.some((a) => a.request.dispatchAttemptId === allowed?.dispatchAttemptId))
        throw new Error("invalid_request: reservation");
      this.commands = commands;
      this.operation = structuredClone(tx.operation);
      this.grant = structuredClone(grant);
      const hook = this.afterCommit;
      if (hook) {
        delete this.afterCommit;
        next.resolve();
        await hook();
      }
      return answer;
    } finally {
      next.resolve();
    }
  }

  get op() {
    if (!this.operation) expect.unreachable();
    return this.operation;
  }

  approve() {
    const evidenceDigest = digest("evidence");
    const approval: Omit<ApprovalScope, "scopeDigest"> = {
      approvalId: "approval",
      kind: "gate",
      riskTier: "T3",
      actorRef: { kind: "service", actorId: "ship", instanceId: "factory" },
      approverEligibilityRef: "owner",
      policyRevision: "policy",
      evidenceRefs: ["ev"],
      evidenceDigest,
      steps: this.op.steps.map(({ facts: { headIncludesBase, branchHead, observedAt, checks, ...facts } }) => {
        const entry: Omit<ApprovalStepScope, "stepScopeDigest"> = { ...facts, evidenceDigest, maximumInvocations: 1 };
        return { ...entry, stepScopeDigest: stepScopeDigest(entry) };
      }),
    };
    this.grant = {
      state: { tag: "approved", scope: { ...approval, scopeDigest: approvalScopeDigest(approval) } },
      rows: [],
      notifications: [],
      bindingDigest: this.op.bindingDigest,
    };
    return this.grant;
  }
}

export function fixture(existing = false, branch = defaultBranch) {
  const store = new Memory();
  store.source.branch = branch;
  if (existing) {
    store.source.openPr = 7;
    store.source.expectedOldRevision = old;
    store.source.expectedPreviousRepresentationDigest = digest("previous");
  }
  const proposal = proposalFor(existing);
  const reads: CodeHostLiveFactsTarget[] = [];
  const sends: (PushBranchRequest | OpenPrRequest | UpdatePrRequest | MergePrRequest)[] = [];
  const reservations: string[] = [];
  const time = { value: Date.parse(now) };
  const settleTimes: Record<CodeHostEffectClass, string> = {
    git_push: "5m",
    open_pr: "5m",
    update_pr: "never",
    merge: "5m",
  };
  const remote: {
    ref: string | null;
    prHead?: string;
    draft: boolean;
    prBase: string;
    bodyDigest: ReturnType<typeof digest>;
    ci: "green" | "failed" | "none" | "pending";
    /** The checks of the target commit under the change. */
    baseChecks: CodeHostResult<ChecksSummary>;
    checksHead: string;
    target: string;
    facts: { -readonly [K in keyof CodeHostLiveFacts]?: CodeHostLiveFacts[K] };
  } = {
    ref: store.source.expectedOldRevision,
    draft: false,
    prBase: base,
    bodyDigest: digest("previous"),
    ci: "green",
    baseChecks: { ok: true, value: { headSha: base, overall: "green", entries: [] } },
    checksHead: head,
    target: `refs/heads/${branch}`,
    facts: {},
  };
  const writes = (input: (typeof sends)[number]) => {
    sends.push(input);
    reservations.push(store.grant?.rows.find((r) => r.state === "reserved")?.state ?? "missing");
  };
  const pr = async (input: OpenPrRequest | UpdatePrRequest) => {
    writes(input);
    remote.bodyDigest = input.expectedRepresentationDigest;
    return {
      ok: true,
      value: {
        prNumber: 7,
        head: branch,
        base: "main",
        headSha: head,
        state: "open",
        representationDigest: remote.bodyDigest,
        url: "https://example.test/7",
      },
    } as const;
  };
  const noQueue = async (): Promise<never> => {
    throw new Error("No merge queue");
  };
  const checksOfHead = (): CodeHostLiveFacts["checks_on_head"] =>
    remote.facts.checks_on_head ?? {
      status: "known",
      checks: {
        headSha: remote.checksHead,
        overall: remote.ci,
        ...(remote.ci === "none" ? { awaited: "ci_never_started" } : {}),
        ...(remote.ci === "failed" ? { awaited: "ci_failed:test" } : {}),
        entries:
          remote.ci === "none"
            ? []
            : [
                {
                  name: "test",
                  kind: "check_run",
                  status: "completed",
                  conclusion: remote.ci === "failed" ? "failure" : "success",
                },
              ],
      },
    };
  const host: BrokerHost = {
    manifest: () =>
      CODE_HOST_EFFECT_CLASSES.map((effectClass) => ({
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
    getChecks: async (_repo, sha) => {
      if (sha === base) return remote.baseChecks;
      if (sha !== head) expect.unreachable();
      const fact = checksOfHead();
      return fact.status === "known"
        ? { ok: true, value: fact.checks }
        : { ok: false, error: { kind: "unavailable", statusCode: null, retryable: true, reason: "offline" } };
    },
    liveFacts: async (input) => {
      reads.push(input);
      return {
        ok: true,
        value: {
          checkedAtMs: time.value,
          repo_visibility: { status: "known", visibility: "private", ownerType: "Organization", defaultBranch: "main" },
          ref_state: remote.ref
            ? { status: "known", state: "present", sha: remote.ref }
            : { status: "known", state: "absent" },
          base_ref: { status: "known", state: "present", sha: base },
          branch_protection: { status: "unknown", reason: "missing_permission" },
          headIncludesBase: { status: "known", headSha: head, baseSha: base, baseBranch: "main", includesBase: true },
          checks_on_head: checksOfHead(),
          pr_state: input.prNumber
            ? {
                status: "known",
                pr: {
                  prNumber: 7,
                  state: "open",
                  merged: false,
                  draft: remote.draft,
                  headRef: branch,
                  headSha: remote.prHead ?? remote.ref ?? head,
                  baseRef: "main",
                  baseSha: remote.prBase,
                  title: "Title",
                  body: "Body",
                  representationDigest: remote.bodyDigest,
                },
              }
            : { status: "not_applicable" },
          ...remote.facts,
        },
      };
    },
    render: ({ payload, proposerLabels }) => {
      expect(proposerLabels).toStrictEqual({ untrusted: true, sensitive: true });
      const body = `Rendered ${payload.body}`;
      return { ok: true, value: { ...payload, body, safe: true, stripped: [], digest: digest({ ...payload, body }) } };
    },
    pushBranch: async (input) => {
      if (input.expectedOldSha !== remote.ref)
        return {
          ok: false,
          error: { kind: "precondition_failed", reason: "Stale ref lease", expected: "approved", actual: "changed" },
        };
      writes(input);
      remote.ref = input.headSha;
      return { ok: true, value: { branch, headSha: head, previousSha: input.expectedOldSha } };
    },
    openPr: pr,
    updatePr: async (input) => {
      if (
        remote.draft ||
        remote.bodyDigest !== input.expectedPreviousRepresentationDigest ||
        (remote.prHead ?? remote.ref) !== input.expectedHeadSha
      )
        return {
          ok: false,
          error: {
            kind: "precondition_failed",
            reason:
              remote.draft || remote.bodyDigest !== input.expectedPreviousRepresentationDigest
                ? "pr_representation_changed"
                : "host_unreadable",
            expected: "approved",
            actual: "changed",
            notSent: true,
          },
        };
      return pr(input);
    },
    closePr: async () => ({ ok: true, value: undefined }),
    mirrorIncludes: async () => {
      const fact = remote.facts.headIncludesBase;
      return !fact || (fact.status === "known" ? fact.includesBase : null);
    },
    readQueue: async ({ repo, prNumber }) => {
      const read = await host.liveFacts({
        repo,
        prNumber,
        effectClass: "merge",
        branch,
        headSha: head,
        baseBranch: "main",
      });
      if (!read.ok) return read;
      const { pr_state, base_ref, repo_visibility: seen, checkedAtMs } = read.value;
      if (pr_state.status !== "known" || base_ref.status !== "known")
        return { ok: false, error: { kind: "unavailable", retryable: true, statusCode: null, reason: "offline" } };
      const { pr } = pr_state;
      const current = {
        status: "not_queued",
        headSha: pr.headSha,
        baseRef: pr.baseRef,
        observedAtMs: checkedAtMs,
      } as const;
      return {
        ok: true,
        value: {
          pr,
          current,
          baseTip: base_ref.state === "present" ? base_ref.sha : null,
          pullRequestId: "pull",
          enabled: false,
          ...(seen.status === "known" && seen.visibility === "public" && { publicVisibility: true as const }),
        },
      };
    },
    enqueuePr: noQueue,
    dequeuePr: noQueue,
    mergePr: async (input) => {
      writes(input);
      return {
        ok: true,
        value: {
          prNumber: 7,
          merged: true,
          mergeCommitSha: merged,
        },
      };
    },
    probeRef: async ({ branch: ref, expectedSha }) => {
      if (ref === "main") {
        const tip = remote.facts.base_ref ?? { status: "known", state: "present", sha: base };
        if (tip.status !== "known")
          return { ok: false, failure: { code: "timeout", retryable: true, reason: "offline" } };
        const headSha = tip.state === "present" ? tip.sha : null;
        const evidence = { probe: "ref_equals_sha", branch: ref, headSha, observedAtMs: time.value } as const;
        if (!headSha)
          return { ok: true, result: { variant: "absent", authoritative: true, observedAt: time.value, evidence } };
        const targetId = "refs/heads/main";
        if (headSha === expectedSha) return { ok: true, result: { variant: "present_matching", targetId, evidence } };
        return {
          ok: true,
          result: {
            variant: "present_conflicting",
            targetId,
            evidence,
            difference: {
              summary: "moved",
              mismatches: [{ field: "headSha", expected: expectedSha, actual: headSha }],
            },
          },
        };
      }
      return {
        ok: true,
        result: {
          variant: "present_matching",
          targetId: remote.target,
          evidence: { probe: "ref_equals_sha", branch, headSha: remote.ref, observedAtMs: time.value },
        },
      };
    },
    probePr: async (input) => ({
      ok: true,
      result: {
        variant: "present_matching",
        targetId: "org/repo#7",
        evidence: {
          probe: input.operationId ? "pr_exists_matching" : "pr_matches_digest",
          prNumber: 7,
          baseRef: "main",
          headSha: head,
          representationDigest: remote.bodyDigest,
          observedAtMs: Date.parse(now),
        },
      },
    }),
    probeMerge: async () => ({
      ok: true,
      result: {
        variant: "present_matching",
        targetId: "org/repo#7",
        evidence: {
          probe: "pr_merged_at_sha",
          prNumber: 7,
          baseRef: "main",
          headSha: head,
          merged: true,
          mergeCommitSha: merged,
          firstParentSha: base,
          representationDigest: remote.bodyDigest,
          observedAtMs: Date.parse(now),
        },
      },
    }),
  };
  /** The host reads everything and finds nothing, until the returned function is called. */
  function hide() {
    const { probeRef, probePr, probeMerge } = host;
    const nothing = async () =>
      ({
        ok: true,
        result: {
          variant: "absent",
          authoritative: true,
          observedAt: time.value,
          evidence: { probe: "pr_exists_matching", observedAtMs: time.value },
        },
      }) as const;
    Object.assign(host, { probeRef: nothing, probePr: nothing, probeMerge: nothing });
    return () => Object.assign(host, { probeRef, probePr, probeMerge });
  }
  const deps: BrokerDependencies = {
    store,
    host,
    connectorInstanceId: "connector",
    repositories: [repo],
    clock: {
      now: () => {
        const value = time.value;
        if (!instant(value)) expect.unreachable();
        return value;
      },
    },
  };
  const api = brokerActivities(deps);
  let count = 0;
  function request(stepId = "push"): StepDispatchRequest {
    const entry = store.grant?.state.scope.steps.find((s) => s.stepId === stepId);
    return {
      operationId: store.op.operationId,
      operationKey: proposal.operationKey,
      scope: proposal.scope,
      stepId,
      dispatchAttemptId: `try-${++count}`,
      ...(entry ? { approval: { approvalId: "approval", stepScopeDigest: entry.stepScopeDigest } } : {}),
    };
  }
  const dispatch = api["effect.dispatch.v1"];
  const propose = () => api["effect.propose.v1"](proposal);
  async function ready() {
    await propose();
    store.approve();
  }
  const probe = (stepId = "push", from: "observed" | "reconciling" = "observed") =>
    api["effect.probe.v1"]({ operationId: store.op.operationId, stepId, scope: proposal.scope, from });
  async function send(stepId: string) {
    if ((await dispatch(request(stepId))).receiptState !== "observed") expect.unreachable();
    const proof = await probe(stepId);
    if (!("variant" in proof && proof.variant === "present_matching")) expect.unreachable();
    return proof;
  }
  return {
    api,
    store,
    reads,
    sends,
    reservations,
    settleTimes,
    hide,
    host,
    remote,
    time,
    deps,
    proposal,
    propose,
    dispatch,
    request,
    ready,
    probe,
    send,
  };
}
