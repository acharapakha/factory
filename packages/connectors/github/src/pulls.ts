import {
  CODE_HOST_EFFECT_CLASSES,
  CODE_HOST_REACH_FACTS,
  type CodeHost,
  type CodeHostEffectDeclaration,
  type CodeHostProbeOutcome,
  type CodeHostRepo,
  type CodeHostResult,
  HEAD_SHA_MOVED,
  type OpenPrRequest,
  PR_NOT_OPEN,
  type PrReceipt,
  type UpdatePrRequest,
} from "@acharapakha/factory-ports/code-host";
import {
  fetchBranchProtection,
  fetchRepoVisibility,
  isPositiveInt,
  lookupBranchRef,
  type OpenReadSession,
  type ReadSession,
} from "./facts.ts";
import { fail, invalid, ok, record } from "./http.ts";
import { SETTLE_TIME } from "./limits.ts";
import { mergeGuard, prepareMerge } from "./merge.ts";
import { operationMarker } from "./operation.ts";
import { branch, decodePr, provenance, prUrl, readPr, readWith, sha, validTarget } from "./pr-read.ts";
import { failure, history, probeError, probeMerge, probePr, validDigest, validOperation } from "./probes.ts";
import { parseGuardPolicy, verifyGuard } from "./protection.ts";
import { normalizePrText, prRepresentationDigest } from "./render.ts";
import { ambiguous, type OpenWriter, precondition, unreadable, violation, type Writer, writeWith } from "./write.ts";

const rebaseRefusal = "The GitHub connector cannot verify the base of a rebase. Use merge or squash.";

/**
 * When an absence is proof. For `open_pr` and `merge`:
 * - The probe reads the pull request itself or every page of the list, never a search index.
 * - The request leaves within WRITE_WITHIN_MS, and GitHub ends a REST request after ten seconds.
 *   https://docs.github.com/en/rest/using-the-rest-api/troubleshooting-the-rest-api#timeouts
 * - GitHub refuses a second open pull request for the same two branches, and a merge whose head isn't `sha`.
 *
 * For `git_push` the probe reads the refs themselves. Git can go on alone when its host is killed, and GitHub states no
 * time limit for a push, so one can still land later. The lease and the exact commit rule out a second effect: a late
 * push only leaves the approved commit on the branch it names. The caller must therefore own that branch.
 *
 * `update_pr` stays `never`: the request carries no condition, and an update that is missing looks like a conflict.
 */
const ABSENT_AFTER = { git_push: SETTLE_TIME, open_pr: SETTLE_TIME, update_pr: "never", merge: SETTLE_TIME } as const;

function manifest(): CodeHostEffectDeclaration[] {
  const probes = {
    git_push: "ref_equals_sha",
    open_pr: "pr_exists_matching",
    update_pr: "pr_matches_digest",
    merge: "pr_merged_at_sha",
  } as const;
  return CODE_HOST_EFFECT_CLASSES.map((effectClass) => ({
    effectClass,
    reach_floor: effectClass === "merge" ? "project_active" : "project_inert",
    shipping: effectClass === "merge",
    caller_controlled: [],
    live_facts: [...CODE_HOST_REACH_FACTS],
    triggers_executor: { probe: "workflow_triggers_for_ref", on_unknown: "project_active" },
    probe: probes[effectClass],
    absenceAuthoritativeAfter: ABSENT_AFTER[effectClass],
    tier: effectClass === "merge" ? "T3" : "T1",
  }));
}

export function validPolicy(req: { pocRefDetected?: boolean; mergePolicy?: string }) {
  return (
    (req.pocRefDetected === undefined || typeof req.pocRefDetected === "boolean") &&
    (req.mergePolicy === undefined || req.mergePolicy === "allowed" || req.mergePolicy === "forbidden")
  );
}
function guard(req: OpenPrRequest | UpdatePrRequest) {
  const { head, base, title, body, protectedBranches } = req;
  if (
    !validTarget(req.repo) ||
    !validPolicy(req) ||
    !branch(head) ||
    !branch(base) ||
    head === base ||
    !sha(req.expectedHeadSha) ||
    typeof title !== "string" ||
    !title.trim() ||
    !title.isWellFormed() ||
    typeof body !== "string" ||
    !body.isWellFormed() ||
    (protectedBranches !== undefined &&
      (!Array.isArray(protectedBranches) || !Array.from(protectedBranches).every(branch)))
  )
    return invalid("pull");
  if (/<!--\s*factory\s*:/i.test(`${title}\n${body}`)) return violation("spoofed_step_marker");
  if (prRepresentationDigest(req) !== req.expectedRepresentationDigest) return invalid("expectedRepresentationDigest");
  if (
    (head.startsWith("poc/") || req.pocRefDetected || req.mergePolicy === "forbidden") &&
    (req.repo.defaultBranch === base || protectedBranches?.includes(base))
  )
    return violation("poc_pr_to_protected_forbidden");
}

async function change(
  s: ReadSession,
  send: Writer,
  req: OpenPrRequest | UpdatePrRequest,
): Promise<CodeHostResult<PrReceipt>> {
  const { repo, head, base, expectedHeadSha, expectedRepresentationDigest } = req;
  const opening = "operationId" in req;
  const operation = opening ? "open_pr" : "update_pr";
  if (head.startsWith("poc/") || req.pocRefDetected || req.mergePolicy === "forbidden") {
    const visibility = await fetchRepoVisibility(s, repo.owner, repo.name);
    const ref = await lookupBranchRef(s, base);
    if (visibility.status !== "known" || visibility.defaultBranch === base || !sha(ref.sha))
      return violation("poc_pr_to_protected_forbidden");
    const protection = await fetchBranchProtection(s, repo.owner, repo.name, base, visibility, {
      status: "known",
      state: "present",
      sha: ref.sha,
    });
    if (protection.status !== "known" || protection.protected) return violation("poc_pr_to_protected_forbidden");
  }
  let marker: string;
  let prHead: string | undefined;
  if (opening) {
    marker = operationMarker(req.operationId);
    const existing = await history(s, repo, head, base, marker);
    if (!existing.ok) return unreadable();
    if (existing.value.length) return ambiguous(operation);
  } else {
    const result = await readPr(s, repo, req.prNumber);
    if (!result.ok) return unreadable();
    const { pr } = result.value;
    if (
      pr.state !== "open" ||
      pr.merged ||
      pr.draft ||
      pr.headRef !== head ||
      pr.baseRef !== base ||
      pr.representationDigest !== req.expectedPreviousRepresentationDigest
    )
      return precondition("pr_representation_changed");
    marker = result.value.marker;
    prHead = pr.headSha;
  }
  const live = await lookupBranchRef(s, head);
  if (live.state !== "present") return unreadable();
  if (live.sha !== expectedHeadSha) return precondition("head_sha_moved");
  if (prHead !== undefined && prHead !== live.sha) return unreadable();
  const { title, body } = normalizePrText(req);
  const payload = { title, body: body + marker };
  const response = opening
    ? await send("POST", "", { head, base, ...payload, draft: req.draft ?? false })
    : await send("PATCH", `/${req.prNumber}`, payload);
  if (!response.ok) return response;
  const raw = response.value.body;
  if (response.value.status !== (opening ? 201 : 200) || !record(raw) || !isPositiveInt(raw.number))
    return ambiguous(operation);
  const n = opening ? raw.number : req.prNumber;
  const parsed = decodePr(s, repo, n, raw);
  const url = prUrl(s.hostname, repo, n, raw);
  if (!parsed.ok || !url || parsed.value.marker !== marker) return ambiguous(operation);
  const { pr } = parsed.value;
  if (
    pr.state !== "open" ||
    pr.merged ||
    pr.headRef !== head ||
    pr.headSha !== expectedHeadSha ||
    pr.baseRef !== base ||
    pr.representationDigest !== expectedRepresentationDigest ||
    (opening && pr.draft !== (req.draft ?? false))
  )
    return ambiguous(operation);
  return ok({
    prNumber: n,
    url,
    state: pr.state,
    head,
    headSha: pr.headSha,
    base,
    baseSha: pr.baseSha,
    representationDigest: pr.representationDigest,
  });
}

export function pullOperations(
  open: OpenReadSession,
  writer: OpenWriter,
  connectorInstanceId: string,
  now: () => number,
): Pick<
  CodeHost,
  | "manifest"
  | "openPr"
  | "updatePr"
  | "closePr"
  | "mergePr"
  | "probePr"
  | "probeMerge"
  | "getPr"
  | "getChecks"
  | "listPrReviews"
  | "listPrComments"
  | "verifyPocBranchProtection"
> {
  const write = writeWith(writer, now);
  const read = readWith(open);
  async function probe(repo: CodeHostRepo, run: (s: ReadSession, repo: CodeHostRepo) => Promise<CodeHostProbeOutcome>) {
    const result = await read(repo, async (s, target) => ok(await run(s, target)));
    return result.ok ? result.value : probeError(result.error);
  }
  return {
    manifest,
    ...provenance(open, connectorInstanceId),
    async openPr(input) {
      const req = { ...input, repo: { ...input?.repo } };
      if (!validOperation(req.operationId) || (req.draft !== undefined && typeof req.draft !== "boolean"))
        return invalid("openPr");
      return guard(req) ?? write(req.repo, "open_pr", (s, send) => change(s, send, req));
    },
    async updatePr(input) {
      const req = { ...input, repo: { ...input?.repo } };
      if (
        "operationId" in req ||
        !isPositiveInt(req.prNumber) ||
        !validDigest(req.expectedPreviousRepresentationDigest)
      )
        return invalid("updatePr");
      return guard(req) ?? write(req.repo, "update_pr", (s, send) => change(s, send, req));
    },
    async closePr(input) {
      const repo = { ...input?.repo };
      const { prNumber, expectedHeadSha, comment } = { ...input };
      if (
        !validTarget(repo) ||
        !isPositiveInt(prNumber) ||
        !sha(expectedHeadSha) ||
        typeof comment !== "string" ||
        !comment.trim() ||
        !comment.isWellFormed() ||
        /[\r\n\u2028\u2029]/.test(comment)
      )
        return invalid("closePr");
      return write(repo, "close_pr", async (s, send) => {
        const result = await readPr(s, repo, prNumber);
        if (!result.ok) return unreadable();
        const { pr } = result.value;
        if (pr.state !== "open" || pr.merged) return precondition(PR_NOT_OPEN);
        const live = await lookupBranchRef(s, pr.headRef);
        if (live.state !== "present") return unreadable();
        if (live.sha !== expectedHeadSha) return precondition(HEAD_SHA_MOVED);
        if (pr.headSha !== live.sha) return unreadable();

        const closed = await send("PATCH", `/${prNumber}`, { state: "closed" });
        if (!closed.ok) return closed;
        const confirmed = decodePr(s, repo, prNumber, closed.value.body);
        if (
          closed.value.status !== 200 ||
          !confirmed.ok ||
          confirmed.value.pr.state !== "closed" ||
          confirmed.value.pr.merged ||
          confirmed.value.pr.headRef !== pr.headRef ||
          confirmed.value.pr.headSha !== expectedHeadSha
        )
          return ambiguous("close_pr");

        // A failed comment must not cause the close or the comment to be sent again.
        await send("POST", `/issues/${prNumber}/comments`, { body: comment });
        return ok(undefined);
      });
    },
    async mergePr(input) {
      const req = { ...input, repo: { ...input?.repo } };
      if (req.mergeMethod === "rebase")
        return fail({ kind: "unsupported", capability: "rebase", reason: rebaseRefusal });
      if (!validPolicy(req)) return invalid("mergePolicy");
      const denied = mergeGuard(req);
      if (denied) return denied;
      const approved = { ...req, requiredChecksOnHead: [...req.requiredChecksOnHead] };
      return write(req.repo, "merge", prepareMerge(approved, now));
    },
    async probePr(input) {
      if (!input) return failure("invalid_spec");
      const req = { ...input };
      return probe(req.repo, (s, repo) => probePr(s, { ...req, repo }, now));
    },
    async probeMerge(input) {
      if (!input) return failure("invalid_spec");
      const req = { ...input };
      if (req.mergeMethod === "rebase")
        return { ok: false, failure: { code: "invalid_spec", retryable: false, reason: rebaseRefusal } };
      return probe(req.repo, (s, repo) => probeMerge(s, { ...req, repo }, now));
    },
    async verifyPocBranchProtection(repo, policy) {
      const parsed = parseGuardPolicy(policy);
      if (!parsed.ok) return parsed;
      return read(repo, (s, target) => verifyGuard(s, target, parsed.value));
    },
  };
}
