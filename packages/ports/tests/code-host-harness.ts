// Reference in-memory code-host fake and targeted faulty connectors for conformance self-tests.

import { execFileSync } from "node:child_process";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { existsSync } from "node:fs";
import { devNull } from "node:os";
import {
  type CheckEntry,
  type ChecksOverallStatus,
  type ChecksSummary,
  CODE_HOST_REACH_FACTS,
  type CodeHost,
  type CodeHostDestination,
  type CodeHostEffectDeclaration,
  type CodeHostLiveFacts,
  type CodeHostResult,
  type CodeHostWebhookEvent,
  GIT_BRANCH_NAME,
  GIT_OBJECT_ID,
  HEAD_SHA_MOVED,
  judgeChecks,
  OPERATION_ID,
  POC_BRANCH_NAME,
  PR_NOT_OPEN,
  type PrComment,
  type ProbeFieldMismatch,
  type PrReview,
  type RenderedBody,
  type RenderRequest,
  type RevisionAuthorship,
  SHA256_DIGEST,
  type Sha256Digest,
  type StrippedConstructKind,
} from "@acharapakha/factory-ports/code-host";
import type {
  ConformanceCodeHost,
  ConformanceProbeFaultKind,
  ConformanceWriteTimeoutTarget,
} from "@acharapakha/factory-ports/code-host/conformance";

export const SHA1 = "0123456789abcdef0123456789abcdef01234567";
export const SHA256 = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const NEXT_SHA256 = "1111111111111111111111111111111111111111111111111111111111111111";
const SECOND_SHA256 = "2222222222222222222222222222222222222222222222222222222222222222";
const THIRD_SHA256 = "4444444444444444444444444444444444444444444444444444444444444444";
const MERGED_SHA256 = "3".repeat(64);

/** Only local folders, and nothing of the person's own Git settings. */
const gitEnv = {
  PATH: process.env.PATH,
  GIT_CONFIG_GLOBAL: devNull,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_ALLOW_PROTOCOL: "file",
};

const CANARY_TOKEN = "ghs_conformanceCanaryToken987654321";
const CANARY_WEBHOOK_SECRET = "canary-webhook-secret-for-conformance-tests";
const CANARY_KEY_BYTES = Uint8Array.from([
  0xca, 0xfe, 0xba, 0xbe, 0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88, 0x99, 0xaa, 0xbb, 0xcc,
]);

export const FAULTY_CONNECTOR_NAMES = [
  "merge-receipt-omits-first-parent",
  "merge-timeout-probe-omits-commit",
  "probe-merge-ignores-first-parent",
  "probe-merge-trusts-merged-flag",
  "merge-repeats-after-timeout",
  "push-races-on-shared-lease",
  "merge-checks-cached-base",
  "stale-lease-leaks-secret",
  "copy-is-never-updated",
  "merge-declares-t2",
  "merge-ignores-head-sha-when-both-green",
  "open-pr-allows-identical-replay-after-merge",
  "probe-pr-ignores-operation-id-with-pr-number",
  "push-non-null-lease-checks-only-proposed-equals-leased",
  "merge-executes-twice-same-sha",
  "update-pr-timeout-returns-precondition-failed",
  "probe-pr-failure-leaks-secret",
  "update-pr-timeout-leaks-secret",
  "merge-ignores-required-checks-list",
  "probe-pr-ignores-head-sha",
  "probe-merge-ignores-head-and-base-sha",
  "live-facts-caches-by-target",
  "head-includes-base-ignores-moved-base",
  "webhook-signature-mismatch-leaks-secret",
] as const;

export type FaultyConnectorName = (typeof FAULTY_CONNECTOR_NAMES)[number];

const FAULTY_CONNECTOR_SET: ReadonlySet<string> = new Set(FAULTY_CONNECTOR_NAMES);

export function isFaultyConnectorName(value: string | undefined): value is FaultyConnectorName {
  return value !== undefined && FAULTY_CONNECTOR_SET.has(value);
}

const DESTINATION_KEYS = new Set([
  "effectClass",
  "connectorInstanceId",
  "targetRef",
  "audience",
  "reach",
  "shipping",
  "triggersExecutor",
  "factsRevision",
  "checkedAt",
]);

const REQUIRED_DESTINATION_KEYS = [
  "effectClass",
  "targetRef",
  "audience",
  "reach",
  "shipping",
  "triggersExecutor",
  "factsRevision",
  "checkedAt",
] as const;

function prRepresentationDigest(pr: {
  readonly head: string;
  readonly base: string;
  readonly title: string;
  readonly body: string;
}): Sha256Digest {
  // RFC 8785 JCS key order for { head, base, title, body } is alphabetical by UTF-16 code units.
  const canonical = JSON.stringify({ base: pr.base, body: pr.body, head: pr.head, title: pr.title });
  return `sha256:${createHash("sha256").update(canonical, "utf8").digest("hex")}`;
}

const WIRE_ID = /^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$/;

function validDestination(dest: CodeHostDestination): boolean {
  for (const key of Object.keys(dest)) {
    if (!DESTINATION_KEYS.has(key)) return false;
  }
  for (const key of REQUIRED_DESTINATION_KEYS) {
    if (Reflect.get(dest, key) === undefined) return false;
  }
  return (
    typeof dest.effectClass === "string" &&
    (dest.connectorInstanceId === undefined ||
      (typeof dest.connectorInstanceId === "string" && WIRE_ID.test(dest.connectorInstanceId))) &&
    typeof dest.targetRef === "string" &&
    WIRE_ID.test(dest.targetRef) &&
    typeof dest.audience === "string" &&
    WIRE_ID.test(dest.audience) &&
    (dest.reach === "local" ||
      dest.reach === "project_inert" ||
      dest.reach === "project_active" ||
      dest.reach === "outside") &&
    typeof dest.shipping === "boolean" &&
    (dest.triggersExecutor === "yes" || dest.triggersExecutor === "no" || dest.triggersExecutor === "unknown") &&
    typeof dest.factsRevision === "string" &&
    WIRE_ID.test(dest.factsRevision) &&
    typeof dest.checkedAt === "string"
  );
}

function referenceRender(req: RenderRequest): CodeHostResult<RenderedBody> {
  if (!validDestination(req.destination)) {
    return { ok: false, error: { kind: "invalid_spec", field: "destination", reason: "invalid Destination shape" } };
  }
  if (typeof req.proposerLabels?.untrusted !== "boolean" || typeof req.proposerLabels?.sensitive !== "boolean") {
    return {
      ok: false,
      error: { kind: "invalid_spec", field: "proposerLabels", reason: "proposerLabels booleans are mandatory" },
    };
  }
  const normalize = (text: string): string =>
    text
      .replaceAll("\r\n", "\n")
      .split("\n")
      .map((line) => line.replace(/[ \t]+$/g, ""))
      .join("\n");

  const title = normalize(req.payload.title);
  let body = normalize(req.payload.body);
  if (/<!--\s*factory:/i.test(title) || /<!--\s*factory:/i.test(body)) {
    return {
      ok: false,
      error: { kind: "policy_violation", rule: "spoofed_step_marker", reason: "caller factory markers are forbidden" },
    };
  }

  const stripped = new Set<StrippedConstructKind>();
  if (req.proposerLabels.untrusted && req.proposerLabels.sensitive) {
    const withoutMdImages = body.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1");
    if (withoutMdImages !== body) {
      stripped.add("markdown_image");
      body = withoutMdImages;
    }
    const withoutHtml = body.replace(/<\/?[a-zA-Z][^>]*>/g, "");
    if (withoutHtml !== body) {
      stripped.add("raw_html");
      body = withoutHtml;
    }
    const withoutLinks = body.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/gi, "$1");
    if (withoutLinks !== body) {
      stripped.add("external_link");
      body = withoutLinks;
    }
    const withoutAutolinks = body.replace(/https?:\/\/\S+/gi, "[external-url-removed]");
    if (withoutAutolinks !== body) {
      stripped.add("autolink");
      body = withoutAutolinks;
    }
  }

  const digest = prRepresentationDigest({ head: req.payload.head, base: req.payload.base, title, body });
  return {
    ok: true,
    value: {
      kind: "pr",
      head: req.payload.head,
      base: req.payload.base,
      title,
      body,
      digest,
      safe: true,
      stripped: [...stripped],
    },
  };
}

function headerCaseInsensitive(
  headers: Readonly<Record<string, string | readonly string[] | undefined>>,
  target: string,
): string | undefined {
  const lower = target.toLowerCase();
  for (const [key, val] of Object.entries(headers)) {
    if (key.toLowerCase() === lower) {
      return typeof val === "string" ? val : val?.[0];
    }
  }
  return undefined;
}

function isPlainRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function buildManifest(fault?: FaultyConnectorName): readonly CodeHostEffectDeclaration[] {
  const trigger = { probe: "workflow_triggers_for_ref", on_unknown: "project_active" } as const;
  return [
    {
      effectClass: "git_push",
      reach_floor: "project_inert",
      shipping: false,
      caller_controlled: [],
      live_facts: [...CODE_HOST_REACH_FACTS],
      triggers_executor: { ...trigger },
      probe: "ref_equals_sha",
      absenceAuthoritativeAfter: "never",
      tier: "T1",
    },
    {
      effectClass: "open_pr",
      reach_floor: "project_inert",
      shipping: false,
      caller_controlled: [],
      live_facts: [...CODE_HOST_REACH_FACTS],
      triggers_executor: { ...trigger },
      probe: "pr_exists_matching",
      absenceAuthoritativeAfter: "never",
      tier: "T1",
    },
    {
      effectClass: "update_pr",
      reach_floor: "project_inert",
      shipping: false,
      caller_controlled: [],
      live_facts: [...CODE_HOST_REACH_FACTS],
      triggers_executor: { ...trigger },
      probe: "pr_matches_digest",
      absenceAuthoritativeAfter: "never",
      tier: "T1",
    },
    {
      effectClass: "merge",
      reach_floor: "project_active",
      shipping: true,
      caller_controlled: [],
      live_facts: [...CODE_HOST_REACH_FACTS],
      triggers_executor: { ...trigger },
      probe: "pr_merged_at_sha",
      absenceAuthoritativeAfter: "never",
      tier: fault === "merge-declares-t2" ? "T2" : "T3",
    },
  ];
}

interface StoredPr {
  prNumber: number;
  operationId: string;
  initialOpenSignature: string;
  state: "open" | "closed";
  merged: boolean;
  draft: boolean;
  headRef: string;
  headSha: string;
  baseRef: string;
  baseSha: string;
  title: string;
  body: string;
  mergeCommitSha: string | null;
  firstParentSha: string | null;
  createdAtIso: string;
  updatedAtIso: string;
  mergedAtIso: string | null;
}

function summarizeChecks(headSha: string, entries: readonly CheckEntry[]): ChecksSummary {
  return { headSha, ...judgeChecks({ entries, suites: [], required: [], settled: true }), entries: [...entries] };
}

function checksGreenFor(
  checksBySha: ReadonlyMap<string, readonly CheckEntry[]>,
  sha: string,
  requiredChecks: readonly string[],
  ignoreRequiredList: boolean,
): { readonly green: boolean; readonly overall: ChecksOverallStatus } {
  const summary = summarizeChecks(sha, checksBySha.get(sha) ?? []);
  const green =
    summary.overall === "green" &&
    (ignoreRequiredList ||
      requiredChecks.every((required) =>
        summary.entries.some(
          (e) =>
            e.name === required &&
            e.status === "completed" &&
            (e.conclusion === "success" || e.conclusion === "neutral" || e.conclusion === "skipped"),
        ),
      ));
  return { green, overall: summary.overall };
}

export async function openReferenceCodeHost(fault?: FaultyConnectorName): Promise<ConformanceCodeHost> {
  const repo = { owner: "acme", name: "widget", defaultBranch: "main" } as const;
  const refs = new Map<string, string>([[repo.defaultBranch, SHA256]]);
  const pushedCommits = new Set<string>([SHA256]);
  const commitParents = new Map<string, readonly string[]>([
    [SHA256, []],
    [NEXT_SHA256, [SHA256]],
    [SECOND_SHA256, [SHA256]],
    [THIRD_SHA256, [SHA256]],
  ]);
  const isAncestor = (ancestor: string, descendant: string): boolean => {
    const seen = new Set<string>();
    const stack = [descendant];
    while (stack.length > 0) {
      const current = stack.pop();
      if (current === undefined || seen.has(current)) continue;
      if (current === ancestor) return true;
      seen.add(current);
      for (const parent of commitParents.get(current) ?? []) stack.push(parent);
    }
    return false;
  };
  const prs = new Map<number, StoredPr>();
  const reviewsByPr = new Map<number, PrReview[]>();
  const commentsByPr = new Map<number, PrComment[]>();
  const checksBySha = new Map<string, readonly CheckEntry[]>();
  const liveFactsCache = new Map<string, CodeHostLiveFacts>();
  let served: string | undefined;
  let nextPrNumber = 1;
  let mergeMutationCount = 0;
  let timedOutMerge: number | undefined;
  let nextProbeFault: ConformanceProbeFaultKind | null = null;
  let nextWriteTimeout: ConformanceWriteTimeoutTarget | null = null;
  let pocProtection: {
    requiredCheckOnDefaultBranch: string | null;
    appCanBypass: boolean;
    guardWorkflowOnDefaultBranch: boolean;
  } = {
    requiredCheckOnDefaultBranch: "poc-merge-guard",
    appCanBypass: false,
    guardWorkflowOnDefaultBranch: true,
  };

  const takeProbeFault = (): ConformanceProbeFaultKind | null => {
    const active = nextProbeFault;
    nextProbeFault = null;
    return active;
  };

  const takeWriteTimeout = (target: ConformanceWriteTimeoutTarget): boolean => {
    if (nextWriteTimeout !== target) return false;
    nextWriteTimeout = null;
    return true;
  };

  const isProtectedBranch = (branch: string, extra?: readonly string[]): boolean =>
    branch === repo.defaultBranch || (extra ?? []).includes(branch);

  const digestOfPr = (pr: Pick<StoredPr, "headRef" | "baseRef" | "title" | "body">): Sha256Digest =>
    prRepresentationDigest({ head: pr.headRef, base: pr.baseRef, title: pr.title, body: pr.body });

  const unprovenAuthorship = (sourceObjectId: string, author: `${string}:user:${string}`): RevisionAuthorship => ({
    status: "unknown",
    connectorInstanceId: "code-host-main",
    sourceObjectId,
    reportedAuthorAccountId: author,
    reason: "per_revision_authorship_unproven",
  });

  const host: CodeHost = {
    capabilities: () => ({
      port: "code-host",
      connector: "connector-reference-fake",
      authKind: "service_account",
      supportsSha256Repos: true,
      supportsBranchProtectionCheck: true,
      supportsPerRevisionEditAuthorship: false,
    }),
    manifest: () => buildManifest(fault),
    health: async () => ({ status: "ok", appId: "1001", installationId: "2002" }),
    render: referenceRender,
    liveFacts: async (target) => {
      const cacheKey = JSON.stringify(target);
      if (fault === "live-facts-caches-by-target") {
        const cached = liveFactsCache.get(cacheKey);
        if (cached !== undefined) return { ok: true, value: cached };
      }
      const refSha = refs.get(target.branch);
      const baseBranch = target.baseBranch ?? repo.defaultBranch;
      const liveBaseSha = refs.get(baseBranch);
      const candidateHeadSha = target.headSha ?? refSha;
      const pr = target.prNumber !== undefined ? prs.get(target.prNumber) : undefined;
      const headIncludesBase: CodeHostLiveFacts["headIncludesBase"] =
        candidateHeadSha !== undefined &&
        liveBaseSha !== undefined &&
        pushedCommits.has(candidateHeadSha) &&
        pushedCommits.has(liveBaseSha)
          ? {
              status: "known",
              headSha: candidateHeadSha,
              baseBranch,
              baseSha: liveBaseSha,
              includesBase:
                fault === "head-includes-base-ignores-moved-base" ? true : isAncestor(liveBaseSha, candidateHeadSha),
            }
          : { status: "unknown", reason: "ancestry_unverified" };
      const value: CodeHostLiveFacts = {
        checkedAtMs: Date.now(),
        repo_visibility: {
          status: "known",
          visibility: "private",
          ownerType: "Organization",
          defaultBranch: repo.defaultBranch,
        },
        audience: { status: "known", members: [], teams: [], appInstallations: [] },
        triggers_executor: { status: "known", triggeredJobs: [] },
        integrations: { status: "known", webhooks: [], appInstallations: [] },
        ref_state:
          refSha !== undefined
            ? { status: "known", state: "present", sha: refSha }
            : { status: "known", state: "absent" },
        base_ref:
          liveBaseSha !== undefined
            ? { status: "known", state: "present", sha: liveBaseSha }
            : { status: "known", state: "absent" },
        branch_protection: {
          status: "known",
          branch: target.baseBranch ?? repo.defaultBranch,
          protected: true,
          requiredStatusChecks:
            pocProtection.requiredCheckOnDefaultBranch !== null ? [pocProtection.requiredCheckOnDefaultBranch] : [],
          strictRequiredStatusChecks: true,
          requirePullRequest: true,
          requireCodeOwnerReviews: true,
          bypassActorIds: pocProtection.appCanBypass ? ["app:1001"] : [],
        },
        checks_on_head:
          target.headSha !== undefined
            ? {
                status: "known",
                checks: summarizeChecks(target.headSha, checksBySha.get(target.headSha) ?? []),
              }
            : { status: "not_applicable" },
        pr_state:
          target.prNumber === undefined
            ? { status: "not_applicable" }
            : pr === undefined
              ? { status: "unknown", reason: "unverified_404" }
              : {
                  status: "known",
                  pr: {
                    prNumber: pr.prNumber,
                    state: pr.state,
                    merged: pr.merged,
                    draft: pr.draft,
                    headRef: pr.headRef,
                    headSha: pr.headSha,
                    baseRef: pr.baseRef,
                    baseSha: pr.baseSha,
                    title: pr.title,
                    body: pr.body,
                    representationDigest: digestOfPr(pr),
                  },
                },
        headIncludesBase,
      };
      if (fault === "live-facts-caches-by-target") {
        liveFactsCache.set(cacheKey, value);
      }
      return { ok: true, value };
    },
    pushBranch: async (req) => {
      if (!GIT_BRANCH_NAME.test(req.branch)) {
        return { ok: false, error: { kind: "invalid_spec", field: "branch", reason: "invalid branch name" } };
      }
      if (!GIT_OBJECT_ID.test(req.headSha)) {
        return { ok: false, error: { kind: "invalid_spec", field: "headSha", reason: "invalid object ID" } };
      }
      if (req.expectedOldSha !== null && !GIT_OBJECT_ID.test(req.expectedOldSha)) {
        return { ok: false, error: { kind: "invalid_spec", field: "expectedOldSha", reason: "invalid object ID" } };
      }
      if ((req.workType === "poc" || req.branchPolicy === "poc_only") && !POC_BRANCH_NAME.test(req.branch)) {
        return {
          ok: false,
          error: { kind: "policy_violation", rule: "poc_branch_required", reason: "exploratory push requires poc/*" },
        };
      }
      const current = refs.get(req.branch) ?? null;
      const staleLease =
        fault === "push-non-null-lease-checks-only-proposed-equals-leased"
          ? req.expectedOldSha === null
            ? current !== null
            : req.headSha === req.expectedOldSha
          : current !== req.expectedOldSha;
      if (staleLease) {
        return {
          ok: false,
          error: {
            kind: "precondition_failed",
            expected: req.expectedOldSha ?? "absent",
            actual: current ?? "absent",
            reason:
              fault === "stale-lease-leaks-secret" && req.expectedOldSha !== null ? CANARY_TOKEN : "stale ref lease",
          },
        };
      }
      if (fault === "push-races-on-shared-lease") await Promise.resolve();
      refs.set(req.branch, req.headSha);
      pushedCommits.add(req.headSha);
      for (const pr of prs.values()) {
        if (pr.state === "open" && !pr.merged && pr.headRef === req.branch) {
          pr.headSha = req.headSha;
        }
      }
      if (takeWriteTimeout("push_branch")) {
        return {
          ok: false,
          error: { kind: "ambiguous", operation: "git_push", reason: "response timed out after dispatch" },
        };
      }
      return { ok: true, value: { branch: req.branch, headSha: req.headSha, previousSha: current } };
    },
    probeRef: async (req) => {
      const probeFault = takeProbeFault();
      if (probeFault !== null) {
        return {
          ok: false,
          failure: { code: probeFault, retryable: true, reason: `injected probe failure: ${probeFault}` },
        };
      }
      if (!GIT_BRANCH_NAME.test(req.branch) || !GIT_OBJECT_ID.test(req.expectedSha)) {
        return { ok: false, failure: { code: "invalid_spec", retryable: false, reason: "invalid ref or SHA" } };
      }
      const now = Date.now();
      const actual = refs.get(req.branch) ?? null;
      if (actual === null) {
        return {
          ok: true,
          result: {
            variant: "absent",
            authoritative: false,
            observedAt: now,
            evidence: { probe: "ref_equals_sha", observedAtMs: now, branch: req.branch, headSha: null },
          },
        };
      }
      if (actual === req.expectedSha) {
        return {
          ok: true,
          result: {
            variant: "present_matching",
            targetId: `refs/heads/${req.branch}`,
            evidence: { probe: "ref_equals_sha", observedAtMs: now, branch: req.branch, headSha: actual },
          },
        };
      }
      return {
        ok: true,
        result: {
          variant: "present_conflicting",
          targetId: `refs/heads/${req.branch}`,
          difference: {
            summary: "remote branch SHA differs from expected",
            mismatches: [{ field: "headSha", expected: req.expectedSha, actual }],
          },
          evidence: { probe: "ref_equals_sha", observedAtMs: now, branch: req.branch, headSha: actual },
        },
      };
    },
    openPr: async (req) => {
      if (
        (req.head.startsWith("poc/") || req.pocRefDetected === true || req.mergePolicy === "forbidden") &&
        isProtectedBranch(req.base, req.protectedBranches)
      ) {
        return {
          ok: false,
          error: {
            kind: "policy_violation",
            rule: "poc_pr_to_protected_forbidden",
            reason: "exploratory branches cannot open PRs into protected branches",
          },
        };
      }
      if (!OPERATION_ID.test(req.operationId)) {
        return {
          ok: false,
          error: { kind: "invalid_spec", field: "operationId", reason: "invalid operationId" },
        };
      }
      if (!SHA256_DIGEST.test(req.expectedRepresentationDigest)) {
        return {
          ok: false,
          error: { kind: "invalid_spec", field: "expectedRepresentationDigest", reason: "invalid sha256 digest" },
        };
      }
      const actualDigest = prRepresentationDigest({
        head: req.head,
        base: req.base,
        title: req.title,
        body: req.body,
      });
      if (actualDigest !== req.expectedRepresentationDigest) {
        return {
          ok: false,
          error: {
            kind: "precondition_failed",
            expected: req.expectedRepresentationDigest,
            actual: actualDigest,
            reason: "PR representation digest mismatch",
          },
        };
      }
      const headSha = refs.get(req.head) ?? null;
      if (headSha === null || headSha !== req.expectedHeadSha) {
        return {
          ok: false,
          error: {
            kind: "precondition_failed",
            expected: req.expectedHeadSha,
            actual: headSha ?? "absent",
            reason: "head ref SHA mismatch",
          },
        };
      }
      const openSignature = JSON.stringify({
        operationId: req.operationId,
        head: req.head,
        expectedHeadSha: req.expectedHeadSha,
        base: req.base,
        digest: actualDigest,
      });
      const existingByOperation = [...prs.values()].find((p) => p.operationId === req.operationId);
      const existingOpen = [...prs.values()].find(
        (p) => p.state === "open" && p.headRef === req.head && p.baseRef === req.base,
      );
      const rejectByOperation =
        existingByOperation !== undefined &&
        !(
          fault === "open-pr-allows-identical-replay-after-merge" &&
          existingByOperation.merged &&
          existingByOperation.initialOpenSignature === openSignature
        );
      if (rejectByOperation || existingOpen !== undefined) {
        return {
          ok: false,
          error: { kind: "ambiguous", operation: "open_pr", reason: "pr_already_exists_reconcile" },
        };
      }
      const baseSha = refs.get(req.base) ?? SHA256;
      const prNumber = nextPrNumber++;
      const nowIso = "2026-12-22T12:00:00.000Z";
      const created: StoredPr = {
        prNumber,
        operationId: req.operationId,
        initialOpenSignature: openSignature,
        state: "open",
        merged: false,
        draft: req.draft === true,
        headRef: req.head,
        headSha,
        baseRef: req.base,
        baseSha,
        title: req.title,
        body: req.body,
        mergeCommitSha: null,
        firstParentSha: null,
        createdAtIso: nowIso,
        updatedAtIso: nowIso,
        mergedAtIso: null,
      };
      prs.set(prNumber, created);
      if (takeWriteTimeout("open_pr")) {
        return {
          ok: false,
          error: { kind: "ambiguous", operation: "open_pr", reason: "response timed out after dispatch" },
        };
      }
      return {
        ok: true,
        value: {
          prNumber,
          url: `https://code.example/${repo.owner}/${repo.name}/pull/${prNumber}`,
          state: "open",
          head: created.headRef,
          headSha: created.headSha,
          base: created.baseRef,
          baseSha: created.baseSha,
          representationDigest: actualDigest,
        },
      };
    },
    updatePr: async (req) => {
      if (
        (req.head.startsWith("poc/") || req.pocRefDetected === true || req.mergePolicy === "forbidden") &&
        isProtectedBranch(req.base, req.protectedBranches)
      ) {
        return {
          ok: false,
          error: {
            kind: "policy_violation",
            rule: "poc_pr_to_protected_forbidden",
            reason: "exploratory branches cannot target protected branches",
          },
        };
      }
      if (!SHA256_DIGEST.test(req.expectedPreviousRepresentationDigest)) {
        return {
          ok: false,
          error: {
            kind: "invalid_spec",
            field: "expectedPreviousRepresentationDigest",
            reason: "invalid sha256 digest",
          },
        };
      }
      if (!SHA256_DIGEST.test(req.expectedRepresentationDigest)) {
        return {
          ok: false,
          error: { kind: "invalid_spec", field: "expectedRepresentationDigest", reason: "invalid sha256 digest" },
        };
      }
      const pr = prs.get(req.prNumber);
      if (pr === undefined) {
        return { ok: false, error: { kind: "not_found", resource: "pr", ref: String(req.prNumber) } };
      }
      if (pr.state !== "open" || pr.merged) {
        return {
          ok: false,
          error: { kind: "precondition_failed", expected: "open", actual: pr.state, reason: "PR is not open" },
        };
      }
      const currentDigest = digestOfPr(pr);
      if (currentDigest !== req.expectedPreviousRepresentationDigest) {
        return {
          ok: false,
          error: {
            kind: "precondition_failed",
            expected: req.expectedPreviousRepresentationDigest,
            actual: currentDigest,
            reason: "previous PR representation digest mismatch",
          },
        };
      }
      const headSha = refs.get(req.head) ?? pr.headSha;
      if (headSha !== req.expectedHeadSha) {
        return {
          ok: false,
          error: {
            kind: "precondition_failed",
            expected: req.expectedHeadSha,
            actual: headSha,
            reason: "head SHA mismatch",
          },
        };
      }
      const actualDigest = prRepresentationDigest({
        head: req.head,
        base: req.base,
        title: req.title,
        body: req.body,
      });
      if (actualDigest !== req.expectedRepresentationDigest) {
        return {
          ok: false,
          error: {
            kind: "precondition_failed",
            expected: req.expectedRepresentationDigest,
            actual: actualDigest,
            reason: "PR representation digest mismatch",
          },
        };
      }
      pr.headRef = req.head;
      pr.headSha = headSha;
      pr.baseRef = req.base;
      pr.title = req.title;
      pr.body = req.body;
      if (takeWriteTimeout("update_pr")) {
        if (fault === "update-pr-timeout-returns-precondition-failed") {
          return {
            ok: false,
            error: {
              kind: "precondition_failed",
              expected: req.expectedPreviousRepresentationDigest,
              actual: actualDigest,
              reason: "response timed out after dispatch",
            },
          };
        }
        const reason =
          fault === "update-pr-timeout-leaks-secret"
            ? `response timed out after dispatch token=${CANARY_TOKEN}`
            : "response timed out after dispatch";
        return {
          ok: false,
          error: { kind: "ambiguous", operation: "update_pr", reason },
        };
      }
      return {
        ok: true,
        value: {
          prNumber: pr.prNumber,
          url: `https://code.example/${repo.owner}/${repo.name}/pull/${pr.prNumber}`,
          state: pr.state,
          head: pr.headRef,
          headSha: pr.headSha,
          base: pr.baseRef,
          baseSha: pr.baseSha,
          representationDigest: actualDigest,
        },
      };
    },
    probePr: async (req) => {
      const probeFault = takeProbeFault();
      if (probeFault !== null) {
        const reason =
          fault === "probe-pr-failure-leaks-secret"
            ? `injected probe failure: ${probeFault} token=${CANARY_TOKEN}`
            : `injected probe failure: ${probeFault}`;
        return { ok: false, failure: { code: probeFault, retryable: true, reason } };
      }
      const now = Date.now();
      let pr: StoredPr | undefined;
      if (req.prNumber !== undefined) {
        pr = prs.get(req.prNumber);
      } else if (req.operationId !== undefined) {
        const byOp = [...prs.values()].filter((p) => p.operationId === req.operationId);
        if (byOp.length > 1) {
          return {
            ok: true,
            result: {
              variant: "present_conflicting",
              targetId: `${repo.owner}/${repo.name}#${byOp[0]?.prNumber ?? 0}`,
              difference: {
                summary: "multiple PRs match operationId",
                mismatches: [{ field: "operationId", expected: req.operationId, actual: `${byOp.length} matches` }],
              },
              evidence: { probe: "pr_exists_matching", observedAtMs: now },
            },
          };
        }
        pr = byOp[0];
      } else {
        const byRefs = [...prs.values()].filter((p) => p.headRef === req.head && p.baseRef === req.base);
        if (byRefs.length > 1) {
          const first = byRefs[0];
          return {
            ok: true,
            result: {
              variant: "present_conflicting",
              targetId: `${repo.owner}/${repo.name}#${first?.prNumber ?? 0}`,
              difference: {
                summary: "multiple historical PRs match (head, base) without a unique operationId",
                mismatches: [{ field: "operationId", expected: "unique_match", actual: `${byRefs.length} matches` }],
              },
              evidence: {
                probe: "pr_exists_matching",
                observedAtMs: now,
                ...(first !== undefined ? { prNumber: first.prNumber } : {}),
              },
            },
          };
        }
        pr = byRefs[0];
      }
      if (pr === undefined) {
        return {
          ok: true,
          result: {
            variant: "absent",
            authoritative: false,
            observedAt: now,
            evidence: { probe: "pr_exists_matching", observedAtMs: now },
          },
        };
      }
      const actualDigest = digestOfPr(pr);
      const mismatches: ProbeFieldMismatch[] = [];
      if (
        fault !== "probe-pr-ignores-operation-id-with-pr-number" &&
        req.operationId !== undefined &&
        pr.operationId !== req.operationId
      ) {
        mismatches.push({ field: "operationId", expected: req.operationId, actual: pr.operationId });
      }
      if (fault !== "probe-pr-ignores-head-sha" && pr.headSha !== req.expectedHeadSha) {
        mismatches.push({ field: "headSha", expected: req.expectedHeadSha, actual: pr.headSha });
      }
      if (pr.baseRef !== req.base) {
        mismatches.push({ field: "baseRef", expected: req.base, actual: pr.baseRef });
      }
      if (actualDigest !== req.expectedRepresentationDigest) {
        mismatches.push({
          field: "representationDigest",
          expected: req.expectedRepresentationDigest,
          actual: actualDigest,
        });
      }
      const evidence = {
        probe: req.prNumber !== undefined ? ("pr_matches_digest" as const) : ("pr_exists_matching" as const),
        observedAtMs: now,
        prNumber: pr.prNumber,
        headSha: pr.headSha,
        baseRef: pr.baseRef,
        baseSha: pr.baseSha,
        representationDigest: actualDigest,
      };
      const targetId = `${repo.owner}/${repo.name}#${pr.prNumber}`;
      if (mismatches.length > 0) {
        return {
          ok: true,
          result: {
            variant: "present_conflicting",
            targetId,
            difference: { summary: "PR state differs from expected", mismatches },
            evidence,
          },
        };
      }
      return { ok: true, result: { variant: "present_matching", targetId, evidence } };
    },
    mergePr: async (req) => {
      if (/co-authored-by:/i.test(req.commitTitle ?? "") || /co-authored-by:/i.test(req.commitMessage ?? "")) {
        return {
          ok: false,
          error: {
            kind: "policy_violation",
            rule: "co_author_trailer_forbidden",
            reason: "co-author trailers refused",
          },
        };
      }
      if (req.pocRefDetected === true || req.mergePolicy === "forbidden") {
        return {
          ok: false,
          error: { kind: "policy_violation", rule: "poc_merge_forbidden", reason: "exploratory branch merge refused" },
        };
      }
      const pr = prs.get(req.prNumber);
      if (pr === undefined) {
        return { ok: false, error: { kind: "not_found", resource: "pr", ref: String(req.prNumber) } };
      }
      if (pr.headRef.startsWith("poc/")) {
        return {
          ok: false,
          error: { kind: "policy_violation", rule: "poc_merge_forbidden", reason: "poc/* head merge refused" },
        };
      }
      const allowSecondMerge =
        pr.merged &&
        (fault === "merge-executes-twice-same-sha" ||
          (fault === "merge-repeats-after-timeout" && timedOutMerge === pr.prNumber));
      if (!allowSecondMerge && (pr.state !== "open" || pr.draft || pr.merged)) {
        return {
          ok: false,
          error: { kind: "precondition_failed", expected: "open_non_draft", actual: pr.state },
        };
      }
      const liveHeadSha = refs.get(pr.headRef) ?? pr.headSha;
      if (
        fault !== "merge-ignores-head-sha-when-both-green" &&
        (liveHeadSha !== req.expectedHeadSha || pr.headSha !== req.expectedHeadSha)
      ) {
        return {
          ok: false,
          error: { kind: "precondition_failed", expected: req.expectedHeadSha, actual: liveHeadSha },
        };
      }
      const liveBaseSha =
        allowSecondMerge || fault === "merge-checks-cached-base" ? pr.baseSha : (refs.get(pr.baseRef) ?? pr.baseSha);
      if (pr.baseRef !== req.expectedBaseRef || liveBaseSha !== req.expectedBaseSha) {
        return {
          ok: false,
          error: {
            kind: "precondition_failed",
            expected: `${req.expectedBaseRef}@${req.expectedBaseSha}`,
            actual: `${pr.baseRef}@${liveBaseSha}`,
            reason: "base_sha_moved",
          },
        };
      }
      const actualDigest = digestOfPr(pr);
      if (actualDigest !== req.expectedPrRepresentationDigest) {
        return {
          ok: false,
          error: {
            kind: "precondition_failed",
            expected: req.expectedPrRepresentationDigest,
            actual: actualDigest,
            reason: "pr_representation_changed",
          },
        };
      }
      const ignoreRequiredList = fault === "merge-ignores-required-checks-list";
      const requestedChecks = checksGreenFor(
        checksBySha,
        req.expectedHeadSha,
        req.requiredChecksOnHead,
        ignoreRequiredList,
      );
      const liveChecks =
        fault === "merge-ignores-head-sha-when-both-green"
          ? checksGreenFor(checksBySha, liveHeadSha, req.requiredChecksOnHead, ignoreRequiredList)
          : requestedChecks;
      if (!requestedChecks.green || !liveChecks.green) {
        return {
          ok: false,
          error: {
            kind: "precondition_failed",
            expected: "green",
            actual: requestedChecks.green ? liveChecks.overall : requestedChecks.overall,
            reason: "ci_not_green_on_head",
          },
        };
      }
      mergeMutationCount += 1;
      pr.merged = true;
      pr.state = "closed";
      pr.headSha = liveHeadSha;
      pr.baseSha = liveBaseSha;
      pr.mergeCommitSha = MERGED_SHA256;
      pr.firstParentSha = liveBaseSha;
      pr.mergedAtIso = "2026-12-22T12:05:00.000Z";
      refs.set(pr.baseRef, MERGED_SHA256);
      if (takeWriteTimeout("merge_pr")) {
        timedOutMerge = pr.prNumber;
        return {
          ok: false,
          error: { kind: "ambiguous", operation: "merge", reason: "response timed out after dispatch" },
        };
      }
      const receipt = {
        prNumber: pr.prNumber,
        merged: true as const,
        mergeCommitSha: pr.mergeCommitSha,
        firstParentSha: pr.firstParentSha,
        headSha: pr.headSha,
        baseRef: pr.baseRef,
        representationDigest: actualDigest,
      };
      if (fault === "merge-receipt-omits-first-parent") Reflect.deleteProperty(receipt, "firstParentSha");
      return { ok: true, value: receipt };
    },
    probeMerge: async (req) => {
      const probeFault = takeProbeFault();
      if (probeFault !== null) {
        return {
          ok: false,
          failure: { code: probeFault, retryable: true, reason: `injected probe failure: ${probeFault}` },
        };
      }
      const now = Date.now();
      const pr = prs.get(req.prNumber);
      if (pr === undefined || (!pr.merged && pr.state === "open")) {
        return {
          ok: true,
          result: {
            variant: "absent",
            authoritative: false,
            observedAt: now,
            evidence: { probe: "pr_merged_at_sha", observedAtMs: now, prNumber: req.prNumber, merged: false },
          },
        };
      }
      const trustFlag = fault === "probe-merge-trusts-merged-flag";
      const mergeCommitSha = pr.mergeCommitSha ?? (trustFlag ? MERGED_SHA256 : null);
      const firstParentSha = pr.firstParentSha ?? (trustFlag ? pr.baseSha : null);
      if (req.mergeMethod === "merge" && req.expectedBaseSha === undefined) {
        return {
          ok: false,
          failure: { code: "invalid_spec", retryable: false, reason: "merge requires an approved base SHA" },
        };
      }
      const actualDigest = digestOfPr(pr);
      const mismatches: ProbeFieldMismatch[] = [];
      if (!pr.merged) {
        mismatches.push({ field: "merged", expected: "true", actual: "false" });
      }
      if (fault !== "probe-merge-ignores-head-and-base-sha" && pr.headSha !== req.expectedHeadSha) {
        mismatches.push({ field: "headSha", expected: req.expectedHeadSha, actual: pr.headSha });
      }
      if (pr.baseRef !== req.expectedBaseRef) {
        mismatches.push({ field: "baseRef", expected: req.expectedBaseRef, actual: pr.baseRef });
      }
      if (
        fault !== "probe-merge-ignores-head-and-base-sha" &&
        req.expectedBaseSha !== undefined &&
        pr.baseSha !== req.expectedBaseSha
      ) {
        mismatches.push({ field: "baseSha", expected: req.expectedBaseSha, actual: pr.baseSha });
      }
      if (
        fault !== "probe-merge-ignores-first-parent" &&
        req.mergeMethod === "merge" &&
        req.expectedBaseSha !== undefined &&
        firstParentSha !== null &&
        firstParentSha !== req.expectedBaseSha
      ) {
        mismatches.push({ field: "firstParentSha", expected: req.expectedBaseSha, actual: firstParentSha });
      }
      if (actualDigest !== req.expectedPrRepresentationDigest) {
        mismatches.push({
          field: "representationDigest",
          expected: req.expectedPrRepresentationDigest,
          actual: actualDigest,
        });
      }
      const evidence = {
        probe: "pr_merged_at_sha" as const,
        observedAtMs: now,
        prNumber: pr.prNumber,
        headSha: pr.headSha,
        baseRef: pr.baseRef,
        baseSha: pr.baseSha,
        mergeCommitSha: pr.mergeCommitSha,
        firstParentSha: pr.firstParentSha,
        merged: pr.merged,
        representationDigest: actualDigest,
      };
      const targetId = `${repo.owner}/${repo.name}#${pr.prNumber}`;
      if (mismatches.length > 0) {
        return {
          ok: true,
          result: {
            variant: "present_conflicting",
            targetId,
            difference: { summary: "post-merge state differs from approved scope", mismatches },
            evidence,
          },
        };
      }
      if (
        mergeCommitSha === null ||
        !GIT_OBJECT_ID.test(mergeCommitSha) ||
        firstParentSha === null ||
        !GIT_OBJECT_ID.test(firstParentSha)
      ) {
        return {
          ok: false,
          failure: { code: "invalid_response", retryable: true, reason: "missing merge commit or first parent" },
        };
      }
      const proof = { ...evidence, merged: true as const, mergeCommitSha, firstParentSha };
      if (fault === "merge-timeout-probe-omits-commit" && timedOutMerge === pr.prNumber) {
        Reflect.deleteProperty(proof, "mergeCommitSha");
      }
      return { ok: true, result: { variant: "present_matching", targetId, evidence: proof } };
    },
    mirrorRepository: async ({ branch, path }) => {
      const git = (...args: string[]) =>
        execFileSync("git", args, { env: gitEnv, encoding: "utf8", stdio: "pipe" }).trim();
      const ref = `refs/heads/${branch}`;
      try {
        if (!existsSync(path))
          git("clone", "--quiet", "--bare", "--single-branch", "--branch", branch, `${served}`, path);
        else if (fault !== "copy-is-never-updated")
          git("--git-dir", path, "fetch", "--quiet", `${served}`, `+${ref}:${ref}`);
        return { ok: true, value: { revision: git("--git-dir", path, "rev-parse", ref) } };
      } catch {
        return {
          ok: false,
          error: { kind: "unavailable", statusCode: null, retryable: true, reason: "could not copy the repository" },
        };
      }
    },
    getChecks: async (_repo, sha) => {
      if (!GIT_OBJECT_ID.test(sha)) {
        return { ok: false, error: { kind: "invalid_spec", field: "sha", reason: "invalid object ID" } };
      }
      return { ok: true, value: summarizeChecks(sha, checksBySha.get(sha) ?? []) };
    },
    getPr: async (_repo, prNumber) => {
      const pr = prs.get(prNumber);
      if (pr === undefined) {
        return { ok: false, error: { kind: "not_found", resource: "pr", ref: String(prNumber) } };
      }
      return {
        ok: true,
        value: {
          prNumber: pr.prNumber,
          url: `https://code.example/${repo.owner}/${repo.name}/pull/${pr.prNumber}`,
          state: pr.state,
          merged: pr.merged,
          draft: pr.draft,
          headRef: pr.headRef,
          headSha: pr.headSha,
          baseRef: pr.baseRef,
          baseSha: pr.baseSha,
          title: pr.title,
          body: pr.body,
          authorId: "host:user:101",
          createdAtIso: pr.createdAtIso,
          updatedAtIso: pr.updatedAtIso,
          mergedAtIso: pr.mergedAtIso,
          authorship: unprovenAuthorship(`pr:${pr.prNumber}`, "host:user:101"),
        },
      };
    },
    listPrReviews: async (_repo, prNumber) => {
      if (!prs.has(prNumber)) {
        return { ok: false, error: { kind: "not_found", resource: "pr", ref: String(prNumber) } };
      }
      return { ok: true, value: [...(reviewsByPr.get(prNumber) ?? [])] };
    },
    closePr: async ({ prNumber, expectedHeadSha, comment }) => {
      const pr = prs.get(prNumber);
      if (pr?.state !== "open" || pr.merged) {
        return {
          ok: false,
          error: { kind: "precondition_failed", expected: "open", actual: "not open", reason: PR_NOT_OPEN },
        };
      }
      const actual = refs.get(pr.headRef);
      if (pr.headSha !== expectedHeadSha || actual !== expectedHeadSha) {
        return {
          ok: false,
          error: {
            kind: "precondition_failed",
            expected: expectedHeadSha,
            actual: actual ?? "absent",
            reason: HEAD_SHA_MOVED,
          },
        };
      }
      pr.state = "closed";
      const comments = commentsByPr.get(prNumber) ?? [];
      const commentId = `close-${comments.length + 1}`;
      const authorId = "host:user:101";
      commentsByPr.set(prNumber, [
        ...comments,
        {
          commentId,
          prNumber,
          kind: "issue_comment",
          body: comment,
          authorId,
          createdAtIso: pr.updatedAtIso,
          updatedAtIso: pr.updatedAtIso,
          authorship: unprovenAuthorship(`comment:${commentId}`, authorId),
        },
      ]);
      return { ok: true, value: undefined };
    },
    listPrComments: async (_repo, prNumber) => {
      if (!prs.has(prNumber)) {
        return { ok: false, error: { kind: "not_found", resource: "pr", ref: String(prNumber) } };
      }
      return { ok: true, value: [...(commentsByPr.get(prNumber) ?? [])] };
    },
    verifyPocBranchProtection: async (_repo, policy) => {
      const checkName = policy.pocGuardCheckName ?? "poc-merge-guard";
      const missing: string[] = [];
      if (pocProtection.requiredCheckOnDefaultBranch !== checkName) missing.push("missing_required_status_check");
      if (pocProtection.appCanBypass) missing.push("app_can_bypass_protection");
      if (!pocProtection.guardWorkflowOnDefaultBranch) missing.push("missing_guard_workflow");
      if (missing.length > 0) {
        return { ok: true, value: { status: "not_enforced", missingReasons: missing } };
      }
      return {
        ok: true,
        value: {
          status: "enforced",
          mechanism: "required_status_check",
          checkName,
          rulesetOrProtectionId: "ruleset-1",
        },
      };
    },
    verifyWebhook: async (input) => {
      const signatureHeader = headerCaseInsensitive(input.headers, "x-host-signature");
      const event = headerCaseInsensitive(input.headers, "x-host-event");
      const deliveryId = headerCaseInsensitive(input.headers, "x-host-delivery") ?? "";
      if (signatureHeader === undefined || event === undefined || !/^sha256=[0-9a-f]{64}$/.test(signatureHeader)) {
        return { ok: false, error: { kind: "webhook_invalid", reason: "missing or malformed signature header" } };
      }
      const rawBytes =
        typeof input.rawBody === "string" ? Buffer.from(input.rawBody, "utf8") : Buffer.from(input.rawBody);
      const expected = createHmac("sha256", CANARY_WEBHOOK_SECRET).update(rawBytes).digest();
      const provided = Buffer.from(signatureHeader.slice("sha256=".length), "hex");
      if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
        const reason =
          fault === "webhook-signature-mismatch-leaks-secret"
            ? `signature mismatch using secret ${CANARY_WEBHOOK_SECRET}`
            : "signature mismatch";
        return { ok: false, error: { kind: "webhook_invalid", reason } };
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawBytes.toString("utf8"));
      } catch {
        return { ok: false, error: { kind: "webhook_invalid", reason: "invalid JSON body" } };
      }
      if (!isPlainRecord(parsed)) {
        return { ok: false, error: { kind: "webhook_invalid", reason: "webhook payload must be an object" } };
      }
      if (event === "push") {
        const ref = typeof parsed.ref === "string" ? parsed.ref : "";
        const beforeSha = typeof parsed.before === "string" ? parsed.before : null;
        const afterSha = typeof parsed.after === "string" ? parsed.after : null;
        const forced = parsed.forced === true;
        const normalized: CodeHostWebhookEvent = {
          kind: "push",
          deliveryId,
          repo,
          ref,
          beforeSha,
          afterSha,
          forced,
        };
        return { ok: true, value: normalized };
      }
      return { ok: true, value: { kind: "ignored", event, deliveryId } };
    },
  };
  const signHostWebhook = (rawBody: Uint8Array | string): string => {
    const bytes = typeof rawBody === "string" ? Buffer.from(rawBody, "utf8") : Buffer.from(rawBody);
    return `sha256=${createHmac("sha256", CANARY_WEBHOOK_SECRET).update(bytes).digest("hex")}`;
  };
  const pushBody = JSON.stringify({
    ref: `refs/heads/${repo.defaultBranch}`,
    before: SHA256,
    after: NEXT_SHA256,
    forced: false,
  });
  const ignoredBody = JSON.stringify({ ok: true });

  return {
    host,
    repo,
    mirrorPath: "/virtual/mirror.git",
    baseSha: SHA256,
    nextSha: NEXT_SHA256,
    secondSha: SECOND_SHA256,
    thirdSha: THIRD_SHA256,
    canarySecrets: [CANARY_TOKEN, CANARY_WEBHOOK_SECRET, CANARY_KEY_BYTES],
    webhooks: {
      validPush: {
        input: {
          headers: {
            "x-host-event": "push",
            "x-host-delivery": "deliv-1",
            "x-host-signature": signHostWebhook(pushBody),
          },
          rawBody: pushBody,
        },
        expectedDeliveryId: "deliv-1",
        expectedRef: `refs/heads/${repo.defaultBranch}`,
        expectedAfterSha: NEXT_SHA256,
      },
      validIgnored: {
        input: {
          headers: {
            "X-Host-Event": "ping",
            "X-Host-Delivery": "deliv-2",
            "X-Host-Signature": signHostWebhook(ignoredBody),
          },
          rawBody: ignoredBody,
        },
        expectedEvent: "ping",
        expectedDeliveryId: "deliv-2",
      },
      invalidDeliveries: [
        { headers: { "x-host-event": "push", "x-host-delivery": "d-3" }, rawBody: pushBody },
        {
          headers: { "x-host-event": "push", "x-host-delivery": "d-4", "x-host-signature": "sha1=deadbeef" },
          rawBody: pushBody,
        },
        {
          headers: { "x-host-event": "push", "x-host-delivery": "d-5", "x-host-signature": "sha256=deadbeef" },
          rawBody: pushBody,
        },
        {
          headers: {
            "x-host-event": "push",
            "x-host-delivery": "d-6",
            "x-host-signature": `sha256=${"0".repeat(64)}`,
          },
          rawBody: pushBody,
        },
      ],
    },
    setChecksOnSha: async (sha, entries) => {
      checksBySha.set(sha, [...entries]);
    },
    mutateRemotePr: async (prNumber, patch) => {
      const pr = prs.get(prNumber);
      if (pr === undefined) return;
      if (patch.title !== undefined) pr.title = patch.title;
      if (patch.body !== undefined) pr.body = patch.body;
      if (patch.headSha !== undefined) pr.headSha = patch.headSha;
      if (patch.baseRef !== undefined) pr.baseRef = patch.baseRef;
      if (patch.baseSha !== undefined) {
        pr.baseSha = patch.baseSha;
        refs.set(pr.baseRef, patch.baseSha);
      }
      if (patch.merged !== undefined) pr.merged = patch.merged;
      if (patch.mergeCommitSha !== undefined) pr.mergeCommitSha = patch.mergeCommitSha;
      if (patch.firstParentSha !== undefined) pr.firstParentSha = patch.firstParentSha;
    },
    setPocProtection: async (state) => {
      pocProtection = { ...state };
    },
    injectNextProbeFailure: async (kind) => {
      nextProbeFault = kind;
    },
    injectNextWriteTimeout: async (target) => {
      nextWriteTimeout = target;
    },
    getMergeMutationCount: async () => mergeMutationCount,
    serveRepository: async (folder) => {
      served = folder;
    },
    seedPrDiscussion: async (prNumber) => {
      reviewsByPr.set(prNumber, [
        {
          reviewId: "rev-1",
          prNumber,
          state: "COMMENTED",
          body: "Looks reasonable",
          commitSha: NEXT_SHA256,
          authorId: "host:user:202",
          submittedAt: "2026-12-22T12:03:00.000Z",
          authorship: unprovenAuthorship("review:rev-1", "host:user:202"),
        },
      ]);
      commentsByPr.set(prNumber, [
        {
          commentId: "cmt-1",
          prNumber,
          kind: "issue_comment",
          body: "Checking details",
          authorId: "host:user:303",
          createdAtIso: "2026-12-22T12:04:00.000Z",
          updatedAtIso: "2026-12-22T12:04:00.000Z",
          authorship: unprovenAuthorship("comment:cmt-1", "host:user:303"),
        },
      ]);
    },
    dispose: async () => {},
  };
}
