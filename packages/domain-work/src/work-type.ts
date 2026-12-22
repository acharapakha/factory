// Work-type validation of a contracts WorkDefinition, structural shape only: the stage graph refers only to
// stages it declares, and nothing is declared twice. The contracts pack validator holds the full rules.

import type { Id, WorkDefinition } from "@acharapakha/factory-contracts";
import { err, ok, type Result } from "@acharapakha/factory-kernel";

declare const valid: unique symbol;

/** A contracts `WorkDefinition` that `validateWorkType` accepted; only that function makes one. */
export type ValidWorkType = WorkDefinition & { readonly [valid]: true };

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
export function validateWorkType(definition: WorkDefinition): Result<ValidWorkType, readonly DefinitionError[]> {
  const errors: DefinitionError[] = [];
  const stageIds = definition.stages.map((s) => s.stageId);
  const declared = new Set(stageIds);
  if (stageIds.length === 0) errors.push({ error: "no_stages" });
  for (const stageId of duplicates(stageIds)) errors.push({ error: "duplicate_stage", stageId });
  if (!declared.has(definition.initialStage)) {
    errors.push({ error: "unknown_initial_stage", stageId: definition.initialStage });
  }
  definition.edges.forEach((edge, edgeIndex) => {
    // Only a stage edge enters a stage; terminate, spawn and task edges end elsewhere.
    const ends: readonly (readonly ["from" | "to", string])[] =
      edge.to.variant === "stage"
        ? [
            ["from", edge.from],
            ["to", edge.to.stageId],
          ]
        : [["from", edge.from]];
    for (const [end, stageId] of ends) {
      if (!declared.has(stageId)) errors.push({ error: "unknown_edge_stage", edgeIndex, end, stageId });
    }
  });
  for (const output of duplicates(definition.requiredOutputs.map((o) => o.outputId)))
    errors.push({ error: "duplicate_required_output", output });
  // The brand is type-only: the value is the definition itself, now known to be well-formed.
  return errors.length > 0 ? err(errors) : ok(definition as ValidWorkType);
}
