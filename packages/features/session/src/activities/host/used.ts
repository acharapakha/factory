import { addAbortListener } from "node:events";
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
  readonly cacheWriteTokens?: number;
  readonly outputTokens?: number;
}

function add(
  { cacheWriteTokens: previousWrites, ...used }: TurnUsed,
  { inputTokens, cachedTokens, cacheWriteTokens, outputTokens }: Reported,
): TurnUsed | undefined {
  if (
    inputTokens === undefined ||
    cachedTokens === undefined ||
    outputTokens === undefined ||
    ![inputTokens, cachedTokens, outputTokens].every((n) => Number.isSafeInteger(n) && n >= 0) ||
    cachedTokens > inputTokens ||
    (cacheWriteTokens !== undefined &&
      (!Number.isSafeInteger(cacheWriteTokens) ||
        cacheWriteTokens < 0 ||
        cacheWriteTokens > inputTokens - cachedTokens))
  )
    return undefined;
  const total = {
    ...used,
    newInputTokens: used.newInputTokens + (inputTokens - cachedTokens),
    cachedInputTokens: used.cachedInputTokens + cachedTokens,
    outputTokens: used.outputTokens + outputTokens,
    ...(previousWrites !== undefined &&
      cacheWriteTokens !== undefined && {
        cacheWriteTokens: previousWrites + cacheWriteTokens,
      }),
  };
  return isUsage(total) ? total : undefined;
}

const pending = ({ root, hostId }: UsageHost) => join(root, "usage", "pending", hostId);
const record = /^journal-[a-f0-9]{64}\.json$/;
const partial = /^journal-[a-f0-9]{64}\.json\.[a-f0-9-]{36}\.partial$/;

function report(host: UsageHost, code: string) {
  try {
    host.report(code);
  } catch {
    // A failed diagnostic must not interrupt a turn or its usage recovery.
  }
}

async function remove(host: UsageHost, file: string, code = "usage_recovery_failed") {
  await fs.rm(file, { force: true }).catch(() => report(host, code));
}

async function recoverRecord(host: UsageHost, file: string): Promise<TurnUsed | undefined> {
  let text: string | undefined;
  try {
    text = await read(file);
  } catch {
    report(host, "usage_recovery_failed");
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
  if (used !== null) report(host, "usage_record_invalid");
  await remove(host, file);
}

/** Start with old checkpoints. Only finished streams can add files to this pass. */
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
    report(host, "usage_recovery_failed");
  }
  async function send(file: string, used: TurnUsed, checkpointed = true) {
    try {
      await host.used(used);
    } catch (error) {
      const retryable = !(error instanceof Refusal);
      if (retryable && checkpointed) files.add(file);
      report(host, "usage_store_failed");
      if (retryable) return false;
    }
    await remove(host, file);
    return true;
  }
  async function flush() {
    for (const file of discarded.splice(0)) {
      report(host, "usage_record_invalid");
      await remove(host, file);
    }
    for (const file of files) {
      const used = await recoverRecord(host, file);
      if (used && !(await send(file, used))) break;
      files.delete(file);
    }
  }
  let pass: Promise<void> | undefined;
  const retry = () =>
    (pass ??= flush().finally(() => {
      pass = undefined;
    }));
  void retry();
  return { retry, send };
}

/** Checkpoint the numbers before reading the next event. Publish only once the stream is done or the host restarts. */
export function attemptUsage(
  host: UsageHost,
  { fence, logicalTurn }: TurnExecution,
  journalId: string,
  send: (file: string, used: TurnUsed, checkpointed: boolean) => Promise<boolean>,
) {
  const file = join(pending(host), `${journalId}.json`);
  let total: TurnUsed | undefined = {
    runId: fence.runId,
    generation: fence.generation,
    turn: logicalTurn.logicalTurnSeq,
    newInputTokens: 0,
    cacheWriteTokens: 0,
    cachedInputTokens: 0,
    outputTokens: 0,
  };
  let reported = false;
  let checkpointed = false;
  let published: Promise<boolean> | undefined;
  return {
    async observe(event: Reported) {
      if (!total) return;
      total = add(total, event);
      if (total) {
        try {
          await replace(file, JSON.stringify(total));
          checkpointed = true;
        } catch {
          // If removal fails too, the file can still contain an earlier count.
          checkpointed = false;
          report(host, "usage_checkpoint_failed");
          await remove(host, file, "usage_checkpoint_remove_failed");
        }
      } else if (reported) {
        await remove(host, file, "usage_checkpoint_remove_failed");
      }
      reported = true;
    },
    publish() {
      if (reported && total) published = send(file, total, checkpointed);
    },
    async settled(signal?: AbortSignal) {
      if (!published || signal?.aborted) return;
      if (!signal) {
        await published;
        return;
      }
      const interrupted = Promise.withResolvers<void>();
      using _listener = addAbortListener(signal, () => interrupted.resolve());
      await Promise.race([published, interrupted.promise]);
    },
  };
}
