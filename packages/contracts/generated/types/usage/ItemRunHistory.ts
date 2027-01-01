import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";
import type { RunConversation } from "../usage/RunConversation.ts";
import type { SpendSubtotal } from "../usage/SpendSubtotal.ts";

/**
 * Runs and conversation decisions across every start of the requested item’s ticket in time order, or just that item when unlinked.
 */
export interface ItemRunHistory {
  projectId: ProjectId;
  itemId: ItemId;
  priceListDate: string;
  starts: number;
  total: SpendSubtotal;
  runs: {
    runId: RunId;
    tryNumber: number | null;
    purpose: string;
    result: string;
    part: "wrote" | "reviewed" | "planned" | "helped" | null;
    program: string | null;
    /**
     * The latest stored launch model. Each attempt is priced with its own model.
     */
    model: string | null;
    startedAt: string | null;
    endedAt: string | null;
    state: Id;
    reason: string | null;
    conversation: RunConversation;
    /**
     * Reported fresh input including cache writes. Null when counts are missing and none were reported.
     */
    newInputTokens: string | null;
    cachedInputTokens: string | null;
    outputTokens: string | null;
    /**
     * List price of priced reports rounded to cents. Zero for a run with no model usage.
     */
    pricedUsd: string | null;
    atMost: boolean;
    /**
     * Every attempt that could have called the model so far has usable counts.
     */
    countsComplete: boolean;
    /**
     * Counts are complete and at least one reported attempt has no list price.
     */
    unpriced: boolean;
  }[];
}
