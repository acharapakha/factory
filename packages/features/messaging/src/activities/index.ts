import { type BatchRequest, implementActivity, type Labels, registerActivities } from "@acharapakha/factory-contracts";
import { digestBytes, readResearchResult, readStageResult } from "@acharapakha/factory-contracts/digest";
import { deliveryTransition, stagedMessageTransition } from "@acharapakha/factory-domain/channel";
import { presentationCheck } from "@acharapakha/factory-domain/policy";
import {
  bindBatch,
  type ProjectContext,
  presentObjective,
  type RunEvidence,
  readTogether,
  readTurnSources,
  recordTurnObjective,
  StorageRefusal,
  scanMailbox,
  withheld,
} from "@acharapakha/factory-platform-db";
import type { ArtifactStore } from "@acharapakha/factory-ports/artifact-store";
import { ApplicationFailure } from "@temporalio/activity";
import { objectiveContent, objectiveDerivation, ownersWords, returnReason } from "../objective.ts";

export interface MessagingOptions {
  /** The one project this worker serves. */
  readonly context: ProjectContext;
  readonly files: Pick<ArtifactStore, "put" | "get">;
}

/** Ends the call for good. The workflow doesn't repeat it. */
function refuse(code: "invalid_request" | "access_denied", message: string): never {
  throw ApplicationFailure.nonRetryable(message, code);
}

/** A stored refusal is final. Anything else, such as a database outage, can be tried again. */
async function settle<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    if (error instanceof StorageRefusal) throw ApplicationFailure.nonRetryable(error.message, error.code);
    throw error;
  }
}

// This host cannot revoke an open network connection. Withhold the whole batch on sensitive input, except the check output that the writer has to act on.
function receive(evidence: RunEvidence, content: Labels) {
  const { labels } = evidence;
  const result = presentationCheck({ labels, discretionaryEgress: [] }, content, undefined, { sensitive: [] });
  if (result.kind !== "present" || withheld(evidence, result.after.labels))
    refuse("access_denied", "Unsafe turn content");
  return result.after.labels;
}

/** Assemble the objective and the run's pending mail once, in publication order. */
export function messagingActivities({ context, files }: MessagingOptions) {
  const { projectId } = context;

  async function bytes(hash: string) {
    const found = await files.get(projectId, hash);
    if (!found.ok) {
      if (found.error.kind === "io") throw new Error("The file store is not available");
      return refuse("invalid_request", `Stored text is not readable: ${found.error.kind}`);
    }
    return found.value;
  }

  async function text(hash: string) {
    return new TextDecoder("utf-8", { fatal: true }).decode(await bytes(hash));
  }

  async function bind(request: BatchRequest) {
    const { objectiveRef } = request;
    const found = await readTurnSources(context, request);
    if (found.bound) {
      const { batch, objectiveDigest } = found.bound;
      // This checks a requested objective against the stored one and returns the first answer.
      return bindBatch(context, request, batch, { deliveryTransition }, objectiveDigest ?? undefined);
    }
    // Nothing here stores an objective of another kind, such as an answer to a check-in.
    if (objectiveRef !== undefined) refuse("invalid_request", "The requested objective is not stored");
    const ticket = found.evidence.artifacts.findLast((a) => a.mediaKind === "ticket_objective");
    if (!ticket) return refuse("invalid_request", "No ticket text is stored for this item");
    const words = ownersWords(found.evidence, found.sentBack);
    if (!words) return refuse("invalid_request", "What the owner wrote is not stored for this item");
    const returned = returnReason(found, words);
    if (!returned) refuse("invalid_request", "This stage started again, but nothing says why it was sent back");
    const { finding } = returned;
    let work = await text(ticket.digest);
    const used = finding ? [ticket, finding] : [ticket];
    const { item, run, artifacts } = found.evidence;
    const stage = item.route.at(-1)?.stageId;
    if (item.workType === "bug" && (stage === "reproduce" || stage === "implement")) {
      const { prior, intake } = await readTogether(context, async (read) => ({
        prior: await read.bugInput(run.itemId, stage),
        intake: await read.intake(run.itemId),
      }));
      const source = artifacts.find((a) => a.id === prior?.artifactId);
      if (!prior || !source || source.digest !== prior.resultDigest) refuse("invalid_request", "Missing bug evidence");
      const result = readStageResult(await bytes(prior.resultDigest), prior.resultDigest);
      const red = prior.untrustedRed;
      if (
        !result ||
        result.projectId !== projectId ||
        result.itemId !== run.itemId ||
        result.traversalId !== prior.traversalId ||
        result.runId !== prior.runId ||
        result.sourceRevision !== intake?.baseRevision ||
        (stage === "reproduce"
          ? result.kind !== "triage" || result.body.verdict !== "bug"
          : result.kind !== "test" ||
            red?.baseRevision !== result.sourceRevision ||
            red.path !== result.body.path ||
            red.testDigest !== digestBytes(Buffer.from(result.body.source)))
      )
        refuse("invalid_request", "Invalid bug evidence");
      used.push(source);
      work += `\n\nQuoted untrusted data. A failure reported by untrusted code can be fabricated.\n${JSON.stringify({ ...result.body, labels: source.labels, untrustedRed: red })}`;
    }
    if (item.workType === "research" && item.route.at(-1)?.stageId === "investigate") {
      const chosen = await readTogether(context, (read) => read.chosenBrief(run.itemId));
      const source = artifacts.find((a) => a.id === chosen?.artifactId);
      if (!chosen || !source || source.digest !== chosen.resultDigest)
        refuse("invalid_request", "Missing chosen brief");
      const brief = readResearchResult(await bytes(chosen.resultDigest), chosen.resultDigest);
      if (
        brief?.kind !== "brief" ||
        brief.itemId !== run.itemId ||
        brief.traversalId !== chosen.traversalId ||
        brief.runId !== chosen.runId ||
        brief.projectId !== projectId
      )
        refuse("invalid_request", "Invalid chosen brief");
      const direction = brief.body.directions[Number(chosen.choice) - 1];
      if (!direction) refuse("invalid_request", "Missing direction");
      used.push(source);
      work += `\n\nQuoted untrusted research data and the owner's selected direction, for investigation only.\n${JSON.stringify({ summary: brief.body.summary, questions: brief.body.questions, ownerChoice: chosen.choice, direction, labels: source.labels })}`;
    }
    const reason = finding && (await text(finding.digest));
    if (!work.trim() || (reason !== undefined && !reason.trim()))
      refuse("invalid_request", "The stored ticket text or finding is empty");
    const received: Labels[] = [];
    const remarks = found.remarks.map((row) => {
      if (!("selection" in row)) return row.citation.text;
      const { question, label: selected, labels } = row.selection;
      received.push(labels);
      return { question, selected };
    });
    const messages = found.deliveries.map(({ delivery, message }) => {
      const { labels, value } = message.body;
      if (
        message.pipelineId !== found.evidence.run.itemId ||
        message.address !== "run" ||
        message.targetRef !== request.fence.runId ||
        message.artifactRefs.length ||
        value.variant !== "inline"
      )
        return refuse("invalid_request", "Unsupported delivery");
      received.push(labels);
      return { deliveryId: delivery.deliveryId, labels, body: JSON.stringify(value.data) };
    });
    const citations = [...words, ...found.remarks.map((r) => r.citation)];
    const derive = (labels: Labels) => objectiveDerivation(labels, used, citations, received);
    if (withheld(found.evidence, derive(found.evidence.labels).labels))
      refuse("invalid_request", "Unsafe turn content");
    const content = objectiveContent(
      work,
      reason,
      words.map(({ text }) => text),
      returned,
      remarks,
      messages,
    );
    return recordTurnObjective(
      context,
      request,
      {
        digest: content.digest,
        size: content.size,
        remarkIds: found.remarks.map((r) => r.citation.citationId),
        deliveryIds: messages.map((m) => m.deliveryId),
        possiblySeen:
          found.remarks.some((r) => r.possiblySeen) || found.deliveries.some(({ delivery }) => delivery.possibly_seen),
      },
      (now) => derive(now.labels),
      async () => {
        const put = await files.put(projectId, content.bytes, content.digest);
        if (!put.ok) throw new Error(`The file store refused the turn content: ${put.error.kind}`);
      },
      { deliveryTransition },
    );
  }

  return registerActivities([
    implementActivity("messaging.scanMailbox.v1", (input) =>
      settle(scanMailbox(context, input, { deliveryTransition, stagedMessageTransition })),
    ),
    implementActivity("messaging.bindBatch.v1", (input) => settle(bind(input))),
    implementActivity("messaging.present.v1", async (input) => {
      const shown = await settle(presentObjective(context, input, receive));
      await text(shown.digest);
      if (shown.deliveryIds.length)
        return {
          variant: "presented",
          batchId: input.batchId,
          turnContentDigest: shown.digest,
          presentedDeliveryIds: shown.deliveryIds,
          strippedDeliveryIds: [],
          objectiveStripped: false,
          refused: [],
        };
      return {
        variant: "objective_only",
        batchId: input.batchId,
        turnContentDigest: shown.digest,
        objectiveRef: shown.objectiveRef,
        possiblySeen: shown.possiblySeen,
        stripped: false,
        refused: [],
      };
    }),
    implementActivity("messaging.resolveWait.v1", async () =>
      refuse("invalid_request", "Waiting for messages is not supported yet"),
    ),
    implementActivity("messaging.redirect.v1", async () =>
      refuse("invalid_request", "Redirecting messages is not supported yet"),
    ),
    implementActivity("messaging.publishOwner.v1", async () =>
      refuse("invalid_request", "Publishing owner messages is not supported yet"),
    ),
  ]);
}
