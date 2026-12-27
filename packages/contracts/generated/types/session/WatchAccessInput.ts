import type { RunId } from "../common/RunId.ts";

/**
 * The viewer reports its own state when checking access. Its random ID confers no authority.
 */
export interface WatchAccessInput {
  runId: RunId;
  viewerId: string;
  state: "opening" | "opened" | "closed";
}
