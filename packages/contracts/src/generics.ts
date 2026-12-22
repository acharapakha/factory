// The hand-written generic types for the schema templates (spec §6.3 `x-factory-generic`). A field
// authored as `x-factory-generic: { of: Content, arg: <id> }` has the TS type `Content<Arg>` from here;
// its validator checks the concrete instance the generator derives from schemas/common/Content.schema.yaml.
// Each type here must spell its template field for field.

import type { Id } from "../generated/types/common/Id.ts";
import type { Labels } from "../generated/types/common/Labels.ts";
import type { Ref } from "../generated/types/common/Ref.ts";

/** Content carried inline or by reference, with its labels, provenance and disclosure scope (A5 §3.1). */
export interface Content<T> {
  value: { variant: "inline"; data: T } | { variant: "ref"; ref: Ref };
  labels: Labels;
  provenanceRef: Id;
  disclosureScopeRef: Id;
  released?: Id;
}
