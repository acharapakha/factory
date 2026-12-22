import { mkdir, rm } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { type ChangeSummary, type Digest, type Labels, validateContract } from "@acharapakha/factory-contracts";
import { digest, digestBytes } from "@acharapakha/factory-contracts/digest";
import { matchProtected } from "@acharapakha/factory-domain-policy";
import { err, ok, type Result } from "@acharapakha/factory-kernel";
import { EXACT_LIMITS, type Scanner } from "@acharapakha/factory-platform-scan";
import { GIT_BRANCH_NAME, POC_BRANCH_NAME } from "@acharapakha/factory-ports/code-host";
import { mirror, objectId } from "./git.ts";
import { type ScanHost, type ScanReason, scan, withhold } from "./scan.ts";

type PushReason = ScanReason | "secret_detected";

export interface PushHost extends ScanHost<PushReason> {
  readonly scanner: Scanner;
  /** Private, labelled storage bound to this run and diff reference. */
  stage(summary: ChangeSummary, bytes: Uint8Array): Promise<void>;
}

export interface PocRecord {
  readonly commits: readonly string[];
  readonly patchIds: readonly (string | null)[];
  readonly branchPatchId: string | null;
}

export interface PushInput {
  readonly runPath: string;
  readonly mirrorPath: string;
  readonly repository: string;
  readonly baseRevision: string;
  readonly headRevision: string;
  readonly sourceBranch: string;
  readonly branch: string;
  readonly labels: Labels;
  readonly diffRef: string;
  readonly protectedPaths: readonly string[];
  readonly maskedPaths: readonly string[];
  readonly contractTests: readonly string[];
  /** Exact test paths with recorded amendments for this item and revision. */
  readonly amendedTests: readonly string[];
  readonly poc: readonly PocRecord[];
}

type Verdict = { readonly headRevision: string; readonly digest: Digest };
type CheckedPush = {
  readonly diffDigest: Digest;
  readonly verdicts: Readonly<Record<"fetch" | "scan" | "paths" | "poc", Verdict>>;
  readonly poc?: PocRecord;
};
type PushError = {
  readonly kind:
    | PushReason
    | "quarantine_failed"
    | "containment_failed"
    | "untrusted_fetch"
    | "masked_path"
    | "protected_path"
    | "contract_unamended"
    | "poc_branch"
    | "poc_ancestry"
    | "poc_patch"
    | "stage_failed";
};

function valid(input: PushInput) {
  const { baseRevision, headRevision, branch, sourceBranch, poc } = input;
  const length = headRevision.length;
  const sha = (id: unknown) => objectId(id, length);
  const patch = (id: unknown) => id === null || sha(id);
  return (
    sha(baseRevision) &&
    sha(headRevision) &&
    isAbsolute(input.runPath) &&
    isAbsolute(input.mirrorPath) &&
    typeof branch === "string" &&
    GIT_BRANCH_NAME.test(branch) &&
    typeof sourceBranch === "string" &&
    GIT_BRANCH_NAME.test(sourceBranch) &&
    input.protectedPaths.length > 0 &&
    [input.protectedPaths, input.maskedPaths, input.contractTests, input.amendedTests].every(
      (list) => Array.isArray(list) && list.every((rule) => typeof rule === "string" && rule.length > 0),
    ) &&
    Array.isArray(poc) &&
    poc.every(
      (record: PocRecord) =>
        Array.isArray(record.commits) &&
        record.commits.length > 0 &&
        record.commits.every(sha) &&
        Array.isArray(record.patchIds) &&
        record.patchIds.length === record.commits.length &&
        record.patchIds.every(patch) &&
        patch(record.branchPatchId),
    )
  );
}

async function collect(input: PushInput) {
  const { baseRevision, headRevision } = input;
  const git = mirror(input.mirrorPath, headRevision.length);
  const commits = await git.fetch(input.runPath, baseRevision, headRevision);
  const combined = await git.changes(baseRevision, headRevision);
  // Include intermediate versions and raw blob bytes, even when the final diff is empty or binary.
  const paths = new Set(combined.files.map((file) => file.path));
  const blobs = new Set(combined.blobs);
  const patches: Buffer[] = [];
  const parts: Buffer[] = [];
  let size = 0;
  function add(bytes: Buffer) {
    if (!bytes.length) return;
    size += bytes.length + 1;
    if (size > EXACT_LIMITS.maxInputBytes) throw new Error("Scan input too large");
    parts.push(bytes);
  }
  add(combined.patch);
  for (const { id, parent } of commits) {
    const change = parent === baseRevision && id === headRevision ? combined : await git.changes(parent, id);
    patches.push(change.patch);
    if (change !== combined) add(change.patch);
    add(await git.read("commit", id));
    for (const { path } of change.files) paths.add(path);
    for (const blob of change.blobs) blobs.add(blob);
  }
  for (const path of paths) add(Buffer.from(path));
  for (const blob of blobs) add(await git.read("blob", blob));
  const bytes = Buffer.concat(parts.flatMap((part) => [part, Buffer.of(10)]));
  return { git, commits, combined, patches, changed: [...paths], parts, bytes };
}

type Collected = Awaited<ReturnType<typeof collect>>;

async function scanPush(host: PushHost, { parts, bytes }: Collected) {
  for (const part of parts) {
    try {
      const result = await host.scanner.scan(part);
      if (result.ok !== true || !Array.isArray(result.value)) return withhold(host, part, "scan_failed");
      if (result.value.length) return withhold(host, part, "secret_detected");
    } catch {
      return withhold(host, part, "scan_failed");
    }
  }
  const failure = await scan(host, bytes);
  if (failure) return withhold(host, bytes, failure);
}

function checkPaths(input: PushInput, changed: readonly string[]): Result<Digest, PushError> {
  const { protectedPaths, maskedPaths, contractTests, amendedTests } = input;
  const masks = maskedPaths.map((root) => `${root}/**`);
  if (matchProtected(changed, masks).length) return err({ kind: "masked_path" });
  if (matchProtected(changed, protectedPaths).length) return err({ kind: "protected_path" });
  const tests = matchProtected(changed, contractTests);
  if (tests.some((hit) => !("rule" in hit) || !amendedTests.includes(hit.path)))
    return err({ kind: "contract_unamended" });

  return ok(digest({ changed, protectedPaths, maskedPaths, contractTests, amendedTests }));
}

async function checkPoc(
  input: PushInput,
  { git, commits, patches, combined }: Collected,
): Promise<Result<PocRecord, PushError>> {
  const { headRevision, branch, sourceBranch } = input;
  const exploratory = POC_BRANCH_NAME.test(branch);
  if (!exploratory && (sourceBranch.startsWith("poc/") || branch.startsWith("poc/")))
    return err({ kind: "poc_branch" });
  const patchIds: (string | null)[] = [];
  for (const patch of patches) patchIds.push(await git.patchId(patch));
  const record: PocRecord = {
    commits: commits.map((c) => c.id),
    patchIds,
    branchPatchId: patches[0] === combined.patch ? (patchIds[0] ?? null) : await git.patchId(combined.patch),
  };
  if (!exploratory && input.poc.length) {
    const ancestors = await git.ancestry(headRevision);
    const known = new Set<string>();
    for (const previous of input.poc) {
      if (previous.commits.some((id) => ancestors.has(id))) return err({ kind: "poc_ancestry" });
      for (const patch of [...previous.patchIds, previous.branchPatchId]) if (patch) known.add(patch);
    }
    if ([...patchIds, record.branchPatchId].some((id) => id && known.has(id))) return err({ kind: "poc_patch" });
  }
  return ok(record);
}

async function inspect(host: PushHost, input: PushInput): Promise<Result<CheckedPush, PushError>> {
  const { baseRevision, headRevision, repository, branch, sourceBranch, labels, diffRef } = input;
  const collected = await collect(input);
  const { combined, commits, bytes, changed } = collected;
  const diffDigest = digestBytes(combined.patch);
  const summary: ChangeSummary = {
    repository,
    baseRevision,
    headRevision,
    labels,
    diffRef,
    diffDigest,
    truncated: false,
    commitCount: commits.length,
    files: combined.files,
  };
  if (!validateContract("urn:factory:ship:ChangeSummary:1", summary).ok) return err({ kind: "untrusted_fetch" });

  const failure = await scanPush(host, collected);
  if (failure) return failure;
  const paths = checkPaths(input, changed);
  if (!paths.ok) return paths;
  const poc = await checkPoc(input, collected);
  if (!poc.ok) return poc;
  const record = poc.value;
  const scope = { repository, baseRevision, headRevision, branch, sourceBranch, diffDigest };
  const verdict = (step: string, evidence: Digest): Verdict => ({
    headRevision,
    digest: digest({ ...scope, step, evidence }),
  });
  const verdicts = {
    fetch: verdict("fetch", digest(record.commits)),
    scan: verdict("scan", digestBytes(bytes)),
    paths: verdict("paths", paths.value),
    poc: verdict("poc", digest({ record: { ...record }, previous: input.poc.map((p) => ({ ...p })) })),
  };
  try {
    await host.stage(summary, combined.patch);
  } catch {
    return err({ kind: "stage_failed" });
  }
  return ok({ diffDigest, verdicts, ...(POC_BRANCH_NAME.test(branch) && { poc: record }) });
}

/** Check a frozen assignment clone. Only a successful check hands the private mirror to its caller. */
export async function checkPush(host: PushHost, request: PushInput): Promise<Result<CheckedPush, PushError>> {
  let cleanup: string | undefined;
  try {
    const input = structuredClone(request);
    if (!valid(input)) return err({ kind: "untrusted_fetch" });
    await mkdir(input.mirrorPath, { mode: 0o700 });
    cleanup = input.mirrorPath;
    const result = await inspect(host, input);
    if (result.ok) cleanup = undefined;
    return result;
  } catch {
    return err({ kind: "untrusted_fetch" });
  } finally {
    if (cleanup) await rm(cleanup, { recursive: true, force: true }).catch(() => {});
  }
}
