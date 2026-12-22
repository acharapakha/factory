import type { ProblemCode } from "../common/ProblemCode.ts";

/**
 * One MCP tool as the catalogue declares it. Idempotency letters: R repeatable read, T turn-staged under a request identity, C scoped command and receipt, O logical operation key and step receipts, H host-allocated evidence identity and digest. Label letters: L inherited labels, D presentation check on stored data, F final destination rendering, reach check and approval. outageSafe admits the tool while the policy store is unreachable, so it requires a name on the closed outage list (record_evidence alone in this major), local reach only, no approval or rendering (no F), no stored content (no D), no staging, command or operation (only R or H) and no effect class, for a run audience (rule tool-outage-safe). A run tool is for runs alone, and a human or administrator tool is for humans alone (rule tool-audience); lease_force_release keeps the human audience and resource_register the administrator audience (rule tool-privileged).
 */
export interface ToolCatalogueEntry {
  name: string;
  version: string;
  inputSchemaId: string;
  outputSchemaId: string;
  owner: string;
  requiredScope: string;
  /**
   * @minItems 1
   */
  actors: ("human" | "client" | "run" | "connector" | "service" | "instance")[];
  audience: "run" | "human" | "administrator";
  /**
   * @minItems 1
   */
  idempotency: ("R" | "T" | "C" | "O" | "H")[];
  labels: ("L" | "D" | "F")[];
  /**
   * @minItems 1
   */
  reach: ("local" | "project_inert" | "project_active" | "outside")[];
  effects: string[];
  failures: ProblemCode[];
  outageSafe: boolean;
}
