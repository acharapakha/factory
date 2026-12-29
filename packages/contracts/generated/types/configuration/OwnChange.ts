/**
 * What came of a change to the owner's own layer.
 */
export interface OwnChange {
  requestId: string;
  answer:
    | {
        variant: "changed";
        commit: string;
      }
    | {
        variant: "unchanged";
      }
    | {
        variant: "refused";
        /**
         * The sentence of the own layer.
         */
        reason: string;
      };
}
