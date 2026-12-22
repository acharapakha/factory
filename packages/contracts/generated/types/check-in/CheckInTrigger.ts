/**
 * The recorded cause of a check-in occurrence.
 */
export type CheckInTrigger =
  | "every_turns"
  | "stage_boundary"
  | "every_minutes"
  | "same_failure_repeats"
  | "spend_fraction"
  | "no_answer"
  | "box_reached"
  | "depth_exceeded"
  | "forbidden_config_write"
  | "steer_noncompliance"
  | "wait_cycle";
