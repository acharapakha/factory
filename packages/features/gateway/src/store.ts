import type { ActorRef } from "@acharapakha/factory-contracts";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import {
  checkRunTokenBinding,
  countUnreadMail,
  type openRepositories,
  readLaunchBinding,
  readRunEvidence,
  readSettingsLayer,
  recordRunEvidence,
  StorageRefusal,
} from "@acharapakha/factory-platform-db";
import type { Admission, GatewayOptions } from "./api/tools.ts";
import { checkEvidence, deriveRecord, Refused, selectContext, selectEntries } from "./evidence.ts";

export interface GatewayStoreOptions {
  readonly db: Pick<ReturnType<typeof openRepositories>, "lookupRunToken" | "resolveScope">;
  /** The service identity that opens a project. The token decides which one. */
  readonly principal: ActorRef;
  /** The build named in every record. */
  readonly servingBuild: string;
}

/**
 * Answers tool calls from PostgreSQL. Nothing is remembered between calls: each one looks up the token, its live
 * fence and the project's current policy again. When the database cannot answer, the call is refused.
 */
export function gatewayStore({
  db,
  principal,
  servingBuild,
}: GatewayStoreOptions): Pick<GatewayOptions, "admit" | "handlers"> {
  async function scopeOf({ assembly }: Admission) {
    const scope = await db.resolveScope(principal, assembly.projectId);
    if (!scope.ok) throw new Refused("access_denied");
    return scope.value;
  }

  /** Database messages can quote stored values, so a caller learns no more than a code. */
  async function answer<T>(work: () => Promise<T>) {
    try {
      return ok(await work());
    } catch (error) {
      if (error instanceof Refused) return err(error.code);
      if (error instanceof StorageRefusal && (error.code === "attempt_superseded" || error.code === "invalid_request"))
        return err(error.code);
      return err("POLICY_STORE_UNAVAILABLE" as const);
    }
  }

  return {
    async admit(tokenHash) {
      try {
        const token = await db.lookupRunToken(tokenHash);
        if (!token) return err("invalid_token");
        const { projectId, fence, assemblyDigest } = token;
        const scope = await db.resolveScope(principal, projectId);
        if (!scope.ok) return err("access_denied");
        const bound = await checkRunTokenBinding(scope.value, { projectId, fence, assemblyDigest, tokenHash });
        if (bound !== "bound") return err(bound === "unbound" ? "invalid_token" : bound);
        const { assembly, receipt } = await readLaunchBinding(scope.value, fence);
        if (receipt.assemblyDigest !== assemblyDigest) return err("access_denied");
        // The assembly already left out what was denied when it was made. This adds what was denied since.
        const layer = await readSettingsLayer(scope.value, { layer: "project", subjectId: projectId });
        return ok({ assembly, fence, hardDeny: layer?.values["policy.hard_deny"] ?? [] });
      } catch (error) {
        if (error instanceof StorageRefusal)
          return err(error.code === "attempt_superseded" ? "attempt_superseded" : "access_denied");
        return err("POLICY_STORE_UNAVAILABLE");
      }
    },
    handlers: {
      get_work_context: (run, input) =>
        answer(async () =>
          readRunEvidence(
            await scopeOf(run),
            run.fence,
            (evidence) => selectContext(evidence, run.assembly.projectId, input),
            checkEvidence,
          ),
        ),
      evidence_read: (run, input) =>
        answer(async () =>
          readRunEvidence(
            await scopeOf(run),
            run.fence,
            (evidence) => selectEntries(evidence, run.assembly.projectId, input),
            checkEvidence,
          ),
        ),
      record_evidence: (run, input) =>
        answer(async () =>
          recordRunEvidence(
            await scopeOf(run),
            run.fence,
            input,
            servingBuild,
            (evidence) => deriveRecord(evidence, run.assembly.projectId, input),
            checkEvidence,
          ),
        ),
      pipeline_read: (run) =>
        answer(async () => {
          // Messages can't be shown yet, and trying again won't help. An empty page is only true while there are none.
          if (await countUnreadMail(await scopeOf(run), run.fence, checkEvidence)) throw new Refused("invalid_request");
          return { items: [] };
        }),
    },
  };
}
