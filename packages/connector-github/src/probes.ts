import {
  type CodeHostError,
  type CodeHostProbeFailureCode,
  type CodeHostProbeOutcome,
  type CodeHostRepo,
  type CodeHostResult,
  type LivePrState,
  OPERATION_ID,
  type ProbeEvidence,
  type ProbeFieldMismatch,
  type ProbeMergeRequest,
  type ProbePrRequest,
  SHA256_DIGEST,
} from "@acharapakha/factory-ports/code-host";
import {
  entity,
  fetchRepoVisibility,
  gitObject,
  isPositiveInt,
  isTimeout,
  lookupBranchRef,
  matchesFullName,
  matchesUrl,
  type ReadSession,
} from "./facts.ts";
import { ok, record, unavailable } from "./http.ts";
import { operationMarker, splitOperation } from "./operation.ts";
import { branch, malformed, readPr, sha, validTarget } from "./pr-read.ts";

export const validDigest = (v: unknown) => typeof v === "string" && SHA256_DIGEST.test(v);
export const validOperation = (v: unknown) => typeof v === "string" && OPERATION_ID.test(v);
export function validMerge(r: ProbeMergeRequest) {
  return (
    validTarget(r.repo) &&
    isPositiveInt(r.prNumber) &&
    sha(r.expectedHeadSha) &&
    sha(r.expectedBaseSha) &&
    r.expectedHeadSha.length === r.expectedBaseSha.length &&
    branch(r.expectedBaseRef) &&
    validDigest(r.expectedPrRepresentationDigest) &&
    (r.mergeMethod === undefined ||
      r.mergeMethod === "merge" ||
      r.mergeMethod === "squash" ||
      r.mergeMethod === "rebase")
  );
}

export function failure(code: CodeHostProbeFailureCode, retryable = false): CodeHostProbeOutcome {
  return { ok: false, failure: { code, retryable, reason: "Could not verify GitHub pull request" } };
}
export function probeError(error: CodeHostError): CodeHostProbeOutcome {
  switch (error.kind) {
    case "auth_failed":
    case "invalid_spec":
    case "permission_denied":
      return failure(error.kind);
    case "rate_limited":
      return failure(error.kind, true);
    case "unavailable":
      return isTimeout(error)
        ? failure("timeout", true)
        : error.statusCode === 200
          ? failure("invalid_response")
          : failure("upstream_unavailable", error.retryable);
    default:
      return failure("invalid_response");
  }
}
function absent(evidence: ProbeEvidence): CodeHostProbeOutcome {
  return { ok: true, result: { variant: "absent", authoritative: false, observedAt: evidence.observedAtMs, evidence } };
}
function conflict(targetId: string, evidence: ProbeEvidence, mismatches: ProbeFieldMismatch[]): CodeHostProbeOutcome {
  return {
    ok: true,
    result: {
      variant: "present_conflicting",
      targetId,
      evidence,
      difference: { summary: "Pull request differs from approval", mismatches },
    },
  };
}
function snapshot(pr: LivePrState) {
  const { prNumber, headSha, baseRef, representationDigest, merged } = pr;
  return { prNumber, headSha, baseRef, representationDigest, merged };
}
export function differences(pr: LivePrState, head: string, base: string, digest: string) {
  const mismatches: ProbeFieldMismatch[] = [];
  if (pr.headSha !== head) mismatches.push({ field: "headSha", expected: head, actual: pr.headSha });
  if (pr.baseRef !== base) mismatches.push({ field: "baseRef", expected: base, actual: pr.baseRef });
  if (pr.representationDigest !== digest)
    mismatches.push({ field: "representationDigest", expected: digest, actual: pr.representationDigest });
  return mismatches;
}

export async function history(
  s: ReadSession,
  repo: CodeHostRepo,
  head: string,
  base: string,
  marker: string,
): Promise<CodeHostResult<number[]>> {
  // An operation follows its PR across branch renames. Never accept partial history.
  const visibility = await fetchRepoVisibility(s, repo.owner, repo.name);
  if (visibility.status !== "known") return unavailable("Cannot verify repository");
  const query = new URLSearchParams({ state: "all", per_page: "100" });
  if (!marker) query.set("head", `${repo.owner}:${head}`);
  const pages = await s.getPages(`${s.repoUrl}/pulls?${query}`);
  if (!pages.ok) return pages;
  const matches = new Set<number>();
  const byOperation = new Set<number>();
  const comment = marker.trimStart();
  for (const page of pages.value) {
    if (!Array.isArray(page)) return malformed();
    for (const row of page) {
      if (
        !record(row) ||
        !isPositiveInt(row.number) ||
        !entity(row, s.repoUrl, `/pulls/${row.number}`) ||
        !record(row.head) ||
        typeof row.head.ref !== "string" ||
        (row.state !== "open" && row.state !== "closed") ||
        !record(row.base) ||
        typeof row.base.ref !== "string" ||
        !(row.body === null || typeof row.body === "string")
      )
        return malformed();
      if (!record(row.head.repo) || !matchesFullName(row.head.repo.full_name, repo.owner, repo.name)) continue;
      // An edited footer must not hide an operation. Digest verification still requires a terminal marker.
      const body = row.body ?? "";
      if (comment && body.includes(comment)) byOperation.add(row.number);
      if (
        row.head.ref === head &&
        row.base.ref === base &&
        (!marker || row.state === "open" || !splitOperation(body).marker)
      )
        matches.add(row.number);
    }
  }
  return ok(Array.from(byOperation.size ? byOperation : matches));
}

export async function probePr(s: ReadSession, req: ProbePrRequest, now: () => number): Promise<CodeHostProbeOutcome> {
  const { repo, head, base, operationId, expectedHeadSha, expectedRepresentationDigest } = req;
  let n = req.prNumber;
  if (
    !branch(head) ||
    !branch(base) ||
    !sha(expectedHeadSha) ||
    !validDigest(expectedRepresentationDigest) ||
    (n !== undefined && !isPositiveInt(n)) ||
    (operationId !== undefined && !validOperation(operationId))
  )
    return failure("invalid_spec");
  const marker = operationId ? operationMarker(operationId) : "";
  const probe = n === undefined || marker ? "pr_exists_matching" : "pr_matches_digest";
  if (n === undefined) {
    const found = await history(s, repo, head, base, marker);
    if (!found.ok) return probeError(found.error);
    if (found.value.length > 1) return failure("invalid_response");
    n = found.value[0];
    if (n === undefined) return absent({ probe, observedAtMs: now() });
  }
  const result = await readPr(s, repo, n);
  if (!result.ok)
    return result.error.kind === "not_found"
      ? absent({ probe, prNumber: n, observedAtMs: now() })
      : probeError(result.error);
  const { pr, marker: actual } = result.value;
  const evidence = { probe, observedAtMs: now(), ...snapshot(pr), baseSha: pr.baseSha } as const;
  const mismatches = differences(pr, expectedHeadSha, base, expectedRepresentationDigest);
  if (marker && marker !== actual)
    mismatches.push({ field: "operationId", expected: "matching", actual: actual ? "different" : "missing" });
  if (pr.headRef !== head && !mismatches.length) return failure("invalid_spec");
  const targetId = `${repo.owner}/${repo.name}#${n}`;
  return mismatches.length
    ? conflict(targetId, evidence, mismatches)
    : { ok: true, result: { variant: "present_matching", targetId, evidence } };
}

// The rebase starts one PR commit count back from the tip. If the chain is
// shorter, the approved base is wrong and the actual base is outside the comparison.
async function findRebaseBase(s: ReadSession, base: string, tip: string, firstParent: string, count: unknown) {
  if (!isPositiveInt(count)) return malformed();
  if (count === 1) return ok(firstParent);
  if (firstParent === base) return ok(undefined);
  const path = `/compare/${base}...${tip}`;
  const result = await s.get(s.repoUrl + path);
  if (!result.ok) return result;
  const { body } = result.value;
  if (
    !record(body) ||
    !matchesUrl(body.url, s.repoUrl, path) ||
    !record(body.base_commit) ||
    body.base_commit.sha !== base ||
    !record(body.merge_base_commit) ||
    body.merge_base_commit.sha !== base ||
    body.status !== "ahead" ||
    body.behind_by !== 0 ||
    !Array.isArray(body.commits) ||
    body.commits.length < 2 ||
    body.commits.length !== body.ahead_by ||
    (body.total_commits !== undefined && body.total_commits !== body.commits.length)
  )
    return malformed();
  let previous = base;
  let actualBase: string | undefined;
  const seen = new Set([base]);
  for (const [index, commit] of body.commits.entries()) {
    if (index === body.commits.length - count) actualBase = previous;
    if (
      !record(commit) ||
      !sha(commit.sha) ||
      commit.sha.length !== tip.length ||
      seen.has(commit.sha) ||
      !Array.isArray(commit.parents) ||
      commit.parents.length !== 1 ||
      !record(commit.parents[0]) ||
      commit.parents[0].sha !== previous ||
      (commit.sha === tip && previous !== firstParent)
    )
      return malformed();
    seen.add(commit.sha);
    previous = commit.sha;
  }
  return previous === tip ? ok(actualBase) : malformed();
}

export async function probeMerge(
  s: ReadSession,
  req: ProbeMergeRequest,
  now: () => number,
  expectedMarker?: string,
): Promise<CodeHostProbeOutcome> {
  if (!validMerge(req) || !req.expectedBaseSha) return failure("invalid_spec");
  const { repo, prNumber, expectedBaseSha, expectedHeadSha, expectedBaseRef, expectedPrRepresentationDigest } = req;
  const probe = "pr_merged_at_sha";
  const result = await readPr(s, repo, prNumber);
  if (!result.ok)
    return result.error.kind === "not_found"
      ? absent({ probe, prNumber, observedAtMs: now() })
      : probeError(result.error);
  const { pr, raw } = result.value;
  if (expectedMarker !== undefined && expectedMarker !== result.value.marker) return failure("invalid_response");
  const targetId = `${repo.owner}/${repo.name}#${prNumber}`;
  const mismatches = differences(pr, expectedHeadSha, expectedBaseRef, expectedPrRepresentationDigest);
  // The PR base SHA is a snapshot from the last head push, not the tip at merge time.
  if (!pr.merged) {
    const live = await lookupBranchRef(s, pr.baseRef);
    if (!live.sha) return live.error ? probeError(live.error) : failure("invalid_response");
    if (live.sha !== expectedBaseSha)
      mismatches.push({ field: "baseSha", expected: expectedBaseSha, actual: live.sha });
    const evidence = { probe, observedAtMs: now(), ...snapshot(pr), baseSha: live.sha } as const;
    if (pr.state === "closed") mismatches.push({ field: "merged", expected: "true", actual: "false" });
    return mismatches.length ? conflict(targetId, evidence, mismatches) : absent(evidence);
  }
  const mergeCommitSha = raw.merge_commit_sha;
  if (!sha(mergeCommitSha) || mergeCommitSha.length !== expectedHeadSha.length) return failure("invalid_response");
  const commit = await s.get(`${s.repoUrl}/git/commits/${mergeCommitSha}`);
  if (!commit.ok) return probeError(commit.error);
  const body = commit.value.body;
  if (!gitObject(body, s.repoUrl, "commits") || body.sha !== mergeCommitSha || !Array.isArray(body.parents))
    return failure("invalid_response");
  const validParent = (parent: unknown): parent is { sha: string } =>
    gitObject(parent, s.repoUrl, "commits") &&
    sha(parent.sha) &&
    parent.sha.length === mergeCommitSha.length &&
    parent.sha !== mergeCommitSha;
  const [first, second]: unknown[] = body.parents;
  if (!validParent(first)) return failure("invalid_response");
  const firstParentSha = first.sha;
  const { mergeMethod } = req;
  let baseSha: string | undefined = firstParentSha;
  if (body.parents.length === 2 && (mergeMethod === "merge" || mergeMethod === undefined)) {
    if (!validParent(second)) return failure("invalid_response");
    if (second.sha !== expectedHeadSha)
      mismatches.push({ field: "headSha", expected: expectedHeadSha, actual: second.sha });
  } else if (body.parents.length === 1 && mergeMethod !== "merge") {
    if (mergeMethod === undefined && firstParentSha !== expectedBaseSha) return failure("invalid_response");
    if (mergeMethod === "rebase") {
      const proof = await findRebaseBase(s, expectedBaseSha, mergeCommitSha, firstParentSha, raw.commits);
      if (!proof.ok) return probeError(proof.error);
      baseSha = proof.value;
    }
  } else return failure("invalid_response");
  if (baseSha !== expectedBaseSha) {
    mismatches.push({ field: "baseSha", expected: expectedBaseSha, actual: baseSha ?? "unknown" });
    if (mergeMethod !== "rebase")
      mismatches.push({ field: "firstParentSha", expected: expectedBaseSha, actual: firstParentSha });
  }
  const evidence = {
    probe,
    observedAtMs: now(),
    ...snapshot(pr),
    ...(baseSha && { baseSha }),
    merged: true,
    mergeCommitSha,
    firstParentSha,
  } as const;
  return mismatches.length
    ? conflict(targetId, evidence, mismatches)
    : { ok: true, result: { variant: "present_matching", targetId, evidence } };
}
