import type { ItemId } from "../common/ItemId.ts";

/**
 * The input of the get_work_context MCP tool: the work item to read within the session's project and one of the three named briefing depths (summary, decisions or full).
 */
export interface GetWorkContextInput {
  itemId: ItemId;
  depth: "summary" | "decisions" | "full";
}
