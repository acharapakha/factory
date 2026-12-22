import type { Id } from "../common/Id.ts";

/**
 * The desk's durable receipt for the open or withdraw operation.
 */
export interface CheckInQuestionReceipt {
  receiptRef: Id;
}
