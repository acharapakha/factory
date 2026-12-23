// What the owner reads before a decision. Each fact comes from the operation that would run, and is shown only while
// that operation is exactly the one the approval covers.
import { isDeepStrictEqual } from "node:util";
import type { ChangeSummary, StepScopeFacts } from "@acharapakha/factory-contracts";
import { type ProjectContext, type Reads, readTogether } from "@acharapakha/factory-platform-db";

export type StoredApproval = NonNullable<Awaited<ReturnType<Reads["approval"]>>>;
export type Card = { readonly shown: true; readonly title: string; readonly text: string } | Unshown;
interface Unshown {
  readonly shown: false;
  readonly text: string;
}

/** The limit of the text field on the wire. A longer change is refused, never cut. */
const MAX_TEXT = 65_536;
const unshown = (reason: string): Unshown => ({ shown: false, text: `Approving is not possible: ${reason}` });

type Node = Readonly<Record<string, unknown>>;
const isNode = (value: unknown): value is Node => typeof value === "object" && value !== null && !Array.isArray(value);

/** Text from outside, in quotes and on one line, so it can never pass for a line of the card. */
function quoted(text: string): string {
  return JSON.stringify(text).replace(
    /[\p{Cc}\p{Cf}\u2028\u2029]/gu,
    (sign) => `\\u{${sign.codePointAt(0)?.toString(16) ?? ""}}`,
  );
}

interface Operation {
  readonly repository: string;
  readonly branch: string;
  readonly baseBranch: string;
  readonly baseRevision: string;
  readonly headRevision: string;
  readonly mergeMethod: string;
  readonly openPr: number | null;
  readonly requiredChecks: readonly string[];
  readonly title: string;
  readonly body: string;
}

/** The part of the broker's record that says in words what its digests cover. Null when any of it is missing. */
function operationOf(record: unknown, facts: readonly StepScopeFacts[]): Operation | null {
  if (!isNode(record) || !isNode(record.source) || !isNode(record.source.repo) || !Array.isArray(record.steps))
    return null;
  const { repo, branch, baseBranch, baseRevision, headRevision, mergeMethod, requiredChecks, openPr } = record.source;
  const steps: readonly unknown[] = record.steps;
  const rendered = steps.map((step) => (isNode(step) && isNode(step.rendered) ? step.rendered : null))[1];
  if (
    !rendered ||
    typeof repo.owner !== "string" ||
    typeof repo.name !== "string" ||
    typeof branch !== "string" ||
    typeof baseBranch !== "string" ||
    typeof baseRevision !== "string" ||
    typeof headRevision !== "string" ||
    typeof mergeMethod !== "string" ||
    !(openPr === null || typeof openPr === "number") ||
    !Array.isArray(requiredChecks) ||
    !requiredChecks.every((name: unknown): name is string => typeof name === "string") ||
    typeof rendered.title !== "string" ||
    !rendered.title ||
    typeof rendered.body !== "string" ||
    rendered.digest !== facts[1]?.finalRepresentationDigest ||
    facts.some((step) => step.artifactRevision !== headRevision)
  )
    return null;
  const { title, body } = rendered;
  const repository = `${repo.owner}/${repo.name}`;
  return {
    repository,
    branch,
    baseBranch,
    baseRevision,
    headRevision,
    mergeMethod,
    openPr,
    requiredChecks,
    title,
    body,
  };
}

const CHECKS = {
  green: "passed",
  red: "failed",
  running: "no result yet: one still runs, a required one is not there, or none has passed",
  missing: "not started for this commit",
} as const;

function describe(op: Operation, summary: ChangeSummary, checks: StepScopeFacts["checks"]): string {
  const { requiredChecks: names, openPr } = op;
  const files = summary.files.map(
    ({ path, status, additions, deletions, binary }) =>
      `  ${status} ${quoted(path)}${binary ? " (binary)" : ` +${additions} -${deletions}`}`,
  );
  // Text from outside comes first. However long it is, it can't push what would really happen out of sight.
  return [
    "push a change and merge it. First what the change says about itself, then what would be done.",
    `Pull request title: ${quoted(op.title)}`,
    `Pull request text: ${quoted(op.body)}`,
    `Files changed: ${files.length}`,
    ...files,
    "Do these steps, each at most once:",
    `1. Push commit ${op.headRevision} to the branch ${quoted(op.branch)} of ${op.repository}.`,
    openPr === null
      ? `2. Open a pull request into ${quoted(op.baseBranch)}.`
      : `2. Update pull request #${openPr} into ${quoted(op.baseBranch)}.`,
    `3. Merge it into ${quoted(op.baseBranch)} at ${op.baseRevision} (method: ${op.mergeMethod}).`,
    `Checks before the merge: ${names.length ? `these must pass: ${names.map(quoted).join(", ")}` : "at least one must pass"}. Every check that the target branch requires must be there. No check may fail or still be running. Others may be skipped or neutral.`,
    `Checks now: ${checks ? CHECKS[checks.status] : "unknown"}.`,
    // The check before the push gets no list for any of these yet, so it can't find them.
    "Not checked: changes to files that were hidden from the agent, changes to contract tests that nobody agreed to, and code taken over from an experiment.",
    // No work type with a validating agent can reach this gate yet.
    "No second agent checked this change. Only you and the repository's checks stand before the merge.",
  ].join("\n");
}

/** All facts of one card come from the same commit. */
export const card = (ctx: ProjectContext, stored: StoredApproval): Promise<Card> =>
  readTogether(ctx, (read) => build(read, stored));

async function build(read: Reads, { state, waiter, bindingDigest, bundle }: StoredApproval): Promise<Card> {
  const { scope } = state;
  const item = await read.item(waiter.itemId);
  if (item?.status !== "running" && item?.status !== "paused") return unshown("the work item is not running.");
  const [operationKey] = new Set(scope.steps.map((step) => step.operationKey));
  const effect = operationKey === undefined ? null : await read.effect({ operationKey });
  // A new plan or new facts leave another binding behind, and then the words below would describe something else.
  if (
    !effect ||
    effect.bindingDigest !== bindingDigest ||
    effect.steps.length !== scope.steps.length ||
    effect.steps.map((step) => step.action).join() !==
      `git_push,${effect.steps[1]?.action === "update_pr" ? "update_pr" : "open_pr"},merge` ||
    effect.steps.some((step, index) => {
      const approved = scope.steps[index];
      return (
        step.stepId !== approved?.stepId ||
        step.action !== approved.action ||
        step.artifactRevision !== approved.artifactRevision ||
        step.finalRepresentationDigest !== approved.finalRepresentationDigest ||
        !isDeepStrictEqual(step.targetRef, approved.targetRef)
      );
    })
  )
    return unshown("the planned change is no longer the one that was asked about.");
  const operation = operationOf(effect.body, effect.steps);
  if (!operation) return unshown("the planned change cannot be read.");
  const summary = await read.changeSummary(waiter.itemId, operation.headRevision);
  if (
    !summary ||
    summary.truncated ||
    summary.headRevision !== operation.headRevision ||
    summary.baseRevision !== operation.baseRevision ||
    !bundle?.items.some(({ variant, digest }) => variant === "diff" && digest === summary.diffDigest)
  )
    return unshown("the list of changed files cannot be read.");
  const text = describe(operation, summary, effect.steps[2]?.checks);
  if (text.length > MAX_TEXT) return unshown("the change is too large to show in full.");
  return { shown: true, title: operation.title, text } as const;
}
