// The mark that says whether a change is critical: what goes into it, and where the evidence names it.
import {
  type ApprovalEvidenceBundle,
  type CriticalMark,
  type GateAssessment,
  type Labels,
  validateCriticalMark,
  validateDigest,
  validateId,
} from "@acharapakha/factory-contracts";
import { type CriticalHit, criticalChange, criticalFindings, ruleOf } from "@acharapakha/factory-domain/policy";
import type { Reads } from "@acharapakha/factory-platform-db";
import { fingerprint, recordId } from "./identity.ts";
import type { AssessmentFacts, ShipSnapshot } from "./types.ts";

type Known = NonNullable<ShipSnapshot["critical"]>;
export type MarkInputs = { changes: CriticalHit[] } & Omit<Known, "files" | "paths" | "afterRed">;

/**
 * What the rules say about the files. Null when they did not see each file that the approval names. `oneWayPaths` are
 * those that the policy adds.
 */
export function markInputs(
  { files, paths, afterRed, ...known }: Known,
  named: readonly string[],
  oneWayPaths: readonly string[],
): MarkInputs | null {
  if (named.some((path) => !files.some((file) => file.path === path))) return null;
  return { ...known, changes: criticalChange(files, [...oneWayPaths, ...paths], afterRed) };
}

// Bind the citations and choices, never their words. Delivery does not settle a remark.
export function ownerFacts(input: ShipSnapshot["ownerInput"]): Pick<AssessmentFacts, "ownerInput" | "steers"> | null {
  if (!Array.isArray(input)) return null;
  const ownerInput: ShipSnapshot["ownerInput"] = [];
  for (const entry of input) {
    if (!validateId(entry?.id) || !validateDigest(entry.digest)) return null;
    const { kind, id, digest } = entry;
    if (kind === "remark") ownerInput.push({ kind, id, digest });
    else if (kind === "answer" && validateId(entry.askId) && validateId(entry.optionId))
      ownerInput.push({ kind, id, digest, askId: entry.askId, optionId: entry.optionId });
    else return null;
  }
  return {
    ownerInput,
    steers: {
      status: "present",
      steers: ownerInput.flatMap(({ kind, id }) =>
        kind === "remark" ? [{ steerId: id, citationRef: id, state: "open" as const }] : [],
      ),
    },
  };
}

/** `labels` are those of the evidence, which can be private although the change itself is not. */
export const markOf = (
  { changes, ...known }: MarkInputs,
  findings: GateAssessment["findings"],
  labels: Labels,
  ownerInput: ShipSnapshot["ownerInput"],
): CriticalMark => {
  const answered = ownerInput.flatMap((entry) => (entry.kind === "answer" ? [entry.askId] : []));
  const hits = [...changes, ...criticalFindings({ ...known, findings, labels, answered })];
  // The wire mark and its digest keep the original four fields.
  return { hits: hits.map(({ kind: _, ...hit }) => hit) };
};

const KIND = "critical_mark";
export const markEvidence = (
  mark: CriticalMark,
  { assessmentId, scope }: GateAssessment,
  labels: Labels,
): ApprovalEvidenceBundle["items"][number] => ({
  variant: "other",
  digest: fingerprint(mark),
  ref: {
    projectId: scope.projectId,
    kind: KIND,
    id: recordId([assessmentId, "mark"]),
    labels,
    schemaId: "urn:factory:ship:CriticalMark:1",
    provenanceRef: assessmentId,
  },
});

/**
 * Whether the owner said no to the approval before this one or took it back, also when that was some approvals ago.
 * Each mark carries that on, so one that isn't there or isn't the approval's own leaves it unknown from then on.
 * `returned` names the approvals whose change went back to be corrected. That is no refusal, and `sentBack` tells it.
 */
export async function takenBack(
  read: Pick<Reads, "approval" | "shipRecords">,
  approvalId: string | undefined,
  returned: readonly string[] = [],
): Promise<boolean | "unknown"> {
  if (approvalId === undefined) return false;
  const approval = await read.approval(approvalId);
  const state = approval?.state;
  if (
    (state?.tag === "denied" && !returned.includes(approvalId)) ||
    (state?.tag === "voided" && state.cause === "revoked")
  )
    return true;
  const [assessed] = await read.shipRecords("assessment", approvalId);
  const mark = typeof assessed === "object" && assessed !== null && "mark" in assessed ? assessed.mark : undefined;
  const [named, ...others] = approval?.bundle?.items.filter(({ ref }) => ref.kind === KIND) ?? [];
  if (!validateCriticalMark(mark) || others.length > 0 || named?.digest !== fingerprint(mark)) return "unknown";
  const had = (name: string) => mark.hits.some((hit) => ruleOf(hit) === name);
  return had("taken_back") || (had("earlier_answer_unknown") && "unknown");
}
