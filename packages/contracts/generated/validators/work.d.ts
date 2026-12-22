import type { ErrorObject } from "ajv";
import type { ArchitectureOutcome } from "../types/work/ArchitectureOutcome.ts";
import type { ArchitectureOutcomeRef } from "../types/work/ArchitectureOutcomeRef.ts";
import type { Dissent } from "../types/work/Dissent.ts";
import type { ItemLink } from "../types/work/ItemLink.ts";
import type { LineageGrant } from "../types/work/LineageGrant.ts";
import type { LinkedOutcome } from "../types/work/LinkedOutcome.ts";
import type { OutcomeInputs } from "../types/work/OutcomeInputs.ts";
import type { WorkDefinition } from "../types/work/WorkDefinition.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateArchitectureOutcome: Validator<ArchitectureOutcome>;
export declare const validateArchitectureOutcomeRef: Validator<ArchitectureOutcomeRef>;
export declare const validateDissent: Validator<Dissent>;
export declare const validateItemLink: Validator<ItemLink>;
export declare const validateLineageGrant: Validator<LineageGrant>;
export declare const validateLinkedOutcome: Validator<LinkedOutcome>;
export declare const validateOutcomeInputs: Validator<OutcomeInputs>;
export declare const validateWorkDefinition: Validator<WorkDefinition>;
