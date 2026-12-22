import type { ScheduleDuration } from "../common/ScheduleDuration.ts";

/**
 * Reminder schedule for a human step: non-empty list of positive durations, matching the bounds of OpenStepResult.remindAfterMs.
 *
 * @minItems 1
 */
export type RemindSchedule = ScheduleDuration[];
