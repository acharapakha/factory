// What is left of the plan. The program reports two groups of models with windows of their own. Only the group whose
// models this connector starts is read: the other one can be used up while this one is not.

import { randomUUID } from "node:crypto";
import type { Id, QuotaObservation, QuotaWindow } from "@acharapakha/factory-contracts";
import { type Fields, isFields } from "@acharapakha/factory-platform/host-program";
import { ask, checkUserPrograms, type Program } from "./program.ts";

const GROUP = "Gemini Models";
const KINDS: Readonly<Record<string, string>> = { "5h": "5h", weekly: "7d" };

const list = (value: unknown): readonly Fields[] | undefined =>
  Array.isArray(value) && value.every(isFields) ? value : undefined;

const fieldsAt = (value: unknown, name: string): unknown => (isFields(value) ? value[name] : undefined);

/** One unreadable window hides them all: it could be the one that stops the account. */
function windowsOf(answer: unknown, now: number): QuotaWindow[] | undefined {
  const groups = list(fieldsAt(fieldsAt(fieldsAt(answer, "command"), "data"), "groups"));
  const [group, second] = groups?.filter(({ name }) => name === GROUP) ?? [];
  const buckets = list(group?.buckets);
  if (buckets === undefined || second !== undefined) return;
  const windows: QuotaWindow[] = [];
  for (const { window, disabled, remaining_fraction: left, reset_time: reset } of buckets) {
    if (disabled === true) continue;
    const kind = KINDS[String(window)];
    if (kind === undefined || windows.some((known) => known.kind === kind)) return;
    if (typeof left !== "number" || !(left >= 0 && left <= 1)) return;
    const resetsAt = typeof reset === "string" ? Date.parse(reset) : undefined;
    // A reset in the past can't be used to schedule another attempt.
    if (resetsAt !== undefined && !(resetsAt > now)) return;
    windows.push({
      kind,
      unit: "percent",
      remaining: Math.floor(left * 100),
      limitReached: left === 0,
      ...(resetsAt !== undefined && { resetsAt: new Date(resetsAt).toISOString() }),
    });
  }
  return windows.length > 0 ? windows : undefined;
}

/** Asks the program once. `home` is where it finds its login. The account's name comes from the host, not from it. */
export async function readQuota(
  account: Id,
  { path }: Pick<Program, "path">,
  home: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<QuotaObservation> {
  const about = { provider: "agy", providerAccountRef: account };
  // Even this question starts the tool servers of the user.
  await checkUserPrograms({ path }, home, timeoutMs, signal ?? AbortSignal.timeout(2 * timeoutMs));
  const said = await ask(path, ["usage", "--json"], timeoutMs, signal, home);
  const now = Date.now();
  let answer: unknown;
  try {
    answer = JSON.parse(said ?? "");
  } catch {
    // Without a login, or after a timeout, there is no answer.
  }
  const windows = windowsOf(answer, now);
  const observedAt = new Date(now).toISOString();
  if (windows === undefined) return { ...about, variant: "unavailable", observedAt };
  return {
    ...about,
    variant: "observed",
    observedAt,
    origin: "cli_command",
    windows,
    measurementQuality: "reported",
    evidenceRef: `agy-${randomUUID()}`,
  };
}
