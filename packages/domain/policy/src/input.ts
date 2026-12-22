// The shapes every rule here compares. Callers hand in stored or wire data, where a
// NaN, a string or a missing value would make a comparison pass by matching nothing.

import type { Instant } from "@acharapakha/factory-contracts/kernel";

/** A whole-millisecond time from the epoch on. */
export const isInstant = (v: unknown): v is Instant => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

/** A non-empty string. */
export const isText = (v: unknown): v is string => typeof v === "string" && v !== "";

/** A whole number from `min` to `max`. */
export const isWithin = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;

/** An object whose fields can be read. */
export const isRecord = (v: unknown): v is object => typeof v === "object" && v !== null;
