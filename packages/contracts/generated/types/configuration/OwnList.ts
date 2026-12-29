import type { Instant } from "../common/Instant.ts";

/**
 * The entries of the owner's own layer, each with its last change.
 */
export interface OwnList {
  answer:
    | {
        variant: "listed";
        entries: {
          kind: "instruction" | "skill" | "work-type" | "tool" | "connector" | (string & {});
          name: string;
          /**
           * An entry that is waiting does nothing until the owner has said yes to it.
           */
          state: "on" | "waiting" | (string & {});
          commit: string;
          time: Instant;
          why: string;
        }[];
      }
    | {
        variant: "refused";
        /**
         * The sentence of the own layer.
         */
        reason: string;
      };
}
