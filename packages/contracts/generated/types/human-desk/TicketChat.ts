import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Ordered questions and untrusted answers shared by every start of a ticket. Prices are estimated at list rates.
 */
export interface TicketChat {
  projectId: ProjectId;
  itemId: ItemId;
  state: "idle" | "answering" | "failed";
  pricedUsd: number | null;
  /**
   * Work and chat together before rounding, when both are known.
   */
  ticketUsd: number | null;
  turns: {
    id: Id;
    at: Instant;
    question: string;
    answer: string | null;
    failure: string | null;
    sources: {
      id: string;
      label: string;
      quote: string;
    }[];
    usage: {
      provider: string;
      model: string;
      input: number | null;
      cached: number | null;
      output: number | null;
      pricedUsd: number | null;
      atMost: boolean;
    }[];
  }[];
}
