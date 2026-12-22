import type { ErrorObject } from "ajv";
import type { ActorRef } from "../types/common/ActorRef.ts";
import type { AssignmentId } from "../types/common/AssignmentId.ts";
import type { AttemptId } from "../types/common/AttemptId.ts";
import type { Causation } from "../types/common/Causation.ts";
import type { CommandId } from "../types/common/CommandId.ts";
import type { Destination } from "../types/common/Destination.ts";
import type { Digest } from "../types/common/Digest.ts";
import type { Duration } from "../types/common/Duration.ts";
import type { Fence } from "../types/common/Fence.ts";
import type { Id } from "../types/common/Id.ts";
import type { Instant } from "../types/common/Instant.ts";
import type { ItemId } from "../types/common/ItemId.ts";
import type { Labels } from "../types/common/Labels.ts";
import type { LogicalTurn } from "../types/common/LogicalTurn.ts";
import type { MachineScope } from "../types/common/MachineScope.ts";
import type { Money } from "../types/common/Money.ts";
import type { ProjectId } from "../types/common/ProjectId.ts";
import type { Provenance } from "../types/common/Provenance.ts";
import type { Ref } from "../types/common/Ref.ts";
import type { RequestIdentity } from "../types/common/RequestIdentity.ts";
import type { RunId } from "../types/common/RunId.ts";
import type { Scope } from "../types/common/Scope.ts";
import type { TurnSeq } from "../types/common/TurnSeq.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateActorRef: Validator<ActorRef>;
export declare const validateAssignmentId: Validator<AssignmentId>;
export declare const validateAttemptId: Validator<AttemptId>;
export declare const validateCausation: Validator<Causation>;
export declare const validateCommandId: Validator<CommandId>;
export declare const validateDestination: Validator<Destination>;
export declare const validateDigest: Validator<Digest>;
export declare const validateDuration: Validator<Duration>;
export declare const validateFence: Validator<Fence>;
export declare const validateId: Validator<Id>;
export declare const validateInstant: Validator<Instant>;
export declare const validateItemId: Validator<ItemId>;
export declare const validateLabels: Validator<Labels>;
export declare const validateLogicalTurn: Validator<LogicalTurn>;
export declare const validateMachineScope: Validator<MachineScope>;
export declare const validateMoney: Validator<Money>;
export declare const validateProjectId: Validator<ProjectId>;
export declare const validateProvenance: Validator<Provenance>;
export declare const validateRef: Validator<Ref>;
export declare const validateRequestIdentity: Validator<RequestIdentity>;
export declare const validateRunId: Validator<RunId>;
export declare const validateScope: Validator<Scope>;
export declare const validateTurnSeq: Validator<TurnSeq>;
