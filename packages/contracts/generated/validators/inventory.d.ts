import type { ErrorObject } from "ajv";
import type { ContractConsumer } from "../types/inventory/ContractConsumer.ts";
import type { ContractLifecycleState } from "../types/inventory/ContractLifecycleState.ts";
import type { HistoricalRepresentation } from "../types/inventory/HistoricalRepresentation.ts";
import type { RetirementReport } from "../types/inventory/RetirementReport.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateContractConsumer: Validator<ContractConsumer>;
export declare const validateContractLifecycleState: Validator<ContractLifecycleState>;
export declare const validateHistoricalRepresentation: Validator<HistoricalRepresentation>;
export declare const validateRetirementReport: Validator<RetirementReport>;
