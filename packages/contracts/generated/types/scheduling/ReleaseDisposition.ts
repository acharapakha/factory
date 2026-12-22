/**
 * The result of scheduling.release.v1: released, already released (a repeated release), or refused because the generation is not the current one.
 */
export type ReleaseDisposition =
  | {
      variant: "released";
    }
  | {
      variant: "already_released";
    }
  | {
      variant: "stale_generation";
      currentGeneration: number;
    };
