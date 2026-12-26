import { isDeepStrictEqual } from "node:util";
import {
  type ActorRef,
  type Citation,
  checkRules,
  type Provenance,
  validateCitation,
  validateContract,
} from "@acharapakha/factory-contracts";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import { saveCitation } from "../statements/citations.ts";
import { appendContent } from "../statements/evidence.ts";
import type { Tx } from "../transaction.ts";

/** Somebody's exact words, and where they come from. */
export interface Quote {
  readonly citation: Citation;
  readonly provenance: Provenance;
}

/** The quote, if this caller may store it as their own words in this project. */
export function checkedQuote(
  { citation: value, provenance: source }: Quote,
  by: { readonly actor: ActorRef; readonly ownerChannel?: string | undefined; readonly projectId: string },
): Quote {
  const [citation, provenance] = structuredClone([value, source] as const);
  if (
    !validateCitation(citation) ||
    citation.projectId !== by.projectId ||
    !isDeepStrictEqual(by.actor, citation.actor) ||
    (citation.kind === "owner_verbatim" && by.ownerChannel !== citation.channel)
  )
    throw new Error("Invalid citation authority");
  if (
    checkRules(citation).length ||
    digestBytes(Buffer.from(citation.text)) !== citation.textDigest ||
    !validateContract("urn:factory:common:Provenance:1", provenance).ok ||
    provenance.provenanceId !== citation.provenanceRef ||
    !isDeepStrictEqual(provenance.producer, by.actor)
  )
    throw new Error("Invalid citation evidence");
  return { citation, provenance };
}

/** Stores a checked quote within a transaction that already runs. */
export async function appendQuote(tx: Tx, { citation: c, provenance }: Quote, labelCursor: number) {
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
}
