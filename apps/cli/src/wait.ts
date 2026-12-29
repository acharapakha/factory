import { setTimeout as pause } from "node:timers/promises";
import type { Outcome } from "./index.ts";

export interface Clock {
  now(): number;
  pause(ms: number): Promise<void>;
}
const INTERVAL_MS = 10_000;
export const MAX_WAIT_SECONDS = 86_400;
/** What a factory that restarts gives. Any other refusal won't pass by waiting. */
const LOST: readonly string[] = ["api_unreachable", "request_failed"];

/** The seconds of a `--wait`, or undefined when the value is no whole number that a wait takes. */
export function waitSeconds(value: unknown): number | undefined {
  const seconds = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : 0;
  return seconds >= 1 && seconds <= MAX_WAIT_SECONDS ? seconds : undefined;
}

/**
 * Looks until an answer gives no reason to go on or the time is over. The last look is the answer. Once a look was
 * answered, a lost connection is tried again.
 */
export async function lookUntil(
  look: () => Promise<Outcome>,
  seconds: number,
  goesOn: (data: object) => boolean,
  clock: Clock = { now: () => performance.now(), pause },
): Promise<Outcome> {
  const end = clock.now() + seconds * 1000;
  let answered = false;
  for (;;) {
    const outcome = await look();
    answered ||= outcome.status === "ok";
    const lost = outcome.status === "refused" && LOST.includes(outcome.code);
    const again = outcome.status === "ok" ? goesOn(outcome.data) : answered && lost;
    const left = end - clock.now();
    if (left <= 0 || !again) return outcome;
    await clock.pause(Math.min(INTERVAL_MS, left));
  }
}
