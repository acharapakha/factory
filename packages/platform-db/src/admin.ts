import type { ActorRef } from "@acharapakha/factory-contracts";
import { auditOutcome, auditReason } from "./directory.ts";
import { authorize, connect, isProject, type Options, principalKey, TransactionError, type Tx } from "./transaction.ts";

export type AuditReason = keyof typeof auditReason;

export function openAdmin(
  options: Options & {
    /** The policy decision for this read. Only `true` permits it. */
    readonly permit: (principal: ActorRef, reason: AuditReason, projects: readonly string[]) => Promise<boolean>;
  },
) {
  const { close, machine, project } = connect(options);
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
      const record = (tx: Tx, outcome: number) =>
        tx.query(
          `insert into public.admin_audit
             (id,correlation_id,principal_id,action,reason,target_project_id,outcome,observed_at)
           select gen_random_uuid(),$1,decode($2,'hex'),1,$3,target,$4,clock_timestamp()
           from unnest($5::uuid[]) as target`,
          [correlation, key, auditReason[reason], outcome, targets],
        );
      await machine(async (tx) => {
        for (const target of targets) await authorize(tx.query, authority(target));
        await record(tx, auditOutcome.intent);
      });

      const results: T[] = [];
      try {
        for (const target of targets) {
          const bind = async (query: Tx["query"]) => {
            await authorize(query, authority(target));
            return { readOnly: true };
          };
          results.push(await project(target, bind, (tx) => fn(tx, target)));
        }
      } catch (error) {
        // If this write fails too, the intent stays without an outcome and shows the read never completed.
        await machine((tx) => record(tx, auditOutcome.failed)).catch(() => {});
        throw error;
      }
      await machine((tx) => record(tx, auditOutcome.completed));
      return results;
    },
  };
}
