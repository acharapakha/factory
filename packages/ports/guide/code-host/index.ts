// A teaching connector for one in-memory repository. Replace the remote with the host's API and Git transport.
import { createHash } from "node:crypto";
import type {
  CheckEntry,
  ChecksSummary,
  CodeHost,
  CodeHostConnector,
  CodeHostEffectDeclaration,
  CodeHostError,
  CodeHostLiveFacts,
  CodeHostProbeFailureCode,
  CodeHostProbeOutcome,
  CodeHostRepo,
  CodeHostResult,
  LivePrState,
  MergeQueue,
  OpenPrRequest,
  ProbeEvidence,
  ProbeFieldMismatch,
  RenderRequest,
  Sha256Digest,
  StrippedConstructKind,
  UpdatePrRequest,
} from "@acharapakha/factory-ports/code-host";

export const repo = { owner: "example", name: "project", defaultBranch: "main" };
export const baseSha = "a".repeat(40);
export const nextSha = "b".repeat(40);
export const secondSha = "c".repeat(40);
export const thirdSha = "d".repeat(40);

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
type Pr = Omit<Mutable<LivePrState>, "representationDigest"> & {
  operationId: string;
  comments: { body: string }[];
  mergeCommitSha: string | null;
  firstParentSha: string | null;
};
type Write = "push_branch" | "open_pr" | "update_pr" | "merge_pr";

export function memoryRemote() {
  const refs = new Map([[repo.defaultBranch, baseSha]]);
  const parents = new Map([
    [baseSha, []],
    [nextSha, [baseSha]],
    [secondSha, [baseSha]],
    [thirdSha, [baseSha]],
  ]);
  const pushed = new Set([baseSha]);
  const checks = new Map<string, readonly CheckEntry[]>();
  const pulls = new Map<number, Pr>();
  const mirrors = new Map<string, string>();
  let probeFault: CodeHostProbeFailureCode | undefined;
  let lostReply: Write | undefined;
  let pushes = 0;
  let merges = 0;
  const includes = (base: string, head: string): boolean =>
    base === head || (parents.get(head) ?? []).some((parent) => includes(base, parent));
  return {
    refs,
    parents,
    pushed,
    checks,
    pulls,
    mirrors,
    includes,
    setChecks(revision: string, entries: readonly CheckEntry[]) {
      checks.set(revision, [...entries]);
    },
    recordPush(branch: string, revision: string, mirrorPath?: string) {
      pushes++;
      if (branch !== repo.defaultBranch && !parents.has(revision)) {
        const origin = (mirrorPath ? mirrors.get(mirrorPath) : undefined) ?? [...mirrors.values()].at(-1) ?? baseSha;
        parents.set(revision, [origin]);
      }
      if (branch !== repo.defaultBranch && !checks.has(revision))
        checks.set(revision, [{ name: "check", kind: "check_run", status: "completed", conclusion: "success" }]);
      refs.set(branch, revision);
      pushed.add(revision);
      for (const pr of pulls.values()) if (pr.state === "open" && pr.headRef === branch) pr.headSha = revision;
    },
    recordMerge(pr: Pr) {
      merges++;
      pr.firstParentSha = refs.get(pr.baseRef) ?? null;
      pr.baseSha = pr.firstParentSha ?? pr.baseSha;
      pr.mergeCommitSha = createHash("sha1").update(`${pr.baseSha}:${pr.headSha}:${merges}`).digest("hex");
      parents.set(pr.mergeCommitSha, [pr.baseSha, pr.headSha]);
      pushed.add(pr.mergeCommitSha);
      refs.set(pr.baseRef, pr.mergeCommitSha);
      pr.merged = true;
      pr.state = "closed";
      return pr.mergeCommitSha;
    },
    countPushes: () => pushes,
    countMerges: () => merges,
    faultProbe: (code: CodeHostProbeFailureCode) => {
      probeFault = code;
    },
    loseReply: (write: Write) => {
      lostReply = write;
    },
    takeProbeFault() {
      const code = probeFault;
      probeFault = undefined;
      return code;
    },
    takeLostReply(write: Write) {
      if (lostReply !== write) return false;
      lostReply = undefined;
      return true;
    },
  };
}

const ok = <T>(value: T) => ({ ok: true, value }) as const;
const fail = (error: CodeHostError) => ({ ok: false, error }) as const;
const invalid = (field: string) => fail({ kind: "invalid_spec", field, reason: "Invalid request" });
const missing = (resource: "pr" | "ref" | "repo") => fail({ kind: "not_found", resource, ref: resource });
const policy = (rule: string) => fail({ kind: "policy_violation", rule, reason: "Write refused by policy" });
const stale = (reason: string, expected = "approved value", actual = "different value") =>
  fail({ kind: "precondition_failed", expected, actual, reason, notSent: true });
const unsupported = () =>
  fail({ kind: "unsupported", capability: "merge_queue", reason: "This host has no merge queue" });
const unknown = { status: "unknown", reason: "missing_permission" } as const;
const sha = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const branchName =
  /^(?!refs\/)(?!.*\.\.)(?!.*\.lock(?:\/|$))[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?(?:\/[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?)*$/;
const pocBranchName =
  /^poc\/(?!.*\.\.)(?!.*\.lock(?:\/|$))[a-z0-9_](?:[a-z0-9._-]*[a-z0-9_-])?(?:\/[a-z0-9_](?:[a-z0-9._-]*[a-z0-9_-])?)*$/;
const operationId = /^[A-Za-z0-9._:-]{1,128}$/;
const wireId = /^[a-zA-Z0-9][a-zA-Z0-9._:~-]{0,127}$/;
const probes = {
  git_push: "ref_equals_sha",
  open_pr: "pr_exists_matching",
  update_pr: "pr_matches_digest",
  merge: "pr_merged_at_sha",
} as const;

function digest({
  base,
  body,
  head,
  title,
}: {
  base: string;
  body: string;
  head: string;
  title: string;
}): Sha256Digest {
  return `sha256:${createHash("sha256").update(JSON.stringify({ base, body, head, title })).digest("hex")}`;
}

function render({ destination, proposerLabels, payload }: RenderRequest): ReturnType<CodeHost["render"]> {
  const {
    connectorInstanceId,
    targetRef,
    audience,
    factsRevision,
    effectClass,
    reach,
    shipping,
    triggersExecutor,
    checkedAt,
    ...extra
  } = destination;
  if (
    Object.keys(extra).length ||
    ![targetRef, audience, factsRevision].every((id) => typeof id === "string" && wireId.test(id)) ||
    (connectorInstanceId !== undefined && !wireId.test(connectorInstanceId)) ||
    typeof effectClass !== "string" ||
    !["local", "project_inert", "project_active", "outside"].includes(reach) ||
    typeof shipping !== "boolean" ||
    !["yes", "no", "unknown"].includes(triggersExecutor) ||
    typeof checkedAt !== "string"
  )
    return invalid("destination");
  if (typeof proposerLabels?.untrusted !== "boolean" || typeof proposerLabels.sensitive !== "boolean")
    return invalid("proposerLabels");
  const normalize = (text: string) => text.replace(/\r\n/g, "\n").replace(/[ \t]+$/gm, "");
  let title = normalize(payload.title);
  let body = normalize(payload.body);
  if (/<!--\s*factory:/i.test(title) || /<!--\s*factory:/i.test(body)) return policy("factory_marker");
  const stripped = new Set<StrippedConstructKind>();
  if (proposerLabels.untrusted && proposerLabels.sensitive) {
    // Treat potentially active markup as omitted in this example. Use a reviewed sanitizer for real host formatting.
    const plain = (text: string) => {
      if (/[^\p{L}\p{N}\s,!?]/u.test(text)) {
        stripped.add("external_link");
        return "Text withheld for review";
      }
      return text;
    };
    title = plain(title);
    body = plain(body);
  }
  const normalized = { ...payload, title, body };
  return ok({ ...normalized, digest: digest(normalized), safe: stripped.size === 0, stripped: [...stripped] });
}

const noChecks = (headSha: string): ChecksSummary => ({
  headSha,
  overall: "none",
  entries: [],
  awaited: "ci_never_started",
});

const failedConclusions = new Set(["failure", "cancelled", "timed_out", "action_required", "stale", "startup_failure"]);

function summarizeChecks(
  headSha: string,
  entries: readonly CheckEntry[],
  required: readonly string[] = [],
): ChecksSummary {
  const finished = (entry: CheckEntry) =>
    entry.status === "completed" && entry.conclusion !== null && entry.conclusion !== "pending";
  const failed = entries.filter(
    (entry) =>
      finished(entry) &&
      (failedConclusions.has(entry.conclusion ?? "") ||
        (entry.conclusion !== "success" && required.includes(entry.name))),
  );
  if (failed.length) {
    const names = [
      ...new Set(
        failed.map(({ name }) => name.replace(/[^A-Za-z0-9._~-]+/g, "_").replace(/^_+|_+$/g, "")).filter(Boolean),
      ),
    ];
    return {
      headSha,
      overall: "failed",
      entries,
      awaited: names.length ? `ci_failed:${names.join(":")}`.slice(0, 128) : "ci_failed",
    };
  }
  if (!entries.every(finished)) return { headSha, overall: "pending", entries };
  if (!entries.length) return noChecks(headSha);
  const missing = required.find((name) => !entries.some((entry) => entry.name === name));
  if (missing)
    return {
      headSha,
      overall: "pending",
      entries,
      awaited: `ci_check_missing:${missing.replace(/[^A-Za-z0-9._:~-]+/g, "_")}`.slice(0, 128),
    };
  if (!entries.some(({ conclusion }) => conclusion === "success"))
    return { headSha, overall: "pending", entries, awaited: "ci_only_skipped" };
  return { headSha, overall: "green", entries };
}

function observe(evidence: ProbeEvidence, differences: readonly ProbeFieldMismatch[] = []): CodeHostProbeOutcome {
  const targetId =
    evidence.prNumber === undefined
      ? `refs/heads/${evidence.branch}`
      : `${repo.owner}/${repo.name}#${evidence.prNumber}`;
  if (differences.length)
    return {
      ok: true,
      result: {
        variant: "present_conflicting",
        targetId,
        evidence,
        difference: { summary: "Observed values differ", mismatches: differences },
      },
    };
  if (evidence.probe === "pr_merged_at_sha") {
    const { mergeCommitSha, firstParentSha, merged } = evidence;
    if (!mergeCommitSha || !firstParentSha || merged !== true) return probeFailure("invalid_response");
    return {
      ok: true,
      result: {
        variant: "present_matching",
        targetId,
        evidence: { ...evidence, probe: evidence.probe, merged, mergeCommitSha, firstParentSha },
      },
    };
  }
  return {
    ok: true,
    result: { variant: "present_matching", targetId, evidence: { ...evidence, probe: evidence.probe } },
  };
}

const probeFailure = (code: CodeHostProbeFailureCode): CodeHostProbeOutcome => ({
  ok: false,
  failure: { code, retryable: true, reason: "The host observation was incomplete" },
});
const absent = (evidence: ProbeEvidence): CodeHostProbeOutcome => ({
  ok: true,
  result: { variant: "absent", authoritative: false, observedAt: evidence.observedAtMs, evidence },
});
const diff = (...values: readonly [ProbeFieldMismatch["field"], unknown, unknown][]) =>
  values
    .filter(([, expected, actual]) => expected !== undefined && expected !== actual)
    .map(([field, expected, actual]) => ({ field, expected: String(expected), actual: String(actual) }));

function livePr(pr: Pr): LivePrState {
  const { operationId: _operation, comments: _comments, mergeCommitSha: _merge, firstParentSha: _parent, ...live } = pr;
  return { ...live, representationDigest: digest({ ...pr, head: pr.headRef, base: pr.baseRef }) };
}

export function connectorFor(remote: ReturnType<typeof memoryRemote>): CodeHostConnector {
  return {
    id: "code-host",
    title: "Example code host",
    open({ secret }): CodeHost & MergeQueue {
      const { refs, pulls } = remote;
      // Real transport uses this scoped token to authenticate each call. The memory transport only needs a nonempty login.
      const authed = async () => Boolean(await secret("token").catch(() => undefined));
      const authFailed = () => fail({ kind: "auth_failed", reason: "The host login is unavailable" });
      const forRepo = (asked: CodeHostRepo) => asked.owner === repo.owner && asked.name === repo.name;
      const writeResult = <T>(write: Write, value: T): CodeHostResult<T> =>
        remote.takeLostReply(write)
          ? fail({ kind: "ambiguous", operation: write, reason: "The reply was lost" })
          : ok(value);
      const probe = async (repo: Parameters<CodeHost["getChecks"]>[0], read: () => CodeHostProbeOutcome) => {
        if (!(await authed())) return probeFailure("auth_failed");
        if (!forRepo(repo)) return probeFailure("invalid_spec");
        const fault = remote.takeProbeFault();
        return fault ? probeFailure(fault) : read();
      };
      const ref = (branch: string) => {
        const revision = refs.get(branch);
        return revision
          ? ({ status: "known", state: "present", sha: revision } as const)
          : ({ status: "known", state: "absent" } as const);
      };
      const receipt = (pr: Pr) => ({
        prNumber: pr.prNumber,
        url: `https://host.example/pulls/${pr.prNumber}`,
        state: pr.state,
        head: pr.headRef,
        headSha: pr.headSha,
        base: pr.baseRef,
        baseSha: pr.baseSha,
        representationDigest: livePr(pr).representationDigest,
      });
      const prWriteError = (req: OpenPrRequest | UpdatePrRequest) => {
        if (!forRepo(req.repo)) return missing("repo");
        if (
          (req.head.startsWith("poc/") || req.pocRefDetected || req.mergePolicy === "forbidden") &&
          [repo.defaultBranch, ...(req.protectedBranches ?? [])].includes(req.base)
        )
          return policy("exploratory_pr");
        if (!branchName.test(req.base) || !branchName.test(req.head) || !sha.test(req.expectedHeadSha))
          return invalid("head");
        if (refs.get(req.head) !== req.expectedHeadSha) return stale("head_sha_moved");
        if (digest(req) !== req.expectedRepresentationDigest) return stale("representation_changed");
      };
      return {
        manifest: () =>
          Object.entries(probes).map(
            ([effectClass, probe]) =>
              ({
                effectClass: effectClass as keyof typeof probes,
                probe,
                reach_floor: "outside",
                shipping: effectClass === "merge",
                tier: effectClass === "merge" ? "T3" : "T1",
                caller_controlled: [],
                live_facts: [],
                triggers_executor: { probe: "workflow_triggers_for_ref", on_unknown: "outside" },
                absenceAuthoritativeAfter: "never",
              }) satisfies CodeHostEffectDeclaration,
          ),
        render,
        async liveFacts(target) {
          if (!(await authed())) return authFailed();
          if (!forRepo(target.repo)) return missing("repo");
          const { branch, baseBranch = repo.defaultBranch, headSha, prNumber, pushedCommitTree } = target;
          const base = refs.get(baseBranch);
          const head = headSha ?? refs.get(branch);
          const pr = prNumber === undefined ? undefined : pulls.get(prNumber);
          const localMirror =
            head !== undefined && pushedCommitTree?.commitSha === head ? pushedCommitTree.mirrorPath : undefined;
          const origin =
            head !== undefined && remote.parents.has(head)
              ? head
              : localMirror
                ? (remote.mirrors.get(localMirror) ?? [...remote.mirrors.values()].at(-1) ?? baseSha)
                : undefined;
          return ok({
            checkedAtMs: Date.now(),
            ref_state: ref(branch),
            base_ref: ref(baseBranch),
            branch_protection: unknown,
            repo_visibility: unknown,
            checks_on_head: headSha
              ? {
                  status: "known",
                  checks: summarizeChecks(headSha, remote.checks.get(headSha) ?? [], target.requiredChecks),
                }
              : { status: "not_applicable" },
            pr_state: pr
              ? { status: "known", pr: livePr(pr) }
              : prNumber === undefined
                ? { status: "not_applicable" }
                : unknown,
            headIncludesBase:
              base && head && (remote.pushed.has(head) || Boolean(localMirror)) && origin
                ? {
                    status: "known",
                    headSha: head,
                    baseBranch,
                    baseSha: base,
                    includesBase: remote.includes(base, origin),
                  }
                : { status: "unknown", reason: "ancestry_unverified" },
          } satisfies CodeHostLiveFacts);
        },
        async mirrorRepository({ repo, branch, path }) {
          if (!(await authed())) return authFailed();
          if (!forRepo(repo)) return missing("repo");
          const revision = refs.get(branch);
          if (!revision) return missing("ref");
          remote.mirrors.set(path, revision);
          return ok({ revision });
        },
        async pushBranch(req) {
          if (!(await authed())) return authFailed();
          if (!forRepo(req.repo)) return missing("repo");
          const { branch, headSha, expectedOldSha } = req;
          if (!branchName.test(branch) || !sha.test(headSha) || (expectedOldSha !== null && !sha.test(expectedOldSha)))
            return invalid("ref");
          if ((req.workType === "poc" || req.branchPolicy === "poc_only") && !pocBranchName.test(branch))
            return policy("exploratory_push");
          const previousSha = refs.get(branch) ?? null;
          if (previousSha !== expectedOldSha)
            return stale("head_sha_moved", expectedOldSha ?? "absent", previousSha ?? "absent");
          remote.recordPush(branch, headSha, req.mirrorPath);
          return writeResult("push_branch", { branch, headSha, previousSha });
        },
        probeRef: (req) =>
          probe(req.repo, () => {
            if (!branchName.test(req.branch) || !sha.test(req.expectedSha)) return probeFailure("invalid_spec");
            const headSha = refs.get(req.branch) ?? null;
            const evidence = {
              probe: "ref_equals_sha",
              branch: req.branch,
              headSha,
              observedAtMs: Date.now(),
            } as const;
            return headSha ? observe(evidence, diff(["headSha", req.expectedSha, headSha])) : absent(evidence);
          }),
        async openPr(req) {
          if (!(await authed())) return authFailed();
          if (!operationId.test(req.operationId)) return invalid("operationId");
          const problem = prWriteError(req);
          if (problem) return problem;
          const previous = [...pulls.values()].find((pr) => pr.operationId === req.operationId);
          if (previous) {
            const read = receipt(previous);
            return read.head === req.head &&
              read.headSha === req.expectedHeadSha &&
              read.base === req.base &&
              read.representationDigest === req.expectedRepresentationDigest
              ? ok(read)
              : stale("operation_changed");
          }
          const baseSha = refs.get(req.base);
          if (!baseSha) return missing("ref");
          const pr: Pr = {
            prNumber: pulls.size + 1,
            state: "open",
            merged: false,
            draft: req.draft ?? false,
            operationId: req.operationId,
            headRef: req.head,
            headSha: req.expectedHeadSha,
            baseRef: req.base,
            baseSha,
            title: req.title,
            body: req.body,
            comments: [],
            mergeCommitSha: null,
            firstParentSha: null,
          };
          pulls.set(pr.prNumber, pr);
          return writeResult("open_pr", receipt(pr));
        },
        async updatePr(req) {
          if (!(await authed())) return authFailed();
          const problem = prWriteError(req);
          if (problem) return problem;
          const pr = pulls.get(req.prNumber);
          if (!pr) return missing("pr");
          if (
            pr.state !== "open" ||
            pr.headRef !== req.head ||
            pr.baseRef !== req.base ||
            livePr(pr).representationDigest !== req.expectedPreviousRepresentationDigest
          )
            return stale("pull_request_changed");
          Object.assign(pr, { title: req.title, body: req.body });
          return writeResult("update_pr", receipt(pr));
        },
        async closePr(req) {
          if (!(await authed())) return authFailed();
          if (!forRepo(req.repo)) return missing("repo");
          const pr = pulls.get(req.prNumber);
          if (!pr) return missing("pr");
          if (pr.state !== "open" || pr.merged) return stale("pr_not_open");
          if (refs.get(pr.headRef) !== req.expectedHeadSha) return stale("head_sha_moved");
          pr.state = "closed";
          pr.comments.push({ body: req.comment });
          return ok(undefined);
        },
        probePr: (req) =>
          probe(req.repo, () => {
            const label = {
              probe: req.operationId === undefined ? "pr_matches_digest" : "pr_exists_matching",
              observedAtMs: Date.now(),
            } as const;
            const candidates = [...pulls.values()].filter((pr) =>
              req.operationId === undefined
                ? pr.headRef === req.head && pr.baseRef === req.base
                : pr.operationId === req.operationId,
            );
            if (req.prNumber === undefined && candidates.length > 1) return probeFailure("invalid_response");
            const pr = req.prNumber === undefined ? candidates[0] : pulls.get(req.prNumber);
            if (!pr) return absent(label);
            const { prNumber, headSha, baseRef, representationDigest } = livePr(pr);
            return observe(
              { ...label, prNumber, headSha, baseRef, representationDigest },
              diff(
                ["operationId", req.operationId, pr.operationId],
                ["headSha", req.expectedHeadSha, headSha],
                ["baseRef", req.base, baseRef],
                ["representationDigest", req.expectedRepresentationDigest, representationDigest],
              ),
            );
          }),
        async mergePr(req) {
          if (!(await authed())) return authFailed();
          if (!forRepo(req.repo)) return missing("repo");
          if (
            req.pocRefDetected ||
            req.mergePolicy === "forbidden" ||
            req.headRef.startsWith("poc/") ||
            /^co-authored-by:/im.test(req.commitMessage ?? "")
          )
            return policy("merge_guard");
          const pr = pulls.get(req.prNumber);
          if (!pr) return missing("pr");
          if (pr.state !== "open" || pr.headRef !== req.headRef || refs.get(pr.headRef) !== req.expectedHeadSha)
            return stale("head_sha_moved");
          return writeResult("merge_pr", {
            prNumber: pr.prNumber,
            merged: true,
            mergeCommitSha: remote.recordMerge(pr),
          });
        },
        probeMerge: (req) =>
          probe(req.repo, () => {
            const label = { probe: "pr_merged_at_sha", observedAtMs: Date.now(), prNumber: req.prNumber } as const;
            const pr = pulls.get(req.prNumber);
            if (!pr?.merged) return absent(label);
            const { headSha, baseRef, baseSha, merged, representationDigest } = livePr(pr);
            const { mergeCommitSha, firstParentSha } = pr;
            return observe(
              { ...label, headSha, baseRef, baseSha, merged, representationDigest, mergeCommitSha, firstParentSha },
              diff(
                ["headSha", req.expectedHeadSha, headSha],
                ["baseRef", req.expectedBaseRef, baseRef],
                ["baseSha", req.expectedBaseSha, baseSha],
                ["firstParentSha", req.expectedBaseSha, firstParentSha],
                ["representationDigest", req.expectedPrRepresentationDigest, representationDigest],
              ),
            );
          }),
        async getChecks(repo, headSha, requiredChecks = []) {
          if (!(await authed())) return authFailed();
          if (!forRepo(repo)) return missing("repo");
          if (
            !Array.isArray(requiredChecks) ||
            !requiredChecks.every((name) => typeof name === "string" && name.trim())
          )
            return invalid("requiredChecks");
          return sha.test(headSha)
            ? ok(summarizeChecks(headSha, remote.checks.get(headSha) ?? [], requiredChecks))
            : invalid("headSha");
        },
        async readQueue(req) {
          if (!(await authed())) return authFailed();
          if (!forRepo(req.repo)) return missing("repo");
          const pr = pulls.get(req.prNumber);
          if (!pr) return missing("pr");
          const { headSha, baseRef, mergeCommitSha } = pr;
          const result =
            pr.merged && mergeCommitSha
              ? ({ status: "merged", mergeCommitSha } as const)
              : ({ status: pr.state === "open" ? "not_queued" : "closed" } as const);
          return ok({
            pr: livePr(pr),
            pullRequestId: String(pr.prNumber),
            enabled: false,
            baseTip: refs.get(baseRef) ?? null,
            current: { ...result, headSha, baseRef, observedAtMs: Date.now() },
          });
        },
        async enqueuePr() {
          return unsupported();
        },
        async dequeuePr() {
          return unsupported();
        },
      };
    },
  };
}

export const connector = connectorFor(memoryRemote());
