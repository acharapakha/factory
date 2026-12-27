import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { HumanStepView } from "../human-desk/HumanStepView.ts";

/**
 * The assignee's view and its revision and latest notice, read together.
 */
export interface HumanStepDetails {
  view: HumanStepView;
  revision: Id;
  latestNotice?: {
    notice: "instructions" | "reminder" | "diagnosis" | "verification_delayed" | "outcome";
    sentAt: Instant;
  };
}
