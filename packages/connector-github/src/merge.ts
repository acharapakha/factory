import type { CheckEntry, CodeHostResult, MergePrRequest, MergeReceipt } from "@acharapakha/factory-ports/code-host";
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
import { ambiguous, precondition, violation, type Writer } from "./write.ts";

export function mergeGuard(req: MergePrRequest) {
  const { commitTitle, commitMessage, requiredChecksOnHead: checks } = req;
  if (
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

// "Green" allows skipped and neutral checks. A required name needs every one of its checks to succeed.
function passed(entries: readonly CheckEntry[], all = false) {
  const success = (e: CheckEntry) => e.conclusion === "success";
  return entries.some(success) && (!all || entries.every(success));
}

// Keep the first assessment across an authentication retry, even if a replacement check also passed.
export function prepareMerge(req: MergePrRequest, now: () => number) {
  let previous: string | undefined;
  let originalMarker: string | undefined;
  return async function mergePr(s: ReadSession, write: Writer): Promise<CodeHostResult<MergeReceipt>> {
    const {
      repo,
      prNumber,
      expectedHeadSha: headSha,
      expectedBaseRef: baseRef,
      expectedBaseSha: baseSha,
      expectedPrRepresentationDigest: representationDigest,
    } = req;
    const initial = await readPr(s, repo, prNumber);
    if (!initial.ok) return precondition("pr_unverified");
    const { headRef } = initial.value.pr;
    const validatePr = ({ pr, marker }: typeof initial.value) => {
      if (pr.headRef.startsWith("poc/")) return violation("poc_merge_forbidden");
      if (pr.state !== "open" || pr.draft || pr.merged) return precondition("pr_not_open");
      if (pr.baseSha !== baseSha) return precondition("base_sha_moved");
      if (
        marker !== originalMarker ||
        pr.headRef !== headRef ||
        differences(pr, headSha, baseRef, representationDigest).length
      )
        return precondition("pr_representation_changed");
    };
    originalMarker ??= initial.value.marker;
    const refusal = validatePr(initial.value);
    if (refusal) return refusal;
    const target = { repo, branch: headRef, headSha, baseBranch: baseRef, effectClass: "merge" as const, prNumber };
    const visibility = await fetchRepoVisibility(s, repo.owner, repo.name);
    if (visibility.status !== "known") return precondition("repo_unverified");
    for (let pass = 0; pass < 2; pass++) {
      const live = await lookupBranchRef(s, baseRef);
      if (live.sha !== baseSha) return precondition("base_sha_moved");
      const ancestry = await fetchHeadIncludesBase(s, target, baseRef, live);
      if (
        ancestry.status !== "known" ||
        !ancestry.includesBase ||
        ancestry.baseSha !== baseSha ||
        ancestry.headSha !== headSha
      )
        return precondition("ancestry_unverified");
      const ids: (number | null)[] = [];
      const checks = await fetchChecksOnHead(s, target, ids);
      if (
        checks.status !== "known" ||
        checks.checks.overall !== "green" ||
        checks.checks.headSha !== headSha ||
        !passed(checks.checks.entries) ||
        !req.requiredChecksOnHead.every((name) =>
          passed(
            checks.checks.entries.filter((e) => e.name === name),
            true,
          ),
        )
      )
        return precondition("ci_not_green_on_head");
      const current = JSON.stringify([ids, checks.checks.entries]);
      if (previous !== undefined && current !== previous) return precondition("ci_changed");
      previous = current;
      if ((await lookupBranchRef(s, headRef)).sha !== headSha) return precondition("head_sha_moved");
      if ((await lookupBranchRef(s, baseRef)).sha !== baseSha) return precondition("base_sha_moved");
      const latest = await readPr(s, repo, prNumber);
      if (!latest.ok) return precondition("pr_unverified");
      const refusal = validatePr(latest.value);
      if (refusal) return refusal;
    }
    if (s.invalidated()) return precondition("session_invalidated");
    const reply = await write("PUT", `/${prNumber}/merge`, {
      sha: headSha,
      merge_method: req.mergeMethod,
      commit_title: req.commitTitle ?? `Merge pull request #${prNumber}`,
      commit_message: req.commitMessage ?? "Merge approved changes.",
    });
    if (!reply.ok) return reply;
    const { body } = reply.value;
    if (!record(body) || body.merged !== true || !sha(body.sha)) return ambiguous("merge");
    const proof = await probeMerge(s, req, now, originalMarker);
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
