import type { CommandId } from "../common/CommandId.ts";
import type { Id } from "../common/Id.ts";

/**
 * What caused a record: exactly one primary cause, or the root marker for ingress. Supporting observations are referenced separately.
 */
export type Causation =
  | {
      variant: "command";
      commandId: CommandId;
      correlationId: Id;
    }
  | {
      variant: "event";
      eventId: Id;
      correlationId: Id;
    }
  | {
      variant: "request";
      requestId: Id;
      correlationId: Id;
    }
  | {
      variant: "operation";
      operationId: Id;
      correlationId: Id;
    }
  | {
      variant: "root";
      correlationId: Id;
    };
