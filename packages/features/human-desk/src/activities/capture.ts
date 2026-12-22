import type { Provenance } from "@acharapakha/factory-contracts";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import { type CiteInput, cite } from "@acharapakha/factory-domain/ledger";
import { type ProjectContext, recordCitation } from "@acharapakha/factory-platform-db";

export async function captureCitation(
  ctx: ProjectContext,
  activity: { workflowId: string; effectSeq: number },
  input: Omit<CiteInput, "textDigest">,
  provenance: Provenance,
) {
  const result = cite({ ...input, textDigest: digestBytes(Buffer.from(input.text)) });
  if (!result.ok) throw new Error(result.error.rule);
  return recordCitation(ctx, activity, result.value, provenance);
}
