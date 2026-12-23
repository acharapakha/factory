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
  readonly commits: readonly { readonly id: string; readonly message: string }[];
  /** Where the change names its own ticket. */
  readonly ticketNamed: readonly { readonly place: string; readonly name: string }[];
}

/** A list of entries that hold exactly these two texts, or null. */
function pairs<A extends string, B extends string>(value: unknown, a: A, b: B): Record<A | B, string>[] | null;
function pairs(value: unknown, a: string, b: string): Record<string, string>[] | null {
  if (!Array.isArray(value)) return null;
  const list: readonly unknown[] = value;
  const found = list.flatMap((entry) => {
    const [first, second] = isNode(entry) ? [entry[a], entry[b]] : [];
    return typeof first === "string" && typeof second === "string" ? [{ [a]: first, [b]: second }] : [];
  });
  return found.length === list.length ? found : null;
}

/** The part of the broker's record that says in words what its digests cover. Null when any of it is missing. */
function operationOf(record: unknown, facts: readonly StepScopeFacts[]): Operation | null {
  if (!isNode(record) || !isNode(record.source) || !isNode(record.source.repo) || !Array.isArray(record.steps))
    return null;
  const { repo, branch, baseBranch, baseRevision, headRevision, mergeMethod, requiredChecks, openPr, published } =
    record.source;
  const steps: readonly unknown[] = record.steps;
  const commits = isNode(published) ? pairs(published.commits, "id", "message") : null;
  const ticketNamed = isNode(published) ? pairs(published.ticketNamed, "place", "name") : null;
  const rendered = steps.map((step) => (isNode(step) && isNode(step.rendered) ? step.rendered : null))[1];
  if (
    !rendered ||
    // A change always has a commit. Without the list the owner would not see all that gets published.
    !commits?.length ||
    !ticketNamed ||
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
    commits,
    ticketNamed,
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
  const named = op.ticketNamed.map(({ place, name }) => `  ${place} ${quoted(name)}`);
  const commits = op.commits.map(({ id, message }) => `  ${id.slice(0, 12)} ${quoted(message)}`);
  // Text from outside comes first. However long it is, it can't push what would really happen out of sight.
  return [
    ...(named.length > 0
      ? [
          "PUBLISH THE TICKET'S CODE OR ADDRESS. Everyone who can read the repository could then read it, also after a later correction. It is in:",
          ...named,
          "If that must not happen, reject this change. It would also:",
        ]
      : []),
    "push a change and merge it. First what the change says about itself, then what would be done.",
    `Pull request title: ${quoted(op.title)}`,
    `Pull request text: ${quoted(op.body)}`,
    `Commits: ${commits.length}, published with these messages:`,
    ...commits,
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
    ...(named.length > 0
      ? []
      : ["The ticket's code and address were searched for in all of this and in every added line, and not found."]),
    "Not searched for: other words of the ticket. Compare the texts above and the files yourself.",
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
  // The title stands at the top of the card and in the inbox.
  const title = operation.ticketNamed.length > 0 ? `[Names its ticket] ${operation.title}` : operation.title;
  return { shown: true, title, text } as const;
}
