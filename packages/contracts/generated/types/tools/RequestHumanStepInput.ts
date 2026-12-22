import type { CommandId } from "../common/CommandId.ts";
import type { HumanStepPreparation } from "../human-desk/HumanStepPreparation.ts";

/**
 * Input to the request_human_step MCP tool: a scoped command ID and the closed HumanStepPreparation. Carries no authority fields, commands, links, checks, targets or assignees.
 */
export interface RequestHumanStepInput {
  commandId: CommandId;
  preparation: HumanStepPreparation;
}
