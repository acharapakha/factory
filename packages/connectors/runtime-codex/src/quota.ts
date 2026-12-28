// Short questions to the local server. No thread, run token or token refresh.
import { randomUUID } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CredentialIsolationEvidence, Id, QuotaObservation, QuotaWindow } from "@acharapakha/factory-contracts";
import {
  count,
  exitCode,
  type Fields,
  HostProblem,
  isFields,
  isLeftBehind,
  launch,
  parseLine,
  privateFolder,
  programEnvironment,
  readLines,
  removeFolder,
} from "@acharapakha/factory-platform/host-program";
import { checkUserRules, quotaHome, reviewerProgram, reviewModel } from "./program.ts";
import { quotaArguments } from "./settings.ts";

function kindOf(minutes: number | undefined, name: string): string {
  if (minutes === undefined) return name;
  if (minutes % 1440 === 0) return `${minutes / 1440}d`;
  return minutes % 60 === 0 ? `${minutes / 60}h` : `${minutes}m`;
}

/** Keep the two windows together: a malformed second window could be the one that blocks the account. */
function windowsOf(answer: Fields, now: number): QuotaWindow[] | undefined {
  const { rateLimits: limits, ordinaryUsageAllowed: allowed } = answer;
  if (!isFields(limits) || (limits.limitId != null && limits.limitId !== "codex")) return;
  const windows: QuotaWindow[] = [];
  for (const name of ["primary", "secondary"]) {
    const value = limits[name];
    if (value == null) continue;
    if (!isFields(value)) return;
    const used = count(value, "usedPercent");
    const duration = count(value, "windowDurationMins");
    const reset = count(value, "resetsAt");
    if (used === undefined || used > 100 || duration === 0) return;
    const kind = kindOf(duration, name);
    if (windows.some((window) => window.kind === kind)) return;
    // Unix seconds. A stale reset or milliseconds can't be used to schedule another attempt.
    if (reset !== undefined && (reset * 1000 <= now || reset > 253_402_300_799)) return;
    windows.push({
      kind,
      unit: "percent",
      remaining: 100 - used,
      limitReached: used === 100,
      ...(reset !== undefined && { resetsAt: new Date(reset * 1000).toISOString() }),
    });
  }
  // With unknown permission the protocol forbids inferring recovery from a balance.
  if (!windows.some((window) => window.limitReached)) {
    if (allowed === false || limits.rateLimitReachedType != null || limits.spendControlReached === true)
      windows.push({ kind: "plan", unit: "unknown", limitReached: true });
    else if (allowed !== true) return;
  }
  return windows.length === 0 ? undefined : windows;
}

const line = (message: object) => `${JSON.stringify(message)}\n`;

async function ask(path: string, cwd: string, home: string, signal: AbortSignal, readAccount = false) {
  const env = { ...programEnvironment(process.env, cwd), HOME: cwd, CODEX_HOME: home };
  signal.throwIfAborted();
  const running = await launch({ path, args: quotaArguments(cwd), env, cwd, input: null });
  const abort = () => void running.stop().catch(() => {});
  signal.addEventListener("abort", abort, { once: true });
  try {
    signal.throwIfAborted();
    const clientInfo = { name: "factory", version: "1" };
    running.send(line({ id: 1, method: "initialize", params: { clientInfo } }));
    const requests = [
      ...(readAccount ? [{ method: "account/read", params: { refreshToken: false } }] : []),
      { method: "account/rateLimits/read", params: { excludeResetCreditDetails: true } },
    ];
    let expected = 1;
    let account: unknown;
    let answer: Fields | undefined;
    for await (const text of readLines(running.output)) {
      const message = parseLine(text);
      if (message.id === undefined && typeof message.method === "string") continue;
      if (message.id !== expected || "method" in message || answer) return;
      const next = requests.shift();
      if (!next) {
        // A refused limits read tells us nothing about the windows. The account answer still stands.
        if ("error" in message || (readAccount && message.result === null)) answer = {};
        else if (isFields(message.result)) answer = message.result;
        else return;
        running.send(null);
        continue;
      }
      if ("error" in message || !isFields(message.result)) return;
      if (expected === 1) {
        if (message.result.codexHome !== home || typeof message.result.userAgent !== "string") return;
        running.send(line({ method: "initialized" }));
      } else account = message.result.account;
      running.send(line({ id: ++expected, ...next }));
    }
    if ((await exitCode(running, signal)) === 0 && answer) return { account, limits: answer };
  } finally {
    signal.removeEventListener("abort", abort);
    await running.stop();
  }
}

export async function readQuota(
  account: Id,
  timeoutMs: number,
  checked: (signal: AbortSignal) => Promise<{ path: string; home: string }>,
): Promise<QuotaObservation> {
  const signal = AbortSignal.timeout(timeoutMs);
  const about = { provider: "codex", providerAccountRef: account };
  const root = await mkdtemp(join(tmpdir(), "codex-quota-"));
  try {
    const cwd = await privateFolder(root);
    const { path, home } = await checked(signal);
    const answer = await ask(path, cwd, home, signal);
    const now = Date.now();
    const windows = answer && windowsOf(answer.limits, now);
    if (windows && !signal.aborted)
      return {
        ...about,
        variant: "observed",
        observedAt: new Date(now).toISOString(),
        origin: "rpc",
        windows,
        measurementQuality: "reported",
        evidenceRef: `codex-${randomUUID()}`,
      };
  } catch (error) {
    if (isLeftBehind(error) || (error instanceof HostProblem && !signal.aborted)) throw error;
  } finally {
    await removeFolder({ root });
  }
  return { ...about, variant: "unavailable", observedAt: new Date().toISOString() };
}

export type CodexReviewer =
  | {
      state: "check_failed";
      reason: NonNullable<CredentialIsolationEvidence["failure"]> | "own_tools_on" | "timeout" | "unknown";
    }
  | { state: "ready"; model: string; effort: "medium"; address?: string }
  | { state: "signed_out" | "limit_reached" | "user_rules" | "no_model" | "unknown" };

export async function askReviewer({
  program,
  model: recorded,
  // The local server alone took up to 18 seconds to start on a busy machine. This is asked once per start.
  askTimeoutMs = 60_000,
  signal: stop,
}: {
  program: string;
  model?: string;
  askTimeoutMs?: number;
  signal?: AbortSignal;
}): Promise<CodexReviewer> {
  const unknown = { state: "unknown" } as const;
  try {
    const timeout = AbortSignal.timeout(askTimeoutMs);
    const signal = stop ? AbortSignal.any([stop, timeout]) : timeout;
    const home = await quotaHome();
    const { path, list } = await reviewerProgram(program, askTimeoutMs, signal);
    const root = await mkdtemp(join(tmpdir(), "codex-review-"));
    try {
      const answer = await ask(path, await privateFolder(root), home, signal, true);
      if (!answer || signal.aborted) return unknown;
      const { account, limits } = answer;
      if (account === null) return { state: "signed_out" };
      if (!isFields(account)) return unknown;
      const { type, email } = account;
      if (type === "apiKey" || type === "amazonBedrock" || type === "gcp") return { state: "signed_out" };
      if (type !== "chatgpt" || (email !== null && typeof email !== "string")) return unknown;
      if (windowsOf(limits, Date.now())?.some((window) => window.limitReached)) return { state: "limit_reached" };
      try {
        await checkUserRules();
      } catch {
        return { state: "user_rules" };
      }
      const model = reviewModel(list, recorded);
      if (!model) return { state: "no_model" };
      return { state: "ready", model, effort: "medium", ...(email !== null && { address: email }) };
    } finally {
      await removeFolder({ root });
    }
  } catch {
    return unknown;
  }
}
