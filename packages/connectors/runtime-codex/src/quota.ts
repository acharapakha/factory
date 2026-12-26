// What is left of the plan. The program's own local server is asked: it uses the installed login by itself, and
// this file reads only the windows from its answer, never who the account belongs to.

import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { QuotaObservation } from "@acharapakha/factory-contracts";
import { isFields, readLines } from "./frames.ts";
import { launch } from "./process.ts";
import type { Program } from "./program.ts";
import { accountArguments, programEnvironment } from "./settings.ts";

type Observed = Extract<QuotaObservation, { variant: "observed" }>;
type Window = Observed["windows"][number];

const DAY_MS = 24 * 60 * 60 * 1000;

function kindOf(minutes: unknown, name: string): string {
  if (typeof minutes !== "number" || !Number.isSafeInteger(minutes) || minutes <= 0) return name;
  if (minutes % 1440 === 0) return `${minutes / 1440}d`;
  return minutes % 60 === 0 ? `${minutes / 60}h` : `${minutes}m`;
}

/** One window, or undefined when a value can't be what its name says. */
function windowOf(value: unknown, name: string, now: number): Window | undefined {
  if (!isFields(value)) return undefined;
  const { usedPercent: used, resetsAt, windowDurationMins } = value;
  if (typeof used !== "number" || !Number.isFinite(used) || used < 0) return undefined;
  const window = {
    kind: kindOf(windowDurationMins, name),
    unit: "percent",
    remaining: Math.max(0, 100 - used),
    limitReached: used >= 100,
  } as const;
  if (resetsAt === null || resetsAt === undefined) return window;
  // Seconds since 1970. A value in another unit would lie far away.
  const at = typeof resetsAt === "number" ? resetsAt * 1000 : Number.NaN;
  if (!(at > now - DAY_MS && at < now + 400 * DAY_MS)) return undefined;
  return { ...window, resetsAt: new Date(at).toISOString() as NonNullable<Window["resetsAt"]> };
}

/** The windows in an answer to `account/rateLimits/read`. Undefined: it can't be read as a whole. */
export function readWindows(answer: unknown, now: number): readonly Window[] | undefined {
  if (!isFields(answer) || !isFields(answer.rateLimits)) return undefined;
  const { rateLimits: limits, ordinaryUsageAllowed: allowed } = answer;
  const windows: Window[] = [];
  for (const name of ["primary", "secondary"]) {
    const given = limits[name];
    if (given === null || given === undefined) continue;
    const window = windowOf(given, name, now);
    if (window === undefined) return undefined;
    windows.push(window);
  }
  // The provider can stop an account for another reason than a full window.
  const stopped = allowed === false || typeof limits.rateLimitReachedType === "string";
  if (stopped && !windows.some((window) => window.limitReached))
    windows.push({ kind: "plan", unit: "unknown", limitReached: true });
  return windows.length > 0 ? windows : undefined;
}

/** Asks once and ends the server. Undefined: no answer in time, or a refusal. */
async function ask(program: Program, timeoutMs: number): Promise<unknown> {
  const folder = await mkdtemp(join(tmpdir(), "codex-quota-"));
  const line = (message: object) => `${JSON.stringify(message)}\n`;
  const clientInfo = { name: "factory", title: null, version: "1" };
  try {
    const running = await launch({
      path: program.path,
      args: accountArguments,
      env: programEnvironment(process.env, folder),
      cwd: folder,
      input: line({ id: 1, method: "initialize", params: { clientInfo, capabilities: null } }),
      talks: true,
    });
    const late = setTimeout(() => void running.stop().catch(() => {}), timeoutMs);
    try {
      for await (const text of readLines(running.output)) {
        const message: unknown = JSON.parse(text);
        if (!isFields(message)) return undefined;
        if (message.id === 1) {
          if (message.result === undefined) return undefined;
          running.say(line({ method: "initialized" }) + line({ id: 2, method: "account/rateLimits/read" }));
        }
        if (message.id === 2) return message.result;
      }
      return undefined;
    } finally {
      clearTimeout(late);
      await running.stop();
    }
  } finally {
    await rm(folder, { recursive: true, force: true, maxRetries: 3 });
  }
}

export async function readQuota(program: Program, account: string, timeoutMs: number): Promise<QuotaObservation> {
  const answer = await ask(program, timeoutMs).catch(() => undefined);
  const now = Date.now();
  const about = {
    provider: "codex",
    providerAccountRef: account,
    observedAt: new Date(now).toISOString() as Observed["observedAt"],
  };
  const windows = readWindows(answer, now);
  if (windows === undefined) return { variant: "unavailable", ...about };
  return {
    variant: "observed",
    ...about,
    origin: "rpc",
    windows: [...windows],
    measurementQuality: "reported",
    evidenceRef: `quota-${randomUUID()}`,
  };
}
