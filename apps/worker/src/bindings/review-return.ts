import { isDeepStrictEqual } from "node:util";
import type { ReviewReturn, ReviewReturnRequest } from "@acharapakha/factory-contracts";
import { digest, digestBytes } from "@acharapakha/factory-contracts/digest";
import {
  declineReviewReturn,
  readReviewReturn,
  recordReviewReturn,
} from "@acharapakha/factory-features/human-desk/activities";
import { joinsOf, lastJoin, type ReviewReturns } from "@acharapakha/factory-features/ship/activities";
import { type ProjectContext, type Reads, readTogether } from "@acharapakha/factory-platform-db";
import { cleanFinding, type ShippingOptions, type shipping } from "./shipping.ts";

interface Options extends Pick<ShippingOptions, "files" | "service" | "scanner" | "accountEmails"> {
  context: ProjectContext;
}

function answer(saved: Awaited<ReturnType<typeof recordReviewReturn>>): ReviewReturn {
  return saved.variant === "ineligible" ? { variant: "not_needed" } : saved;
}

export function reviewReturns(
  { context, files, service, scanner, accountEmails }: Options,
  writer: ReturnType<typeof shipping>["writer"],
): ReviewReturns {
  async function source(read: Reads, request: ReviewReturnRequest) {
    const { itemId, stageId, traversalId } = request;
    const item = await read.item(itemId);
    const current = item?.route.at(-1);
    const previous = item?.route.at(-2);
    if (
      item?.status !== "running" ||
      current?.stageId !== stageId ||
      current.traversalId !== traversalId ||
      previous?.stageId !== "review"
    )
      return null;
    const review = await read.review(itemId);
    if (review?.traversalId !== previous.traversalId || review.phase !== "completed" || !review.answer) return null;
    const change = await writer(request, read);
    if (!change) return null;
    // The target may have moved again since the review. Bind the words to the reviewed diff
    // and the return to the assessment, checking that both still belong to this writer.
    const joined = await lastJoin(read, request);
    if (joined && joined.from !== change.headRevision) return null;
    const assessed = joined ? await read.changeSummary(itemId, joined.headRevision) : change;
    if (!assessed) return null;
    if (review.headRevision === change.headRevision) return { change, review, assessed };
    if (!joined) return null;
    const reviewed = (await joinsOf(read, itemId)).find(
      (j) => j.from === change.headRevision && j.headRevision === review.headRevision,
    );
    const summary = reviewed && (await read.changeSummary(itemId, reviewed.headRevision));
    return summary ? { change: { ...change, ...summary }, review, assessed } : null;
  }

  return {
    async prior(request) {
      const prior = await readReviewReturn(context, request);
      return prior && answer(prior);
    },
    decline: async (request) => answer(await declineReviewReturn(context, request)),
    async prepare(request) {
      const found = await readTogether(context, async (read) => {
        const [assessment] = await read.shipRecords("assessment", request.approvalId);
        if (
          !assessment ||
          typeof assessment !== "object" ||
          !("mayReturn" in assessment) ||
          assessment.mayReturn !== true ||
          (await read.approval(request.approvalId))
        )
          return null;
        return source(read, request);
      });
      if (!found) return null;
      const {
        change: { assignmentId, headRevision, diffDigest },
        review,
        assessed,
      } = found;
      return {
        headRevision,
        diffDigest,
        answer: review.answer,
        async record(text) {
          const bytes = Buffer.from(text);
          if (!(await cleanFinding(bytes, accountEmails, scanner))) return null;
          const hash = digestBytes(bytes);
          const stored = await files.put(context.projectId, bytes, hash);
          if (!stored.ok) throw new Error(`The file store refused the finding: ${stored.error.kind}`);
          const provenanceId = digest(["review", request.itemId, request.traversalId, review.runId]);
          const finding = {
            assignmentId,
            headRevision: assessed.headRevision,
            diffDigest: assessed.diffDigest,
            digest: hash,
            size: bytes.length,
            provenance: {
              provenanceId,
              sourceKind: "review",
              sourceObjectId: assignmentId,
              sourceRevision: headRevision,
              producer: service,
              parentRefs: [],
              observedAt: new Date().toISOString(),
              labels: { untrusted: true, sensitive: false, uSources: [provenanceId], sSources: [] },
            },
          };
          return answer(
            await recordReviewReturn(context, request, finding, async (read, input) =>
              isDeepStrictEqual(await source(read, input), found) ? review.runId : null,
            ),
          );
        },
      };
    },
  };
}
