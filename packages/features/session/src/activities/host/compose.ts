import fs, { mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import {
  type Digest,
  foldPlainPath,
  type SettingsValues,
  validateDigest,
  validateId,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";
import { compile } from "@acharapakha/factory-domain/policy";
import { EXACT_LIMITS } from "@acharapakha/factory-platform/scan";
import { MissingObject, mirror, objectId, ScanOverflow, TooLarge, Unsupported } from "./git.ts";
import { compositionPath, mirrorPath } from "./mirrors.ts";
import { privateParent, Refusal } from "./private.ts";
import { checkChange, type PushError, type PushHost, type PushInput } from "./push.ts";

type Writer = { readonly headRevision: string; readonly journalId?: string };
type Sealed = { readonly headRevision: string; readonly journalId: string };

export interface CompositionRequest {
  readonly root: string;
  /** Bare intake repository, only for a writer with no journal. */
  readonly intakePath?: string;
  readonly itemId: string;
  readonly writerRunId: string;
  readonly planDigest: Digest;
  readonly writer: Writer;
  /** Each selected change once. Its sealed mirror must include the pinned start. */
  readonly contributions: readonly (Sealed & { readonly index: number; readonly startHead: string })[];
  readonly maxBytes?: number;
}

/** Keep the same protected floor as a turn, plus paths added since stage selection. */
export function compositionPaths(values: SettingsValues, protectedPaths: readonly string[]) {
  return compile(values, { hardDeny: [], protectedPaths }).protectedPaths;
}

export interface CompositionHost extends Omit<PushHost, "stage"> {
  policy(
    headRevision: string,
  ): Promise<
    Pick<
      PushInput,
      "repository" | "branch" | "labels" | "protectedPaths" | "maskedPaths" | "contractTests" | "amendedTests" | "poc"
    >
  >;
}

export type Composition =
  | ({ readonly kind: "writer" } & Writer)
  | ({ readonly kind: "journal" } & Sealed)
  | { readonly kind: "composed"; readonly headRevision: string; readonly key: Digest };

// checkChange only returns untrusted_fetch for rejected input or summary validation.
// Operational Git failures throw here, before checkPush would fold them into untrusted_fetch.
const inspectionRefusals = [
  "untrusted_fetch",
  "protected_path",
  "masked_path",
  "contract_unamended",
  "out_of_scope",
  "poc_branch",
  "poc_workflow_change",
  "poc_ancestry",
  "poc_patch",
  "exact_match",
  "secret_detected",
] as const satisfies readonly PushError["kind"][];

export type CompositionError =
  | { readonly kind: (typeof inspectionRefusals)[number] }
  | {
      readonly kind:
        | "invalid_input"
        | "missing_mirror"
        | "missing_object"
        | "too_large"
        | "ancestry"
        | "overlap"
        | "old_entry"
        | "tree_mismatch"
        | "unsupported"
        | "interrupted";
    };

const MAX_BYTES = 4 * 1024 ** 3;

async function build(
  host: CompositionHost,
  request: CompositionRequest,
  work: string,
  destination: string,
  key: Digest,
): Promise<Result<Composition, CompositionError>> {
  const { root, writer, contributions, maxBytes = MAX_BYTES } = request;
  const base = writer.headRevision;
  const dir = join(work, ".git");
  await mkdir(dir, { mode: 0o700 });
  const git = mirror(dir, base.length);
  await git.init();
  let remaining = maxBytes;
  const pins = new Set([base]);
  for (const part of [writer, ...contributions]) {
    const path = part.journalId ? mirrorPath(root, part.journalId) : request.intakePath;
    try {
      if (!path) return err({ kind: "missing_mirror" });
      for (const folder of [path, join(path, "objects")])
        if (!(await fs.lstat(folder)).isDirectory()) return err({ kind: "missing_mirror" });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return err({ kind: "missing_mirror" });
      throw error;
    }
    remaining -= await git.take(path, part.headRevision, remaining, part === writer ? undefined : base);
  }
  for (const part of contributions) {
    pins.add(part.startHead);
    pins.add(part.headRevision);
  }
  await git.verify([...pins]);

  const expected = new Map<string, string>();
  await git.tree(base, expected);
  const edits = new Map<string, string | undefined>();
  const owners = new Map<string, number>();
  let size = 0;
  let stale = false;
  for (const { index, startHead, headRevision } of contributions) {
    if (!(await git.verifiedAncestor(base, startHead)) || !(await git.verifiedAncestor(startHead, headRevision)))
      return err({ kind: "ancestry" });
    for (const { path, before, after } of await git.delta(startHead, headRevision)) {
      size += Buffer.byteLength(path) + base.length + 8;
      if (size > EXACT_LIMITS.maxInputBytes) return err({ kind: "too_large" });
      const folded = foldPlainPath(path);
      if (!folded) return err({ kind: "invalid_input" });
      const name = `${folded}/`;
      if (owners.has(name) && owners.get(name) !== index) return err({ kind: "overlap" });
      owners.set(name, index);
      if (expected.get(path) !== before) stale = true;
      if (after) expected.set(path, after);
      else expected.delete(path);
      edits.set(path, after);
    }
  }
  // With the final slash, a file sorts immediately before all its descendants.
  let parent = "";
  for (const name of [...owners.keys()].sort()) {
    if (!parent || !name.startsWith(parent)) parent = name;
    else if (owners.get(parent) !== owners.get(name)) return err({ kind: "overlap" });
  }
  if (stale) return err({ kind: "old_entry" });
  if (!edits.size) return ok({ kind: "writer", ...writer });

  // The index can silently replace a directory by a file or vice versa. Compare every leaf, including untouched ones.
  const tree = await git.apply(base, edits);
  const actual = new Map<string, string>();
  await git.tree(tree, actual);
  if (actual.size !== expected.size) return err({ kind: "tree_mismatch" });
  for (const [path, entry] of expected) if (actual.get(path) !== entry) return err({ kind: "tree_mismatch" });

  let reuse: Sealed | undefined;
  for (const part of contributions)
    if ((await git.treeOf(part.headRevision)) === tree) {
      reuse = part;
      break;
    }
  const headRevision = reuse?.headRevision ?? (await git.commitOn(base, tree, "Combine helper changes\n"));
  const checked = join(work, "checked");
  const result = await checkChange(
    { ...host, stage: async () => {} },
    {
      ...(await host.policy(headRevision)),
      runPath: work,
      mirrorPath: checked,
      baseRevision: base,
      headRevision,
      sourceBranch: "work",
      diffRef: `diff-${headRevision}`,
    },
  );
  if (!result.ok) {
    const reason = inspectionRefusals.find((kind) => kind === result.error.kind);
    return err({ kind: reason ?? "interrupted" });
  }
  if (reuse) return ok({ kind: "journal", headRevision, journalId: reuse.journalId });
  if (!(await publish(checked, destination, work, headRevision, tree, maxBytes))) return err({ kind: "tree_mismatch" });
  return ok({ kind: "composed", headRevision, key });
}

// The checked copy contains only the result and its ancestry. A race loser verifies the expected commit from
// the winner's objects alone, in another empty repository, without reading the winner's configuration.
async function publish(
  checked: string,
  destination: string,
  work: string,
  head: string,
  tree: string,
  maxBytes: number,
) {
  // Never replace even an empty directory. Concurrent publishers only install nonempty ones.
  const found = await fs.lstat(destination).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (!found) {
    try {
      await rename(checked, destination);
      return true;
    } catch (error) {
      if (!["EEXIST", "ENOTEMPTY"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
    }
  }
  const dir = join(work, "verify");
  await mkdir(dir, { mode: 0o700 });
  const git = mirror(dir, head.length);
  await git.init();
  try {
    if (!(await fs.lstat(destination)).isDirectory()) return false;
    for (const name of ["HEAD", "config"]) if (!(await fs.lstat(join(destination, name))).isFile()) return false;
    for (const name of ["refs", "objects"]) if (!(await fs.lstat(join(destination, name))).isDirectory()) return false;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
  try {
    await git.take(destination, head, maxBytes);
    await git.verify([head]);
    return (await git.treeOf(head)) === tree;
  } catch (error) {
    if (error instanceof MissingObject || error instanceof Unsupported) return false;
    throw error;
  }
}

/** Compose only sealed tree differences. Neither helper history nor a moving branch enters a new commit. */
export async function composeHelpers(
  host: CompositionHost,
  input: CompositionRequest,
): Promise<Result<Composition, CompositionError>> {
  let work: string | undefined;
  try {
    const request = structuredClone(input);
    const { root, itemId, writerRunId, planDigest, intakePath, maxBytes = MAX_BYTES } = request;
    const { headRevision, journalId } = request.writer;
    const writer = journalId === undefined ? { headRevision } : { headRevision, journalId };
    const length = writer.headRevision.length;
    const parts = request.contributions
      .map(({ index, startHead, headRevision, journalId }) => ({ index, startHead, headRevision, journalId }))
      .sort((a, b) => a.index - b.index);
    if (
      !isAbsolute(root) ||
      !validateId(itemId) ||
      !validateId(writerRunId) ||
      !validateDigest(planDigest) ||
      !objectId(writer.headRevision, length) ||
      (writer.journalId === undefined ? !intakePath || !isAbsolute(intakePath) : !validateId(writer.journalId)) ||
      !Number.isSafeInteger(maxBytes) ||
      maxBytes < 0 ||
      maxBytes > MAX_BYTES ||
      parts.some(
        ({ index, startHead, headRevision, journalId }, i) =>
          !Number.isInteger(index) ||
          index < 0 ||
          index >= 64 ||
          parts[i - 1]?.index === index ||
          !objectId(startHead, length) ||
          !objectId(headRevision, length) ||
          !validateId(journalId),
      )
    )
      return err({ kind: "invalid_input" });
    const key = digest({ itemId, writerRunId, planDigest, writer, contributions: parts });
    const destination = compositionPath(root, itemId, key);
    try {
      await privateParent(join(root, "composed"));
      await privateParent(dirname(destination));
    } catch (error) {
      if (error instanceof Refusal) return err({ kind: "invalid_input" });
      throw error;
    }
    work = await mkdtemp(`${destination}.work-`);
    return await build(host, { ...request, writer, contributions: parts }, work, destination, key);
  } catch (error) {
    if (error instanceof TooLarge || error instanceof ScanOverflow) return err({ kind: "too_large" });
    if (error instanceof MissingObject) return err({ kind: "missing_object" });
    if (error instanceof Unsupported) return err({ kind: "unsupported" });
    return err({ kind: "interrupted" });
  } finally {
    // A failed cleanup leaves only an unpublished work folder for the item sweep.
    if (work) await rm(work, { recursive: true, force: true }).catch(() => {});
  }
}
