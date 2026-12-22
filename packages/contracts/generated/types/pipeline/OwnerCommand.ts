import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * The Update pipeline.ownerCommand.v1: a closed union of the owner's controls over an item. commandKey is the scoped command identity (the UUIDv5 over the whole receipt key) and the Update ID, so a repeated delivery is one command, also after continue-as-new. Confirm only the pending type. Look up the decision for the active operation by commandKey. Neither command grants approval. Resolve steers and finite extensions against the stored scoped command and reject any mismatch. For stop, cancel and resume, runId targets a run of the item. Omit it for an item-wide command.
 */
export type OwnerCommand =
  | {
      variant: "pause";
      commandKey: string;
      projectId: ProjectId;
      itemId: ItemId;
      expectedRevision?: Id;
    }
  | {
      variant: "resume";
      commandKey: string;
      projectId: ProjectId;
      itemId: ItemId;
      runId?: RunId;
      expectedRevision?: Id;
    }
  | {
      variant: "cancel";
      commandKey: string;
      projectId: ProjectId;
      itemId: ItemId;
      runId?: RunId;
      expectedRevision?: Id;
      reasonRef?: Id;
    }
  | {
      variant: "stop";
      commandKey: string;
      projectId: ProjectId;
      itemId: ItemId;
      runId?: RunId;
      expectedRevision?: Id;
      reasonRef?: Id;
    }
  | {
      variant: "approve";
      commandKey: string;
      projectId: ProjectId;
      itemId: ItemId;
      expectedRevision?: Id;
      approvalId: Id;
    }
  | {
      variant: "steer";
      commandKey: string;
      projectId: ProjectId;
      itemId: ItemId;
      expectedRevision?: Id;
      reviewedThrough: number;
      intentRef: Id;
      messageId: Id;
    }
  | {
      variant: "extend";
      commandKey: string;
      projectId: ProjectId;
      itemId: ItemId;
      expectedRevision?: Id;
      edgeId: string;
      extraTraversals: number;
      citationRef: Id;
    }
  | {
      variant: "confirm_type";
      commandKey: string;
      projectId: ProjectId;
      itemId: ItemId;
      expectedRevision?: Id;
      typeId: string;
    }
  | {
      variant: "resolve_operation";
      commandKey: string;
      projectId: ProjectId;
      itemId: ItemId;
      expectedRevision?: Id;
      operationId: Id;
    }
  | {
      variant: "request_migration";
      commandKey: string;
      projectId: ProjectId;
      itemId: ItemId;
      expectedRevision?: Id;
      targetManifestRef: Id;
      planRef: Id;
    };
