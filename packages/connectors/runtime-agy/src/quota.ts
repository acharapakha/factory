import type { AgyHost } from "./host.ts";
// What is left of the plan. The program reports two groups of models with windows of their own. Only the group whose
// models this connector starts is read: the other one can be used up while this one is not.

import { randomUUID } from "node:crypto";
import type { Id, QuotaObservation, QuotaWindow } from "@acharapakha/factory-contracts";
import { type Fields, isFields } from "@acharapakha/factory-platform/host-program";
import { ask, checkUserPrograms, type Program } from "./program.ts";

const GROUP = "Gemini Models";
const KINDS: ReadonlyMap<unknown, string> = new Map([
  ["5h", "5h"],
  ["weekly", "7d"],
]);

const list = (value: unknown): readonly Fields[] | undefined =>
  Array.isArray(value) && value.every(isFields) ? value : undefined;

const fieldsAt = (value: unknown, name: string): unknown => (isFields(value) ? value[name] : undefined);

/** One unreadable window hides them all: it could be the one that stops the account. */
function windowsOf(answer: unknown, now: number): QuotaWindow[] | undefined {
  const command = fieldsAt(answer, "command");
  if (fieldsAt(answer, "status") !== "SUCCESS" || fieldsAt(command, "name") !== "usage") return;
  const groups = list(fieldsAt(fieldsAt(command, "data"), "groups"));
  const [group, second] = groups?.filter(({ name }) => name === GROUP) ?? [];
  const buckets = list(group?.buckets);
  if (buckets === undefined || second !== undefined) return;
  const windows: QuotaWindow[] = [];
  const told = new Set<string>();
  for (const { window, disabled, remaining_fraction: left, reset_time: reset } of buckets) {
    const kind = KINDS.get(window);
    if (kind === undefined || told.has(kind)) return;
    told.add(kind);
    if (disabled === true) continue;
    if (typeof left !== "number" || !(left >= 0 && left <= 1)) return;
    const resetsAt = typeof reset === "string" ? Date.parse(reset) : undefined;
    // A reset in the past can't be used to schedule another attempt.
    if (resetsAt !== undefined && !(resetsAt > now)) return;
    windows.push({
      kind,
      unit: "percent",
      // Not rounded down: with nothing left the account would wait for its reset.
      remaining: Number((left * 100).toPrecision(12)),
      limitReached: left === 0,
      ...(resetsAt !== undefined && { resetsAt: new Date(resetsAt).toISOString() }),
    });
  }
  return windows.length > 0 && told.size === KINDS.size ? windows : undefined;
}

/** Asks the program once. `home` is where it finds its login. The account's name comes from the host, not from it. */
export async function readQuota(
  account: Id,
  { path }: Pick<Program, "path">,
  home: string,
  timeoutMs: number,
  signal?: AbortSignal,
  host?: AgyHost,
): Promise<QuotaObservation> {
  const about = { provider: "agy", providerAccountRef: account };
  // Even this question starts the tool servers of the user.
  await checkUserPrograms({ path }, home, timeoutMs, signal ?? AbortSignal.timeout(2 * timeoutMs), undefined, host);
  const said = await ask(path, ["usage", "--json"], timeoutMs, signal, home, host);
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
