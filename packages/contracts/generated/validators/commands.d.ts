import type { ErrorObject } from "ajv";
import type { CommandDecline } from "../types/commands/CommandDecline.ts";
import type { CommandDisposition } from "../types/commands/CommandDisposition.ts";
import type { CommandReceipt } from "../types/commands/CommandReceipt.ts";
import type { CommandReceiptKey } from "../types/commands/CommandReceiptKey.ts";
import type { MachineCommandReceipt } from "../types/commands/MachineCommandReceipt.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateCommandDecline: Validator<CommandDecline>;
export declare const validateCommandDisposition: Validator<CommandDisposition>;
export declare const validateCommandReceipt: Validator<CommandReceipt>;
export declare const validateCommandReceiptKey: Validator<CommandReceiptKey>;
export declare const validateMachineCommandReceipt: Validator<MachineCommandReceipt>;
