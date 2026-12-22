/**
 * A positive compact settings duration of at least 1 millisecond and within safe integer milliseconds, used by schedule settings whose resolved millisecond values must stay within [1, MAX_SAFE_INTEGER].
 */
export type ScheduleDuration = string;
