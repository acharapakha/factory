import type { Id } from "../common/Id.ts";

/**
 * The recorded result of publishing an owner intent.
 */
export type PublishOwnerDisposition =
  | {
      variant: "posted";
      messageId: Id;
      sequence: number;
    }
  | {
      variant: "stale";
      /**
       * @minItems 1
       */
      conflicts: Id[];
    }
  | {
      variant: "refused";
      rule: string;
    };
