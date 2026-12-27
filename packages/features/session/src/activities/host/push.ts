import { isUtf8 } from "node:buffer";
import { mkdir, rm } from "node:fs/promises";
import { isAbsolute, posix, win32 } from "node:path";
import {
  type ChangeSummary,
  type Digest,
  foldLiteralRoot,
  foldPlainPath,
  type Labels,
  validateContract,
} from "@acharapakha/factory-contracts";
import { digest, digestBytes } from "@acharapakha/factory-contracts/digest";
import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";
import { matchProtected } from "@acharapakha/factory-domain/policy";
import { EXACT_LIMITS, type Scanner } from "@acharapakha/factory-platform/scan";
import { GIT_BRANCH_NAME, POC_BRANCH_NAME } from "@acharapakha/factory-ports/code-host";
import { mirror, objectId, ScanOverflow } from "./git.ts";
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
  /** Optional helper scope: startHead must be an ancestor of headRevision, and all commits since then stay inside allowedPaths. */
  readonly scope?: {
    readonly startHead: string;
    readonly allowedPaths: readonly string[];
  };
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
    | "out_of_scope"
    | "contract_unamended"
    | "poc_branch"
    | "poc_workflow_change"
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
    ) &&
    (input.scope === undefined ||
      (sha(input.scope.startHead) &&
        Array.isArray(input.scope.allowedPaths) &&
        input.scope.allowedPaths.length > 0 &&
        input.scope.allowedPaths.every((rule) => typeof rule === "string" && foldLiteralRoot(rule) !== undefined)))
  );
}

function unsafeTarget(bytes: Buffer, links: readonly { path: string }[]) {
  if (!bytes.length || bytes.length > 4096 || bytes.includes(0) || !isUtf8(bytes)) return true;
  const target = bytes.toString("utf8");
  if (win32.isAbsolute(target) || target.includes("\\")) return true;
  // Going up from a named directory is lexically safe but can leave the repo when that name is a link.
  const segments = target.split("/");
  const named = segments.findIndex((segment) => segment !== "" && segment !== "." && segment !== "..");
  if (named !== -1 && segments.includes("..", named)) return true;
  return links.some(({ path }) => {
    const resolved = posix.join(posix.dirname(path), target);
    return resolved === ".." || resolved.startsWith("../");
  });
}

/**
 * Whether a symlink's resolved repo-relative `target` passes through or lands on any symlink in that commit's
 * `tree`, or forms a cycle with `from` or the repository root. `tree` holds all symlink paths in the commit tree.
 */
export function targetTraversesLink(tree: ReadonlySet<string>, target: string, from?: string): boolean {
  const normalized = target.replace(/\/+$/, "");
  if (!normalized || normalized === ".") return true;
  const segments = normalized.split("/");
  if (segments.some((s) => s === "" || s === "." || s === "..")) return true;
  const foldedTarget = foldPlainPath(normalized);
  if (foldedTarget === undefined) return true;
  if (from !== undefined) {
    const foldedFrom = foldPlainPath(from);
    if (foldedFrom === undefined || foldedFrom === foldedTarget || foldedFrom.startsWith(`${foldedTarget}/`))
      return true;
  }
  if (!tree.size) return false;
  const foldedTree = new Set<string>();
  for (const link of tree) {
    const folded = foldPlainPath(link);
    if (folded !== undefined) foldedTree.add(folded);
  }
  let prefix = "";
  for (const segment of segments) {
    prefix = prefix ? `${prefix}/${segment}` : segment;
    if (tree.has(prefix)) return true;
    const folded = foldPlainPath(prefix);
    if (folded === undefined || foldedTree.has(folded)) return true;
  }
  return false;
}

async function collect(input: PushInput, add: (bytes: Buffer) => void) {
  const { baseRevision, headRevision } = input;
  const git = mirror(input.mirrorPath, headRevision.length);
  const commits = await git.fetch(input.runPath, baseRevision, headRevision);
  const combined = await git.changes(baseRevision, headRevision);
  // Include intermediate versions and raw blob bytes, even when the final diff is empty or binary.
  const paths = new Set(combined.files.map((file) => file.path));
  const blobs = new Set(combined.blobs);
  const links = [...combined.symlinks];
  const patches: Buffer[] = [];
  const names = new Set<string>();
  const commitChanges = new Map<string, Awaited<ReturnType<typeof git.changes>>>();
  const commitTrees = new Map<string, ReadonlySet<string>>();
  add(combined.patch);
  for (const { id, parent } of commits) {
    const change = parent === baseRevision && id === headRevision ? combined : await git.changes(parent, id);
    commitChanges.set(`${parent}:${id}`, change);
    patches.push(change.patch);
    if (change !== combined) {
      add(change.patch);
      for (const link of change.symlinks) links.push(link);
    }
    add(await git.read("commit", id));
    // Scan tree names once, including unchanged entries. Only changes are subject to path policy.
    const { names: treePaths, symlinks: treeLinks } = await git.tree(id);
    commitTrees.set(id, treeLinks);
    const fresh = treePaths.filter((path) => !names.has(path));
    add(Buffer.from(fresh.join("\n")));
    for (const path of fresh) names.add(path);
    for (const { path } of change.files) paths.add(path);
    for (const blob of change.blobs) blobs.add(blob);
  }
  // Deleted paths may only exist in the base.
  const changed = [...paths];
  add(Buffer.from(changed.filter((path) => !names.has(path)).join("\n")));
  const targets = new Set<string>();
  const blobBytes = new Map<string, Buffer>();
  const byBlob = Map.groupBy(links, (link) => link.blob);
  let unsafeLink = false;
  for (const blob of blobs) {
    const bytes = await git.read("blob", blob);
    blobBytes.set(blob, bytes);
    add(bytes);
    const uses = byBlob.get(blob);
    if (uses && unsafeTarget(bytes, uses)) unsafeLink = true;
    for (const { path } of uses ?? []) targets.add(posix.join(posix.dirname(path), bytes.toString("utf8")));
  }
  let scopeResult: { ancestry: boolean; changed: string[]; targets: string[]; unsafeLink: boolean } | undefined;
  if (input.scope) {
    const { startHead } = input.scope;
    const ancestry = startHead === baseRevision ? true : await git.isAncestor(startHead, headRevision);
    if (!ancestry) {
      scopeResult = { ancestry: false, changed: [], targets: [], unsafeLink: false };
    } else {
      const scopeCommits = startHead === baseRevision ? commits : await git.commitsBetween(startHead, headRevision);
      const scopeCombined = startHead === baseRevision ? combined : await git.changes(startHead, headRevision);
      const scopePaths = new Set(scopeCombined.files.map((file) => file.path));
      const scopeLinks: { commitId: string; link: { path: string; blob: string } }[] = scopeCombined.symlinks.map(
        (link) => ({ commitId: headRevision, link }),
      );
      for (const { id, parents } of scopeCommits) {
        for (const p of parents) {
          const change = commitChanges.get(`${p}:${id}`) ?? (await git.changes(p, id));
          for (const { path } of change.files) scopePaths.add(path);
          for (const link of change.symlinks) scopeLinks.push({ commitId: id, link });
        }
      }
      const scopeTargets = new Set<string>();
      let scopeUnsafeLink = false;
      for (const { commitId, link } of scopeLinks) {
        const bytes = blobBytes.get(link.blob) ?? (await git.read("blob", link.blob));
        if (unsafeTarget(bytes, [link])) {
          scopeUnsafeLink = true;
          continue;
        }
        const target = posix.join(posix.dirname(link.path), bytes.toString("utf8"));
        const treeLinks = commitTrees.get(commitId) ?? (await git.tree(commitId)).symlinks;
        if (targetTraversesLink(treeLinks, target, link.path)) scopeUnsafeLink = true;
        else scopeTargets.add(target);
      }
      scopeResult = {
        ancestry: true,
        changed: [...scopePaths],
        targets: [...scopeTargets],
        unsafeLink: scopeUnsafeLink,
      };
    }
  }
  const symlinks = [...new Set(links.map((link) => link.path))];
  return { git, commits, combined, patches, changed, symlinks, targets: [...targets], unsafeLink, scopeResult };
}

type Collected = Awaited<ReturnType<typeof collect>>;

/** What a check does with the content, whoever made it. */
interface Inspector extends Pick<PushHost, "scanner" | "stage"> {
  /** Compares the content with the values in use, such as the agent's login. */
  exact(bytes: Buffer): Promise<PushReason | undefined>;
  refuse(bytes: Buffer, reason: PushReason): Promise<Result<never, PushError>>;
}

async function scanPush(host: Inspector, parts: Buffer[], bytes: Buffer): Promise<PushReason | undefined> {
  try {
    for (const part of parts) {
      const result = await host.scanner.scan(part);
      if (result.ok !== true || !Array.isArray(result.value)) return "scan_failed";
      if (result.value.length) return "secret_detected";
    }
  } catch {
    return "scan_failed";
  }
  return host.exact(bytes);
}

function checkScope(scope: NonNullable<PushInput["scope"]>, { scopeResult }: Collected): Result<void, PushError> {
  if (!scopeResult?.ancestry || scopeResult.unsafeLink) return err({ kind: "out_of_scope" });
  const roots = scope.allowedPaths.map(foldLiteralRoot);
  if (roots.some((root) => root === undefined)) return err({ kind: "out_of_scope" });
  const allowed = (path: string) => {
    const folded = foldPlainPath(path);
    if (folded === undefined) return false;
    return roots.some((root) => root !== undefined && (folded === root || folded.startsWith(`${root}/`)));
  };
  if (scopeResult.changed.some((path) => !allowed(path)) || scopeResult.targets.some((target) => !allowed(target)))
    return err({ kind: "out_of_scope" });
  return ok(undefined);
}

function checkPaths(
  input: PushInput,
  { changed, combined, symlinks, targets, unsafeLink }: Collected,
): Result<Digest, PushError> {
  const { protectedPaths, maskedPaths, contractTests, amendedTests } = input;
  function redirects(rules: readonly string[]) {
    if (!symlinks.length) return false;
    // A link may end at a segment boundary or anywhere inside a recursive wildcard.
    const prefixes = new Set<string>();
    for (const rule of rules) {
      const glob = rule.normalize("NFKC");
      for (const match of glob.matchAll(/\/|\*\*/g))
        prefixes.add(glob.slice(0, match.index + (match[0] === "**" ? 2 : 0)));
    }
    prefixes.delete("**");
    // All at once: matching prepares every link, and for each prefix anew that takes longer than a heartbeat may.
    return prefixes.size > 0 && matchProtected(symlinks, [...prefixes]).length > 0;
  }
  const masks = maskedPaths.map((root) => `${root}/**`);
  if (matchProtected(changed, masks).length || redirects(masks)) return err({ kind: "masked_path" });
  // The ship gate names a protected file of the change to whoever approves it. A file that only an earlier commit
  // touched, or that a link leads to, would not be named, so that change stops here.
  const named = new Set(combined.files.map(({ path }) => path));
  const unnamed = matchProtected(changed, protectedPaths).some(({ path }) => !named.has(path));
  const leadsToOne = matchProtected([...symlinks, ...targets], protectedPaths).length > 0;
  if (unsafeLink || unnamed || leadsToOne || redirects(protectedPaths)) return err({ kind: "protected_path" });
  const tests = matchProtected(changed, contractTests);
  if (
    matchProtected(symlinks, contractTests).length ||
    redirects(contractTests) ||
    tests.some((hit) => !("rule" in hit) || !amendedTests.includes(hit.path))
  )
    return err({ kind: "contract_unamended" });

  return ok(digest({ changed, symlinks, protectedPaths, maskedPaths, contractTests, amendedTests }));
}

async function checkPoc(
  input: PushInput,
  { git, commits, patches, combined, changed }: Collected,
): Promise<Result<PocRecord, PushError>> {
  const { headRevision, branch, sourceBranch } = input;
  const exploratory = POC_BRANCH_NAME.test(branch);
  if (!exploratory && (sourceBranch.startsWith("poc/") || branch.startsWith("poc/")))
    return err({ kind: "poc_branch" });
  if (exploratory && matchProtected(changed, [".github/workflows/**"]).length)
    return err({ kind: "poc_workflow_change" });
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

async function inspect(host: Inspector, input: PushInput): Promise<Result<CheckedPush, PushError>> {
  const { baseRevision, headRevision, repository, branch, sourceBranch, labels, diffRef } = input;
  if (input.scope && headRevision === baseRevision && input.scope.startHead !== baseRevision)
    return err({ kind: "out_of_scope" });
  const parts: Buffer[] = [];
  let size = 0;
  let collected: Collected | undefined;
  try {
    collected = await collect(input, (part) => {
      if (!part.length) return;
      size += part.length + 1;
      if (size > EXACT_LIMITS.maxInputBytes) throw new ScanOverflow(part);
      parts.push(part);
    });
  } catch (error) {
    if (!(error instanceof ScanOverflow)) throw error;
    parts.push(error.prefix);
    size = EXACT_LIMITS.maxInputBytes;
  }
  const newline = Buffer.of(10);
  const bytes = Buffer.concat(
    parts.flatMap((part) => [part, newline]),
    size,
  );
  if (!collected) return host.refuse(bytes, "scan_failed");
  const { combined, commits } = collected;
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

  const failure = await scanPush(host, parts, bytes);
  if (failure) return host.refuse(bytes, failure);
  if (input.scope) {
    const scoped = checkScope(input.scope, collected);
    if (!scoped.ok) return scoped;
  }
  const paths = checkPaths(input, collected);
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

async function check(host: Inspector, request: PushInput): Promise<Result<CheckedPush, PushError>> {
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

/** Check a frozen assignment clone. Only a successful check hands the private mirror to its caller. */
export const checkPush = (host: PushHost, request: PushInput) =>
  check(
    {
      scanner: host.scanner,
      stage: (summary, bytes) => host.stage(summary, bytes),
      exact: (bytes) => scan(host, bytes),
      refuse: (bytes, reason) => withhold(host, bytes, reason),
    },
    request,
  );

/**
 * The same check for a change that was joined with its target branch. Its commits passed `checkPush` when their turn
 * ended, and there all they hold was compared with the login. Here no login is known, so only the patterns of secrets
 * are looked for again. A join takes whole lines and whole files from either side, and a login is one line, so it can't
 * put one together. Nothing is kept of a refused join.
 */
export const checkJoin = (host: Pick<PushHost, "scanner" | "stage">, request: PushInput) =>
  check(
    {
      scanner: host.scanner,
      stage: (summary, bytes) => host.stage(summary, bytes),
      exact: async () => undefined,
      refuse: async (_, kind) => err({ kind }),
    },
    request,
  );
