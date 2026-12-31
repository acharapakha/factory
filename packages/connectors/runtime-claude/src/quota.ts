// What is left of the plan. The program answers `/usage` itself: no model turn, no tokens, no money.

import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import type { Id, QuotaObservation, QuotaWindow } from "@acharapakha/factory-contracts";
import { isFields, runBriefly } from "@acharapakha/factory-platform/host-program";
import { commandArguments, sessionEnvironment } from "./settings.ts";

const HOUR_MS = 3_600_000;
/**
 * The windows that hold for every model, under the names that a turn reports. A window of one model alone is left out:
 * used up, it would block the others, too.
 */
const WINDOWS = [
  ["five_hour", 5 * HOUR_MS, /^Current session: (\d{1,3})% used\b(.*)/m],
  ["seven_day", 168 * HOUR_MS, /^Current week \(all models\): (\d{1,3})% used\b(.*)/m],
] as const;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const RESET = new RegExp(
  String.raw`\bresets (?:(${MONTHS.join("|")}) (\d{1,2})(?:, (\d{4}))?(?:,| at) )?(0?[1-9]|1[0-2])(?::([0-5]\d))?\s?([ap]m) \(([\w+/-]+)\)`,
);

/** The clock of a time zone, read as if it were UTC. It throws for an unknown zone. */
const clockOf = (zone: string, ms: number) =>
  Date.parse(`${new Date(ms).toLocaleString("sv-SE", { timeZone: zone }).replace(" ", "T")}Z`);

/**
 * The program writes the reset for a person, such as "Jan 3 at 3pm (Europe/Warsaw)", and leaves out a day or a year that
 * goes without saying. A time that can't belong to this window is left out: a wrong one would hold the account back.
 */
function resetOf(told: string, lengthMs: number, now: number): string | undefined {
  const [, month, day, year, hour, minute = "0", half, zone] = RESET.exec(told) ?? [];
  if (!hour || !zone) return;
  try {
    const here = new Date(clockOf(zone, now));
    const time = [(Number(hour) % 12) + (half === "pm" ? 12 : 0), Number(minute)] as const;
    const thisYear = here.getUTCFullYear();
    const days = month
      ? (year ? [Number(year)] : [thisYear, thisYear + 1]).map((y) => [y, MONTHS.indexOf(month), Number(day)] as const)
      : [0, 1].map((later) => [thisYear, here.getUTCMonth(), here.getUTCDate() + later] as const);
    for (const date of days) {
      const local = Date.UTC(...date, ...time);
      // There is no such day in this month.
      if (month && new Date(local).getUTCDate() !== date[2]) continue;
      const near = local - (clockOf(zone, local) - local);
      const reset = local - (clockOf(zone, near) - near);
      // The program rounds the time.
      if (reset > now && reset - now <= lengthMs + HOUR_MS) return new Date(reset).toISOString();
    }
  } catch {
    // An unknown time zone.
  }
}

function windowsOf(said: string | undefined, now: number): QuotaWindow[] {
  let answer: unknown;
  try {
    answer = JSON.parse(said ?? "");
  } catch {
    // Without a login, or after a timeout, there is no answer.
  }
  if (!isFields(answer) || answer.is_error !== false || typeof answer.result !== "string") return [];
  const text = answer.result;
  return WINDOWS.flatMap(([kind, lengthMs, line]) => {
    const [, share, rest = ""] = line.exec(text) ?? [];
    const used = Number(share ?? Number.NaN);
    if (!(used <= 100)) return [];
    const resetsAt = resetOf(rest, lengthMs, now);
    const window = { kind, unit: "percent", remaining: 100 - used, limitReached: used === 100 } as const;
    return [{ ...window, ...(resetsAt && { resetsAt }) }];
  });
}

export async function readQuota(
  path: string,
  account: Id,
  timeoutMs: number,
  signal?: AbortSignal,
  run = runBriefly,
): Promise<QuotaObservation> {
  const command = {
    path,
    args: commandArguments("/usage"),
    env: sessionEnvironment(process.env, tmpdir()),
    cwd: "/",
    input: "",
  };
  const said = await run(command, timeoutMs, signal);
  const now = Date.now();
  const windows = windowsOf(said, now);
  const about = { provider: "claude", providerAccountRef: account, observedAt: new Date(now).toISOString() };
  if (windows.length === 0) return { ...about, variant: "unavailable" };
  return {
    ...about,
    variant: "observed",
    origin: "cli_command",
    windows,
    measurementQuality: "reported",
    evidenceRef: `claude-${randomUUID()}`,
  };
}
