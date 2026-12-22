// Owner-command API zone for feature-pipeline: prepares a typed outbox dispatch descriptor
// without ever importing Temporal.

import type { OwnerCommand } from "@acharapakha/factory-contracts";

export const OWNER_COMMAND_CONTRACT = "pipeline.ownerCommand.v1" as const;

export interface OutboxDispatchDescriptor {
  readonly contract: typeof OWNER_COMMAND_CONTRACT;
  readonly command: OwnerCommand;
}

export function prepareOwnerCommandDispatch(command: OwnerCommand): OutboxDispatchDescriptor {
  return {
    contract: OWNER_COMMAND_CONTRACT,
    command,
  };
}
