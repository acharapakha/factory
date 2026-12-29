import {
  type CodeHostResult,
  HOST_REFUSED_MERGE,
  type MergePrRequest,
  type MergeReceipt,
} from "@acharapakha/factory-ports/code-host";
import { isPositiveInt } from "./facts.ts";
import { invalid, ok, record } from "./http.ts";
import { branch, sha, validTarget } from "./pr-read.ts";
import { ambiguous, precondition, violation, type Writer } from "./write.ts";

export function mergeGuard(req: MergePrRequest) {
  const { commitTitle, commitMessage } = req;
  if (
    !validTarget(req.repo) ||
    !isPositiveInt(req.prNumber) ||
    !branch(req.headRef) ||
    !sha(req.expectedHeadSha) ||
    (req.mergeMethod !== "merge" && req.mergeMethod !== "squash") ||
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
  if (req.headRef.startsWith("poc/") || req.mergePolicy === "forbidden" || req.pocRefDetected)
    return violation("poc_merge_forbidden");
  if (/co-authored-by\s*:/i.test(`${commitTitle ?? ""}\n${commitMessage ?? ""}`)) return violation("coauthor_trailer");
}

export async function mergePr(req: MergePrRequest, write: Writer): Promise<CodeHostResult<MergeReceipt>> {
  const { prNumber, expectedHeadSha: headSha } = req;
  const reply = await write("PUT", `/${prNumber}/merge`, {
    sha: headSha,
    merge_method: req.mergeMethod,
    commit_title: req.commitTitle ?? `Merge pull request #${prNumber}`,
    commit_message: req.commitMessage ?? "Merge approved changes.",
  });
  if (!reply.ok) return reply;
  const { body } = reply.value;
  if (record(body) && body.merged === false) return precondition(HOST_REFUSED_MERGE);
  if (!record(body) || body.merged !== true || !sha(body.sha)) return ambiguous("merge");
  return ok({ prNumber, merged: true, mergeCommitSha: body.sha });
}
