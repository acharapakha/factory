import { homedir } from "node:os";
import { join } from "node:path";
import { changedFiles, isGitObjectId, NON_FAST_FORWARD, publishedTexts } from "@acharapakha/factory-connectors/github";
import {
  ActivityContractError,
  type ActorRef,
  type AssignmentId,
  type ChangeSummary,
  checkRules,
  type Labels,
  type LaunchContent,
  type ProjectId,
  type RoleDefinition,
  validateAssignmentId,
  validateDigest,
  validateLabels,
  type WorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import {
  type BrokerResolver,
  host_unreadable,
  publishedChange,
  pullRequestText,
  readPublication,
} from "@acharapakha/factory-features/broker/activities";
import {
  checkLines,
  programApprovalHolds,
  publicationApprovalHolds,
  reviewApprovalHolds,
} from "@acharapakha/factory-features/human-desk/api";
import {
  changeSize,
  failedChangeCheck,
  isBigChange,
  keptStageRun,
  stageChange,
} from "@acharapakha/factory-features/pipeline/activities";
import type { AssemblyHost } from "@acharapakha/factory-features/session/activities";
import { reviewChanges } from "@acharapakha/factory-features/session/activities/host";
import {
  commitMessageInstruction,
  type JoinedChange,
  joinedMirrors,
  joinLabels,
  joinsOf,
  lastJoin,
  reviewedBeforeJoin,
  reviewFinding,
  type ShipResolver,
  shipKey,
} from "@acharapakha/factory-features/ship/activities";
import { scanExact } from "@acharapakha/factory-platform/scan";
import {
  carriedApproval,
  REPAIR_SOURCE,
  type Reads,
  reviewDigest,
  StorageRefusal,
} from "@acharapakha/factory-platform-db";
import type { Place } from "./code-hosts.ts";
import { approverStillCounts, criticalFacts } from "./critical.ts";
import { copies, copiesOf, type JoiningOptions, joinChange } from "./joining.ts";

type Item = NonNullable<Awaited<ReturnType<Reads["item"]>>>;
const itemRound = (item: Item) => item.route.findLast((step) => step.round)?.round;
const SECOND_LOOK = "trv_second_look_";

export interface ShippingOptions extends Pick<JoiningOptions, "files" | "scanner" | "updateSource" | "report"> {
  readonly projectId: ProjectId;
  readonly accountEmails: () => Promise<readonly string[]>;
  readonly machineId: string;
  readonly home?: string;
  readonly dataRoot: string;
  /** The project's one repository, as its setup names it. */
  readonly repository: {
    readonly repoId: string;
    readonly baseRef: string;
    readonly connectorInstanceId: string;
    readonly place: Place;
    readonly multipleProviders?: boolean;
  };
  readonly workTypes: readonly WorkTypePackEntry[];
  readonly service: ActorRef;
  /** Whether the agents of a stage change the repository. */
  readonly writes: (workType: string | null | undefined, stageId: string, entry?: WorkTypePackEntry) => boolean;
  /** Paths of the repository that the project file calls critical. Whoever approves has to look at them. */
  readonly criticalPaths: readonly string[];
  /** Whether a program with its own login may approve what leaves the owner nothing to decide. */
  readonly passthrough: boolean;
  readonly reviewApproval?: boolean;
}

/**
 * The title and text follow from the commits, which the plan names by their revisions, and the broker binds the words.
 * So the plan itself needs no words. These are the ones it had before, because a plan that is open during an update must
 * stay the same.
 */
const plannedText = (itemId: string) =>
  digest([`Factory change ${itemId.slice(0, 12)}`, "This change was made by the factory and approved by its owner."]);
/** The connector merges only when every check is green. The repository's rules name those that must exist. */
const REQUIRED_CHECKS: string[] = [];
/** The same content will hit these limits again. Other scanner errors need a retry. */
export const CONTENT_LIMITS: ReadonlySet<string> = new Set([
  "too-many-findings",
  "input-too-large",
  "report-too-large",
  "decode-depth-exceeded",
  "decode-budget-exceeded",
]);
export async function cleanFinding(
  bytes: Buffer,
  accounts: ShippingOptions["accountEmails"],
  scanner: {
    scan(bytes: Buffer): Promise<{ ok: true; value: readonly unknown[] } | { ok: false; error: { kind: string } }>;
  },
) {
  const values = (await accounts()).map((asciiCaseInsensitive) => ({ asciiCaseInsensitive }));
  const exact = scanExact(bytes, values);
  if (!exact.ok || exact.value.length) return false;
  const secrets = await scanner.scan(bytes);
  if (!secrets.ok && !CONTENT_LIMITS.has(secrets.error.kind)) throw new Error("Review finding scan failed");
  return secrets.ok && secrets.value.length === 0;
}
/** The same name that the run was told to use. */
const branchOf = (itemId: string) => `factory/${itemId}`;
const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

interface ForRuns {
  openReview(itemId: string, read: Reads): Promise<{ objection: string; labels: Labels } | undefined>;
  lastChange(itemId: string, read: Reads): Promise<{ headRevision: string; finishedRevision?: string } | undefined>;
  /** The writer whose sealed change was pushed on this pass, before a possible join. */
  writer(
    scope: { itemId: string; traversalId: string },
    read: Reads,
  ): Promise<
    ({ assignmentId: AssignmentId } & Pick<ChangeSummary, "headRevision" | "baseRevision" | "diffDigest">) | null
  >;
  /** The clone and any eligible change to start the run with. */
  workspace(scope: Parameters<AssemblyHost["workspace"]>[0], read: Reads): ReturnType<AssemblyHost["workspace"]>;
  /** The assignment's earlier change, or the first writer's change when the second begins. */
  earlier(
    scope: { readonly itemId: string; readonly assignmentId: string; readonly traversalId: string },
    read: Reads,
  ): Promise<{ readonly headRevision: string; readonly journalId: string; readonly adoptable?: true } | undefined>;
  /** The last finished change of this item, with any verifiable objection to it. */
  carry(itemId: string, headRevision: string, read: Reads): Promise<NonNullable<LaunchContent["workspace"]>["earlier"]>;
  /** What a review in this stage is about: the agent's finished change, or its last join with the target branch. */
  reviewed(itemId: string, traversalId: string, read: Reads): ReturnType<AssemblyHost["reviewed"]>;
}

/** Whether a change that the owner sends back from this pass is worked on again. Not every work type has such a way. */
function leadsBack({ definition }: WorkTypePackEntry, { route }: Item, traversalId: string | undefined): boolean {
  const at = route.find((step) => step.traversalId === traversalId)?.stageId;
  return definition.edges.some(
    ({ from, onOutcome, to }) => from === at && onOutcome === "sent_back" && to.variant === "stage",
  );
}

/** Answers whether a stage's agents change the repository, by the role that its work type gives the stage. */
export const writesIn =
  (roles: readonly RoleDefinition[]): ShippingOptions["writes"] =>
  (_workType, stageId, entry) => {
    const role = entry?.stageBindings.find((binding) => binding.stageId === stageId)?.primaryRole;
    const access = roles.find(({ roleId }) => roleId === role)?.writeAccess;
    return access === undefined || access === "task_branch";
  };

/**
 * What the ship gate and the broker need to know of a change. Everything comes from storage and from the files of the
 * host on this machine, and nothing from the workflow.
 */
export function shipping(
  {
    projectId,
    machineId,
    home = homedir(),
    dataRoot,
    repository,
    workTypes,
    service,
    writes,
    criticalPaths,
    passthrough,
    reviewApproval = false,
    accountEmails,
    ...joining
  }: ShippingOptions,
  mirror: { publishedTexts: typeof publishedTexts; changedFiles: typeof changedFiles } = {
    publishedTexts,
    changedFiles,
  },
  compare: typeof reviewChanges = reviewChanges,
): BrokerResolver & Pick<ShipResolver, "source" | "facts" | "join"> & ForRuns {
  const { repoId, baseRef, connectorInstanceId, place } = repository;
  const repo = { ...place.repo, defaultBranch: baseRef };

  function secondWriter(type: WorkTypePackEntry | undefined) {
    if (type?.definition.initialStage !== "implement") return undefined;
    return type.stageBindings.find(
      ({ primaryRole, stageId }) => primaryRole === "lead" && stageId !== "implement" && stageId !== "ship",
    )?.stageId;
  }

  /**
   * The change of the last stage that ran before this traversal, and the host's sealed mirror of its commit. A stage
   * that only reads, such as a review, is passed over.
   */
  async function finishedChange(itemId: string | undefined, traversalId: string | undefined, read: Reads) {
    const item = itemId ? await read.item(itemId) : null;
    if (!itemId || !item) return null;
    const at = item.route.findIndex((step) => step.traversalId === traversalId);
    const { entry } = await read.itemWorkType(itemId, item.workType, workTypes);
    const second = secondWriter(entry);
    if (second) {
      // An absent second result must never make the first writer's commit eligible for delivery.
      const [first, last, review] = item.route;
      if (first?.stageId !== "implement" || last?.stageId !== second || review?.stageId !== "review" || at < 2)
        return null;
      const [prior, change] = await Promise.all(
        [first, last].map((step) => changeIn(itemId, item, [step.traversalId], read, entry)),
      );
      if (!prior) return null;
      if (change) {
        if (prior.headRevision !== change.headRevision) return change;
        // A returned second writer may seal the same head it previously adopted from the first writer.
        const start = await read.runStart(change.runId);
        return start && start.adoptable === undefined && start.headRevision === change.headRevision ? change : null;
      }
      return keptChange(prior, last.traversalId, read);
    }
    const before = item.route.slice(0, Math.max(at, 0)).reverse();
    const change = await changeIn(
      itemId,
      item,
      before.filter(({ stageId }) => writes(item.workType, stageId, entry)).map((step) => step.traversalId),
      read,
      entry,
    );
    // The gate binds a missing review to the review pass immediately before shipping.
    const review = change?.reviewStage;
    if (review && item.route[at]?.stageId !== review && before[0]?.stageId !== review) return null;
    return change;
  }
  async function keptChange(prior: Finished, traversalId: string, read: Reads) {
    const { itemId } = prior;
    const runs = await read.traversalRuns(itemId, traversalId);
    const kept = await keptStageRun(read, itemId, traversalId, runs);
    if (
      !kept ||
      kept.failed ||
      kept.start.headRevision !== prior.headRevision ||
      kept.start.journalId !== prior.journalId ||
      kept.run.assignmentId === prior.assignmentId
    )
      return null;
    return {
      ...prior,
      runId: kept.run.runId,
      assignmentId: kept.run.assignmentId,
      providers: [kept.run.provider],
    };
  }

  /** The change of the first of these passes that had a run. */
  async function changeIn(
    itemId: string,
    item: Item,
    passes: readonly string[],
    read: Reads,
    type: WorkTypePackEntry | undefined,
  ) {
    const intake = await read.intake(itemId);
    if (intake?.repository !== repoId || !intake.baseRevision) return null;
    for (const pass of passes) {
      const runs = await read.traversalRuns(itemId, pass);
      const change = await stageChange(read, itemId, pass, runs, type);
      if (change === null) return null;
      if (runs.length === 0) continue;
      const completed = runs.filter(({ phase, headRevision }) => phase === "completed" && headRevision !== null);
      const run = change?.run ?? (completed.length === 1 ? completed[0] : undefined);
      if (!run?.headRevision) return null;
      const { headRevision } = run;
      const summary = await read.changeSummary(itemId, headRevision);
      const journalId = change?.journalId ?? (await read.runResult(run.runId));
      const round = itemRound(item);
      const baseRevision = round?.baseRevision ?? intake.baseRevision;
      if (
        !summary ||
        (round && (summary.repository !== repoId || summary.headRevision !== headRevision)) ||
        summary.baseRevision !== baseRevision ||
        !journalId
      )
        return null;
      if (
        secondWriter(type) &&
        (summary.repository !== repoId ||
          summary.headRevision !== headRevision ||
          headRevision === baseRevision ||
          !isGitObjectId(headRevision) ||
          !/^journal-[0-9a-f]{64}$/.test(journalId))
      )
        return null;
      const path = join(dataRoot, projectId, "host", `${journalId}.git`);
      const { connectorInstanceId, sourceObjectId } = intake.record.sourceObject;
      const original = connectorInstanceId === REPAIR_SOURCE ? await read.intake(sourceObjectId) : intake;
      if (!original || original.record.sourceObject.connectorInstanceId === REPAIR_SOURCE) return null;
      const { ticket, record } = original;
      const named = { identifier: ticket.identifier, id: record.sourceObject.sourceObjectId };
      const { uSources: ownSources } = ticket.objective.labels;

      return {
        item,
        itemId,
        runId: run.runId,
        assignmentId: run.assignmentId,
        ticket: named,
        repairs: connectorInstanceId === REPAIR_SOURCE,
        ownSources,
        summary,
        // A join keeps these. Its own commit has none.
        checks: summary.checks,
        reviewStage: change?.reviewStage,
        providers: completed.map((r) => r.provider),
        headRevision,
        baseRevision,
        journalId,
        mirrorPath: path,
      };
    }
    return null;
  }
  type Finished = NonNullable<Awaited<ReturnType<typeof changeIn>>>;
  type Change = Finished & { readonly joined?: Finished; readonly joinedMirror?: string };

  type ReviewRuns = Awaited<ReturnType<Reads["reviewRuns"]>>;
  async function safeObjection(
    itemId: string,
    read: Reads,
    review: NonNullable<Awaited<ReturnType<Reads["review"]>>>,
    summary: ChangeSummary,
    maxBytes?: number,
  ) {
    const objection = reviewFinding(review.answer, summary, maxBytes);
    if (objection === null || !(await cleanFinding(Buffer.from(objection), accountEmails, joining.scanner))) return;
    const provenanceId = digest(["review", itemId, review.traversalId, review.runId]);
    let known: Labels = { untrusted: true, sensitive: false, uSources: [provenanceId], sSources: [] };
    // The objection of a big change holds the words of both reviewers.
    for (const runId of [review.runId, ...(review.other?.answer ? [review.other.runId] : [])]) {
      const reviewLabels = await read.reviewLabels(runId);
      if (
        !reviewLabels ||
        !validateLabels(reviewLabels) ||
        checkRules(reviewLabels).length > 0 ||
        reviewLabels.sensitive
      )
        return;
      known = joinLabels(known, reviewLabels);
    }
    return { labels: known, objection };
  }

  async function objections(
    { itemId, headRevision, summary }: Pick<Change, "itemId" | "headRevision" | "summary">,
    traversalId: string,
    read: Reads,
    earlier?: ReviewRuns,
  ) {
    const rows = earlier ?? (await read.reviewRuns(itemId, traversalId));
    const source = digest(["review", itemId, traversalId]);
    let known: Labels = { untrusted: true, uSources: [source], sensitive: false, sSources: [] };
    for (const { answer, phase, runId, revoked, refusal } of rows) {
      if (revoked || refusal) return;
      if (!answer || phase !== "completed") continue;
      if (answer.headRevision !== headRevision || answer.diffDigest !== summary.diffDigest) return;
      const labels = await read.reviewLabels(runId);
      if (!validateLabels(labels) || checkRules(labels).length || labels.sensitive) return;
      known = joinLabels(known, labels);
    }
    const reasons = rows.flatMap(({ phase, answer }) => (phase === "completed" ? (answer?.reasons ?? []) : []));
    if (
      !reasons.length ||
      reasons.some(
        (reason) =>
          reason.code === "private_text" ||
          (reason.code === "instructions_in_data" && !commitMessageInstruction(reason)),
      )
    )
      return;
    const text = JSON.stringify(reasons);
    if (await cleanFinding(Buffer.from(text), accountEmails, joining.scanner)) return { text, labels: known };
  }

  type Plan = NonNullable<Awaited<ReturnType<Reads["reviewPlan"]>>>;
  const lines = (files: ChangeSummary["files"]) =>
    changeSize(files.map(({ path, additions, deletions }) => ({ path, additions: additions + deletions }))).added;

  async function previousReview(change: Change, traversalId: string, read: Reads) {
    const { itemId, headRevision, baseRevision, summary } = change;
    const second = traversalId.startsWith(SECOND_LOOK);
    const rows = second
      ? await read.reviewRuns(itemId, traversalId.slice(SECOND_LOOK.length))
      : await read.reviewRuns(itemId, traversalId, true);
    const prior = rows[0];
    if (!prior || (second && prior.headRevision !== headRevision)) return {};
    const base = prior.headRevision;
    const joins = await joinsOf(read, itemId);
    const earlierCommit = !change.joinedMirror ? (joins.find((j) => j.headRevision === base)?.from ?? base) : base;
    const earlierRevision = !second && earlierCommit !== headRevision ? earlierCommit : undefined;
    const previous = base === headRevision ? summary : await read.changeSummary(itemId, base);
    if (previous?.repository !== repoId || previous.headRevision !== base) return { earlierRevision };

    const objected = rows.some(({ answer }) => answer?.answer === "ask_owner");
    const quoted =
      objected && (await objections({ itemId, headRevision: base, summary: previous }, prior.traversalId, read, rows));
    // A single objection can stop shipping, but cannot stand in for the other half of a review.
    const complete =
      rows.length === 1
        ? prior.focus === null || prior.other?.answer?.answer === "approve"
        : rows.length === 2 && rows.some((r) => r.focus === "correctness") && rows.some((r) => r.focus === "design");
    if (
      !complete ||
      (objected && !quoted) ||
      previous.truncated ||
      summary.truncated ||
      rows.some(
        ({ launched, revoked, refusal, phase, headRevision, answer }) =>
          !launched ||
          revoked ||
          refusal ||
          phase !== "completed" ||
          headRevision !== base ||
          answer?.headRevision !== base ||
          answer.diffDigest !== previous.diffDigest,
      )
    )
      return { quoted, earlierRevision };
    // A replacement may have selected its runtime without reaching assembly.
    const selected = await read.selectedRun(itemId, prior.traversalId);
    if (!rows.some((row) => row.runId === selected)) return { quoted, earlierRevision };
    const pair = rows.length === 2 || !!prior.other;
    const comparison = { baseRevision: base, fullBaseRevision: baseRevision };
    if (second) return { quoted, comparison };
    const priorDigest = reviewDigest(rows);
    const input = { headRevision, diffDigest: summary.diffDigest, previous: prior.traversalId, priorDigest };
    const saved = await read.reviewPlan(itemId, traversalId);
    if (
      saved &&
      (saved.headRevision !== headRevision ||
        saved.diffDigest !== summary.diffDigest ||
        saved.previous !== prior.traversalId ||
        saved.priorDigest !== priorDigest)
    )
      throw new Error("The earlier review changed during assignment");
    const priorBase = previous.baseRevision;
    const sameBase = priorBase === baseRevision;
    const identical = !objected && previous.diffDigest === summary.diffDigest;
    // The host hashes the complete binary patch with full blob IDs and modes. This proves identity only on the same base.
    if (identical && sameBase) return { quoted, planOfReview: { ...input, kind: "mechanical" as const } };
    const proved = !sameBase && joins.find((j) => j.proof?.approved === base && j.proof.target === baseRevision);
    const start = proved ? proved.headRevision : base;
    const moved = !sameBase && !proved;
    const priorJoin = joins.find((j) => j.headRevision === start);
    const previousMirror =
      priorJoin?.mirror ?? (start !== headRevision ? await read.changeJournal(itemId, start) : undefined);
    if (!previousMirror && start !== headRevision) {
      joining.report("No sealed copy of the previous review. Reviewing the full change.");
      return { quoted, pair, earlierRevision };
    }
    const before = previous.files;
    async function decide(): Promise<Plan> {
      const delta =
        previousMirror && start !== headRevision
          ? await compare(
              {
                head: start,
                base: priorBase,
                path: priorJoin
                  ? join(copiesOf(dataRoot, projectId), previousMirror)
                  : join(dataRoot, projectId, "host", `${previousMirror}.git`),
              },
              { head: headRevision, path: change.mirrorPath, ...(moved && { target: baseRevision }) },
            ).catch(() => {
              joining.report(
                "Cannot measure the review change. Check the sealed mirrors. Reviewing the difference directly.",
              );
              return undefined;
            })
          : { files: [], whitespaceOnly: true, conflictTree: undefined, unchanged: false };
      if (
        identical &&
        !sameBase &&
        (delta?.unchanged || (proved && (start === headRevision || delta?.files?.length === 0)))
      )
        return { ...input, kind: "mechanical", joinedBase: baseRevision };
      // The comparison starts at the clash of what was reviewed, so it shows every edit since, however large.
      if (delta?.conflictTree) return { ...input, kind: "resolution", conflictTree: delta.conflictTree };
      const files = delta?.files;
      // A replacement counts once on each side. At half, keep the short review.
      if (files && !delta.whitespaceOnly && 2 * lines(files) > lines(before) + lines(summary.files))
        return { ...input, kind: "rewrite" };
      if (moved) return { ...input, kind: "join" };
      const open = rows.filter((r) => r.answer?.answer === "ask_owner");
      const focus = open.length === 1 && open[0]?.focus;
      if (focus === "correctness" || focus === "design") return { ...input, kind: "item", only: focus };
      return { ...input, kind: "item" };
    }
    const planOfReview = saved ?? (await decide());
    return {
      quoted,
      planOfReview,
      pair,
      comparison: {
        ...comparison,
        baseRevision: planOfReview.conflictTree ?? start,
        ...(planOfReview.conflictTree && { mergeHead: start, mergeBase: priorBase }),
        ...(previousMirror && { previousMirror }),
      },
    };
  }

  /** The route drops prior passes on return. Their turns still identify the traversals, even without token counts. */
  async function writersOf(change: Change, read: Reads) {
    const { itemId, item, assignmentId } = change;
    const providers = new Set(change.providers);
    let delegated = change.reviewStage !== undefined;
    const { entry } = await read.itemWorkType(itemId, item.workType, workTypes);
    if (secondWriter(entry)) {
      const attempts = (await read.itemAttemptUsage(itemId)).filter(({ review }) => !review);
      const first = item.route[0];
      const prior = first && (await changeIn(itemId, item, [first.traversalId], read, entry));
      if (
        !prior ||
        ![prior, change].every((writer) =>
          attempts.some((a) => a.runId === writer.runId && writer.providers.includes(a.provider)),
        )
      )
        return undefined;
      // A return drops the old pass from the route. Its launch still records whether the provider wrote.
      for (const attempt of attempts) providers.add(attempt.provider);
      return { delegated, providers: [...providers], twoStages: true };
    }
    const returned = itemRound(item) || (await read.returns(itemId)).length > 0;
    const attempts = (await read.itemAttemptUsage(itemId)).filter(({ review }) => !review);
    for (const pass of new Set(attempts.map((a) => a.traversalId))) {
      const runs = await read.traversalRuns(itemId, pass);
      if (!runs.some((r) => r.assignmentId === assignmentId)) continue;
      // A run without a result can have written part of the change: the next one goes on from its files.
      for (const run of runs)
        if (run.assignmentId === assignmentId && attempts.some((a) => a.runId === run.runId))
          providers.add(run.provider);
      if (returned && attempts.some((a) => a.traversalId === pass && a.stageId === null)) {
        const prior = await stageChange(read, itemId, pass, runs, entry);
        if (prior === null) return undefined;
        if (prior?.reviewStage) delegated = true;
        for (const run of runs) if (run.phase === "completed" && run.headRevision) providers.add(run.provider);
      }
    }
    return { delegated, providers: [...providers] };
  }

  /** The push that an automatic return proves. An owner return can change the next starting commit, but proves none. */
  async function returnedPush(itemId: string, read: Reads) {
    const history = await read.returns(itemId);
    const last = history.findLast(({ kind }) => kind === "automatic_return");
    if (!last) return null;
    const body = (await read.shipRecord(last.kind, last.recordId))?.body;
    if (
      !record(body) ||
      body.projectId !== projectId ||
      body.itemId !== itemId ||
      body.number !== last.number ||
      body.approvalId !== last.approvalId ||
      !validateAssignmentId(body.assignmentId) ||
      !record(body.repo) ||
      body.repo.owner !== repo.owner ||
      body.repo.name !== repo.name ||
      body.branch !== branchOf(itemId) ||
      body.baseBranch !== baseRef ||
      !isGitObjectId(body.baseRevision) ||
      !isGitObjectId(body.headRevision) ||
      typeof body.prNumber !== "number" ||
      !Number.isSafeInteger(body.prNumber) ||
      body.prNumber < 1 ||
      !validateDigest(body.representationDigest)
    )
      throw new StorageRefusal("invalid_request", "the returned pull request does not match this item");
    return {
      published: false,
      approvalId: last.approvalId,
      assignmentId: body.assignmentId,
      baseRevision: body.baseRevision,
      headRevision: body.headRevision,
      prNumber: body.prNumber,
      representationDigest: body.representationDigest,
      latest: last === history.at(-1),
    };
  }
  /** A failed merge can be newer than the publication of the very same commit. */
  async function lastPullRequest(itemId: string, read: Reads) {
    const returned = await returnedPush(itemId, read);
    const [publication] = await read.publications(itemId);
    if (!publication) return returned;
    const found = readPublication(publication.body);
    if (
      !found ||
      found.repo.owner !== repo.owner ||
      found.repo.name !== repo.name ||
      found.branch !== branchOf(itemId) ||
      found.baseBranch !== baseRef ||
      !isGitObjectId(found.headRevision) ||
      !isGitObjectId(found.baseRevision)
    )
      throw new StorageRefusal("invalid_request", "the publication does not match this item");
    if (returned) {
      const failed = await read.approval(returned.approvalId);
      if (!failed) throw new StorageRefusal("invalid_request", "missing return approval");
      if (failed.openedAt >= publication.openedAt) return returned;
    }
    return { ...found, published: true, latest: false };
  }

  /** The last push, with the writer's own commit and the copy that holds a joined head. */
  async function lastPush(itemId: string, read: Reads) {
    const proof = await lastPullRequest(itemId, read);
    const joins = (await joinsOf(read, itemId)).sort((a, b) => b.number - a.number);
    const made = joins.find(({ headRevision }) => headRevision === proof?.headRevision);
    const after = joins.find(({ pushed }) => pushed);
    // Every push after a pushed join must itself contain that join or a later one.
    if (after?.pushed && (made?.number ?? 0) < after.number) {
      const { headRevision, baseSha, prNumber, representationDigest } = after.pushed;
      const { from, mirror } = after;
      return {
        headRevision,
        baseRevision: baseSha,
        joinedHead: after.headRevision,
        prNumber,
        representationDigest,
        from,
        mirror,
        latest: false,
        published: false,
      };
    }
    return proof && { ...proof, from: made?.from ?? proof.headRevision, mirror: made?.mirror };
  }
  async function targetOf(change: Change, read: Reads) {
    const pushed = await lastPush(change.itemId, read);
    if (!pushed) return { publishedDigest: null, target: { expectedOldRevision: null, openPr: null } };
    const moved = pushed.baseRevision !== change.baseRevision;
    // A stored approval of this join includes the host's base even if the host had already refreshed it.
    const ownJoin = "joinedHead" in pushed && pushed.joinedHead === change.headRevision;
    if ((moved && !change.joined) || ("assignmentId" in pushed && pushed.assignmentId !== change.assignmentId))
      throw new StorageRefusal("invalid_request", "the change does not match the returned work");
    return {
      publishedDigest:
        pushed.published && !moved && pushed.headRevision === change.headRevision ? pushed.representationDigest : null,
      target: {
        expectedOldRevision: pushed.headRevision,
        openPr: pushed.prNumber,
        expectedPreviousRepresentationDigest: pushed.representationDigest,
        ...((moved || ownJoin) && { previousBaseSha: pushed.baseRevision }),
      },
    };
  }

  /** Follow the writer's starts even when a later join replaced its head. Leave the sealed summaries alone. */
  async function withEarlierLabels(change: Change, writerHead: string, read: Reads): Promise<Change> {
    const earlier = await read.earlierLabels(change.itemId, writerHead);
    if (!earlier.length) return change;
    const { summary } = change;
    return { ...change, summary: { ...summary, labels: earlier.reduce(joinLabels, summary.labels) } };
  }

  /** What ships: the finished change, or the last commit that joined it with a target branch that moved. */
  async function changeOf(
    itemId: string | undefined,
    traversalId: string | undefined,
    read: Reads,
  ): Promise<Change | null> {
    const finished = await finishedChange(itemId, traversalId, read);
    if (!finished || !traversalId) return null;
    const joined = await lastJoin(read, { itemId: finished.itemId, traversalId });
    if (!joined) return withEarlierLabels(finished, finished.headRevision, read);
    const { from, baseRevision, headRevision, mirror } = joined;
    const summary = await read.changeSummary(finished.itemId, headRevision);
    if (from !== finished.headRevision || summary?.baseRevision !== baseRevision) return null;
    const mirrorPath = join(copiesOf(dataRoot, projectId), mirror);
    return withEarlierLabels(
      { ...finished, summary, headRevision, baseRevision, mirrorPath, joinedMirror: mirror, joined: finished },
      from,
      read,
    );
  }
  /** Read the frozen mirror again each time, so the approval covers what is pushed. */
  async function rangeOf(
    change: Change,
    joins: readonly JoinedChange[],
    prior: Awaited<ReturnType<typeof targetOf>> | null,
    activity: "gate.planShip.v1" | "effect.propose.v1" | "effect.dispatch.v1",
  ) {
    const { headRevision, baseRevision, mirrorPath } = change;
    const texts = await mirror.publishedTexts({
      mirrorPath,
      baseSha: baseRevision,
      headSha: headRevision,
      joins: joins.map((join) => join.headRevision),
    });
    if (!texts.ok) throw new host_unreadable("The commits of the finished change can't be read now");
    // The complete base..head range contains the pushed commit only if head descends from it.
    const pushed = prior?.target.expectedOldRevision;
    if (
      pushed &&
      ((!prior.publishedDigest && pushed === headRevision) || !texts.value.commits.some(({ id }) => id === pushed))
    )
      throw new ActivityContractError("invalid_request", activity, [NON_FAST_FORWARD]);
    return texts.value;
  }

  async function reviewOf({ item, itemId, headRevision, summary, joined }: Change, read: Reads) {
    const stage = item.route.at(-2);
    if (stage?.stageId !== "review") return "none" as const;
    const run = await read.review(itemId);
    if (
      run?.traversalId !== stage.traversalId ||
      run.phase !== "completed" ||
      run.answer?.headRevision !== run.headRevision
    )
      return "missing" as const;
    if (joined && run.answer.answer === "ask_owner") return "ask_owner" as const;
    const traversalId = item.route.at(-1)?.traversalId;
    if (
      joined &&
      !run.refusal &&
      (await reviewedBeforeJoin(
        read,
        itemId,
        traversalId,
        summary,
        run.coveredHead ?? run.headRevision,
        run.answer.diffDigest,
      ))
    )
      return run.answer.answer;
    return (run.coveredHead ?? run.headRevision) === headRevision && run.answer.diffDigest === summary.diffDigest
      ? run.answer.answer
      : ("missing" as const);
  }

  async function description(change: Change, read: Reads, texts: Awaited<ReturnType<typeof rangeOf>>) {
    // A join can fold several messages into one. Only the writer's mirror still has their boundaries.
    const writer = change.joined ? await rangeOf(change.joined, [], null, "effect.propose.v1") : texts;
    const values = (await accountEmails()).map((asciiCaseInsensitive) => ({ asciiCaseInsensitive }));
    async function clean(text: string) {
      const bytes = Buffer.from(text);
      const exact = scanExact(bytes, values);
      const secrets = await joining.scanner.scan(bytes);
      for (const result of [exact, secrets]) {
        if (!result.ok && !CONTENT_LIMITS.has(result.error.kind)) throw new Error("pull request scan failed");
      }
      return exact.ok && !exact.value.length && secrets.ok && !secrets.value.length;
    }
    async function requireClean(text: string) {
      if (!(await clean(text))) throw new StorageRefusal("invalid_request", "pull request text withheld");
    }

    // Quoting, shortening and breaking references can disguise a match in the original text.
    for (const { message } of writer.commits) await requireClean(message);
    for (const { path } of change.summary.files ?? []) await requireClean(path);
    const checks = change.checks ?? [];
    // Keep failures and unfinished commands ahead of successes when the evidence has to be shortened.
    const passed = ({ end }: (typeof checks)[number]) => Number(end.variant === "exited" && end.exitCode === 0);
    const ordered = checks.toSorted((a, b) => passed(a) - passed(b));
    const hidden = new Set<string>();
    for (const { command } of ordered) if (!(await clean(command))) hidden.add(command);
    const text = pullRequestText(writer.commits, {
      files: change.summary.files,
      checks: (quote) => {
        const lines = checkLines(ordered, (command) => (hidden.has(command) ? "" : quote(command)));
        // A join does not rerun these commands. Describe their origin correctly on either head.
        if (ordered.length)
          lines[0] = ordered.some(({ place }) => place === "machine")
            ? "Results on the agent's commit, run on the Mac without a container"
            : "Sandbox results on the agent's commit";
        for (const [index, { command, end }] of ordered.entries()) {
          if (!hidden.has(command)) continue;
          const result =
            end.variant === "not_finished"
              ? "NOT FINISHED"
              : end.exitCode === 0
                ? "passed"
                : `FAILED with exit code ${end.exitCode}`;
          lines[index + 1] = `one command, not shown: ${result}`;
        }
        return { lines, failedOrUnfinished: ordered.filter((check) => !passed(check)).length };
      },
      review: await reviewOf(change, read),
      critical: await criticalFacts(change, criticalPaths, undefined, mirror.changedFiles),
    });
    await requireClean(text.title);
    await requireClean(text.body);
    return text;
  }

  async function settingsNow(read: Reads) {
    const settings = await read.settingsSnapshot(machineId);
    if (!settings) throw new StorageRefusal("invalid_request", "the project has no settings on this machine");
    return settings;
  }
  // A push lets a protected file through because the gate names it. So both must go by the same paths.
  async function protectedNow(read: Reads, own: readonly string[]) {
    const layer = await read.settingsLayer({ layer: "project", subjectId: projectId });
    return [...new Set([...own, ...(layer?.values["policy.protected_paths"] ?? [])])];
  }
  const evidenceOf = ({ diffRef, diffDigest, labels }: ChangeSummary) => ({
    variant: "diff" as const,
    digest: diffDigest,
    ref: {
      projectId,
      kind: "diff",
      id: diffRef,
      digest: diffDigest,
      schemaId: "urn:factory:ship:ChangeSummary:1",
      labels,
      provenanceRef: diffRef,
    },
  });

  return {
    async lastChange(itemId, read) {
      const item = await read.item(itemId);
      if (!item) return;
      const round = itemRound(item);
      const { entry } = await read.itemWorkType(itemId, item.workType, workTypes);
      const current = item.route.at(-1);
      const returnedSecond = current && current.stageId === secondWriter(entry) && (await read.returns(itemId)).length;
      for (const step of item.route.toReversed()) {
        if (writes(item.workType, step.stageId, entry)) {
          const finished = await changeIn(itemId, item, [step.traversalId], read, entry);
          if (finished) {
            const joined = await lastJoin(read, { itemId, traversalId: step.traversalId });
            return {
              headRevision: joined?.from === finished.headRevision ? joined.headRevision : finished.headRevision,
              finishedRevision: finished.headRevision,
            };
          }
        }
        if (step.round || returnedSecond) break;
      }
      // A return trims the writer from the route before its replacement makes a commit.
      if (
        current &&
        current.traversalId !== round?.traversalId &&
        (returnedSecond || (await read.returns(itemId)).length)
      ) {
        const previous = await read.earlierPass(itemId, null, current.traversalId);
        const change = previous && (await changeIn(itemId, item, [previous], read, entry));
        if (change) {
          const joined = (await joinsOf(read, itemId))
            .filter((j) => j.from === change.headRevision)
            .sort((a, b) => b.number - a.number)[0];
          return { headRevision: joined?.headRevision ?? change.headRevision, finishedRevision: change.headRevision };
        }
        if (returnedSecond) throw new StorageRefusal("invalid_request", "the returned change can't be found");
      }
      if (round?.headRevision) return { headRevision: round.headRevision };
    },
    async writer({ itemId, traversalId }, read) {
      const change = await finishedChange(itemId, traversalId, read);
      if (!change) return null;
      const { assignmentId, headRevision, baseRevision } = change;
      return { assignmentId, headRevision, baseRevision, diffDigest: change.summary.diffDigest };
    },
    async workspace(scope, read) {
      const { repository, baseRevision, ticket } = (await read.intake(scope.itemId)) ?? {};
      if (!repository || !baseRevision) return undefined;
      const item = await read.item(scope.itemId);

      const round = item?.route.findLast((step) => step.round)?.round;
      const fresh = !scope.delegation && round?.traversalId === scope.traversalId;
      const earlierStart = fresh
        ? undefined
        : scope.delegation
          ? await read.runStart(scope.delegation.parentRunId)
          : await this.earlier(scope, read);
      const returned = ticket?.returned;
      const seed = !scope.delegation && !earlierStart && !round?.headRevision ? returned : undefined;
      if (seed && (round?.baseRevision ?? baseRevision) !== seed.baseRevision)
        throw new StorageRefusal(
          "invalid_request",
          "Finish the change from the kept folder because the target moved before the factory could seal it.",
        );
      const start =
        earlierStart ??
        (seed && {
          headRevision: seed.headRevision,
          journalId: seed.journalId.replace(/^returned-/, "journal-"),
          adoptable: false,
        });
      const continueFrom = await read.continuation(scope.runId);
      const head = fresh && round.headRevision;
      const earlier = head && !continueFrom ? await this.carry(scope.itemId, head, read) : undefined;
      const pushed = !scope.delegation && (fresh || start || continueFrom) && (await lastPush(scope.itemId, read));
      const journal = pushed && !pushed.mirror && (await read.changeJournal(scope.itemId, pushed.headRevision));
      const mirror = pushed && (pushed.mirror || journal);
      const carriedHead = (earlier && head) || continueFrom?.headRevision || start?.headRevision;
      let suggest = false;
      if (pushed && mirror && carriedHead && carriedHead !== pushed.headRevision) {
        const [carried, published] = await Promise.all([
          read.changeSummary(scope.itemId, carriedHead),
          read.changeSummary(scope.itemId, pushed.headRevision),
        ]);
        suggest = !!(
          carried &&
          !carried.truncated &&
          published &&
          !published.truncated &&
          carried.files.length < published.files.length
        );
      }
      return {
        repository,
        baseRevision: round?.baseRevision ?? baseRevision,
        ...(start && { start }),
        ...(continueFrom && { continueFrom }),
        ...(earlier && { earlier }),
        ...(pushed && mirror && { pushed: { headRevision: pushed.headRevision, mirror, ...(suggest && { suggest }) } }),
      };
    },
    async earlier({ itemId, assignmentId, traversalId }, read) {
      const item = await read.item(itemId);
      const stage = item?.route.find((step) => step.traversalId === traversalId);
      const entry = item ? (await read.itemWorkType(itemId, item.workType, workTypes)).entry : undefined;
      if (item && stage && !writes(item.workType, stage.stageId, entry)) return undefined;
      const pushed = await lastPush(itemId, read);
      const round = item && itemRound(item);
      const second = secondWriter(entry);
      // A new implementation supersedes the second writer's pass from the preceding round.
      const pass = await read.earlierPass(itemId, round && second ? null : assignmentId, traversalId);
      if (second && !stage) throw new StorageRefusal("invalid_request", "the writing stage is missing from the route");
      let change: Finished | null | undefined;
      if (
        item &&
        second &&
        stage?.stageId === second &&
        (round ? pass === round.traversalId : !pass && (!pushed || pushed.latest))
      ) {
        const [first, next] = item.route;
        if (first?.stageId !== "implement" || next !== stage)
          throw new StorageRefusal("invalid_request", "the second writer has no matching earlier pass");
        const prior = await changeIn(itemId, item, [first.traversalId], read, entry);
        if (!prior || prior.assignmentId === assignmentId)
          throw new StorageRefusal(
            "invalid_request",
            "implement must have one finished change with a journal on the original base",
          );
        const returned =
          (first.traversalSeq !== undefined && stage.traversalSeq !== first.traversalSeq + 1) ||
          (!round && (await read.returns(itemId)).length > 0);
        if (!returned) return { headRevision: prior.headRevision, journalId: prior.journalId, adoptable: true };

        // Keeping the first commit leaves no head of the second writer's own for earlierPass to find.
        const attempts = await read.itemAttemptUsage(itemId);
        for (const id of new Set(attempts.filter((a) => !a.review && a.stageId === null).map((a) => a.traversalId))) {
          change = await keptChange(prior, id, read);
          if (change?.assignmentId === assignmentId) break;
        }
        if (!change)
          throw new StorageRefusal("invalid_request", "the second writer has no commit to resume after a return");
      } else {
        if (!pass && !pushed) return undefined;
        if (pass && item) change = await changeIn(itemId, item, [pass], read, entry);
      }
      // Begun anew it would lose the change that somebody wants corrected.
      const other = pushed && "assignmentId" in pushed && pushed.assignmentId !== assignmentId;
      if (!change || other || ((pushed || second) && change.assignmentId !== assignmentId))
        throw new StorageRefusal("invalid_request", "the earlier change of this stage can't be found");
      const moved = !round && pushed && !pushed.mirror && pushed.baseRevision !== change.baseRevision;
      if (moved || (pushed?.latest && pushed.from !== change.headRevision))
        throw new StorageRefusal("invalid_request", "an automatic return requires the writer's own commit and base");
      return { headRevision: change.headRevision, journalId: change.journalId };
    },
    async carry(itemId, headRevision, read) {
      const summary = await read.changeSummary(itemId, headRevision);
      if (!summary || summary.repository !== repoId || summary.headRevision !== headRevision || summary.truncated)
        return undefined;
      const joined = (await joinsOf(read, itemId)).find((j) => j.headRevision === headRevision);
      const earlier = await read.earlierLabels(itemId, joined?.from ?? headRevision);
      const labels = earlier.reduce(joinLabels, summary.labels);
      if (labels.sensitive) return undefined;
      const { diffDigest, baseRevision } = summary;
      const mirror = joined?.mirror ?? (await read.changeJournal(itemId, headRevision));
      const change = { diffDigest, labels, ...(mirror && { merge: { baseRevision, headRevision, mirror } }) };
      const review = await read.review(itemId, true);
      if (review?.phase !== "completed" || review.headRevision !== headRevision) return change;
      const open = await safeObjection(itemId, read, review, summary);
      return open ? { ...change, labels: joinLabels(labels, open.labels), objection: open.objection } : change;
    },
    async openReview(itemId, read) {
      const review = await read.review(itemId, false, "answered");
      if (review?.phase !== "completed" || review.refusal || review.answer?.answer !== "ask_owner") return;
      const summary = await read.changeSummary(itemId, review.headRevision);
      if (!summary || summary.headRevision !== review.headRevision) return;
      return safeObjection(itemId, read, review, summary, Infinity);
    },
    async join({ itemId, traversalId, pushed }, read) {
      const finished = await finishedChange(itemId, traversalId, read);
      if (!finished) return null;
      const { snapshot } = await settingsNow(read);
      const last = await lastJoin(read, { itemId, traversalId });
      const joins = await joinsOf(read, itemId);
      // A fresh proof is for the current head. An unsent join carries the proof of its first parent instead.
      const carried = pushed ? undefined : last?.pushed;
      const proved = !!(pushed || carried);
      const onHost = proved ? null : await lastPush(itemId, read);
      // The publication itself proves what the host has.
      // Another pass can have made the same commit from other work, so the join has to be of this writer's commit.
      const madeAs = (head: string | undefined) =>
        joins.find((join) => join.headRevision === head && join.from === finished.headRevision);
      const made = madeAs(onHost?.headRevision);
      const source = made ?? finished;
      const published =
        !!onHost?.published &&
        onHost.headRevision === source.headRevision &&
        onHost.baseRevision === source.baseRevision;
      if (published) {
        const merge = await read.effect({
          operationKey: shipKey(
            { projectId, itemId, traversalId },
            { ...source, repository: repository.repoId },
            "merge",
          ),
        });
        // A merge that the host once turned away still counts as a shipment, and would hold up every other delivery.
        // One that failed in the merge queue was refused without a write, so the ticket goes on.
        if (merge && merge.state !== "planned" && merge.state !== "refused")
          return { variant: "refused", reason: "base_moved_after_push" };
      }
      const parent = pushed ? last : published ? made : carried && madeAs(carried.headRevision);
      if (last && last.from !== finished.headRevision) return null;
      const { headRevision, baseRevision } = parent ?? finished;
      const afterPush = proved || published;
      // The pushed change is the first parent of a join after a push. Any other goes on top of the last push, if there is one.
      const onto = afterPush ? null : onHost;
      const fresh = itemRound(finished.item);
      const journal = fresh && onto && !onto.mirror && (await read.changeJournal(itemId, onto.headRevision));
      const change = {
        itemId,
        from: finished.headRevision,
        pushed: afterPush,
        branch: branchOf(itemId),
        mirrorPath: parent ? join(copiesOf(dataRoot, projectId), parent.mirror) : finished.mirrorPath,
        baseRevision,
        headRevision,
        latestBase: last?.baseRevision ?? baseRevision,
        ...(last &&
          last.headRevision !== headRevision && {
            previous: {
              path: join(copiesOf(dataRoot, projectId), last.mirror),
              headRevision: last.headRevision,
              baseRevision: last.baseRevision,
            },
          }),
        joined: !!last,
        labels: finished.summary.labels,
        joins: joins.map((join) => join.headRevision),
        ...(onto && {
          onto: {
            from: onto.from,
            baseRevision: onto.baseRevision,
            headRevision: onto.headRevision,
            ...(journal && { path: join(dataRoot, projectId, "host", `${journal}.git`) }),
            ...(onto.mirror && { path: join(copiesOf(dataRoot, projectId), onto.mirror) }),
          },
        }),
        protectedPaths: await protectedNow(read, snapshot.values["policy.protected_paths"]),
      };
      const leftOver: string[] = [];
      for (const { name, itemId: owner, old } of await copies(dataRoot, projectId)) {
        const status = (await read.item(owner))?.status;
        const over = status === "closed" || status === "failed" || status === "cancelled";
        if (over || (old && !(await joinedMirrors(read, owner)).has(name))) leftOver.push(name);
      }
      return async (proof) => {
        if (proved && proof?.headRevision !== headRevision)
          return { variant: "refused", reason: "base_moved_after_push" };
        return joinChange({ ...joining, projectId, dataRoot, repository }, change, leftOver);
      };
    },
    async reviewed(itemId, traversalId, read) {
      const item = await read.item(itemId);
      if (item?.workType === "research") {
        const last = item.route.at(-1);
        if (
          last?.stageId !== "review" ||
          last.traversalId !== traversalId ||
          item.route.at(-2)?.stageId !== "investigate"
        )
          return undefined;
        const intake = await read.intake(itemId);
        if (!intake?.ticket.title?.startsWith("Plan:") || intake.repository !== repoId || !intake.baseRevision)
          return undefined;
        const report = await read.researchReport(itemId);
        if (!report?.resultDigest || !report.labels || (report.labels.untrusted && report.labels.sensitive))
          return undefined;
        const runs = await read.traversalRuns(itemId, report.traversalId);
        const author = runs.find(({ runId }) => runId === report.runId);
        if (!author) return undefined;
        const journalId = await read.runResult(report.runId);
        if (!journalId || !/^journal-[0-9a-f]{64}$/.test(journalId)) return undefined;
        const baseRevision = intake.baseRevision;
        return {
          plan: true,
          writers: { providers: [author.provider], delegated: false, requireIndependent: true },
          workspace: { repository: repoId, baseRevision },
          // Reuse the review envelope. Its digest covers the exact report containing the proposed list.
          review: {
            baseRevision,
            diffDigest: report.resultDigest,
            journalId,
          },
        };
      }
      const change = await changeOf(itemId, traversalId, read);
      if (!change) return undefined;
      const { headRevision, baseRevision, journalId, summary, joinedMirror } = change;
      const writers = await writersOf(change, read);
      if (!writers) return undefined;
      const second = traversalId.startsWith(SECOND_LOOK);
      const { quoted, comparison, planOfReview, pair, earlierRevision } = await previousReview(
        change,
        traversalId,
        read,
      );
      const correction = quoted && planOfReview?.kind === "item";
      return {
        writers,
        ...(quoted && { objections: quoted }),
        ...(planOfReview && { planOfReview }),
        ...((pair || (isBigChange(summary.files) && !second && !correction)) &&
          planOfReview?.kind !== "mechanical" &&
          !planOfReview?.only && { big: true }),
        workspace: { repository: repoId, baseRevision: headRevision },
        review: {
          baseRevision,
          ...comparison,
          ...(!comparison && earlierRevision && { earlierRevision }),
          diffDigest: summary.diffDigest,
          journalId,
          ...(joinedMirror && { joinedMirror }),
        },
      };
    },
    async source({ itemId, traversalId }, read) {
      const change = await changeOf(itemId, traversalId, read);
      if (!change || failedChangeCheck(change.checks)) return null;
      const { headRevision, baseRevision } = change;
      const prior = await targetOf(change, read);
      const {
        publishedDigest,
        target: { expectedOldRevision, openPr },
      } = prior;
      if (!publishedDigest && expectedOldRevision === headRevision) return null;
      if (expectedOldRevision) await rangeOf(change, await joinsOf(read, itemId), prior, "gate.planShip.v1");
      const checkedAt = new Date().toISOString();
      // The broker finds out what is true of the target, and nobody decides by these first words.
      const destination = (targetRef: string) => ({
        targetRef,
        connectorInstanceId,
        audience: "unknown",
        reach: "outside" as const,
        shipping: true,
        triggersExecutor: "unknown" as const,
        factsRevision: "setup",
        checkedAt,
      });
      return {
        repository: repoId,
        repo,
        branch: branchOf(itemId),
        baseBranch: baseRef,
        baseRevision,
        headRevision,
        expectedOldRevision,
        openPr,
        mergeMethod: "merge",
        requiredChecks: REQUIRED_CHECKS,
        textVisibility: { branch: "public", title: "public", body: "public" },
        prDigest: publishedDigest ?? plannedText(itemId),
        destinations: { push: destination("branch"), pr: destination("pull-request"), merge: destination("base") },
      };
    },
    async facts({ scope: { itemId, traversalId } }, source, read, firstFailed, reviewer) {
      const change = await changeOf(itemId, traversalId, read);
      const { snapshot, snapshotId } = await settingsNow(read);
      const { values, policyVersion } = snapshot;
      const protectedPaths = await protectedNow(read, values["policy.protected_paths"]);
      const workType = itemId && (await read.itemWorkType(itemId, change?.item.workType, workTypes)).entry;
      const mergePolicy = workType ? workType.mergePolicy : undefined;
      const current = change?.headRevision === source.headRevision ? change : null;
      const answer = reviewer?.run?.answer;
      const back = workType?.definition.edges.find((edge) => edge.onOutcome === "sent_back");
      const canReviewAgain =
        repository.multipleProviders &&
        workType?.definition.edges.some((edge) => edge.onOutcome === "second_look") &&
        current &&
        !current.joined &&
        reviewer &&
        !reviewer.traversalId.startsWith(SECOND_LOOK) &&
        answer?.answer === "ask_owner" &&
        (!reviewFinding(answer, current.summary) || back?.to.variant !== "stage") &&
        !!(await objections(current, reviewer.traversalId, read));
      return {
        ...(canReviewAgain && { canReviewAgain }),
        ...(current && { mirrorPath: current.mirrorPath }),
        changeSet: current && { headRevision: current.headRevision, labels: current.summary.labels },
        // No setting names paths that can't be taken back. The gate has its own list of them.
        policy: { version: String(policyVersion), protectedPaths, oneWayPaths: [] },
        settings: mergePolicy ? { snapshotId, policy: values["project.ship_gate.policy"], mergePolicy } : null,
        // This version has no validator and no declared scope. The gate names what is missing to the owner.
        validation: { status: "missing" },
        declaredScope: null,
        mayReturn: change !== null && workType !== undefined && leadsBack(workType, change.item, traversalId),
        amendments: [],
        justifications: [],
        actor: service,
        critical: current && (await criticalFacts(current, criticalPaths, firstFailed, mirror.changedFiles)),
        evidence: current ? [evidenceOf(current.summary)] : [],
      };
    },
    async resolve({ scope: { itemId, traversalId } }, read, recorded) {
      const change = await changeOf(itemId, traversalId, read);
      if (!change) throw new StorageRefusal("stale_revision", "the item has no finished change");
      if (failedChangeCheck(change.checks)) throw new StorageRefusal("stale_revision", "the repository check failed");
      const { headRevision, baseRevision, summary, mirrorPath } = change;
      const prior = await targetOf(change, read);
      const joins = await joinsOf(read, change.itemId);
      const texts = await rangeOf(change, joins, prior, recorded ? "effect.dispatch.v1" : "effect.propose.v1");
      const { title, body } = recorded ?? (await description(change, read, texts));
      const branch = branchOf(change.itemId);
      return {
        repo,
        // Keep project membership in the stored source. Even the project's own repository has outside reach.
        destination: "inside",
        branch,
        headRevision,
        baseBranch: baseRef,
        baseRevision,
        ...prior.target,
        title,
        body,
        published: publishedChange(texts, change.ticket, { title, body, branch }, home),
        mergeMethod: "merge",
        requiredChecks: REQUIRED_CHECKS,
        labels: summary.labels,
        provenanceDigest: summary.diffDigest,
        ...(change.repairs && { repairsTarget: true }),
        mirror: { path: mirrorPath, headSha: headRevision },
      };
    },
    async access({ scope: { itemId }, approval, operationKey, stepId }, _decision, read) {
      const given = approval ? await read.approval(approval.approvalId) : null;
      const item = itemId ? await read.item(itemId) : null;
      const { snapshot } = await settingsNow(read);
      // A client may call itself agent-review. Only the worker's service can answer for the review.
      const byReview = given?.approver?.kind === "service" && given.approver.via === "agent-review";
      let programAllowed = false;
      if (given?.approver?.via === "publication-rule") {
        programAllowed =
          given.approver.kind === "service" &&
          given.state.tag === "approved" &&
          itemId === given.waiter.itemId &&
          (await publicationApprovalHolds(read, given).catch(() => false));
      } else if (
        (byReview ? reviewApproval : passthrough) &&
        given?.approver?.via !== undefined &&
        itemId !== undefined
      ) {
        const holds = byReview ? reviewApprovalHolds : programApprovalHolds;
        programAllowed = await holds(read, given, criticalPaths);
      }
      // An update before a carried merge must still qualify for automatic publication at dispatch.
      let publicationAllowed = true;
      if (approval && given && !given.state.scope.steps.some((step) => step.stepId === stepId)) {
        const effect = await read.effect({ operationKey });
        const carried = effect && (await carriedApproval(read, given, effect, approval.stepScopeDigest));
        publicationAllowed =
          !!carried?.republish &&
          (await publicationApprovalHolds(read, {
            ...given,
            state: { ...given.state, scope: carried.scope },
            bindingDigest: carried.bindingDigest,
            bundle: carried.bundle,
          }));
      }
      return {
        identity: "valid",
        access: publicationAllowed ? "allow" : "hard_deny",
        policyRevision: String(snapshot.policyVersion),
        // Whoever stops or cancels the item takes the work back.
        revocationClear: item?.status === "running",
        approverEligible: approverStillCounts(given?.approver, programAllowed),
      };
    },
  };
}
