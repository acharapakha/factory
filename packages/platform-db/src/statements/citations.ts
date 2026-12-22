import { type Citation, checkRules, validateCitation } from "@acharapakha/factory-contracts";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import { declare } from "./declare.ts";

export const saveCitation = declare<[string], boolean>(
  "callback",
  "select public.append_citation($1) as saved",
  (row) => row.saved === true,
);
export const byItem = declare<[string], Citation>(
  "callback",
  "select body from public.visible_citations where item_id=$1 order by citation_id",
  ({ body }) => {
    if (!validateCitation(body) || checkRules(body).length || digestBytes(Buffer.from(body.text)) !== body.textDigest)
      throw new Error("Invalid stored citation");
    return body;
  },
);
