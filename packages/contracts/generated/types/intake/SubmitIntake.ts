import type { Id } from "../common/Id.ts";

/**
 * The project binding resolves the ticket reference and supplies the ticket content.
 */
export interface SubmitIntake {
  ticketRef: Id;
  workType?: string;
}
