// Work-type validation of a contracts WorkDefinition, structural shape only: the stage graph refers only to
// stages it declares, and nothing is declared twice. The contracts pack validator holds the full rules.

import type { Id, WorkDefinition } from "@acharapakha/factory-contracts";
import { err, ok, type Result } from "@acharapakha/factory-kernel";

/** Read-only all the way down, so a validated definition cannot change after it was checked. */
export type DeepReadonly<T> = T extends readonly (infer U)[]
  ? readonly DeepReadonly<U>[]
  : T extends object
    ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
    : T;

/** Held only by this module: the constructor refuses any other key. */
const made: unique symbol = Symbol("validateWorkType");

/**
 * A contracts `WorkDefinition` that `validateWorkType` accepted, as a deep-frozen copy. The private
 * field makes the type nominal: no object literal or spread of one fits it, and only this module holds
 * the key its constructor needs, so `validateWorkType` is the only maker.
 */
export class ValidWorkType {
  readonly #definition: DeepReadonly<WorkDefinition>;

  constructor(key: typeof made, definition: WorkDefinition) {
    if (key !== made) throw new Error("only validateWorkType makes a ValidWorkType");
    const copy = plainCopy(definition);
    deepFreeze(copy);
    this.#definition = copy;
  }

  get definition(): DeepReadonly<WorkDefinition> {
    return this.#definition;
  }
}

/**
 * A copy of plain JSON data (objects, arrays, strings, finite numbers, booleans, null) made without any
 * global, so it runs the same in a workflow; anything else fails here by its path. An object property
 * whose value is undefined is left out, as JSON would.
 */
function plainCopy(definition: WorkDefinition): WorkDefinition {
  // The copy has exactly the input's keys and values, so it has the input's type; only the
  // compiler cannot follow the recursion.
  return copyValue(definition, "definition") as WorkDefinition;
}

function copyValue(value: unknown, path: string): unknown {
  if (value === null || typeof value === "boolean" || typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return value.map((item: unknown, i) => copyValue(item, `${path}/${i}`));
  if (typeof value === "object") {
    // A plain object's prototype is null or the base object, whose own prototype is null.
    const proto: object | null = Object.getPrototypeOf(value);
    if (proto === null || Object.getPrototypeOf(proto) === null) {
      // fromEntries defines own properties, so a "__proto__" key stays data.
      return Object.fromEntries(
        Object.entries(value)
          .filter(([, v]) => v !== undefined)
          .map(([k, v]) => [k, copyValue(v, `${path}/${k}`)]),
      );
    }
  }
  throw new Error(`${path} is not plain JSON data`);
}

function deepFreeze(value: unknown): void {
  if (typeof value !== "object" || value === null) return;
  for (const child of Object.values(value)) deepFreeze(child);
  Object.freeze(value);
}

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
  return errors.length > 0 ? err(errors) : ok(new ValidWorkType(made, definition));
}
