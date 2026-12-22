// Work-type validation, structural shape only: the stage graph refers only to stages it declares, and
// nothing is declared twice. The full definition format and its rules come later.

import type { Id } from "@acharapakha/factory-contracts";
import { err, ok, type Result } from "@acharapakha/factory-kernel";

export interface WorkTypeDefinition {
  readonly typeId: Id;
  readonly version: number;
  readonly initialStage: Id;
  readonly stages: readonly { readonly id: Id }[];
  readonly edges: readonly { readonly from: Id; readonly to: Id }[];
  /** Each must have committed evidence before an item of this type may be delivered. */
  readonly requiredOutputs: readonly string[];
}

declare const valid: unique symbol;

/** A definition `validateWorkType` accepted; only that function makes one. */
export type ValidWorkType = WorkTypeDefinition & { readonly [valid]: true };

export type DefinitionError =
  | { readonly error: "no_stages" }
  | { readonly error: "duplicate_stage"; readonly stageId: Id }
  | { readonly error: "unknown_initial_stage"; readonly stageId: Id }
  | {
      readonly error: "unknown_edge_stage";
      readonly edgeIndex: number;
      readonly end: "from" | "to";
      readonly stageId: Id;
    }
  | { readonly error: "duplicate_required_output"; readonly output: string };

/** Each value that occurs more than once, once, in order of its second occurrence. */
function duplicates(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const v of values) (seen.has(v) ? repeated : seen).add(v);
  return [...repeated];
}

/** Every structural error of the definition, not only the first. */
export function validateWorkType(definition: WorkTypeDefinition): Result<ValidWorkType, readonly DefinitionError[]> {
  const errors: DefinitionError[] = [];
  const stageIds = definition.stages.map((s) => s.id);
  const declared = new Set(stageIds);
  if (stageIds.length === 0) errors.push({ error: "no_stages" });
  for (const stageId of duplicates(stageIds)) errors.push({ error: "duplicate_stage", stageId });
  if (!declared.has(definition.initialStage)) {
    errors.push({ error: "unknown_initial_stage", stageId: definition.initialStage });
  }
  definition.edges.forEach((edge, edgeIndex) => {
    for (const end of ["from", "to"] as const) {
      if (!declared.has(edge[end])) errors.push({ error: "unknown_edge_stage", edgeIndex, end, stageId: edge[end] });
    }
  });
  for (const output of duplicates(definition.requiredOutputs))
    errors.push({ error: "duplicate_required_output", output });
  // The brand is type-only: the value is the definition itself, now known to be well-formed.
  return errors.length > 0 ? err(errors) : ok(definition as ValidWorkType);
}
