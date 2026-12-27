import { type Citation, type Provenance, validateItemId } from "@acharapakha/factory-contracts";
import type { JsonValue } from "@acharapakha/factory-contracts/digest";
import type { ProjectContext } from "../bindings.ts";
import { instanceProject } from "../directory.ts";
import { byItem } from "../statements/citations.ts";
import { recordActivityWith, repository } from "./activity.ts";
import { appendQuote, checkedQuote } from "./citing.ts";

const activity = recordActivityWith((tx) => ({ append: appendQuote.bind(undefined, tx) }));
const scope = (ctx: ProjectContext) => (ctx.projectId === instanceProject ? "_instance" : ctx.projectId);

export async function recordCitation(
  ctx: ProjectContext,
  identity: { workflowId: string; effectSeq: number },
  value: Citation,
  source: Provenance,
) {
  const { actor, ownerChannel } = repository(ctx);
  const quote = checkedQuote({ citation: value, provenance: source }, { actor, ownerChannel, projectId: scope(ctx) });
  const { citationId } = quote.citation;
  const result = await activity(
    ctx,
    { ...identity, operation: "citation.record", input: { ...quote } as unknown as JsonValue },
    async ({ area, labelCursor }) => {
      await area.append(quote, await labelCursor());
      return { result: citationId };
    },
  );
  if (result !== citationId) throw new Error("Invalid stored citation identity");
  return result;
}

export async function listCitations(ctx: ProjectContext, itemId: string) {
  if (!validateItemId(itemId)) throw new Error("Invalid item");
  const rows = await repository(ctx).run((tx) => tx.query(byItem, itemId, true));
  if (rows.some((c) => c.projectId !== scope(ctx) || c.itemId !== itemId)) throw new Error("Invalid citation scope");
  return rows;
}
