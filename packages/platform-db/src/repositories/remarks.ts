import {
  type ItemId,
  validateCommandId,
  validateItemId,
  validateSubmitSteer,
  type WriterTalk,
} from "@acharapakha/factory-contracts";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import type { ProjectContext } from "../bindings.ts";
import * as sql from "../statements/remarks.ts";
import { shareFence } from "../statements/runs.ts";
import { repository } from "./activity.ts";
import { appendQuote, checkedQuote } from "./citing.ts";
import { labelCursor } from "./evidence.ts";
import { type CommandRequest, disposeCommand } from "./receipts.ts";
import { invalid } from "./refusal.ts";
import { fitsRemark, readConversation, thread } from "./talk.ts";

export async function writerTalk(ctx: ProjectContext, itemId: ItemId): Promise<WriterTalk | undefined> {
  const talk = await readConversation(ctx, itemId);
  if (!talk) return undefined;
  const { revision, runId } = talk;
  const entries = talk.entries
    .filter((r) => r.kind === "remark")
    .map(({ id, runId, text, state }) => ({ id, runId, text, state }));
  return { itemId, revision, entries, ...(runId && { runId }) };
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
    const prior = await thread(tx, itemId, actor.actorId);
    if (preconditions.expectedRevision !== prior.revision)
      return { variant: "declined", decline: { code: "stale_revision", recovery: { variant: "none" } } };
    if (!fitsRemark(prior, text))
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
    await tx.query(sql.post, projectId, id, itemId, prior.reviewedThrough + 1, runId, writer.assignmentId);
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
