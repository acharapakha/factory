import type { ActorRef, StagedDelegation } from "@acharapakha/factory-contracts";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { stagedMessageTransition } from "@acharapakha/factory-domain/channel";
import {
  countUnreadMail,
  type openRepositories,
  readRunAdmission,
  readRunEvidence,
  readRunState,
  recordCheckpoint,
  recordRunEvidence,
  StorageRefusal,
  stageDelegation,
  stageQuestion,
  TransactionError,
} from "@acharapakha/factory-platform-db";
import type { Admission, GatewayOptions } from "./api/tools.ts";
import { checkEvidence, deriveRecord, Refused, selectContext, selectEntries } from "./evidence.ts";

export interface GatewayStoreOptions {
  readonly db: Pick<ReturnType<typeof openRepositories>, "lookupRunToken" | "resolveScope">;
  /** The service identity that opens a project. The token decides which one. */
  readonly principal: ActorRef;
  /** The build named in every record. */
  readonly servingBuild: string;
  /** Takes one line for the owner's log when the database could not answer. Standard error without it. */
  readonly log?: (line: string) => void;
}

/**
 * Answers tool calls from PostgreSQL. Nothing is remembered between calls: each one looks up the token, its live
 * fence and the project's current policy again. When the database cannot answer, the call is refused.
 */
export function gatewayStore({
  db,
  principal,
  servingBuild,
  log = console.error,
}: GatewayStoreOptions): Pick<GatewayOptions, "admit" | "handlers"> {
  /** Only the kind of the failure is logged: its message can quote stored values. */
  function unavailable(error: unknown) {
    const kind =
      error instanceof TransactionError
        ? (error.driverCode ?? error.code)
        : error instanceof Error
          ? error.name
          : "unknown";
    log(`A tool call got POLICY_STORE_UNAVAILABLE. The kind of error: ${kind}`);
    return err("POLICY_STORE_UNAVAILABLE" as const);
  }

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
      if (
        error instanceof StorageRefusal &&
        (error.code === "attempt_superseded" ||
          error.code === "invalid_request" ||
          error.code === "IDEMPOTENCY_CONFLICT")
      )
        return err(error.code);
      return unavailable(error);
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
        const admission = await readRunAdmission(scope.value, { projectId, fence, assemblyDigest, tokenHash });
        if (!admission) return err("invalid_token");
        if (
          admission.assembly.resolvedComponents.some(
            ({ kind, family }) => kind === "tool" && (family === "delegate" || family === "pipeline_ask"),
          )
        ) {
          const turn = (await readRunState(scope.value, fence.runId))?.turn;
          if (turn && turn.logicalTurn.assignmentId === admission.assembly.assignmentId)
            return ok({ ...admission, logicalTurn: turn.logicalTurn });
        }
        return ok({
          ...admission,
          // The call reads this later, and answers with the code alone if it fails.
          checkpointTurn: async () => {
            try {
              return (await readRunState(scope.value, fence.runId))?.turn?.logicalTurn;
            } catch (error) {
              unavailable(error);
              throw error;
            }
          },
        });
      } catch (error) {
        if (error instanceof StorageRefusal)
          return err(error.code === "attempt_superseded" ? "invalid_token" : "access_denied");
        return unavailable(error);
      }
    },
    handlers: {
      checkpoint: (run, step) =>
        answer(async () => {
          if (!run.logicalTurn) throw new Refused("invalid_request");
          return recordCheckpoint(await scopeOf(run), run.logicalTurn, run.fence, step, checkEvidence);
        }),
      pipeline_ask: (run, question) =>
        answer(async () => {
          const { logicalTurn, fence } = run;
          if (!logicalTurn) throw new Refused("invalid_request");
          const scope = await scopeOf(run);
          await readRunEvidence(scope, fence, ({ labels }) => ({ labels, value: undefined }), checkEvidence);
          return stageQuestion(scope, { logicalTurn, fence }, question, { stagedMessageTransition });
        }),
      delegate: (run, plan) =>
        answer<StagedDelegation>(async () => {
          const { logicalTurn, fence } = run;
          if (!logicalTurn) throw new Refused("invalid_request");
          const scope = await scopeOf(run);
          await readRunEvidence(scope, fence, ({ labels }) => ({ labels, value: undefined }), checkEvidence);
          const { requestIdentity } = await stageDelegation(
            scope,
            { logicalTurn, fence },
            { plan, admissionRef: fence.attemptId },
            { stagedMessageTransition },
          );
          return {
            disposition: "staged",
            requestIdentity,
            next: "Commit any current changes and end your turn. A fresh writer run follows the decision and any helpers.",
          };
        }),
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
