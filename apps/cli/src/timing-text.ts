import { span } from "@acharapakha/factory-contracts/words";
import type { Client } from "./commands.ts";

export type Timing = Awaited<ReturnType<Client["getWorkTiming"]>>;

/** The kinds that have a line of their own. Every other kind counts as everything else. */
const PARTS: readonly (readonly [kind: string, label: string, hedge?: string])[] = [
  ["slot", "Waiting for a free place"],
  ["preparation", "Preparing"],
  ["model", "Agent", "about "],
  ["tool", "Its tools"],
  ["approval", "Waiting for you"],
  ["ci", "Checks"],
];

const duration = (ms: number, hedge = "") => (ms === 0 ? "None" : `${hedge}${span(Math.floor(ms / 60_000))}`);

/** Where the time of an item went. A time that wasn't measured is named, never shown as none. */
export function timingLines({ totalMs, endedAt, buckets, coverage, gaps }: Timing): string[] {
  const total =
    totalMs === null
      ? "Time: Unknown. The end was not recorded."
      : `${endedAt === null ? "Time so far" : "Time"}: ${span(Math.floor(totalMs / 60_000))}`;
  if (coverage === "none") return [total, "How it divides was not recorded."];
  const named = new Set(PARTS.map(([kind]) => kind));
  const rest = buckets.filter(({ kind }) => !named.has(kind));
  const other = rest.some(({ ms }) => ms === null) ? null : rest.reduce((sum, { ms }) => sum + (ms ?? 0), 0);
  return [
    total,
    ...PARTS.map(([kind, label, hedge]) => {
      const ms = buckets.find((bucket) => bucket.kind === kind)?.ms;
      return `  ${label}: ${ms === undefined || ms === null ? "Not measured" : duration(ms, hedge)}`;
    }),
    `  Everything else: ${other === null ? "Unknown" : duration(other)}`,
    ...(gaps.length ? ["Some of the time could not be assigned, because not every step was recorded."] : []),
  ];
}
