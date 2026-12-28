import {
  BASE_SHA_MOVED,
  CHECKS_CHANGED,
  CHECKS_NOT_GREEN,
  type CodeHostResult,
  type EnqueuePrRequest,
  HEAD_SHA_MOVED,
  type MergePrRequest,
  type MergeReceipt,
  PR_CHANGED,
  PR_NOT_OPEN,
} from "@acharapakha/factory-ports/code-host";
import {
  fetchChecksOnHead,
  fetchHeadIncludesBase,
  fetchRepoVisibility,
  lookupBranchRef,
  type ReadSession,
} from "./facts.ts";
import { invalid, ok, record } from "./http.ts";
import { readPr, sha } from "./pr-read.ts";
import { differences, probeMerge, validMerge } from "./probes.ts";
import { ambiguous, precondition, unreadable, violation, type Writer } from "./write.ts";

export function mergeGuard(req: MergePrRequest) {
  const { commitTitle, commitMessage, requiredChecksOnHead: checks } = req;
  if (
    req.mergeMethod === undefined ||
    req.expectedBaseSha === undefined ||
    !validMerge(req) ||
    !Array.isArray(checks) ||
    !Array.from(checks).every((v) => typeof v === "string" && v.trim()) ||
    (commitTitle !== undefined &&
      (typeof commitTitle !== "string" ||
        !commitTitle.isWellFormed() ||
        !commitTitle.trim() ||
        /[\r\n\0]/.test(commitTitle))) ||
    (commitMessage !== undefined &&
      (typeof commitMessage !== "string" ||
        !commitMessage.isWellFormed() ||
        !commitMessage.trim() ||
        commitMessage.includes("\0")))
  )
    return invalid("merge");
  if (req.mergePolicy === "forbidden" || req.pocRefDetected) return violation("poc_merge_forbidden");
  if (/co-authored-by\s*:/i.test(`${commitTitle ?? ""}\n${commitMessage ?? ""}`)) return violation("coauthor_trailer");
}

/** Whether the branch is where the approval saw it. */
async function moved(s: ReadSession, branch: string, expected: string, reason: string) {
  const ref = await lookupBranchRef(s, branch);
  if (ref.state !== "present") return unreadable();
  return ref.sha === expected ? undefined : precondition(reason);
}

// Keep the first assessment across an authentication retry, even if a replacement check also passed.
export function assessMerge(req: EnqueuePrRequest, baseSha?: string) {
  let previous: string | undefined;
  let originalMarker: string | undefined;
  return async (s: ReadSession): Promise<CodeHostResult<string>> => {
    const {
      repo,
      prNumber,
      expectedHeadSha: headSha,
      expectedBaseRef: baseRef,
      expectedPrRepresentationDigest: representationDigest,
    } = req;
    const initial = await readPr(s, repo, prNumber);
    if (!initial.ok) return unreadable();
    const { headRef } = initial.value.pr;
    const validatePr = ({ pr, marker }: typeof initial.value) => {
      if (pr.headRef.startsWith("poc/")) return violation("poc_merge_forbidden");
      if (pr.state !== "open" || pr.draft || pr.merged) return precondition(PR_NOT_OPEN);
      if (
        marker !== originalMarker ||
        pr.headRef !== headRef ||
        differences(pr, headSha, baseRef, representationDigest).length
      )
        return precondition(PR_CHANGED);
    };
    originalMarker ??= initial.value.marker;
    const refusal = validatePr(initial.value);
    if (refusal) return refusal;
    const target = {
      repo,
      branch: headRef,
      headSha,
      baseBranch: baseRef,
      effectClass: "merge" as const,
      prNumber,
      requiredChecks: req.requiredChecksOnHead,
    };
    const visibility = await fetchRepoVisibility(s, repo.owner, repo.name);
    if (visibility.status !== "known") return unreadable();
    for (let pass = 0; pass < 2; pass++) {
      if (baseSha !== undefined) {
        const live = await lookupBranchRef(s, baseRef);
        if (live.state !== "present") return unreadable();
        if (live.sha !== baseSha) return precondition(BASE_SHA_MOVED);
        const ancestry = await fetchHeadIncludesBase(s, target, baseRef, live);
        if (ancestry.status !== "known") return unreadable();
        if (!ancestry.includesBase || ancestry.baseSha !== baseSha || ancestry.headSha !== headSha)
          return precondition("ancestry_unverified");
      }
      const ids: (number | null)[] = [];
      const checks = await fetchChecksOnHead(s, target, ids);
      if (checks.status !== "known") return unreadable();
      if (checks.checks.overall !== "green" || checks.checks.headSha !== headSha)
        return precondition(CHECKS_NOT_GREEN, { checks: checks.checks });
      const current = JSON.stringify([ids, checks.checks.entries]);
      if (previous !== undefined && current !== previous) return precondition(CHECKS_CHANGED);
      previous = current;
      const drift =
        (await moved(s, headRef, headSha, HEAD_SHA_MOVED)) ??
        (baseSha === undefined ? undefined : await moved(s, baseRef, baseSha, BASE_SHA_MOVED));
      if (drift) return drift;
      const latest = await readPr(s, repo, prNumber);
      if (!latest.ok) return unreadable();
      const refusal = validatePr(latest.value);
      if (refusal) return refusal;
    }
    if (s.invalidated()) return precondition("session_invalidated");
    return ok(originalMarker);
  };
}

export function prepareMerge(req: MergePrRequest, now: () => number) {
  const assess = assessMerge(req, req.expectedBaseSha);
  return async function mergePr(s: ReadSession, write: Writer): Promise<CodeHostResult<MergeReceipt>> {
    const {
      prNumber,
      expectedHeadSha: headSha,
      expectedBaseRef: baseRef,
      expectedPrRepresentationDigest: representationDigest,
    } = req;
    const assessment = await assess(s);
    if (!assessment.ok) return assessment;
    const reply = await write("PUT", `/${prNumber}/merge`, {
      sha: headSha,
      merge_method: req.mergeMethod,
      commit_title: req.commitTitle ?? `Merge pull request #${prNumber}`,
      commit_message: req.commitMessage ?? "Merge approved changes.",
    });
    if (!reply.ok) return reply;
    const { body } = reply.value;
    if (!record(body) || body.merged !== true || !sha(body.sha)) return ambiguous("merge");
    const proof = await probeMerge(s, req, now, assessment.value);
    if (
      !proof.ok ||
      proof.result.variant !== "present_matching" ||
      proof.result.evidence.probe !== "pr_merged_at_sha" ||
      proof.result.evidence.mergeCommitSha !== body.sha ||
      s.invalidated()
    )
      return ambiguous("merge");
    return ok({
      prNumber,
      merged: true,
      headSha,
      baseRef,
      representationDigest,
      mergeCommitSha: body.sha,
      firstParentSha: proof.result.evidence.firstParentSha,
    });
  };
}
