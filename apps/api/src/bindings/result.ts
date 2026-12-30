import {
  type Digest,
  type ItemId,
  type ProjectId,
  type ResearchResult,
  validateItemId,
  validateSubmitDirection,
} from "@acharapakha/factory-contracts";
import { readResearchResult, readStageResult } from "@acharapakha/factory-contracts/digest";
import { type ProjectContext, readTogether, replayCommand, submitDirection } from "@acharapakha/factory-platform-db";
import type { ArtifactStore } from "@acharapakha/factory-ports/artifact-store";
import {
  commandRequest,
  openForOwner,
  openForOwnerOrChat,
  type Repositories,
  readCommand,
  storeCommand,
} from "./commands.ts";
import { type Binding, type Handler, OperationProblem } from "./http.ts";

export async function verifiedResult(
  file: Awaited<ReturnType<ArtifactStore["get"]>> | undefined,
  projectId: ProjectId,
  itemId: ItemId,
  { resultDigest, runId, traversalId }: { resultDigest: Digest; runId: string; traversalId: string },
  cleanResult: Parameters<Handler>[5],
) {
  const result = file?.ok && readResearchResult(file.value, resultDigest);
  if (
    result &&
    result.projectId === projectId &&
    result.itemId === itemId &&
    result.runId === runId &&
    result.traversalId === traversalId &&
    (await cleanResult?.(result))
  )
    return result;
}

export function resultBindings(
  db: Repositories,
  files: Pick<ArtifactStore, "get"> | undefined,
  servingBuild = "api",
): readonly Binding[] {
  const get =
    (mode: "legacy" | "research"): Handler =>
    async (caller, _input, { projectId, id }, _stepUp, _check, cleanResult) => {
      const context = await openForOwnerOrChat(db, caller, projectId);
      if (!context || !validateItemId(id)) return undefined;
      return read(context, id, cleanResult, mode);
    };
  async function read(
    context: ProjectContext,
    id: ItemId,
    cleanResult: Parameters<Handler>[5],
    mode: "legacy" | "research" | "direction",
  ): Promise<ResearchResult | undefined> {
    const legacy = mode === "legacy";
    const scope = { projectId: context.projectId, itemId: id };
    const snapshot = await readTogether(context, async (read) => {
      const item = await read.item(id);
      if (!item) return (await read.intake(id)) ? null : undefined;
      // A stage that writes or reviews stores a result too, so the route decides.
      const stageId = item.route.at(-1)?.stageId;
      const reviewingReport = stageId === "review" && item.route.at(-2)?.stageId === "investigate";
      if (stageId !== "investigate" && !(item.workType === "research" && (stageId === "brief" || reviewingReport)))
        return null;
      const stored = await read.researchBrief(id);
      if (!stored || stored.mediaKind === "research_direction") return null;
      const active =
        !legacy && item.status === "running" && item.route.at(-1)?.stageId === "brief" && !(await read.direction(id));
      return { stored, ...(active && { expectedRevision: String(item.revision) }) };
    });
    if (snapshot === undefined) return undefined;
    if (!snapshot) return { ...scope, result: { variant: "none" } };
    const {
      stored: { resultDigest, labels },
      expectedRevision,
    } = snapshot;
    const file = await files?.get(context.projectId, resultDigest);
    if (mode === "direction" && (!file || (!file.ok && file.error.kind === "io")))
      throw new OperationProblem("POLICY_STORE_UNAVAILABLE");
    if (file?.ok && readStageResult(file.value, resultDigest)?.kind === "direction")
      return { ...scope, result: { variant: "none" } };
    const result = await verifiedResult(file, context.projectId, id, snapshot.stored, cleanResult);
    if (!result) return { ...scope, result: { variant: "unavailable" } };
    if (legacy && result.kind === "report") return { ...scope, result: { variant: "none" } };
    return {
      ...scope,
      result:
        result.kind === "report"
          ? { variant: "report", resultDigest, labels, report: result }
          : {
              variant: "brief",
              resultDigest,
              labels,
              brief: result,
              ...(expectedRevision && { expectedRevision }),
            },
    };
  }
  return [
    ["GetResult", get("legacy")],
    ["GetResearchResult", get("research")],
    [
      "SubmitDirection",
      async (caller, input, { projectId, id }, _stepUp, check, cleanResult) => {
        const context = await openForOwner(db, caller, projectId);
        if (!context || !validateItemId(id)) return undefined;
        await check?.();
        const command = readCommand(input);
        const { payload, expectedRevision } = command;
        if (!validateSubmitDirection(payload) || !expectedRevision) throw new OperationProblem("invalid_request");
        const request = commandRequest("SubmitDirection", id, command, { ...payload }, servingBuild);
        const earlier = await storeCommand(replayCommand(context, request).then((receipt) => receipt ?? null));
        if (earlier) return earlier;
        const data = payload.choice === "decline" ? undefined : await read(context, id, cleanResult, "direction");
        const choices =
          data?.result.variant === "brief" && data.result.resultDigest === payload.resultDigest
            ? data.result.brief.body.directions.length
            : 0;
        return storeCommand(submitDirection(context, request, choices));
      },
    ],
  ];
}
