// What the owner reads before a decision. Each fact comes from the operation that would run, and is shown only while
// that operation is exactly the one the approval covers.
import { isDeepStrictEqual } from "node:util";
import { type ChangeSummary, type StepScopeFacts, validateDigest } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { ruleOf } from "@acharapakha/factory-domain/policy";
import type { Reads } from "@acharapakha/factory-platform-db";
import { type Joined, joinedOf, joinLines } from "./joined.ts";
import { agentReview, hitLines, type Mark, markOf, ownerLine, shownMark, storedMark } from "./mark.ts";
import { checkLines } from "./named-checks.ts";
import { programOffer } from "./who-approves.ts";

export type StoredApproval = NonNullable<Awaited<ReturnType<Reads["approval"]>>>;
export type Card = { readonly shown: true; readonly title: string; readonly text: string } | Unshown;
interface Unshown {
  readonly shown: false;
  readonly text: string;
}

/** The limit of the text field on the wire. Commit messages can be shortened. A change that is still longer is refused. */
const MAX_TEXT = 65_536;
/** Longest commit message on a card. The next one counts when the card is too long with the one before. */
const MESSAGE_LIMITS = [10_000, 1_000, 100];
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

interface Commit {
  readonly id: string;
  readonly message: string;
  /** The message as the commit's own encoding gives it, when that reads differently. */
  readonly declared?: { readonly encoding: string; readonly text: string | null };
}
type Effect = NonNullable<Awaited<ReturnType<Reads["effect"]>>>;
interface Operation {
  readonly kind: "ship" | "publication" | "merge";
  readonly repository: string;
  readonly branch: string;
  readonly baseBranch: string;
  readonly baseRevision: string;
  readonly headRevision: string;
  readonly mergeMethod: string;
  readonly openPr: number | null;
  readonly requiredChecks: readonly string[];
  readonly text: { title: string; body: string } | null;
  readonly searchedText: boolean;
  readonly commits: readonly Commit[];
  /** Where the change names its own ticket. */
  readonly ticketNamed: readonly { readonly place: string; readonly name: string }[];
  readonly privatePaths: readonly { readonly place: string; readonly name?: string }[] | undefined;
}

/** Every entry read, or null when one of them can't be. */
function allOf<T>(value: unknown, read: (entry: Node) => T | null): T[] | null {
  if (!Array.isArray(value)) return null;
  const entries: readonly unknown[] = value;
  const found = entries.flatMap((entry) => (isNode(entry) ? (read(entry) ?? []) : []));
  return found.length === entries.length ? found : null;
}
function commitOf({ id, message, declared }: Node): Commit | null {
  if (typeof id !== "string" || typeof message !== "string") return null;
  if (declared === undefined) return { id, message };
  if (!isNode(declared)) return null;
  const { encoding, text } = declared;
  return typeof encoding === "string" && (text === null || typeof text === "string")
    ? { id, message, declared: { encoding, text } }
    : null;
}

/** Only the three shipping plans have a card. Check the order against both the plan and the recorded actions. */
function operationKind(
  proposal: Effect["proposal"],
  facts: readonly StepScopeFacts[],
  steps: readonly unknown[],
  openPr: unknown,
) {
  const kind = facts.length === 1 ? "merge" : facts.length === 2 ? "publication" : "ship";
  const expected = [
    ...(kind === "merge"
      ? []
      : [
          ["push", "git_push"],
          ["pr", openPr === null ? "open_pr" : "update_pr"],
        ]),
    ...(kind === "publication" ? [] : [["merge", "merge"]]),
  ];
  if (
    proposal.effectClass !== (kind === "publication" ? "open_pr" : "merge") ||
    proposal.onPartial !== "complete_forward" ||
    steps.length !== expected.length ||
    facts.length !== expected.length ||
    proposal.steps.length !== expected.length ||
    facts.some((fact, i) => {
      const plan = proposal.steps[i];
      const step = steps[i];
      return (
        !plan ||
        plan.stepId !== expected[i]?.[0] ||
        plan.actionContract !== expected[i]?.[1] ||
        plan.destination.effectClass !== fact.action ||
        plan.actionContract !== fact.action ||
        plan.stepId !== fact.stepId ||
        !isDeepStrictEqual(plan.dependsOn, i ? [facts[i - 1]?.stepId] : []) ||
        !isNode(step) ||
        step.action !== fact.action ||
        !isDeepStrictEqual(step.facts, fact)
      );
    })
  )
    return null;
  return kind;
}

/** The part of the broker's record that says in words what its digests cover. Null when any of it is missing. */
function operationOf({ body: record, proposal, steps: facts, bindingDigest }: Effect): Operation | null {
  if (!isNode(record) || !isNode(record.source) || !isNode(record.source.repo) || !Array.isArray(record.steps))
    return null;
  const { repo, branch, baseBranch, baseRevision, headRevision, mergeMethod, requiredChecks, openPr, published } =
    record.source;
  const steps: readonly unknown[] = record.steps;
  const commits = isNode(published) ? allOf(published.commits, commitOf) : null;
  const ticketNamed = isNode(published)
    ? allOf(published.ticketNamed, ({ place, name }) =>
        typeof place === "string" && typeof name === "string" ? { place, name } : null,
      )
    : null;
  const privatePaths =
    isNode(published) && published.privatePaths !== undefined
      ? allOf(published.privatePaths, ({ place, name }) => {
          if (typeof place !== "string") return null;
          if (name === undefined) return { place };
          return typeof name === "string" ? { place, name } : null;
        })
      : undefined;
  const kind = operationKind(proposal, facts, steps, openPr);
  if (
    !kind ||
    record.bindingDigest !== bindingDigest ||
    !isDeepStrictEqual(record.proposal, proposal) ||
    // A change always has a commit. Without the list the owner would not see all that gets published.
    !commits?.length ||
    !ticketNamed ||
    privatePaths === null ||
    typeof repo.owner !== "string" ||
    typeof repo.name !== "string" ||
    typeof branch !== "string" ||
    typeof baseBranch !== "string" ||
    typeof baseRevision !== "string" ||
    typeof headRevision !== "string" ||
    typeof mergeMethod !== "string" ||
    !(openPr === null || (typeof openPr === "number" && Number.isSafeInteger(openPr) && openPr > 0)) ||
    !Array.isArray(requiredChecks) ||
    !requiredChecks.every((name: unknown): name is string => typeof name === "string") ||
    facts.some((step) => step.artifactRevision !== headRevision)
  )
    return null;
  const repository = `${repo.owner}/${repo.name}`;
  if (
    openPr !== null &&
    facts.some((fact) => fact.action !== "git_push" && fact.targetRef.object !== `${repository}#${openPr}`)
  )
    return null;
  let text = null;
  if (kind === "merge") {
    const merge = facts[0];
    const { expectedOldRevision, expectedPreviousRepresentationDigest: publishedDigest } = record.source;
    if (
      !merge ||
      openPr === null ||
      expectedOldRevision !== headRevision ||
      !validateDigest(publishedDigest) ||
      merge.targetRef.revision !== baseRevision ||
      merge.finalRepresentationDigest !==
        digest([{ ...merge.targetRef }, headRevision, mergeMethod, requiredChecks, publishedDigest])
    )
      return null;
    // The broker can compose different words on a later pass. Only the digest of the published representation counts.
    const step = steps[0];
    const state = isNode(step) && isNode(step.live) ? step.live.pr_state : null;
    const observed = isNode(state) && state.status === "known" ? state.pr : null;
    for (const candidate of [observed, record.source]) {
      if (!isNode(candidate)) continue;
      const { title, body } = candidate;
      if (
        typeof title === "string" &&
        title &&
        typeof body === "string" &&
        digest({ head: branch, base: baseBranch, title, body }) === publishedDigest
      ) {
        text = { title, body };
        break;
      }
    }
  } else {
    const pr = steps[1];
    const rendered = isNode(pr) ? pr.rendered : null;
    if (
      !isNode(rendered) ||
      typeof rendered.title !== "string" ||
      !rendered.title ||
      typeof rendered.body !== "string" ||
      rendered.digest !== facts[1]?.finalRepresentationDigest
    )
      return null;
    text = { title: rendered.title, body: rendered.body };
  }
  // Both searches used the broker's source. A later host observation can prove different words.
  const searchedTitle = kind !== "merge" || (text !== null && text.title === record.source.title);
  const searchedBody = kind !== "merge" || (text !== null && text.body === record.source.body);
  const verified = ({ place }: { place: string }) =>
    (place !== "title" || searchedTitle) && (place !== "text" || searchedBody);
  return {
    kind,
    repository,
    branch,
    baseBranch,
    baseRevision,
    headRevision,
    mergeMethod,
    openPr,
    requiredChecks,
    text,
    searchedText: searchedTitle && searchedBody,
    commits,
    ticketNamed: ticketNamed.filter(verified),
    privatePaths: privatePaths?.filter(verified),
  };
}

const CHECKS = {
  green: "passed",
  red: "failed",
  running: "no result yet: one still runs, a required one is not there, or none has passed",
  missing: "not started for this commit",
} as const;

const OTHER_MARKS = {
  not_critical:
    "No fixed rule calls this change critical. The rules look above all for what can't be taken back, not for mistakes.",
  unknown: "Critical or not: unknown, because the factory has no judgment that belongs to this approval.",
} as const;

const REVIEW = {
  none: "No second agent checked this change.",
  missing: "No valid review of this change is available.",
  ask_owner: "The reviewer raised an objection. Read it in the item's status before approving.",
  approve: "A second agent reviewed this change and raised no objection.",
} as const;

/** As the wire counts them. */
const lengthOf = (text: string) => {
  let count = 0;
  for (const _ of text) count += 1;
  return count;
};
/** The start of a text that has more than `limit` characters, with how much of it that is. */
function shortened(text: string, limit: number): string {
  const all = lengthOf(text);
  if (all <= limit) return quoted(text);
  const start = [...text.slice(0, 2 * limit)].slice(0, limit).join("");
  return `${quoted(start)} [cut: ${limit} of ${all} characters shown]`;
}

function describe(
  op: Operation,
  summary: ChangeSummary,
  checks: StepScopeFacts["checks"],
  mark: Mark,
  decision: string | null,
  review: string,
  returns: Awaited<ReturnType<Reads["returns"]>>,
  joined: Joined | null,
  messageLimit: number,
): string {
  const { requiredChecks: names, openPr, kind } = op;
  const headline =
    kind === "publication"
      ? openPr === null
        ? "push a change and open a pull request. The merge needs a separate approval."
        : `push a change and update pull request #${openPr}. The merge needs a separate approval.`
      : kind === "merge"
        ? `merge the open pull request #${openPr} of ${op.repository} at commit ${op.headRevision}.`
        : "push a change and merge it. First what the change says about itself, then what would be done.";
  const files = summary.files.map(
    ({ path, status, additions, deletions, binary }) =>
      `  ${status} ${quoted(path)}${binary ? " (binary)" : ` +${additions} -${deletions}`}`,
  );
  const named = op.ticketNamed.map(({ place, name }) =>
    kind === "merge" && (place === "title" || place === "text")
      ? `  pull request ${place}`
      : `  ${place} ${quoted(name)}`,
  );
  const inHistory = op.ticketNamed.some(
    ({ place }) => place === "commit message" || place === "file name" || place === "file",
  );
  const commits = op.commits.flatMap(({ id, message, declared }) => [
    `  ${id.slice(0, 12)} ${shortened(message, messageLimit)}`,
    ...(declared
      ? [
          `    declared as ${shortened(declared.encoding, 40)}: ${declared.text === null ? "this encoding can't be read here" : shortened(declared.text, messageLimit)}`,
        ]
      : []),
  ]);
  // A question of the owner's own making is no judgment on the change.
  const asks = mark.state === "not_critical" && !!mark.mark?.hits.length;
  const afterRed = mark.mark?.hits[0]?.rule === "changed_after_red_check";
  // Text from outside comes first. However long it is, it can't push what would really happen out of sight.
  return [
    ...(decision === null ? [] : [decision]),
    ...(afterRed ? ["CHANGED AFTER A RED CHECK", ...hitLines(mark, quoted)] : []),
    ...(joined ? joinLines(joined, op.baseBranch, quoted) : []),
    ...(mark.state === "critical" && !afterRed
      ? ["MAKE A CRITICAL CHANGE. Review each reason below.", ...hitLines(mark, quoted)]
      : []),
    ...(asks ? ["THIS WAITS FOR YOUR ANSWER.", ...hitLines(mark, quoted)] : []),
    ...(op.privatePaths?.length
      ? [
          kind === "merge" ? "The published change contains a private path." : "This would publish a private path.",
          ...op.privatePaths.map(({ place, name }) => (name ? `  ${place} ${quoted(name)}` : `  ${place}`)),
        ]
      : []),
    ...(mark.state === "critical" || asks || op.privatePaths?.length ? ["It would also:"] : []),
    ...(named.length > 0
      ? [
          kind === "merge"
            ? inHistory
              ? "MERGE A PUBLISHED CHANGE THAT NAMES ITS TICKET. The merge puts the name in the target branch's history. It is in:"
              : "MERGE A PUBLISHED CHANGE THAT NAMES ITS TICKET. The name may enter the target branch's history in the merge message. It is in:"
            : "PUBLISH THE TICKET'S CODE OR ADDRESS. Everyone who can read the repository could then read it, also after a later correction. It is in:",
          ...named,
          kind === "merge" ? "Specifically, it would:" : "If that must not happen, reject this change. It would also:",
        ]
      : []),
    headline,
    ...(op.text
      ? [`Pull request title: ${quoted(op.text.title)}`, `Pull request text: ${quoted(op.text.body)}`]
      : ["The published text stands on the pull request."]),
    `Commits: ${op.commits.length}, published with these messages:`,
    ...commits,
    `Files changed: ${files.length}`,
    ...files,
    "People outside the project may see this change. Repository workflows and integrations may run.",
    "Do these steps, each at most once:",
    ...(kind === "merge"
      ? [
          `1. Merge pull request #${openPr} into ${quoted(op.baseBranch)} at ${op.baseRevision} (method: ${op.mergeMethod}).`,
        ]
      : [
          `1. Push commit ${op.headRevision} to the branch ${quoted(op.branch)} of ${op.repository}.`,
          openPr === null
            ? `2. Open a pull request into ${quoted(op.baseBranch)}.`
            : `2. Update pull request #${openPr} into ${quoted(op.baseBranch)}.`,
          ...(kind === "ship"
            ? [`3. Merge it into ${quoted(op.baseBranch)} at ${op.baseRevision} (method: ${op.mergeMethod}).`]
            : []),
        ]),
    ...(kind === "publication"
      ? []
      : [
          `Checks before the merge: ${names.length ? `these must pass: ${names.map(quoted).join(", ")}` : "at least one must pass"}. Every check that the target branch requires must be there. No check may fail or still be running. Others may be skipped or neutral.`,
          `Checks now: ${checks ? CHECKS[checks.status] : "unknown"}.`,
        ]),
    ...checkLines(joined ? joined.checks : summary.checks, quoted, !!joined, true),
    ...(named.length > 0
      ? []
      : op.searchedText
        ? ["The ticket's code and address were searched for in all of this and in every added line, and not found."]
        : [
            "The factory found no ticket code or address in the branch name, commit messages, file names or added lines. Check the published pull request title and text yourself.",
          ]),
    ...(op.privatePaths === undefined ? ["This change was not searched for private paths."] : []),
    "Not searched for: other words of the ticket. Compare the texts above and the files yourself.",
    ...returns.flatMap(({ program }) => {
      if (!program) return [];
      const note = messageLimit === MESSAGE_LIMITS[0] ? quoted(program.text) : shortened(program.text, messageLimit);
      return [`The program ${program.via} sent an earlier version back with the untrusted note ${note}`];
    }),
    ...(returns.some(({ kind, program }) => kind === "sent_back" && !program)
      ? [
          "Not searched for: what you wrote when you sent this work back. Check that the texts above and the files don't repeat it.",
        ]
      : []),
    // The check before the push gets no list for any of these yet, so it can't find them.
    "Not checked: changes to files that were hidden from the agent, changes to contract tests that nobody agreed to, and code taken over from an experiment.",
    ...(mark.state === "critical" || asks ? [] : [OTHER_MARKS[mark.state]]),
    review,
  ].join("\n");
}

/** All facts of one card come from the same commit. */
export async function card(
  read: Reads,
  stored: StoredApproval,
  programs: boolean,
  paths: readonly string[],
): Promise<Card> {
  const { state, waiter, bindingDigest, bundle } = stored;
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
    effect.proposal.scope.itemId !== waiter.itemId ||
    effect.steps.some((step, index) => {
      const approved = scope.steps[index];
      return (
        step.stepId !== approved?.stepId ||
        step.operationKey !== approved.operationKey ||
        step.action !== approved.action ||
        step.artifactRevision !== approved.artifactRevision ||
        step.finalRepresentationDigest !== approved.finalRepresentationDigest ||
        !isDeepStrictEqual(step.targetRef, approved.targetRef)
      );
    })
  )
    return unshown("the planned change is no longer the one that was asked about.");
  const operation = operationOf(effect);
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
  const answer = await agentReview(read, { state, bundle, waiter }, item);
  const mark = await markOf(read, { state, bundle, waiter }, answer);
  const joined = await joinedOf(
    read,
    effect.proposal.scope.itemId,
    operation.headRevision,
    effect.proposal.scope.traversalId,
  );
  if (joined === "stale") return unshown("the change has since been joined with the target branch.");
  if (joined === "unreadable") return unshown("the join with the target branch cannot be read.");
  // A later word of the owner makes the mark unknown, and still doesn't undo the reasons that it had.
  const kept = await storedMark(read, stored);
  const rules = kept?.mark.hits.map(ruleOf) ?? [];
  const objection = rules.includes("review_objection");
  const review = joined && answer === "missing" && objection ? "ask_owner" : answer;
  if (
    review === "stale" ||
    (review !== "none" && item.route.at(-1)?.traversalId !== effect.proposal.scope.traversalId) ||
    (review === "missing" && !rules.includes("missing_review")) ||
    (review === "ask_owner" && !objection)
  )
    return unshown("the review does not match this approval.");
  const history = await read.returns(waiter.itemId);
  const own = history.findIndex(({ kind, approvalId }) => kind !== "review_return" && approvalId === scope.approvalId);
  const returns = own < 0 ? history : history.slice(0, own);
  // An older mark doesn't say what the reviewer objected to. The verified answer does.
  const result = answer === "approve" || answer === "ask_owner" ? await read.review(waiter.itemId) : null;
  const objections = answer === "ask_owner" ? (result?.answer?.reasons ?? []) : [];
  const owned = returns.some(({ kind, program }) => kind === "sent_back" && !program);
  const sentBack = owned && (await read.ownerReturn(waiter.itemId, result));
  const asking = (await read.openQuestions(waiter.itemId)).length > 0;
  // Older cards and returns that arrived after assessment can still show the owner's actual choice. A question is asked
  // only while it is open.
  const now = [
    ...rules.filter((rule) => rule !== "open_question"),
    ...(objections.some(({ code }) => code === "private_text") ? ["private_text"] : []),
    ...(operation.ticketNamed.length || operation.privatePaths?.length || bundle.labels.sensitive
      ? ["private_text"]
      : []),
    ...(sentBack === "look" ? ["look_again"] : []),
    ...(sentBack === "unread" || (sentBack === "read" && answer !== "approve") ? ["sent_back"] : []),
    ...(asking ? ["open_question"] : []),
  ];
  // A closed approval waits for nobody.
  const decision =
    state.tag === "pending"
      ? ownerLine(now, {
          known: mark.state !== "unknown",
          complete: await programOffer(read, stored, paths),
          programs,
          published: operation.kind === "merge",
        })
      : null;
  const judgement = bundle.items.some(({ ref }) => ref.kind === "review_after_clean_join")
    ? "Mechanical. Git proved the target join preserved the reviewed change."
    : result?.judgement &&
      {
        mechanical: "Mechanical. The complete patch matches the approved version on a verified base.",
        item:
          result.other && result.other.answer?.headRevision !== result.headRevision
            ? "Review item. Only the objector checked the whole correction."
            : "Review item. The reviewers checked the changes since the previous review and any open objections.",
        join: "Review item. The new target may affect the reviewed change.",
        resolution: "Review item. The reviewers checked the conflict resolution against Git’s merge.",
        rewrite: "Rewrite. More than half the source lines across the two changes differ. Full review.",
      }[result.judgement];
  const reviewText = [REVIEW[review], judgement].filter(Boolean).join(" ");
  const checks = effect.steps.find((step) => step.action === "merge")?.checks;
  const subject = operation.kind === "merge" ? `Merge pull request #${operation.openPr}` : operation.text?.title;
  if (!subject) return unshown("the pull request title cannot be read.");
  const title =
    (operation.privatePaths?.length ? "[Private path] " : "") +
    (operation.ticketNamed.length ? "[Names its ticket] " : "") +
    subject;
  // A long message must not keep the owner from deciding. It is shortened, and the card says how long it is.
  for (const limit of MESSAGE_LIMITS) {
    const text = describe(
      operation,
      summary,
      checks,
      shownMark(mark, asking),
      decision,
      reviewText,
      returns,
      joined,
      limit,
    );
    if (lengthOf(text) <= MAX_TEXT) return { shown: true, title, text };
  }
  return unshown("the change is too large to show in full.");
}
