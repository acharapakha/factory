import type { ScheduleDuration } from "../common/ScheduleDuration.ts";

/**
 * Reminder schedule for a human step: 1 to 16 intervals of at least 1 second each, matching the bounds of OpenStepResult.remindAfterMs.
 *
 * @minItems 1
 * @maxItems 16
 */
export type RemindSchedule = ScheduleDuration[];
