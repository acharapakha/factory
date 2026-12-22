// The hand-written generic types for the schema templates (`x-factory-generic`). A field
// authored as `x-factory-generic: { of: Content, arg: <id> }` has the TS type `Content<Arg, "<id>">` from here;
// its validator checks the concrete instance the generator derives from schemas/common/Content.schema.yaml.
// Each type here must spell its template field for field. The second argument is the argument's schema ID:
// every instance's schemaId is that ID (generate.ts pinSchemaId), and a generated use passes it as a literal.

import type { ActorRef } from "../generated/types/common/ActorRef.ts";
import type { Causation } from "../generated/types/common/Causation.ts";
import type { CommandId } from "../generated/types/common/CommandId.ts";
import type { Id } from "../generated/types/common/Id.ts";
import type { Instant } from "../generated/types/common/Instant.ts";
import type { Labels } from "../generated/types/common/Labels.ts";
import type { ProjectId } from "../generated/types/common/ProjectId.ts";
import type { Ref } from "../generated/types/common/Ref.ts";
import type { Aggregate } from "../generated/types/events/Aggregate.ts";

/** Content carried inline or by reference, with its labels, provenance and disclosure scope */
export interface Content<T, S extends string> {
  schemaId: S;
  value: { variant: "inline"; data: T } | { variant: "ref"; ref: Ref };
  labels: Labels;
  provenanceRef: Id;
  disclosureScopeRef: Id;
  released?: Id;
}

/** A project command: one logical intent, identified by commandId within the caller's principal scope */
export interface Command<T, S extends string> {
  commandId: CommandId;
  schemaId: S;
  expectedRevision?: Id;
  supersedesCommandId?: CommandId;
  payload: T;
}

/** A machine command: one logical intent in the global receipt namespace; content-free, payload included */
export interface MachineCommand<T, S extends string> {
  commandId: CommandId;
  schemaId: S;
  expectedRevision?: Id;
  supersedesCommandId?: CommandId;
  payload: T;
}

/** A published representation of one committed project fact */
export interface FactEvent<T, S extends string> {
  eventId: Id;
  instanceId: Id;
  projectId: ProjectId;
  type: string;
  schemaId: S;
  schemaVersion: string;
  aggregate: Aggregate;
  causation: Causation;
  correlationId: Id;
  actor: ActorRef;
  producer: Id;
  servingBuild: Id;
  observedAt: Instant;
  committedAt: Instant;
  labels: Labels;
  provenanceRef: Id;
  data: T;
}

/** A published representation of one committed machine fact; content-free, data included */
export interface MachineFactEvent<T, S extends string> {
  eventId: Id;
  instanceId: Id;
  type: string;
  schemaId: S;
  schemaVersion: string;
  aggregate: Aggregate;
  causationRef: Causation;
  correlationId: Id;
  actorRef: ActorRef;
  producer: Id;
  servingBuild: Id;
  observedAt: Instant;
  committedAt: Instant;
  data: T;
}
