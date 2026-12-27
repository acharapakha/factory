import fs, { readdir } from "node:fs/promises";
import { join } from "node:path";
import type { TurnExecution } from "@acharapakha/factory-contracts";
import { isUsage, type TurnUsed } from "../../questions.ts";
import type { SessionHostOptions } from "./bindings.ts";
import { privateParent, Refusal, read, replace } from "./private.ts";

type UsageHost = Pick<SessionHostOptions, "root" | "hostId" | "used" | "report">;
interface Reported {
  /** All input, including cached input. Successive reports measure distinct usage. */
  readonly inputTokens?: number;
  readonly cachedTokens?: number;
  readonly outputTokens?: number;
}

function add(used: TurnUsed, { inputTokens, cachedTokens, outputTokens }: Reported): TurnUsed | undefined {
  if (
    inputTokens === undefined ||
    cachedTokens === undefined ||
    outputTokens === undefined ||
    ![inputTokens, cachedTokens, outputTokens].every((n) => Number.isSafeInteger(n) && n >= 0) ||
    cachedTokens > inputTokens
  )
    return undefined;
  const total = {
    ...used,
    newInputTokens: used.newInputTokens + (inputTokens - cachedTokens),
    cachedInputTokens: used.cachedInputTokens + cachedTokens,
    outputTokens: used.outputTokens + outputTokens,
  };
  return isUsage(total) ? total : undefined;
}

const pending = ({ root, hostId }: UsageHost) => join(root, "usage", "pending", hostId);
const record = /^journal-[a-f0-9]{64}\.json$/;
const partial = /^journal-[a-f0-9]{64}\.json\.[a-f0-9-]{36}\.partial$/;
const acknowledgementMs = 2_000;

async function remove(host: UsageHost, file: string, code = "usage_recovery_failed") {
  await fs.rm(file, { force: true }).catch(() => host.report(code));
}

async function send(host: UsageHost, file: string, used: TurnUsed) {
  const stop = new AbortController();
  const late = Promise.withResolvers<never>();
  const timer = setTimeout(() => {
    stop.abort();
    late.reject(new Error("usage_store_timeout"));
  }, acknowledgementMs);
  try {
    await Promise.race([host.used(used, stop.signal), late.promise]);
  } catch (error) {
    host.report("usage_store_failed");
    if (!(error instanceof Refusal)) return false;
  } finally {
    clearTimeout(timer);
  }
  await remove(host, file);
  return true;
}

async function recoverRecord(host: UsageHost, file: string): Promise<TurnUsed | undefined> {
  let text: string | undefined;
  try {
    text = await read(file);
  } catch {
    host.report("usage_recovery_failed");
    await remove(host, file);
    return;
  }
  if (text === undefined) return;
  let used: unknown;
  try {
    used = JSON.parse(text);
  } catch {
    // A malformed record is discarded like any other invalid value.
  }
  if (isUsage(used)) return used;
  if (used !== null) host.report("usage_record_invalid");
  await remove(host, file);
}

/** Snapshot before new turns can write into this host's spool. Retry the same files after a lost answer. */
export async function recoverUsage(host: UsageHost) {
  const usage = join(host.root, "usage");
  const parent = join(usage, "pending");
  const folder = pending(host);
  const files = new Set<string>();
  const discarded: string[] = [];
  try {
    await privateParent(usage);
    await privateParent(parent);
    await privateParent(folder);
    for (const name of await readdir(folder)) {
      if (record.test(name)) files.add(join(folder, name));
      else if (partial.test(name)) discarded.push(join(folder, name));
    }
    // Earlier hosts saved raw events here without a run, generation or turn.
    for (const name of await readdir(usage)) if (record.test(name)) discarded.push(join(usage, name));
  } catch {
    host.report("usage_recovery_failed");
  }
  async function flush() {
    for (const file of discarded.splice(0)) {
      host.report("usage_record_invalid");
      await remove(host, file);
    }
    for (const file of files) {
      const used = await recoverRecord(host, file);
      if (used && !(await send(host, file, used))) break;
      files.delete(file);
    }
  }
  let pass: Promise<void> | undefined;
  const retry = () =>
    (pass ??= flush().finally(() => {
      pass = undefined;
    }));
  void retry();
  return retry;
}

/** Checkpoint the numbers before reading the next event. Publish only once the stream is done or the host restarts. */
export function attemptUsage(host: UsageHost, { fence, logicalTurn }: TurnExecution, journalId: string) {
  const file = join(pending(host), `${journalId}.json`);
  let total: TurnUsed | undefined = {
    runId: fence.runId,
    generation: fence.generation,
    turn: logicalTurn.logicalTurnSeq,
    newInputTokens: 0,
    cachedInputTokens: 0,
    outputTokens: 0,
  };
  let reported = false;
  return {
    async observe(report: Reported) {
      if (!total) return;
      total = add(total, report);
      if (total) {
        try {
          await replace(file, JSON.stringify(total));
        } catch {
          total = undefined;
          host.report("usage_checkpoint_failed");
          await remove(host, file, "usage_checkpoint_remove_failed");
        }
      } else if (reported) {
        await remove(host, file, "usage_checkpoint_remove_failed");
      }
      reported = true;
    },
    async publish() {
      if (reported && total) await send(host, file, total);
    },
  };
}
