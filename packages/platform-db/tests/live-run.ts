import { expect } from "bun:test";
import { randomBytes, randomUUID } from "node:crypto";
import {
  type AcceptedRevision,
  type AssemblyRequest,
  type Digest,
  type Labels,
  type LaunchContent,
  type Provenance,
  type SessionAssembly,
  toolCatalogue,
  validateCitation,
  validateItemId,
} from "@acharapakha/factory-contracts";
import { digest, digestBytes } from "@acharapakha/factory-contracts/digest";
import {
  bindRunToken,
  fenceAttempt,
  openRepositories,
  type ProjectContext,
  recordActivity,
  recordAssembly,
  recordCitation,
  recordSnapshot,
  reserveTurn,
} from "@acharapakha/factory-platform-db";
import { aFence, aLogicalTurn, resolveTestSettings, testRunRules } from "@acharapakha/factory-testkit";
import { liveProject } from "@acharapakha/factory-testkit/postgres";

export const now = "2026-01-01T00:00:00.000Z";
export const served = ["evidence_read", "get_work_context", "pipeline_read", "record_evidence"];
export const clean: Labels = { untrusted: false, sensitive: false, uSources: [], sSources: [] };
export const later = () => new Date(Date.now() + 3_600_000).toISOString();

export const untrusted = (source: string): Labels => ({ ...clean, untrusted: true, uSources: [source] });

/** The worker test checks this storage fixture against both public and withheld repair logs. */
export const repairObjectiveLabels = (ticket: Labels, target: AcceptedRevision["target"]) =>
  testRunRules.joinLabels(ticket, untrusted(digest(["check", target])));

const liveCleanups: (() => unknown)[] = [];

export function deferLiveCleanup(close: () => unknown) {
  liveCleanups.push(close);
}

export async function closeLiveProjects() {
  const errors: unknown[] = [];
  for (const close of liveCleanups.splice(0).reverse()) {
    try {
      await close();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Live test cleanup failed");
}

export async function openProject() {
  const project = await liveProject("tools");
  const ready = { open: true };
  const db = openRepositories({ ...project.options, ready });
  deferLiveCleanup(() => db.close());
  const scope = await db.resolveScope(project.actor, project.projectId);
  if (!scope.ok) expect.unreachable();
  const provenance = (provenanceId: string, labels: Labels, sourceObjectId = "ticket"): Provenance => ({
    provenanceId,
    sourceKind: "tracker",
    sourceObjectId,
    producer: project.actor,
    parentRefs: [],
    observedAt: now,
    labels,
  });
  /** The label sources a run has received so far. */
  const received = async (runId: string): Promise<string[]> =>
    (
      await project.asOwner(
        "select distinct jsonb_array_elements_text(labels->'uSources') as source from public.context_label_events where aggregate_kind='run' and aggregate_id=$1 order by 1",
        [runId],
      )
    ).map((row) => String(row.source));
  /** The project as a logged-in client of the same identity opens it. Only a client can give commands. */
  const openAsClient = async (): Promise<ProjectContext> => {
    const { actorId } = project.actor;
    const ids = { principalScopeId: actorId, accountId: actorId, clientId: actorId, sessionId: actorId };
    const opened = await db.resolveScope(
      {
        kind: "client",
        actor: { ...project.actor, kind: "service" },
        ...ids,
        verifiedOwnerChannel: false,
        origin: "connector",
      },
      project.projectId,
    );
    if (!opened.ok) expect.unreachable();
    return opened.value;
  };
  return { ...project, db, ready, context: scope.value, provenance, received, openAsClient };
}
export type LiveProject = Awaited<ReturnType<typeof openProject>>;

/** Words of the owner about an item. As in a real installation, their login names another instance than the services. */
export async function openOwner({ db, asOwner, projectId }: Pick<LiveProject, "db" | "asOwner" | "projectId">) {
  const actor = { instanceId: "owners-login", actorId: "owner", kind: "human" } as const;
  const key = digest(actor).slice(7);
  await asOwner("insert into public.principals values (decode($1,'hex'),1,1) on conflict do nothing", [key]);
  await asOwner("insert into public.project_grants values (decode($1,'hex'),$2,1,1,1) on conflict do nothing", [
    key,
    projectId,
  ]);
  const ids = { principalScopeId: "owner", accountId: "owner", sessionId: "owner", clientId: "cli" };
  const owner = await db.resolveScope(
    { kind: "client", actor, origin: "human", verifiedOwnerChannel: true, channel: "cli", ...ids },
    projectId,
  );
  if (!owner.ok) expect.unreachable();
  return { context: owner.value, actor };
}

export async function citeOwner(
  project: Pick<LiveProject, "db" | "asOwner" | "projectId" | "provenance">,
  itemId: string,
  citationId: string,
  text: string,
) {
  const { provenance, projectId } = project;
  const { context, actor } = await openOwner(project);
  const source = { ...provenance(citationId, clean), sourceKind: "owner_verbatim" as const, producer: actor };
  const citation: unknown = {
    citationId,
    projectId,
    kind: "owner_verbatim",
    channel: "cli",
    text,
    textDigest: digestBytes(Buffer.from(text)),
    itemId,
    receivedAt: source.observedAt,
    actor,
    labels: clean,
    provenanceRef: citationId,
  };
  if (!validateCitation(citation)) expect.unreachable(JSON.stringify(validateCitation.errors));
  await recordCitation(context, { workflowId: citationId, effectSeq: 0 }, citation, source);
}

/** One item with a run that has a bound token and an open turn. */
export async function startRun(
  { projectId, context, asOwner }: Pick<LiveProject, "projectId" | "context" | "asOwner">,
  name: string,
  {
    assignment = name,
    item = name,
    traversal = name,
    expiresAt = later(),
    baseRevision,
    writing,
    startingChange,
    withCheckpoint = false,
    withQuestion = false,
    helper,
    closing,
    reviews,
    focus,
    research,
    diffDigest = digest("diff"),
    provider = "local",
    model = "model",
  }: {
    assignment?: string;
    item?: string;
    traversal?: string;
    expiresAt?: string;
    /** The commit under review, for a run that reviews. */
    reviews?: string;
    /** The task of this one of two reviewers. */
    focus?: "correctness" | "design";
    /** The kind of result, for a run that researches. It needs a base revision and gets no tools. */
    research?: "brief" | "report" | "triage" | "test";
    baseRevision?: string;
    writing?: string;
    startingChange?: NonNullable<LaunchContent["workspace"]>["start"];
    withCheckpoint?: boolean;
    withQuestion?: boolean;
    helper?: Extract<NonNullable<LaunchContent["delegation"]>, { variant: "helper" }>;
    closing?: Extract<NonNullable<LaunchContent["delegation"]>, { variant: "closing" }>;
    /** The change under review. */
    diffDigest?: Digest;
    provider?: string;
    model?: string;
  } = {},
) {
  const itemId = `item-${item}`;
  if (!validateItemId(itemId)) expect.unreachable();
  const traversalId = `traversal-${traversal}`;
  await asOwner(
    `insert into public.items_projection values ($1,$2,'task','running',0,'{"variant":"stable"}','manifest',$3,1,'origin')
     on conflict (project_id,item_id) do update set route=excluded.route`,
    [projectId, itemId, JSON.stringify([{ stageId: "build", traversalId }])],
  );
  const { assignmentId } = aLogicalTurn({ assignmentId: assignment });
  const { runId, attemptId } = aFence({ runId: `run-${name}`, attemptId: `${name}-first` });
  const start = { projectId, runId, variant: "new_attempt" } as const;
  const fence = await fenceAttempt(context, { ...start, attemptId, requestId: `${name}-first` }, testRunRules);
  const machineId = `machine-${name}`;
  const { snapshotRef } = await snapshot(context, name, machineId);
  const selectors = {
    projectId,
    itemId,
    assignmentId,
    traversalId,
    sessionId: `session-${name}`,
    provider,
    profileId: "profile",
    runtimeManifestRef: "runtime",
  };
  const component = (kind: string, family: string, version: string) => ({
    kind,
    family,
    version,
    digest: digest([kind, family]),
    sourceRevision: "source",
    provenanceRef: "provenance",
    contractRefs: [],
  });
  const tools = toolCatalogue.filter(({ name }) =>
    name === "pipeline_ask"
      ? withQuestion
      : name === "checkpoint"
        ? withCheckpoint
        : !research && served.includes(name),
  );
  const assembly: SessionAssembly = {
    ...selectors,
    runId,
    attemptId,
    machineId,
    itemManifestRef: "manifest",
    resolvedComponents: [
      ...["sandbox_image", "cli", "adapter"].map((kind) => component(kind, kind, "1")),
      ...tools.map((entry) => component("tool", entry.name, entry.version)),
    ],
    toolSchemaRefs: tools.flatMap((entry) => [entry.inputSchemaId, entry.outputSchemaId]).sort(),
    toolDigests: tools.map((entry) => digest(["tool", entry.name])).sort(),
    skillDigests: [],
    sandboxImageDigest: digest(["sandbox_image", "sandbox_image"]),
    cliDigest: digest(["cli", "cli"]),
    adapterDigest: digest(["adapter", "adapter"]),
    contractVersions: {},
    policyRevision: "policy",
    authorityCeilingRef: "ceiling",
    credentialProbeRef: "probe",
    credentialIsolationEvidenceRef: "isolated",
  };
  const content: LaunchContent = {
    model,
    effort: "high",
    sandboxImageDigest: assembly.sandboxImageDigest,
    skills: [],
    rules: "rules",
    ...(baseRevision && { workspace: { repository: "repo", baseRevision } }),
    ...(helper && { delegation: helper }),
    ...(closing && { delegation: closing }),
    ...(writing && {
      writer: true,
      workspace: { repository: "repo", baseRevision: writing, ...(startingChange && { start: startingChange }) },
    }),
    ...(research && { research: { kind: research, itemId, traversalId } }),
    ...(reviews !== undefined && {
      workspace: { repository: "repo", baseRevision: reviews },
      review: {
        baseRevision: "c".repeat(40),
        diffDigest,
        journalId: `journal-${"d".repeat(64)}`,
        ...(focus && { focus }),
      },
    }),
  };
  const request: AssemblyRequest = {
    ...selectors,
    fence,
    selectionRevision: 1,
    ...(helper && {
      delegation: { variant: helper.variant, parentRunId: helper.parentRunId, partIndex: helper.partIndex },
    }),
    ...(closing && { delegation: closing }),
    roleMode: research ? "code" : "default",
    purpose: "standard",
  };
  const data = { assembly, content, snapshotId: snapshotRef.id };
  const receipt = await recordAssembly(context, request, data);
  if ("refused" in receipt) expect.unreachable();
  const { assemblyDigest } = receipt;
  const issue = async (current = fence, expiry = later()) => {
    const token = randomBytes(32).toString("base64url");
    const tokenHash = digestBytes(Buffer.from(token));
    await bindRunToken(context, { projectId, fence: current, assemblyDigest, tokenHash }, expiry);
    return token;
  };
  const token = await issue(fence, expiresAt);
  const logicalTurn = await reserveTurn(
    context,
    { projectId, assignmentId, fence, requestId: `turn-${name}` },
    testRunRules,
  );
  const replace = () => {
    const next = aFence({ attemptId: `${name}-${randomUUID()}` }).attemptId;
    return fenceAttempt(context, { ...start, attemptId: next, requestId: next }, testRunRules);
  };
  const resume = (current: typeof fence) =>
    recordAssembly(context, { ...request, fence: current, resumeFromDigest: assemblyDigest }, data);
  return { itemId, assignmentId, runId, fence, receipt, assembly, content, token, issue, logicalTurn, replace, resume };
}

/** Complete a research turn with a stored artifact, as the checkpoint and run transition would. */
export async function sealResearch(
  project: LiveProject,
  result: {
    kind: "brief" | "direction" | "report" | "triage" | "test";
    itemId: string;
    runId: string;
    resultDigest: Digest;
    size: number;
  },
) {
  const { projectId, context, asOwner } = project;
  const { kind, itemId, runId, resultDigest, size } = result;
  const artifactId = `checkpoint-${runId}`;
  const labels = untrusted(runId);
  await recordActivity(
    context,
    { workflowId: artifactId, effectSeq: 1, operation: "save", input: {} },
    async (ops) => ({
      result: true,
      artifacts: [
        {
          artifactId,
          mediaKind: `research_${kind}`,
          digest: resultDigest,
          storageRef: resultDigest,
          size,
          labels,
          contexts: [{ kind: "item", id: itemId }],
          aggregate: { kind: "item", id: itemId },
          inputs: [],
          labelCursor: await ops.labelCursor(),
          provenance: project.provenance(artifactId, labels),
        },
      ],
    }),
  );
  await asOwner(
    "update public.turns set reserved=false,checkpoint_id=$3,command_digest=$4,checkpoint=$5 where project_id=$1 and run_id=$2",
    [projectId, runId, artifactId, Buffer.alloc(32), JSON.stringify({ resultDigest, disposition: { labels } })],
  );
  await asOwner(`update public.run_fences set run_state='{"tag":"completed"}' where project_id=$1 and run_id=$2`, [
    projectId,
    runId,
  ]);
  return { artifactId, labels };
}

function snapshot(context: ProjectContext, name: string, machineId: string) {
  return recordSnapshot(
    context,
    {
      workflowId: `settings-${name}`,
      effectSeq: 0,
      machineId,
      resolvedAt: now,
      labels: clean,
      provenanceRef: "settings",
    },
    { scope: { projectId: context.projectId }, applyPoint: "next_session" },
    resolveTestSettings,
  );
}
