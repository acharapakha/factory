import { isUtf8 } from "node:buffer";
import { createHash } from "node:crypto";
import fs, { mkdir } from "node:fs/promises";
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
import { EXACT_LIMITS, exceedsDecodeDepth, type ScanError, type Scanner } from "@acharapakha/factory-platform/scan";
import { GIT_BRANCH_NAME, POC_BRANCH_NAME } from "@acharapakha/factory-ports/code-host";
import { exhausted, filesystemFailure, GitFailed, Interrupted, mirror, objectId, ScanOverflow } from "./git.ts";
import { type ScanHost, type ScanReason, scan, withhold } from "./scan.ts";

type PushReason = ScanReason | "secret_detected";

export interface PushHost extends ScanHost<PushReason> {
  finding?(rule: string, path?: string): void;
  /** A refused scan's fixed cause and a candidate path, which the caller must check before release. */
  scanFailure?(changeProblem: boolean, cause: string, path?: string): void;
  readonly runGit?: import("./git.ts").RunGit | undefined;
  readonly scanner: Scanner;
  /** Private, labelled storage bound to this run and diff reference. */
  stage(summary: ChangeSummary, bytes: Uint8Array): Promise<void>;
}

export interface RefusedPaths {
  /** Protected files that a commit changes and the finished change doesn't show. */
  readonly hidden: readonly string[];
  /** Links that are unsafe or protected, or that lead to a protected file. */
  readonly links: readonly string[];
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
  /** Earlier joins of this change. One with two parents has the target branch as the second. */
  readonly joins?: readonly string[];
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

const MAX_LINK_STEPS = 40;
/** For all ways of one link together. Names that differ only in case can double them at each step. */
const MAX_LINK_WALKS = 1_000;

type LinkTree = ReturnType<typeof indexLinks>;

function indexLinks({ symlinks, directories }: { symlinks: Map<string, string>; directories: string[] }) {
  return {
    links: symlinks,
    byFolded: Map.groupBy(symlinks.keys(), foldPlainPath),
    directories: new Set(directories.map(foldPlainPath)),
    // A name that isn't plain has no folded form, but a link can still lead through it.
    unfolded: new Set(directories.filter((path) => !foldPlainPath(path))),
  };
}

// Discover dependencies even when a target fails validation. Only a link affected in either
// tree needs a valid resolution, and only its new destinations are subject to policy.
function resolveLink(tree: LinkTree, from: string, changed: ReadonlySet<string>, blobs: ReadonlyMap<string, Buffer>) {
  const start = foldPlainPath(from);
  const places = new Set<string>();
  const finished = new Set<string>();
  let affected = false;
  let valid = true;
  let walks = 0;

  function walk(path: string, suffix: string[], depth: number) {
    if (++walks > MAX_LINK_WALKS) {
      // Not every way was followed, so a changed link may be on one of them.
      affected = true;
      valid = false;
      return;
    }
    if (changed.has(path)) affected = true;
    const id = tree.links.get(path);
    const bytes = id ? blobs.get(id) : undefined;
    if (depth > MAX_LINK_STEPS || !bytes?.length || bytes.length > 4096 || bytes.includes(0) || !isUtf8(bytes)) {
      valid = false;
      return;
    }
    // Reuse a completed branch only with the same remaining depth.
    const rest = suffix.join("/");
    const state = `${depth}\0${path}\0${rest}`;
    if (finished.has(state)) return;
    const target = bytes.toString("utf8");
    if (win32.isAbsolute(target)) {
      valid = false;
      return;
    }

    const dir = posix.dirname(path);
    const direct = posix.join(dir, target).replace(/\/+$/, "");
    const combined = posix.join(direct, rest).replace(/\/+$/, "");
    const end = foldPlainPath(combined);
    const link = foldPlainPath(path);
    const loops = (name?: string) => !name || name === end || name.startsWith(`${end}/`);
    if (!end || loops(link) || loops(start) || target.includes("\\")) valid = false;
    if (path !== from) places.add(path);
    if (direct !== ".") places.add(direct);
    places.add(combined);

    // Do not collapse "name/.." before finding out whether name itself redirects the walk.
    const parts = target.split("/");
    const named = parts.findIndex((part) => part && part !== "." && part !== "..");
    if (named !== -1 && parts.includes("..", named)) valid = false;
    const remaining = parts.concat(suffix);
    let prefix = dir;
    for (const [i, part] of remaining.entries()) {
      if (!part || part === ".") continue;
      prefix = posix.join(prefix, part);
      if (prefix === ".") continue;
      const folded = foldPlainPath(prefix);
      if (!folded) {
        valid = false;
        if (tree.links.has(prefix)) walk(prefix, remaining.slice(i + 1), depth + 1);
        if (tree.unfolded.has(prefix)) continue;
        break;
      }
      const matches = tree.byFolded.get(folded);
      if (matches) {
        const tail = remaining.slice(i + 1);
        for (const match of matches) walk(match, tail, depth + 1);
      }
      // A real directory and a link can have the same folded name.
      if (!tree.directories.has(folded)) break;
    }
    finished.add(state);
  }

  walk(from, [], 1);
  return { affected, valid, places };
}

function resolveCommitLinks(
  before: LinkTree,
  after: LinkTree,
  changed: ReadonlySet<string>,
  blobs: ReadonlyMap<string, Buffer>,
) {
  const symlinks = new Set(changed);
  const targets = new Set<string>();
  const unsafeLink: string[] = [];
  for (const path of after.links.keys()) {
    const current = resolveLink(after, path, changed, blobs);
    if (!current.affected && !resolveLink(before, path, changed, blobs).affected) continue;
    symlinks.add(path);
    if (!current.valid) unsafeLink.push(path);
    for (const place of current.places) targets.add(place);
  }
  return { symlinks, targets, unsafeLink };
}

/** Content that leaves with the push. */
interface Part {
  readonly bytes: Buffer;
  /** Each content that stood in the same file before a commit of the push, or `undefined` where the file was new. */
  readonly before?: ReadonlySet<string | undefined>;
  readonly patch?: ChangeSummary["files"];
  readonly path?: string | undefined;
}

async function collect(input: PushInput, runGit: PushHost["runGit"], joined: boolean, add: (part: Part) => void) {
  const { baseRevision, headRevision } = input;
  const git = mirror(input.mirrorPath, headRevision.length, runGit);
  const commits = await git.fetch(input.runPath, baseRevision, headRevision);
  const combined = await git.changes(baseRevision, headRevision);
  // Include intermediate versions and raw blob bytes, even when the final diff is empty or binary.
  const paths = new Set(combined.files.map((file) => file.path));
  const blobs = new Map<string, Set<string | undefined>>();
  const blobPaths = new Map<string, string>();
  function addBlobs(change: typeof combined) {
    for (const { id, before, path } of change.blobs) {
      blobs.set(id, (blobs.get(id) ?? new Set()).add(before));
      blobPaths.set(id, path);
    }
  }
  addBlobs(combined);
  type Change = typeof combined;
  const pushChanges = new Set([combined]);
  const scopeChanges = new Set<Change>();
  const patches: Buffer[] = [];
  const names = new Set<string>();
  const commitChanges = new Map<string, Change>([[`${baseRevision}:${headRevision}`, combined]]);
  const commitTrees = new Map<string, LinkTree>();
  async function changes(parent: string, id: string) {
    const key = `${parent}:${id}`;
    const change = commitChanges.get(key) ?? (await git.changes(parent, id));
    commitChanges.set(key, change);
    return change;
  }
  add({ bytes: combined.patch, patch: combined.files });
  for (const { id, parent, parents } of commits) {
    // A join can have the pushed change as first parent. Its diff against that parent belongs to main.
    const target = input.joins?.includes(id) ? parents[1] : undefined;
    const change = joined && id === headRevision ? combined : await changes(target ?? parent, id);
    pushChanges.add(change);
    patches.push(change.patch);
    if (change !== combined) add({ bytes: change.patch, patch: change.files });
    add({ bytes: await git.read("commit", id) });
    // Scan tree names once, including unchanged entries. Only changes are subject to path policy.
    const listing = await git.tree(id);
    commitTrees.set(id, indexLinks(listing));
    const fresh = listing.names.filter((path) => !names.has(path));
    add({ bytes: Buffer.from(fresh.join("\n")) });
    for (const path of fresh) names.add(path);
    for (const { path } of change.files) paths.add(path);
    addBlobs(change);
  }
  // Deleted paths may only exist in the base.
  const changed = [...paths];
  add({ bytes: Buffer.from(changed.filter((path) => !names.has(path)).join("\n")) });
  const blobBytes = new Map<string, Buffer>();
  for (const [blob, before] of blobs) {
    const bytes = await git.read("blob", blob);
    blobBytes.set(blob, bytes);
    add({ bytes, before, path: blobPaths.get(blob) });
  }

  const start = input.scope?.startHead;
  if (start && (start === baseRevision || (await git.isAncestor(start, headRevision)))) {
    const scopeCommits = start === baseRevision ? commits : await git.commitsBetween(start, headRevision);
    scopeChanges.add(await changes(start, headRevision));
    for (const { id, parents } of scopeCommits) {
      for (const parent of parents) scopeChanges.add(await changes(parent, id));
    }
  }

  // Share the trees, uncached link blobs and resolutions between policy and helper checks.
  const missing = new Set<string>();
  async function tree(id: string) {
    const cached = commitTrees.get(id);
    const index = cached ?? indexLinks(await git.tree(id));
    commitTrees.set(id, index);
    for (const blob of index.links.values()) if (!blobBytes.has(blob)) missing.add(blob);
    return index;
  }
  const pairs = [];
  for (const change of commitChanges.values()) {
    if (change.symlinks.size) pairs.push({ change, before: await tree(change.base), after: await tree(change.head) });
  }
  await git.readBlobs(missing, blobBytes);
  const symlinks = new Set<string>();
  const targets = new Set<string>();
  const unsafeLink = new Set<string>();
  const pushLinks: { after: LinkTree; changed: ReadonlySet<string>; links: ReadonlySet<string> }[] = [];
  const scopePaths = new Set<string>();
  for (const change of scopeChanges) for (const file of change.files) scopePaths.add(file.path);
  let scopeUnsafeLink = false;
  for (const { change, before, after } of pairs) {
    const resolved = resolveCommitLinks(before, after, change.symlinks, blobBytes);
    if (pushChanges.has(change)) {
      pushLinks.push({ after, changed: change.symlinks, links: resolved.symlinks });
      for (const path of resolved.unsafeLink) unsafeLink.add(path);
      for (const path of resolved.symlinks) symlinks.add(path);
      for (const target of resolved.targets) targets.add(target);
    }
    if (scopeChanges.has(change)) {
      scopeUnsafeLink ||= resolved.unsafeLink.length > 0;
      for (const path of resolved.symlinks) scopePaths.add(path);
      for (const target of resolved.targets) scopePaths.add(target);
    }
  }
  /** Asked only after a refusal, so a check doesn't have to keep every way of every link. */
  function linksTo(places: ReadonlySet<string>) {
    const leading: string[] = [];
    for (const { after, changed, links } of pushLinks)
      for (const path of links) {
        if (!after.links.has(path)) continue;
        if ([...resolveLink(after, path, changed, blobBytes).places].some((p) => places.has(p))) leading.push(path);
      }
    return leading;
  }
  const scopeResult = scopeChanges.size && !scopeUnsafeLink ? [...scopePaths] : undefined;
  return {
    git,
    commits,
    combined,
    patches,
    changed,
    symlinks: [...symlinks],
    targets: [...targets],
    unsafeLink: [...unsafeLink],
    linksTo,
    scopeResult,
  };
}

type Collected = Awaited<ReturnType<typeof collect>>;

/** What a check does with the content, whoever made it. */
interface Inspector extends Pick<PushHost, "runGit" | "scanner" | "stage" | "finding"> {
  readonly joined?: boolean;
  readonly signal?: AbortSignal | undefined;
  /** Compares the content with the values in use, such as the agent's login. */
  exact(bytes: Buffer): Promise<PushReason | "too_large" | undefined>;
  refuse(bytes: Buffer, reason: PushReason | "too_large"): Promise<Result<never, PushError>>;
  /** Gets the content before its scan, and nothing once the scan has an answer. */
  scanning?(bytes: Buffer | undefined): void;
  /** Gets why a scan came to no result: a fixed code, never anything of the content. */
  failed?(cause: string, path?: string): void;
  /** Gets the folder that a failed check could not remove. */
  left?(path: string): void;
}

const MAX_SCAN_BYTES = 64 * 1024 * 1024;

const TOO_LARGE: ReadonlySet<string> = new Set([
  "input-too-large",
  "report-too-large",
  "decode-budget-exceeded",
  "decode-depth-exceeded",
]);

/** Why the scanner came to no result, if another try can. */
function scanInterruption(error: ScanError): string | undefined {
  switch (error.kind) {
    case "aborted":
    case "timeout":
    case "spawn-failed":
    case "stdin-failed":
    // Findings don't change the engine's exit code, so any other one means that it didn't finish.
    case "engine-failed":
      return error.kind;
    case "workspace-failed":
    case "binary-unreadable":
      return exhausted(error.code) ? error.code : undefined;
    default:
      return undefined;
  }
}

const linesOf = (bytes: Buffer) => bytes.toString("latin1").split("\n");

/**
 * The line with only the end of each word that is encoded too deeply for a scan, as much of it as can be scanned. The
 * end of an old line stays because it can name a value on the next line.
 */
const shallow = (line: string) =>
  line.replace(/\S+/g, (word) => {
    const deep = (text: string) => exceedsDecodeDepth(Buffer.from(text, "latin1"));
    if (!deep(word)) return word;
    let end = word.slice(-200);
    while (deep(end)) end = end.slice(1);
    return end;
  });

/** Tells the lines that a part only repeats. Every commit is scanned, so what stood there before one is known already. */
async function oldLines({ git }: Collected, part: Part): Promise<(line: string) => boolean> {
  // An added line begins with a plus sign. A hunk header can quote an old line.
  if (part.patch) return (line) => /^(?:[ -]|@@ )/.test(line);
  const versions: Set<string>[] = [];
  for (const id of part.before ?? [])
    versions.push(new Set(id === undefined ? [] : linesOf(await git.read("blob", id))));
  return (line) => versions.every((version) => version.has(line));
}

function repeatsPath(path: string, found: string) {
  const normalize = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/gu, "~");
  const name = normalize(path);
  const lines = normalize(found);
  const width = Math.min(4, name.length);
  for (let i = 0; i + width <= name.length; i++) if (lines.includes(name.slice(i, i + width))) return true;
  return false;
}

/** Git emits patch sections in raw diff order. A section must reproduce the limit to name its file. */
async function refusedPatchPath(host: Inspector, content: Buffer, files: ChangeSummary["files"], kind: string) {
  const sections = content.toString("latin1").split(/(?=^diff --git )/m);
  if (sections.length !== files.length) return undefined;
  for (const [index, section] of sections.entries()) {
    if (host.signal?.aborted) break;
    const result = await host.scanner.scan(Buffer.from(section, "latin1"), host.signal);
    if (result?.ok !== false) continue;
    if (result.error.kind === kind) return files[index]?.path;
    if (scanInterruption(result.error)) break;
  }
  return undefined;
}

async function scanPush(
  host: Inspector,
  collected: Collected,
  parts: readonly Part[],
  bytes: Buffer,
): Promise<PushReason | "too_large" | undefined> {
  host.scanning?.(bytes);
  async function scanRules(content: Buffer): Promise<Awaited<ReturnType<Scanner["scan"]>>> {
    try {
      return await host.scanner.scan(content);
    } catch {
      host.failed?.("threw");
      throw new Interrupted("scan", "failed");
    }
  }
  for (const part of parts) {
    let result = await scanRules(part.bytes);
    const tooDeep = result?.ok === false && result.error?.kind === "decode-depth-exceeded";
    const lines = linesOf(part.bytes);
    let isOld = (_line: string) => false;
    if ((part.patch || part.before) && (tooDeep || (result?.ok === true && result.value?.length)))
      isOld = await oldLines(collected, part);
    let content = part.bytes;
    if (tooDeep) {
      content = Buffer.from(lines.map((l) => (isOld(l) ? shallow(l) : l)).join("\n"), "latin1");
      result = await scanRules(content);
    }
    if (result?.ok !== true) {
      const kind = result?.error?.kind ?? "report-malformed";
      let path = part.path ?? (part.patch?.length === 1 ? part.patch[0]?.path : undefined);
      if (host.failed && !path && part.patch && TOO_LARGE.has(kind)) {
        // Attribution is diagnostic only. Even if it fails, keep the original refusal.
        path = await refusedPatchPath(host, content, part.patch, kind).catch(() => undefined);
      }
      host.failed?.(kind, path);
      const cause = result?.error && scanInterruption(result.error);
      if (cause) throw new Interrupted("scan", cause);
      return result?.error && TOO_LARGE.has(result.error.kind) ? "too_large" : "scan_failed";
    }
    if (!Array.isArray(result.value)) {
      host.failed?.("report-malformed");
      return "scan_failed";
    }
    const added = result.value.find(({ startLine, endLine, endColumn }) => {
      const found = lines.slice(startLine - 1, endLine);
      // gitleaks leaves the column at 0 when it doesn't know where a finding ends.
      return endColumn < 1 || !found.length || !found.every(isOld);
    });
    if (!added) continue;
    if (host.finding) {
      const { rule, startLine } = added;
      let path = part.path;
      // Git emits patches in raw diff order. Attribute added content only, never a header.
      const line = lines[startLine - 1];
      if (part.patch && line?.startsWith("+") && !line.startsWith("+++ ")) {
        const index = lines.slice(0, startLine).filter((l) => l.startsWith("diff --git ")).length - 1;
        path = part.patch[index]?.path;
      }
      // A name can repeat part of any value in the report.
      if (path) {
        for (const { startLine, endLine, endColumn } of result.value) {
          const found = lines.slice(startLine - 1, endLine).join("\n");
          if (!endColumn || !found || repeatsPath(path, Buffer.from(found, "latin1").toString())) {
            path = undefined;
            break;
          }
        }
      }
      host.finding(rule, path);
    }
    return "secret_detected";
  }
  return host.exact(bytes);
}

function checkScope(scope: NonNullable<PushInput["scope"]>, { scopeResult }: Collected): Result<void, PushError> {
  if (!scopeResult) return err({ kind: "out_of_scope" });
  const roots = scope.allowedPaths.map(foldLiteralRoot);
  if (roots.some((root) => root === undefined)) return err({ kind: "out_of_scope" });
  const allowed = (path: string) => {
    const folded = foldPlainPath(path);
    if (folded === undefined) return false;
    return roots.some((root) => root !== undefined && (folded === root || folded.startsWith(`${root}/`)));
  };
  if (!scopeResult.every(allowed)) return err({ kind: "out_of_scope" });
  return ok(undefined);
}

/** The links that may lead into what these rules cover. */
function redirects(symlinks: readonly string[], rules: readonly string[]) {
  if (!symlinks.length) return [];
  // A link may end at a segment boundary or anywhere inside a recursive wildcard.
  const prefixes = new Set<string>();
  for (const rule of rules) {
    const glob = rule.normalize("NFKC");
    for (const match of glob.matchAll(/\/|\*\*/g))
      prefixes.add(glob.slice(0, match.index + (match[0] === "**" ? 2 : 0)));
  }
  prefixes.delete("**");
  // All at once: matching prepares every link, and for each prefix anew that takes longer than a heartbeat may.
  return prefixes.size > 0 ? matchProtected(symlinks, [...prefixes]) : [];
}

/** Protected files that only the commits show. */
function historicalPaths({ protectedPaths }: PushInput, { changed, combined }: Collected) {
  const named = new Set(combined.files.map(({ path }) => path));
  const hits = matchProtected(changed, protectedPaths);
  return [...new Set(hits.map(({ path }) => path))].filter((path) => !named.has(path));
}

function checkPaths(
  input: PushInput,
  { changed, symlinks, targets, unsafeLink }: Collected,
  unnamed: readonly string[],
): Result<Digest, PushError> {
  const { protectedPaths, maskedPaths, contractTests, amendedTests } = input;
  const masks = maskedPaths.map((root) => `${root}/**`);
  if (matchProtected(changed, masks).length || redirects(symlinks, masks).length) return err({ kind: "masked_path" });
  const leadsToOne = matchProtected([...symlinks, ...targets], protectedPaths).length > 0;
  if (unsafeLink.length || unnamed.length || leadsToOne || redirects(symlinks, protectedPaths).length)
    return err({ kind: "protected_path" });
  const tests = matchProtected(changed, contractTests);
  if (
    matchProtected(symlinks, contractTests).length ||
    redirects(symlinks, contractTests).length ||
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

// Keep the step private until the caller decides how to report an untrusted fetch.
type CheckResult = Result<CheckedPush, PushError | { readonly step: string }>;

async function inspect(host: Inspector, input: PushInput): Promise<CheckResult> {
  const { baseRevision, headRevision, repository, branch, sourceBranch, labels, diffRef } = input;
  if (input.scope && headRevision === baseRevision && input.scope.startHead !== baseRevision)
    return err({ kind: "out_of_scope" });
  const limit = EXACT_LIMITS.maxInputBytes;
  const newline = Buffer.of(10);
  const hash = createHash("sha256");
  let portion = { parts: [] as Part[], size: 0 };
  const portions = [portion];
  let total = 0;
  let collected: Collected;
  try {
    collected = await collect(input, host.runGit, host.joined === true, (part) => {
      const length = part.bytes.length;
      if (!length) return;
      total += length;
      if (length > limit || total > MAX_SCAN_BYTES) throw new ScanOverflow(part.bytes);
      if (portion.size + length > limit) {
        portion = { parts: [], size: 0 };
        portions.push(portion);
      }
      portion.parts.push(part);
      portion.size += length + 1;
      hash.update(part.bytes).update(newline);
    });
  } catch (error) {
    if (!(error instanceof ScanOverflow)) throw error;
    host.failed?.("input-too-large");
    return host.refuse(error.prefix.subarray(0, limit), "too_large");
  }
  const { combined, commits } = collected;
  const diffDigest = digestBytes(combined.patch);
  const historical = historicalPaths(input, collected);
  const summary: ChangeSummary = {
    repository,
    baseRevision,
    headRevision,
    labels,
    diffRef,
    diffDigest,
    truncated: false,
    commitCount: commits.length,
    files: host.joined
      ? [
          ...combined.files,
          // The gate names these paths on the approval. The diff bytes still describe only the net change.
          ...historical.map((path) => ({
            path,
            status: "modified" as const,
            additions: 0,
            deletions: 0,
            binary: false,
          })),
        ]
      : combined.files,
  };
  if (!validateContract("urn:factory:ship:ChangeSummary:1", summary).ok) return err({ step: "summary" });

  for (const { parts, size } of portions) {
    // When the last part fills the portion, only its trailing separator is omitted.
    const bytes = Buffer.concat(
      parts.flatMap((part) => [part.bytes, newline]),
      Math.min(size, limit),
    );
    const failure = await scanPush(host, collected, parts, bytes);
    host.scanning?.(undefined);
    if (failure) return host.refuse(bytes, failure);
  }
  if (input.scope) {
    const scoped = checkScope(input.scope, collected);
    if (!scoped.ok) return scoped;
  }
  const paths = checkPaths(input, collected, host.joined ? [] : historical);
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
    scan: verdict("scan", `sha256:${hash.digest("hex")}`),
    paths: verdict("paths", paths.value),
    poc: verdict("poc", digest({ record: { ...record }, previous: input.poc.map((p) => ({ ...p })) })),
  };
  try {
    await host.stage(summary, combined.patch);
  } catch {
    throw new Interrupted("stage", "failed");
  }
  return ok({ diffDigest, verdicts, ...(POC_BRANCH_NAME.test(branch) && { poc: record }) });
}

async function check(host: Inspector, request: PushInput): Promise<CheckResult> {
  let step = "input";
  let cleanup: string | undefined;
  try {
    const input = structuredClone(request);
    if (!valid(input)) return err({ step });
    step = "mkdir";
    await mkdir(input.mirrorPath, { mode: 0o700 }).catch(filesystemFailure);
    step = "object";
    cleanup = input.mirrorPath;
    const result = await inspect(host, input);
    if (result.ok) cleanup = undefined;
    return result;
  } catch (error) {
    if (error instanceof Interrupted) throw error;
    return err({ step: error instanceof GitFailed ? error.step : step });
  } finally {
    const path = cleanup;
    if (path) await fs.rm(path, { recursive: true, force: true, maxRetries: 3 }).catch(() => host.left?.(path));
  }
}

/**
 * Names what `checkPush` refuses as `protected_path`. Nothing is scanned or kept, and it decides nothing about the
 * push. After `signal` it reads no further.
 */
export async function findRefusedPaths(
  runGit: PushHost["runGit"],
  input: PushInput,
  signal: AbortSignal,
): Promise<RefusedPaths | undefined> {
  if (!valid(input)) return undefined;
  signal.throwIfAborted();
  const { protectedPaths } = input;
  let total = 0;
  try {
    await mkdir(input.mirrorPath, { mode: 0o700 });
    const collected = await collect(input, runGit, false, ({ bytes }) => {
      signal.throwIfAborted();
      total += bytes.length;
      if (total > MAX_SCAN_BYTES) throw new ScanOverflow(bytes);
    });
    const { symlinks, targets, unsafeLink, linksTo } = collected;
    const hidden = historicalPaths(input, collected);
    const hits = [...matchProtected(symlinks, protectedPaths), ...redirects(symlinks, protectedPaths)];
    const reached = new Set(matchProtected(targets, protectedPaths).map(({ path }) => path));
    const leading = reached.size ? linksTo(reached) : [];
    const links = [...new Set([...unsafeLink, ...hits.map(({ path }) => path), ...leading])];
    return hidden.length || links.length ? { hidden, links } : undefined;
  } finally {
    await fs.rm(input.mirrorPath, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
}

/**
 * Check a frozen assignment clone. Only a successful check hands the private mirror to its caller. A check that was
 * interrupted runs again, three times at most and not after `signal`. Then the turn is refused. `report` gets fixed
 * codes: the step that failed, and why a `scan_failed` came about.
 */
export async function checkPush(
  host: PushHost,
  request: PushInput,
  report?: (code: string) => void,
  signal?: AbortSignal,
): Promise<Result<CheckedPush, PushError>> {
  // Kept over all tries: another interruption doesn't make content clean that no scan has seen to its end.
  let unscanned: Buffer | undefined;
  let left: string | undefined;
  let cause: string | undefined;
  let path: string | undefined;
  const failed = (kind: string, file?: string) => {
    cause = kind;
    path = file;
  };
  const inspector: Inspector = {
    ...(host.finding && { finding: host.finding }),
    runGit: host.runGit,
    scanner: host.scanner,
    signal,
    stage: (summary, bytes) => host.stage(summary, bytes),
    exact: (bytes) => scan(host, bytes, failed),
    failed,
    refuse: (bytes, reason) => withhold(host, bytes, reason === "too_large" ? "scan_failed" : reason),
    scanning: (bytes) => {
      unscanned = bytes;
    },
    left: (path) => {
      left = path;
    },
  };
  /** Whether the next try finds its folder free. */
  async function cleared() {
    if (!left) return true;
    const removed = await fs.rm(left, { recursive: true, force: true }).then(
      () => true,
      () => false,
    );
    if (removed) left = undefined;
    return removed;
  }
  /** Names the cause once, with the answer that ends the check. */
  function answer(result: Result<never, PushError>) {
    if (!result.ok && result.error.kind === "scan_failed") {
      const kind = cause ?? "report-malformed";
      report?.(`scan_failed:${kind}`);
      host.scanFailure?.(TOO_LARGE.has(kind), kind, path);
    }
    return result;
  }
  for (let attempt = 1; ; attempt++) {
    let step: string;
    try {
      const result = await check(inspector, request);
      if (result.ok) return result;
      if ("kind" in result.error) return answer(err(result.error));
      step = result.error.step;
    } catch (error) {
      if (!(error instanceof Interrupted)) throw error;
      if (attempt < 3 && !signal?.aborted && (await cleared()) && !signal?.aborted) continue;
      step = error.step;
      if (step === "stage") return err({ kind: "stage_failed" });
    }
    if (step !== "scan") report?.(`untrusted_fetch:${step}`);
    if (unscanned) return answer(await withhold(host, unscanned, "scan_failed"));
    return err({ kind: "untrusted_fetch" });
  }
}

/**
 * The same check for a change that was joined with its target branch. Its commits passed `checkPush` when their turn
 * ended, and there all they hold was compared with the login. Here no login is known, so only the patterns of secrets
 * are looked for again. A join takes whole lines and whole files from either side, and a login is one line, so it can't
 * put one together. Nothing is kept of a refused join.
 */
export async function checkJoin(host: Pick<PushHost, "runGit" | "scanner" | "stage">, request: PushInput) {
  const result = await check(
    {
      runGit: host.runGit,
      scanner: host.scanner,
      stage: (summary, bytes) => host.stage(summary, bytes),
      joined: true,
      exact: async () => undefined,
      refuse: async (_, kind) => err({ kind: kind === "too_large" ? "scan_failed" : kind }),
    },
    request,
  );
  if (result.ok) return result;
  return err("step" in result.error ? { kind: `untrusted_fetch:${result.error.step}` } : result.error);
}
