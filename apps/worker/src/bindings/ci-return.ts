import { isDeepStrictEqual } from "node:util";
import type { AutomaticReturnRequest } from "@acharapakha/factory-contracts";
import { digest, digestBytes } from "@acharapakha/factory-contracts/digest";
import { readFailedMerge } from "@acharapakha/factory-features/broker/activities";
import {
  declineAutomaticReturn,
  readAutomaticReturn,
  recordAutomaticReturn,
} from "@acharapakha/factory-features/human-desk/activities";
import { type CiReturns, lastJoin } from "@acharapakha/factory-features/ship/activities";
import { type ProjectContext, type Reads, readTogether } from "@acharapakha/factory-platform-db";
import { type CheckLogHost, readCheckLog } from "./check-log.ts";
import type { ShippingOptions, shipping } from "./shipping.ts";

interface Options extends Pick<ShippingOptions, "files" | "service" | "repository"> {
  context: ProjectContext;
  host: CheckLogHost;
}

export function ciReturns(
  { context, files, host, service, repository }: Options,
  writer: ReturnType<typeof shipping>["writer"],
  dependencies = { readTogether, readFailedMerge },
): CiReturns {
  // Read once before contacting the host and again on the desk's locked operation.
  async function denied(read: Reads, body: unknown, request: AutomaticReturnRequest) {
    const proof = dependencies.readFailedMerge(body, request);
    const { repo } = repository.place;
    if (
      !proof ||
      proof.repo.owner !== repo.owner ||
      proof.repo.name !== repo.name ||
      proof.baseBranch !== repository.baseRef ||
      proof.branch !== `factory/${request.itemId}`
    )
      return "ci_evidence_changed";
    const change = await writer(request, read);
    if (!change) return "ci_evidence_changed";
    // The failed commit is the writer's own, or a stored join made it of that one.
    const joined = await lastJoin(read, request);
    const { headRevision, baseRevision } = joined ?? change;
    if (
      headRevision !== proof.headRevision ||
      baseRevision !== proof.baseRevision ||
      (joined && joined.from !== change.headRevision)
    )
      return "ci_joined_head_unsupported";
    return { proof, assignmentId: change.assignmentId };
  }

  return {
    prior: (request) => readAutomaticReturn(context, request),
    decline: (request, reason) => declineAutomaticReturn(context, request, reason),
    async prepare(request) {
      const source = await dependencies.readTogether(context, async (read) =>
        denied(read, (await read.effect(request.operationId))?.body, request),
      );
      if (typeof source === "string") return source;
      const { proof, assignmentId } = source;
      const { repo, checks, baseRevision, headRevision, publicVisibility, observedAt } = proof;
      const provenanceId = digest(["check", request.operationId, request.dispatchAttemptId]);
      return {
        checks,
        async readLog() {
          const { headSha } = checks;
          // The merge queue tested its own commit on top of the previous entry.
          const baseSha = headSha === headRevision ? baseRevision : await host.firstParent?.(repo, headSha);
          if (!baseSha) throw new Error("The commit before the tested one can't be read now");
          return readCheckLog(host, { repo, checks, baseSha, headSha, publicVisibility, provenanceId });
        },
        async record({ extract, failed, passed, stepNumber, labels }, classification) {
          const bytes = Buffer.from(extract);
          const hash = digestBytes(bytes);
          const stored = await files.put(context.projectId, bytes, hash);
          if (!stored.ok) throw new Error(`The file store refused the finding: ${stored.error.kind}`);
          const finding = {
            assignmentId,
            classification,
            failed,
            ...(passed && { passed }),
            stepNumber,
            digest: hash,
            size: bytes.length,
            provenance: {
              provenanceId,
              sourceKind: "check",
              sourceObjectId: assignmentId,
              sourceRevision: headRevision,
              connectorInstanceId: repository.connectorInstanceId,
              producer: service,
              parentRefs: [],
              observedAt,
              labels,
            },
          };
          return recordAutomaticReturn(context, request, finding, async (read, body, input) => {
            const locked = await denied(read, body, input);
            if (locked === "ci_joined_head_unsupported") return locked;
            return isDeepStrictEqual(locked, source) ? proof : null;
          });
        },
      };
    },
  };
}
