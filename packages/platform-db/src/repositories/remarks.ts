import {
  type ItemId,
  validateCommandId,
  validateItemId,
  validateSubmitSteer,
  type WriterTalk,
} from "@acharapakha/factory-contracts";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import type { ProjectContext } from "../bindings.ts";
import { item } from "../statements/items.ts";
import * as sql from "../statements/remarks.ts";
import { shareFence } from "../statements/runs.ts";
import { repository } from "./activity.ts";
import { appendQuote, checkedQuote } from "./citing.ts";
import { labelCursor } from "./evidence.ts";
import { type CommandRequest, disposeCommand } from "./receipts.ts";
import { invalid } from "./refusal.ts";

export function writerTalk(ctx: ProjectContext, itemId: ItemId) {
  const { owner, ownerChannel, snapshot } = repository(ctx);
  if (!owner || !ownerChannel) invalid("Owner login required");
  return snapshot(async (tx): Promise<WriterTalk | undefined> => {
    if (!(await tx.query(item, itemId))[0]) return undefined;
    const writers = await tx.query(sql.writer, itemId);
    const entries = await tx.query(sql.remarks, itemId);
    return {
      itemId,
      revision: String(entries.length),
      entries: [...entries],
      ...(writers.length === 1 && writers[0] && { runId: writers[0].runId }),
    };
  });
}

/** Post and checkpoint both hold the project label lock before checking what the other committed. */
export function postRemark(ctx: ProjectContext, input: CommandRequest) {
  const { actor, owner, ownerChannel: channel } = repository(ctx);
  const request = structuredClone(input);
  const { payload, preconditions, target: itemId, commandId } = request;
  if (
    !validateCommandId(commandId) ||
    !validateItemId(itemId) ||
    !owner ||
    !channel ||
    request.operationName !== "SubmitSteer" ||
    !validateSubmitSteer(payload) ||
    payload.variant !== "direct" ||
    payload.target.variant !== "run" ||
    payload.supersedes !== undefined ||
    !payload.text.trim() ||
    !preconditions ||
    typeof preconditions !== "object" ||
    !("expectedRevision" in preconditions)
  )
    invalid("Invalid remark");
  const {
    text,
    target: { runId },
  } = payload;
  const { projectId } = ctx;
  return disposeCommand(ctx, request, async (tx, id) => {
    await tx.query(shareFence, runId);
    const cursor = await labelCursor(tx);
    const [writer, ...others] = await tx.query(sql.writer, itemId);
    if (!writer || others.length || writer.runId !== runId)
      return {
        variant: "declined",
        decline: { code: "attempt_superseded", recovery: { variant: "ref", recoveryRef: "writer_finished" } },
      };
    const prior = await tx.query(sql.remarks, itemId);
    if (preconditions.expectedRevision !== String(prior.length))
      return { variant: "declined", decline: { code: "stale_revision", recovery: { variant: "none" } } };
    if (prior.length >= 32 || prior.reduce((n, r) => n + Buffer.byteLength(r.text), Buffer.byteLength(text)) > 65536)
      return {
        variant: "declined",
        decline: { code: "invalid_request", recovery: { variant: "ref", recoveryRef: "conversation_full" } },
      };
    const receivedAt = new Date().toISOString();
    const labels = { untrusted: false, sensitive: false, uSources: [], sSources: [] };
    const digest = digestBytes(Buffer.from(text));
    const quote = checkedQuote(
      {
        citation: {
          citationId: id,
          projectId,
          kind: "owner_verbatim",
          channel,
          text,
          textDigest: digest,
          itemId,
          commandId,
          receivedAt,
          actor,
          labels,
          provenanceRef: id,
        },
        provenance: {
          provenanceId: id,
          sourceKind: "owner_verbatim",
          producer: actor,
          parentRefs: [],
          observedAt: receivedAt,
          labels,
        },
      },
      { actor, ownerChannel: channel, projectId },
    );
    await appendQuote(tx, quote, cursor);
    await tx.query(sql.post, projectId, id, itemId, prior.length + 1, runId, writer.assignmentId);
    return {
      variant: "applied",
      resultingRef: {
        projectId,
        kind: "citation",
        id,
        digest,
        schemaId: "urn:factory:evidence:Citation:1",
        labels,
        provenanceRef: id,
      },
    };
  });
}
