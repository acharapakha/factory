import { isDeepStrictEqual } from "node:util";
import * as C from "@acharapakha/factory-contracts";
import { digest, sortSet, verifyLaunchContent } from "@acharapakha/factory-contracts/digest";
import type { ProjectContext } from "../bindings.ts";
import * as sql from "../statements/assemblies.ts";
import * as releases from "../statements/releases.ts";
import type { StoredTurn } from "../statements/runs.ts";
import { runSnapshot, tokenAndPolicy } from "../statements/settings.ts";
import type { Tx } from "../transaction.ts";
import { repository } from "./activity.ts";
import { labelCursor, raise } from "./evidence.ts";
import { conflict, invalid, revoked, stale, superseded } from "./refusal.ts";
import { assertFence, bytes, execution, isLive, json, type LabelRules } from "./runs.ts";
import { checkedLayer } from "./settings.ts";

type Assembly = { assembly: C.SessionAssembly; content: C.LaunchContent; snapshotId: string };
function receiptFor(request: C.AssemblyRequest, { assembly: a, content, snapshotId }: Assembly): C.AssemblyReceipt {
  const { projectId, assignmentId, sessionId, provider, fence } = request;
  if (
    !C.validateId(snapshotId) ||
    !C.validateSessionAssembly(a) ||
    C.checkRules(a).length ||
    a.projectId !== projectId ||
    a.itemId !== request.itemId ||
    a.traversalId !== request.traversalId ||
    a.assignmentId !== assignmentId ||
    a.runId !== fence.runId ||
    a.sessionId !== sessionId ||
    a.provider !== provider ||
    a.profileId !== request.profileId ||
    a.runtimeManifestRef !== request.runtimeManifestRef ||
    (!request.resumeFromDigest && a.attemptId !== fence.attemptId) ||
    !C.validateLaunchContent(content) ||
    C.checkRules(content, { schemaId: "urn:factory:session:LaunchContent:1" }).length ||
    (content.research &&
      (content.research.itemId !== request.itemId ||
        content.research.traversalId !== request.traversalId ||
        request.roleMode !== "code" ||
        a.resolvedComponents.some((c) => c.kind === "tool" && c.family !== "checkpoint"))) ||
    content.sandboxImageDigest !== a.sandboxImageDigest ||
    !isDeepStrictEqual(sortSet(content.skills.map((s) => s.digest)), sortSet(a.skillDigests))
  )
    invalid("assembly");
  const assemblyDigest = digest(
    json({
      ...a,
      toolSchemaRefs: sortSet(a.toolSchemaRefs),
      skillDigests: sortSet(a.skillDigests),
      toolDigests: sortSet(a.toolDigests),
    }),
  );
  if (request.resumeFromDigest && request.resumeFromDigest !== assemblyDigest) conflict();
  return {
    projectId,
    assignmentId,
    sessionId,
    provider,
    ...fence,
    assemblyDigest,
    launchContentDigest: digest(json(content)),
    authorityCeilingRef: a.authorityCeilingRef,
  };
}

export async function recordAssembly(
  ctx: ProjectContext,
  input: C.AssemblyRequest,
  decision: Assembly | C.AssemblyRefusal,
) {
  const request = structuredClone(input);
  const data = structuredClone(decision);
  if (!C.validateAssemblyRequest(request) || request.projectId !== ctx.projectId) superseded();
  const { projectId, itemId, traversalId, assignmentId, fence, provider, sessionId } = request;
  return repository(ctx).run(async (tx) => {
    await assertFence(tx, fence, true);
    const [prior] = await tx.query(sql.result, ...execution(fence));
    const result = "refused" in data ? data : receiptFor(request, data);
    if (!C.validateAssemblyReceipt(result) && !C.validateAssemblyRefusal(result))
      throw new Error("Invalid assembly result");
    if (prior) {
      if (!isDeepStrictEqual(prior.request, request) || !isDeepStrictEqual(prior.result, result)) conflict();
      if ("assembly" in data && !isDeepStrictEqual((await tx.query(sql.session, sessionId))[0], data)) conflict();
      return prior.result;
    }
    if ("assembly" in data) {
      // A revocation takes this lock too, so none can come between this check and the write.
      await labelCursor(tx);
      const [release] = await tx.query(releases.release, null, request.runtimeManifestRef);
      if (release && release.reason !== null) revoked();
    }
    const [manifest] = await tx.query(sql.activeItem, itemId, traversalId);
    // A traversal the item has left never becomes active again. Another manifest needs a new selection.
    if (manifest === undefined) stale("STALE_TRAVERSAL");
    if ("assembly" in data && manifest !== data.assembly.itemManifestRef) stale("item manifest");
    const identity = [fence.runId, itemId, traversalId, assignmentId, provider] as const;
    await tx.query(sql.saveRun, projectId, ...identity);
    if (!(await tx.query(sql.matchingRun, ...identity))[0]) conflict();
    if ("assembly" in data && "assemblyDigest" in result) {
      // Stored with the launch, so no run sees the earlier change without its labels.
      const earlier = data.content.workspace?.earlier;
      if (earlier) await raise(tx, { kind: "run", id: fence.runId }, earlier.labels, "earlier_try");
      if (data.content.writer)
        for (const labels of await tx.query(sql.earlierRunLabels, itemId, assignmentId, fence.runId))
          await raise(tx, { kind: "run", id: fence.runId }, labels, "earlier_run");
      const { objections } = data.content;
      if (objections) await raise(tx, { kind: "run", id: fence.runId }, objections.labels, "earlier_review");
      if (request.resumeFromDigest) {
        const [original] = await tx.query(sql.session, sessionId);
        if (!original || !isDeepStrictEqual(original, data) || original.assembly.attemptId === fence.attemptId)
          conflict();
      } else if (
        !(
          await tx.query(
            sql.saveAssembly,
            projectId,
            sessionId,
            ...execution(fence),
            data.snapshotId,
            bytes(result.assemblyDigest),
            JSON.stringify(data.assembly),
            JSON.stringify(data.content),
            data.assembly.machineId,
          )
        )[0]
      )
        conflict();
    }
    await tx.query(
      sql.saveResult,
      projectId,
      ...execution(fence),
      "refused" in result ? null : sessionId,
      "refused" in result ? null : bytes(result.assemblyDigest),
      JSON.stringify(request),
      JSON.stringify(result),
    );
    return result;
  });
}

async function stored(tx: Tx, fence: C.Fence) {
  const [row] = await tx.query(sql.result, ...execution(fence));
  if (!row || "refused" in row.result) return undefined;
  const { result: receipt, request } = row;
  const [session] = await tx.query(sql.session, receipt.sessionId);
  const content = verifyLaunchContent(receipt, session?.content);
  if (!session || !content) conflict();
  return { receipt, request, content, assembly: session.assembly };
}
async function launch(tx: Tx, project: string, receipt: C.AssemblyReceipt) {
  if (!C.validateAssemblyReceipt(receipt) || receipt.projectId !== project) superseded();
  const { runId, generation, attemptId } = receipt;
  const fence = { runId, generation, attemptId };
  await assertFence(tx, fence);
  const found = await stored(tx, fence);
  if (!found || !isDeepStrictEqual(found.receipt, receipt)) conflict();
  return found;
}
/**
 * What the live fence was launched with. A resumed session keeps its first assembly, so `assembly.attemptId` here
 * names the current attempt. `receipt.assemblyDigest` stays the digest of the stored assembly.
 */
export async function readLaunchBinding(ctx: ProjectContext, input: C.Fence) {
  const fence = structuredClone(input);
  return repository(ctx).run(async (tx) => {
    await assertFence(tx, fence);
    return launchBinding(tx, fence);
  });
}
async function launchBinding(tx: Tx, fence: C.Fence) {
  const found = (await stored(tx, fence)) ?? invalid("the attempt has no assembly");
  return { ...found, assembly: { ...found.assembly, attemptId: fence.attemptId } };
}
/** The item a live attempt works on and the settings its session was built with. */
export async function readRunSettings(ctx: ProjectContext, input: C.Fence) {
  const fence = structuredClone(input);
  return repository(ctx).run(async (tx) => {
    await assertFence(tx, fence);
    const { assembly } = (await stored(tx, fence)) ?? invalid("the attempt has no assembly");
    const [snapshot] = await tx.query(runSnapshot, assembly.sessionId);
    if (!snapshot) throw new Error("Missing settings snapshot");
    return { itemId: assembly.itemId, values: snapshot.values };
  });
}
export function readLaunchContent(ctx: ProjectContext, receipt: C.AssemblyReceipt) {
  const input = structuredClone(receipt);
  return repository(ctx).run(async (tx) => (await launch(tx, ctx.projectId, input)).content);
}
export function bindRunToken(ctx: ProjectContext, input: C.BindRunTokenRequest, expiresAt: string) {
  const request = structuredClone(input);
  return repository(ctx).run(async (tx) => {
    if (!C.validateBindRunTokenRequest(request) || request.projectId !== ctx.projectId || !C.validateInstant(expiresAt))
      superseded();
    // The fence stays live after a clean end, and its lock keeps the run from ending before the bind.
    if ((await assertFence(tx, request.fence, true)).ended) superseded("the run has ended");
    const [outcome] = await tx.query(
      sql.bind,
      ...execution(request.fence),
      bytes(request.assemblyDigest),
      bytes(request.tokenHash),
      expiresAt,
    );
    if (outcome === "attempt_superseded") superseded();
    if (outcome !== "bound") conflict();
    if (request.earlierChangeResult) {
      const [saved] = await tx.query(
        sql.saveEarlierChange,
        ctx.projectId,
        ...execution(request.fence),
        JSON.stringify(request.earlierChangeResult),
      );
      if (!saved) conflict();
    }
    return request.fence;
  });
}
/** Changes nothing. A miss is `unbound`, so a host can ask again while the bind is in flight. */
export async function checkRunTokenBinding(
  ctx: ProjectContext,
  input: C.BindRunTokenRequest,
): Promise<"bound" | "unbound" | "attempt_superseded"> {
  const request = structuredClone(input);
  if (!C.validateBindRunTokenRequest(request) || request.projectId !== ctx.projectId) invalid("token binding");
  const { fence, tokenHash } = request;
  return repository(ctx).run(async (tx) => {
    const live = await isLive(tx, fence);
    if (!live) return "attempt_superseded";
    const [found] = await tx.query(sql.lookupToken, bytes(tokenHash));
    if (matches(found, request)) return "bound";
    // An ended run can't bind any more, also when its fence could not be stopped.
    return live.ended ? "attempt_superseded" : "unbound";
  });
}
function matches(found: sql.RunToken | undefined, { projectId, fence, assemblyDigest }: C.BindRunTokenRequest) {
  if (!found) return false;
  const { expiresAt: _, ...binding } = found;
  return isDeepStrictEqual(binding, { projectId, fence, assemblyDigest });
}

export function readRunAdmission(ctx: ProjectContext, input: C.BindRunTokenRequest) {
  const request = structuredClone(input);
  if (!C.validateBindRunTokenRequest(request) || request.projectId !== ctx.projectId) invalid("token binding");
  const { projectId, fence, assemblyDigest, tokenHash } = request;
  return repository(ctx).run(async (tx) => {
    await assertFence(tx, fence);
    // Refuse an expired token even when the policy read would block.
    const hash = bytes(tokenHash);
    if (!matches((await tx.query(sql.lookupToken, hash))[0], request)) return;
    const { assembly, receipt } = await launchBinding(tx, fence);
    if (receipt.assemblyDigest !== assemblyDigest) invalid("assembly digest");
    const [live] = await tx.query(tokenAndPolicy, hash, projectId);
    if (!live || !matches(live.token, request)) return;
    const layer = live.policy && checkedLayer({ layer: "project", subjectId: projectId }, live.policy);
    return { assembly, fence, hardDeny: layer?.values["policy.hard_deny"] ?? [] };
  });
}
export async function recordTranscript(
  ctx: ProjectContext,
  input: C.AssemblyReceipt,
  transcriptId: string,
  artifactRef: string,
  retainedUntil: string,
) {
  const receipt = structuredClone(input);
  if (!C.validateId(transcriptId) || !C.validateId(artifactRef) || !C.validateInstant(retainedUntil))
    invalid("transcript");
  return repository(ctx).run(async (tx) => {
    await launch(tx, ctx.projectId, receipt);
    const fields = [transcriptId, receipt.sessionId, artifactRef, retainedUntil] as const;
    if (
      !(await tx.query(sql.insertTranscript, ctx.projectId, ...fields))[0] &&
      !(await tx.query(sql.sameTranscript, ...fields))[0]
    )
      conflict();
    return transcriptId;
  });
}
/** A recovered turn can have no assembly of its own. The newest one in its lineage then names the workspace. */
async function newest(tx: Tx, lineage: C.Fence[]) {
  for (const fence of lineage.toReversed()) {
    const found = await stored(tx, fence);
    if (found) return found;
  }
  return invalid("the turn has no assembly");
}
/** Compare the turn's own summary even if a later writer raised the labels on this head. */
export async function assertSameSummary(tx: Tx, turn: StoredTurn, summary?: C.ChangeSummary) {
  const hash = summary ? digest(json(summary)) : null;
  if (!turn.committed) conflict();
  if (turn.committed.summaryDigest !== undefined) {
    if (turn.committed.summaryDigest !== hash) conflict();
  } else if (summary && hash && !turn.committed.outcome.restart) {
    // Older checkpoints shared the immutable digest of the head.
    const { request } = await newest(tx, turn.lineage);
    if (!(await tx.query(sql.sameSummary, request.itemId, summary.headRevision, bytes(hash)))[0]) conflict();
  }
}
function sameChange(stored: C.ChangeSummary, summary: C.ChangeSummary): boolean {
  return isDeepStrictEqual(
    { ...stored, checks: stored.checks },
    { ...summary, labels: stored.labels, checks: stored.checks },
  );
}

/** Only a checkpoint or stage final holding the label lock can add sources to an existing summary. */
export async function insertChangeSummary(
  tx: Tx,
  project: string,
  itemId: string,
  summary: C.ChangeSummary,
  pass?: LabelRules & { traversalId: string },
) {
  const hash = digest(json(summary));
  const fields = [itemId, summary.headRevision, bytes(hash)] as const;
  if ((await tx.query(sql.insertSummary, project, ...fields, JSON.stringify(summary)))[0]) return hash;
  if ((await tx.query(sql.sameSummary, ...fields))[0]) return hash;
  if (!pass) conflict();
  const [stored] = await tx.query(sql.summary, itemId, summary.headRevision);
  // A later run can hand in the same commit, and the same commands can then end differently. The first ones stay.
  if (!stored || !sameChange(stored, summary)) conflict();
  await raiseSummaryLabels(tx, itemId, pass.traversalId, stored, pass.joinLabels(stored.labels, summary.labels));
  return hash;
}

export async function raiseSummaryLabels(
  tx: Tx,
  itemId: string,
  traversalId: string,
  stored: C.ChangeSummary,
  labels: C.Labels,
) {
  const [raised] = await tx.query(
    sql.raiseSummaryLabels,
    itemId,
    stored.headRevision,
    traversalId,
    bytes(digest(json({ ...stored, labels }))),
    JSON.stringify(labels),
  );
  if (!raised) conflict();
}
/**
 * Part of the turn's commit, so work that was given up leaves no summary behind. It locks the item, so the caller
 * takes the label lock first.
 */
export async function saveChangeSummary(
  tx: Tx,
  project: string,
  lineage: C.Fence[],
  summary: C.ChangeSummary,
  rules: LabelRules,
  retained: boolean,
) {
  const { request, content } = await newest(tx, lineage);
  if (
    !content.workspace ||
    content.workspace.repository !== summary.repository ||
    content.workspace.baseRevision !== summary.baseRevision ||
    !(await tx.query(sql.summaryItem, request.itemId, request.traversalId))[0]
  )
    stale("STALE_BASE");
  let hash: C.Digest;
  if (retained) {
    // The change keeps its original evidence. The new checkpoint and handoff carry this turn's labels.
    const [stored] = await tx.query(sql.summary, request.itemId, summary.headRevision);
    if (!stored || !sameChange(stored, summary)) conflict();
    hash = digest(json(summary));
  } else {
    hash = await insertChangeSummary(tx, project, request.itemId, summary, {
      traversalId: request.traversalId,
      joinLabels: rules.joinLabels,
    });
  }
  const [first] = lineage;
  if (!first) invalid("the turn has no assembly");
  // The stage check finds the work of a run by its head. It counts only from the commit on.
  await tx.query(sql.saveHead, first.runId, summary.headRevision);
  return hash;
}
export async function readChangeSummary(ctx: ProjectContext, itemId: string, headRevision: string) {
  if (!C.validateItemId(itemId) || !C.validateId(headRevision)) invalid("summary identity");
  return repository(ctx).run(async (tx) => (await tx.query(sql.summary, itemId, headRevision))[0]);
}
