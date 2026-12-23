import { isDeepStrictEqual } from "node:util";
import * as C from "@acharapakha/factory-contracts";
import { digest, sortSet, verifyLaunchContent } from "@acharapakha/factory-contracts/digest";
import type { ProjectContext } from "../bindings.ts";
import * as sql from "../statements/assemblies.ts";
import type { Tx } from "../transaction.ts";
import { repository } from "./activity.ts";
import { assertFence, bytes, conflict, execution, json, superseded } from "./runs.ts";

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
    content.sandboxImageDigest !== a.sandboxImageDigest ||
    !isDeepStrictEqual(sortSet(content.skills.map((s) => s.digest)), sortSet(a.skillDigests))
  )
    throw new Error("Invalid assembly");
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
    const [manifest] = await tx.query(sql.activeItem, itemId, traversalId);
    if (manifest === undefined || ("assembly" in data && manifest !== data.assembly.itemManifestRef))
      throw new Error("STALE_TRAVERSAL");
    const identity = [fence.runId, itemId, traversalId, assignmentId, provider] as const;
    await tx.query(sql.saveRun, projectId, ...identity);
    if (!(await tx.query(sql.matchingRun, ...identity))[0]) conflict();
    if ("assembly" in data && "assemblyDigest" in result) {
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

async function launch(tx: Tx, project: string, receipt: C.AssemblyReceipt) {
  if (!C.validateAssemblyReceipt(receipt) || receipt.projectId !== project) superseded();
  const { runId, generation, attemptId } = receipt;
  const fence = { runId, generation, attemptId };
  await assertFence(tx, fence);
  const [row] = await tx.query(sql.result, ...execution(fence));
  if (!row || !isDeepStrictEqual(row.result, receipt)) conflict();
  const [stored] = await tx.query(sql.session, receipt.sessionId);
  const content = verifyLaunchContent(receipt, stored?.content);
  if (!content) conflict();
  return { content, request: row.request };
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
    const [outcome] = await tx.query(
      sql.bind,
      ...execution(request.fence),
      bytes(request.assemblyDigest),
      bytes(request.tokenHash),
      expiresAt,
    );
    if (outcome === "attempt_superseded") superseded();
    if (outcome !== "bound") conflict();
    return request.fence;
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
    throw new Error("Invalid transcript");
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
export async function recordChangeSummary(ctx: ProjectContext, input: C.AssemblyReceipt, value: C.ChangeSummary) {
  const receipt = structuredClone(input);
  const summary = structuredClone(value);
  if (!C.validateChangeSummary(summary) || C.checkRules(summary).length || !C.validateId(summary.headRevision))
    throw new Error("Invalid change summary");
  return repository(ctx).run(async (tx) => {
    const { request, content } = await launch(tx, ctx.projectId, receipt);
    if (
      !content.workspace ||
      content.workspace.repository !== summary.repository ||
      content.workspace.baseRevision !== summary.baseRevision ||
      (await tx.query(sql.activeItem, request.itemId, request.traversalId))[0] === undefined
    )
      throw new Error("STALE_BASE");
    const hash = digest(json(summary));
    const fields = [request.itemId, summary.headRevision, bytes(hash)] as const;
    if (
      !(await tx.query(sql.insertSummary, ctx.projectId, ...fields, JSON.stringify(summary)))[0] &&
      !(await tx.query(sql.sameSummary, ...fields))[0]
    )
      conflict();
    await tx.query(sql.saveHead, receipt.runId, summary.headRevision);
    return hash;
  });
}
export async function readChangeSummary(ctx: ProjectContext, itemId: string, headRevision: string) {
  if (!C.validateItemId(itemId) || !C.validateId(headRevision)) throw new Error("Invalid summary identity");
  return repository(ctx).run(async (tx) => (await tx.query(sql.summary, itemId, headRevision))[0]);
}
