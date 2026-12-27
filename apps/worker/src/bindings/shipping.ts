import { join } from "node:path";
import { publishedTexts } from "@acharapakha/factory-connectors/github";
import type {
  ActorRef,
  ChangeSummary,
  ProjectId,
  RoleDefinition,
  WorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import {
  type BrokerResolver,
  host_unreadable,
  type PullRequestText,
  publishedChange,
  pullRequestText,
} from "@acharapakha/factory-features/broker/activities";
import type { githubRepository } from "@acharapakha/factory-features/projects/api";
import type { AssemblyHost } from "@acharapakha/factory-features/session/activities";
import { joinedMirrors, lastJoin, type ShipResolver } from "@acharapakha/factory-features/ship/activities";
import { type Reads, StorageRefusal } from "@acharapakha/factory-platform-db";
import { approverStillCounts, criticalFacts } from "./critical.ts";
import { copies, copiesOf, type JoiningOptions, joinChange } from "./joining.ts";

type Item = NonNullable<Awaited<ReturnType<Reads["item"]>>>;

export interface ShippingOptions extends Pick<JoiningOptions, "files" | "scanner" | "updateSource" | "report"> {
  readonly projectId: ProjectId;
  readonly machineId: string;
  readonly dataRoot: string;
  /** The project's one repository, as its setup names it. */
  readonly repository: {
    readonly repoId: string;
    readonly baseRef: string;
    readonly connectorInstanceId: string;
    readonly place: NonNullable<ReturnType<typeof githubRepository>>;
  };
  readonly workTypes: readonly WorkTypePackEntry[];
  readonly service: ActorRef;
  /** Whether the agents of a stage change the repository. */
  readonly writes: (workType: string | null | undefined, stageId: string) => boolean;
  /** Paths of the repository whose change always waits for the owner, as the project file names them. */
  readonly criticalPaths: readonly string[];
  /** Whether a program with its own login may approve what no rule calls critical. */
  readonly passthrough: boolean;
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
/** The same name that the run was told to use. */
const branchOf = (itemId: string) => `factory/${itemId}`;

interface ForRuns {
  /** The change that the assignment finished in an earlier pass. Undefined on its first pass. */
  earlier(
    scope: { readonly itemId: string; readonly assignmentId: string; readonly traversalId: string },
    read: Reads,
  ): Promise<{ readonly headRevision: string; readonly journalId: string } | undefined>;
  /** What a review in this stage is about: the agent's own finished change, before any join with the target branch. */
  reviewed(itemId: string, traversalId: string, read: Reads): ReturnType<AssemblyHost["reviewed"]>;
  /** The provider of the run that finished the change this stage would review. */
  writerProvider(itemId: string, traversalId: string, read: Reads): Promise<string | undefined>;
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
  (workTypes: readonly WorkTypePackEntry[], roles: readonly RoleDefinition[]): ShippingOptions["writes"] =>
  (workType, stageId) => {
    const type = workTypes.find(({ definition }) => definition.typeId === workType);
    const role = type?.stageBindings.find((binding) => binding.stageId === stageId)?.primaryRole;
    return roles.find(({ roleId }) => roleId === role)?.writeAccess !== "none";
  };

/**
 * What the ship gate and the broker need to know of a change. Everything comes from storage and from the files of the
 * host on this machine, and nothing from the workflow.
 */
export function shipping({
  projectId,
  machineId,
  dataRoot,
  repository,
  workTypes,
  service,
  writes,
  criticalPaths,
  passthrough,
  ...joining
}: ShippingOptions): BrokerResolver & Pick<ShipResolver, "source" | "facts" | "join"> & ForRuns {
  const { repoId, baseRef, connectorInstanceId, place } = repository;
  const repo = { ...place.repo, defaultBranch: baseRef };

  /**
   * The change of the last stage that ran before this traversal, and the host's sealed mirror of its commit. A stage
   * that only reads, such as a review, is passed over.
   */
  async function finishedChange(itemId: string | undefined, traversalId: string | undefined, read: Reads) {
    const item = itemId ? await read.item(itemId) : null;
    if (!itemId || !item) return null;
    const at = item.route.findIndex((step) => step.traversalId === traversalId);
    const before = item.route.slice(0, Math.max(at, 0)).reverse();
    return changeIn(
      itemId,
      item,
      before.filter(({ stageId }) => writes(item.workType, stageId)).map((step) => step.traversalId),
      read,
    );
  }
  /** The change of the first of these passes that had a run. */
  async function changeIn(itemId: string, item: Item, passes: readonly string[], read: Reads) {
    const intake = await read.intake(itemId);
    if (intake?.repository !== repoId || !intake.baseRevision) return null;
    for (const pass of passes) {
      const runs = await read.traversalRuns(itemId, pass);
      if (runs.length === 0) continue;
      const [run, ...others] = runs.filter(({ phase, headRevision }) => phase === "completed" && headRevision !== null);
      // Two finished changes would need a choice, and nothing says which of them the owner means.
      if (!run?.headRevision || others.length > 0) return null;
      const { headRevision } = run;
      const summary = await read.changeSummary(itemId, headRevision);
      const journalId = await read.runResult(run.runId);
      if (summary?.baseRevision !== intake.baseRevision || !journalId) return null;
      const path = join(dataRoot, projectId, "host", `${journalId}.git`);
      const { ticket, record } = intake;
      const named = { identifier: ticket.identifier, id: record.sourceObject.sourceObjectId };
      const { uSources: ownSources } = ticket.objective.labels;
      const { baseRevision } = intake;
      return {
        item,
        itemId,
        ticket: named,
        ownSources,
        summary,
        provider: run.provider,
        headRevision,
        baseRevision,
        journalId,
        mirrorPath: path,
      };
    }
    return null;
  }
  type Change = NonNullable<Awaited<ReturnType<typeof finishedChange>>>;
  /** What ships: the finished change, or the last commit that joined it with a target branch that moved. */
  async function changeOf(
    itemId: string | undefined,
    traversalId: string | undefined,
    read: Reads,
  ): Promise<Change | null> {
    const finished = await finishedChange(itemId, traversalId, read);
    const joined = finished && traversalId ? await lastJoin(read, { itemId: finished.itemId, traversalId }) : null;
    if (!finished || !joined) return finished;
    const { from, baseRevision, headRevision, mirror } = joined;
    const summary = await read.changeSummary(finished.itemId, headRevision);
    if (from !== finished.headRevision || summary?.baseRevision !== baseRevision) return null;
    const mirrorPath = join(copiesOf(dataRoot, projectId), mirror);
    return { ...finished, summary, headRevision, baseRevision, mirrorPath };
  }
  /**
   * Read again each time, so the approval covers what is pushed. A failed read is no answer, also when the mirror
   * can't be reached. The workflow asks again for two hours.
   */
  async function textsOf(change: Change, recorded: PullRequestText | undefined) {
    const { itemId, ticket, headRevision, baseRevision, mirrorPath } = change;
    const texts = await publishedTexts({ mirrorPath, baseSha: baseRevision, headSha: headRevision });
    if (!texts.ok) throw new host_unreadable("The commits of the finished change can't be read now");
    const { title, body } = recorded ?? pullRequestText(texts.value.commits);
    return { title, body, published: publishedChange(texts.value, ticket, { title, body, branch: branchOf(itemId) }) };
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
    async earlier({ itemId, assignmentId, traversalId }, read) {
      const pass = await read.earlierPass(itemId, assignmentId, traversalId);
      if (!pass) return undefined;
      const item = await read.item(itemId);
      const change = item && (await changeIn(itemId, item, [pass], read));
      // Begun anew it would lose the change that somebody wants corrected.
      if (!change) throw new StorageRefusal("invalid_request", "the earlier change of this stage can't be found");
      return { headRevision: change.headRevision, journalId: change.journalId };
    },
    async join({ itemId, traversalId }, read) {
      const finished = await finishedChange(itemId, traversalId, read);
      if (!finished) return null;
      const { snapshot } = await settingsNow(read);
      const { headRevision, baseRevision, mirrorPath, summary } = finished;
      const change = {
        itemId,
        branch: branchOf(itemId),
        mirrorPath,
        baseRevision,
        headRevision,
        latestBase: (await lastJoin(read, { itemId, traversalId }))?.baseRevision ?? baseRevision,
        labels: summary.labels,
        protectedPaths: await protectedNow(read, snapshot.values["policy.protected_paths"]),
      };
      const leftOver: string[] = [];
      for (const { name, itemId: owner, old } of await copies(dataRoot, projectId)) {
        const status = (await read.item(owner))?.status;
        const over = status === "closed" || status === "failed" || status === "cancelled";
        if (over || (old && !(await joinedMirrors(read, owner)).has(name))) leftOver.push(name);
      }
      return () => joinChange({ ...joining, projectId, dataRoot, repository }, change, leftOver);
    },
    async writerProvider(itemId, traversalId, read) {
      return (await finishedChange(itemId, traversalId, read))?.provider;
    },
    async reviewed(itemId, traversalId, read) {
      const change = await finishedChange(itemId, traversalId, read);
      if (!change) return undefined;
      const { headRevision, baseRevision, journalId, summary } = change;
      return {
        writerProvider: change.provider,
        workspace: { repository: repoId, baseRevision: headRevision },
        review: { baseRevision, diffDigest: summary.diffDigest, journalId },
      };
    },
    async source({ itemId, traversalId }, read) {
      const change = await changeOf(itemId, traversalId, read);
      if (!change) return null;
      const { headRevision, baseRevision } = change;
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
        // An item is shipped once, so a branch or a pull request that is already there is not its own.
        expectedOldRevision: null,
        openPr: null,
        mergeMethod: "merge",
        requiredChecks: REQUIRED_CHECKS,
        textVisibility: { branch: "public", title: "public", body: "public" },
        prDigest: plannedText(itemId),
        destinations: { push: destination("branch"), pr: destination("pull-request"), merge: destination("base") },
      };
    },
    async facts({ scope: { itemId, traversalId } }, source, read) {
      const change = await changeOf(itemId, traversalId, read);
      const { snapshot, snapshotId } = await settingsNow(read);
      const { values, policyVersion } = snapshot;
      const protectedPaths = await protectedNow(read, values["policy.protected_paths"]);
      const workType = workTypes.find(({ definition }) => definition.typeId === change?.item.workType);
      const mergePolicy = workType?.mergePolicy;
      const current = change?.headRevision === source.headRevision ? change : null;
      return {
        ...(current && { mirrorPath: current.mirrorPath }),
        changeSet: current && { headRevision: current.headRevision, labels: current.summary.labels },
        // No setting names paths that can't be taken back. The gate has its own list of them.
        policy: { version: String(policyVersion), protectedPaths, oneWayPaths: [] },
        settings: mergePolicy ? { snapshotId, policy: values["project.ship_gate.policy"], mergePolicy } : null,
        // This version has no validator, no declared scope and no steers. The gate names what is missing to the owner.
        validation: { status: "missing" },
        declaredScope: null,
        steers: { status: "present", steers: [] },
        mayReturn: change !== null && workType !== undefined && leadsBack(workType, change.item, traversalId),
        amendments: [],
        justifications: [],
        actor: service,
        critical: current && (await criticalFacts(current, criticalPaths)),
        evidence: current ? [evidenceOf(current.summary)] : [],
      };
    },
    async resolve({ scope: { itemId, traversalId } }, read, recorded) {
      const change = await changeOf(itemId, traversalId, read);
      if (!change) throw new StorageRefusal("stale_revision", "the item has no finished change");
      const { headRevision, baseRevision, summary, mirrorPath } = change;
      return {
        repo,
        // The project's own repository. What it may receive is decided by its visibility and its readers.
        destination: "inside",
        branch: branchOf(change.itemId),
        headRevision,
        baseBranch: baseRef,
        baseRevision,
        expectedOldRevision: null,
        ...(await textsOf(change, recorded)),
        mergeMethod: "merge",
        requiredChecks: REQUIRED_CHECKS,
        labels: summary.labels,
        provenanceDigest: summary.diffDigest,
        openPr: null,
        mirror: { path: mirrorPath, headSha: headRevision },
      };
    },
    async access({ scope: { itemId }, approval }, _decision, read) {
      const given = approval ? await read.approval(approval.approvalId) : null;
      const item = itemId ? await read.item(itemId) : null;
      const { snapshot } = await settingsNow(read);
      return {
        identity: "valid",
        access: "allow",
        policyRevision: String(snapshot.policyVersion),
        // Whoever stops or cancels the item takes the work back.
        revocationClear: item?.status === "running",
        // Who may decide was checked with the decision. Only the mode can have ended since.
        approverEligible: approverStillCounts(given?.approver, passthrough),
      };
    },
  };
}
