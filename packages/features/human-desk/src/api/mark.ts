// Whether the change behind an approval is critical, as the gate stored it. Nothing here judges anew.
import { type ApprovalMark, validateCriticalMark } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { Reads } from "@acharapakha/factory-platform-db";
import type { StoredApproval } from "./card.ts";

export type Mark = Pick<ApprovalMark, "state" | "mark">;

/** Only the mark that the approval's own evidence names counts. Without one the answer is `unknown`. */
export async function markOf(
  read: Reads,
  { state, bundle, waiter }: Pick<StoredApproval, "state" | "bundle" | "waiter">,
): Promise<Mark> {
  const [record] = await read.shipRecords("assessment", state.scope.approvalId);
  const mark = typeof record === "object" && record !== null && "mark" in record ? record.mark : undefined;
  if (!validateCriticalMark(mark)) return { state: "unknown" };
  const { hits } = mark;
  const stored = digest({ hits: hits.map((hit) => ({ ...hit })) });
  const named = bundle?.items.filter(({ ref }) => ref.kind === "critical_mark") ?? [];
  if (named.length !== 1 || named[0]?.digest !== stored) return { state: "unknown" };
  // An older empty mark can predate the rule for owner input. It cannot authorize a program.
  if (!hits.length && (await read.ownerInput(waiter.itemId)).length) return { state: "unknown" };
  return { state: hits.length > 0 ? "critical" : "not_critical", mark };
}

/** Why the change is critical, in words. `quoted` keeps text from the change from passing for a line of the card. */
export function hitLines({ mark }: Mark, quoted: (text: string) => string): string[] {
  return (mark?.hits ?? []).flatMap(({ rule, reason, subjects, subjectCount }) => [
    rule === "changed_after_red_check" ? reason : `  ${rule}: ${reason}`,
    ...subjects.map((subject) => `    ${quoted(subject)}`),
    ...(subjectCount > subjects.length ? [`    and ${subjectCount - subjects.length} more`] : []),
  ]);
}
