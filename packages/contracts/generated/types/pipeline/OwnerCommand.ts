import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";

/**
 * The Update pipeline.ownerCommand.v1: a closed union of the owner's controls over an item. commandKey is the scoped command identity (the UUIDv5 over the whole receipt key) and the Update ID, so a repeated delivery is one command, also after continue-as-new.
 */
export type OwnerCommand =
  | {
      variant: "pause";
      commandKey: string;
      itemId: ItemId;
      expectedRevision?: Id;
    }
  | {
      variant: "resume";
      commandKey: string;
      itemId: ItemId;
      expectedRevision?: Id;
    }
  | {
      variant: "cancel";
      commandKey: string;
      itemId: ItemId;
      expectedRevision?: Id;
      reasonRef?: Id;
    }
  | {
      variant: "stop";
      commandKey: string;
      itemId: ItemId;
      expectedRevision?: Id;
      reasonRef?: Id;
    }
  | {
      variant: "approve";
      commandKey: string;
      itemId: ItemId;
      expectedRevision?: Id;
      approvalId: Id;
    }
  | {
      variant: "steer";
      commandKey: string;
      itemId: ItemId;
      expectedRevision?: Id;
      messageId: Id;
      reviewedThrough: number;
    }
  | {
      variant: "extend";
      commandKey: string;
      itemId: ItemId;
      expectedRevision?: Id;
      extensionKind: string;
      amount: number;
    }
  | {
      variant: "request_migration";
      commandKey: string;
      itemId: ItemId;
      expectedRevision?: Id;
      targetManifestRef: Id;
      planRef: Id;
    };
