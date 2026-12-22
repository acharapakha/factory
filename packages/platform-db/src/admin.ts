import type { ActorRef } from "@acharapakha/factory-contracts";
import { auditOutcome, auditReason } from "./directory.ts";
import { recordAudit } from "./statements.ts";
import { authorize, connect, isProject, type Options, principalKey, TransactionError, type Tx } from "./transaction.ts";

export type AuditReason = keyof typeof auditReason;

export function openAdmin(
  options: Options & {
    /** The policy decision for this read. Only `true` permits it. */
    readonly permit: (principal: ActorRef, reason: AuditReason, projects: readonly string[]) => Promise<boolean>;
  },
) {
  const { close, transact } = connect(options);
  return {
    close,

    /** Reads each named project in its own read-only transaction, after the intent is committed. */
    async auditedAdmin<T>(
      principal: ActorRef,
      reason: AuditReason,
      projects: readonly string[],
      fn: (tx: Tx, project: string) => Promise<T>,
    ): Promise<T[]> {
      const key = principalKey(principal);
      // Frozen, because the policy decision receives it and must not change what was checked.
      const targets = Object.freeze(Array.isArray(projects) ? [...new Set<string>(projects)].sort() : []);
      if (
        !key ||
        principal.kind !== "human" ||
        typeof reason !== "string" ||
        !Object.hasOwn(auditReason, reason) ||
        targets.length === 0 ||
        !targets.every(isProject) ||
        (await options.permit(principal, reason, targets)) !== true
      )
        throw new TransactionError("not_found");

      const authority = (target: string) => ({ principal: key, source: "operator", project: target }) as const;
      const correlation = crypto.randomUUID();
      const record = async (run: Tx["query"], outcome: number) => {
        await run(recordAudit, correlation, key, auditReason[reason], outcome, targets);
        return { readOnly: false };
      };
      await transact(
        "",
        async (run) => {
          for (const target of targets) await authorize(run, authority(target));
          return record(run, auditOutcome.intent);
        },
        async () => {},
      );
      const finish = (outcome: number) =>
        transact(
          "",
          (run) => record(run, outcome),
          async () => {},
        );

      const results: T[] = [];
      try {
        for (const target of targets) {
          results.push(
            await transact(
              target,
              async (run) => {
                await authorize(run, authority(target));
                return { readOnly: true };
              },
              (tx) => fn(tx, target),
            ),
          );
        }
      } catch (error) {
        // If this write fails too, the intent stays without an outcome and shows the read never completed.
        await finish(auditOutcome.failed).catch(() => {});
        throw error;
      }
      await finish(auditOutcome.completed);
      return results;
    },
  };
}
