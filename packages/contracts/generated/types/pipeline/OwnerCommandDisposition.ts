import type { CommandDecline } from "../commands/CommandDecline.ts";
import type { Id } from "../common/Id.ts";

/**
 * The result of pipeline.ownerCommand.v1: the requested transition was applied, with its durable operation reference, or declined, with the decline and its recovery.
 */
export type OwnerCommandDisposition =
  | {
      variant: "applied";
      operationRef: Id;
    }
  | {
      variant: "declined";
      decline: CommandDecline;
    };
