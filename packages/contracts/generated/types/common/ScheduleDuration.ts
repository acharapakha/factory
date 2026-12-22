/**
 * A compact settings duration of at least 1 second (1000ms) and within safe integer milliseconds, used by schedule settings whose resolved millisecond values must stay within [1000, MAX_SAFE_INTEGER].
 */
export type ScheduleDuration = string;
