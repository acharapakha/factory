// What is left of the plan. The program answers `/usage` itself: no model turn, no tokens, no money.

import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import type { Id, QuotaObservation, QuotaWindow } from "@acharapakha/factory-contracts";
import { isFields, runBriefly } from "@acharapakha/factory-platform/host-program";
import { commandArguments, sessionEnvironment } from "./settings.ts";

/**
 * The windows that hold for every model, under the names that a turn reports. A window of one model alone is left out:
 * used up, it would block the others, too.
 */
const WINDOWS = [
  ["five_hour", /^Current session: (\d{1,3})% used\b/m],
  ["seven_day", /^Current week \(all models\): (\d{1,3})% used\b/m],
] as const;

function windowsOf(said: string | undefined): QuotaWindow[] {
  let answer: unknown;
  try {
    answer = JSON.parse(said ?? "");
  } catch {
    // Without a login, or after a timeout, there is no answer.
  }
  if (!isFields(answer) || answer.is_error !== false || typeof answer.result !== "string") return [];
  const text = answer.result;
  return WINDOWS.flatMap(([kind, line]) => {
    const used = Number(line.exec(text)?.[1] ?? Number.NaN);
    if (!(used <= 100)) return [];
    return [{ kind, unit: "percent", remaining: 100 - used, limitReached: used === 100 }];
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
  const windows = windowsOf(await run(command, timeoutMs, signal));
  const about = { provider: "claude", providerAccountRef: account, observedAt: new Date().toISOString() };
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
