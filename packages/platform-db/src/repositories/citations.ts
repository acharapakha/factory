import { isDeepStrictEqual } from "node:util";
import {
  type Citation,
  checkRules,
  type Provenance,
  validateCitation,
  validateContract,
  validateItemId,
} from "@acharapakha/factory-contracts";
import { digestBytes, type JsonValue } from "@acharapakha/factory-contracts/digest";
import type { ProjectContext } from "../bindings.ts";
import { instanceProject } from "../directory.ts";
import { byItem, saveCitation } from "../statements/citations.ts";
import { appendContent } from "../statements/evidence.ts";
import { recordActivityWith, repository } from "./activity.ts";

const activity = recordActivityWith((tx) => ({
  async append(c: Citation, provenance: Provenance, labelCursor: number) {
    const aggregate = c.itemId ? { kind: "item", id: c.itemId } : { kind: "citation", id: c.citationId };
    const node = {
      kind: "citation",
      id: c.citationId,
      digest: c.textDigest.slice(7),
      labels: c.labels,
      provenance,
      labelCursor,
      contexts: [aggregate],
      aggregate,
      inputs: [],
    };
    const [status] = await tx.query(appendContent, JSON.stringify(node));
    if (status !== "inserted" && status !== "replay") throw new Error("IDEMPOTENCY_CONFLICT");
    if (!(await tx.query(saveCitation, JSON.stringify(c)))[0]) throw new Error("IDEMPOTENCY_CONFLICT");
  },
}));
const scope = (ctx: ProjectContext) => (ctx.projectId === instanceProject ? "_instance" : ctx.projectId);

export async function recordCitation(
  ctx: ProjectContext,
  identity: { workflowId: string; effectSeq: number },
  value: Citation,
  source: Provenance,
) {
  const { actor, ownerChannel } = repository(ctx);
  const [citation, provenance] = structuredClone([value, source] as const);
  if (
    !validateCitation(citation) ||
    citation.projectId !== scope(ctx) ||
    !isDeepStrictEqual(actor, citation.actor) ||
    (citation.kind === "owner_verbatim" && ownerChannel !== citation.channel)
  )
    throw new Error("Invalid citation authority");
  if (
    checkRules(citation).length ||
    digestBytes(Buffer.from(citation.text)) !== citation.textDigest ||
    !validateContract("urn:factory:common:Provenance:1", provenance).ok ||
    provenance.provenanceId !== citation.provenanceRef ||
    !isDeepStrictEqual(provenance.producer, actor)
  )
    throw new Error("Invalid citation evidence");
  const result = await activity(
    ctx,
    { ...identity, operation: "citation.record", input: { citation, provenance } as unknown as JsonValue },
    async ({ area, labelCursor }) => {
      await area.append(citation, provenance, await labelCursor());
      return { result: citation.citationId };
    },
  );
  if (result !== citation.citationId) throw new Error("Invalid stored citation identity");
  return result;
}

export async function listCitations(ctx: ProjectContext, itemId: string) {
  if (!validateItemId(itemId)) throw new Error("Invalid item");
  const rows = await repository(ctx).run((tx) => tx.query(byItem, itemId));
  if (rows.some((c) => c.projectId !== scope(ctx) || c.itemId !== itemId)) throw new Error("Invalid citation scope");
  return rows;
}
