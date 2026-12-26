import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { TurnExecution } from "@acharapakha/factory-contracts";
import { isUsage, type TurnUsed } from "../../questions.ts";
import type { SessionHostOptions } from "./bindings.ts";
import { privateParent, read, replace } from "./private.ts";

type UsageHost = Pick<SessionHostOptions, "root" | "used" | "report">;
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

const pending = (root: string) => join(root, "usage", "pending");

async function send(host: UsageHost, file: string, used: TurnUsed) {
  try {
    await host.used(used);
    await rm(file, { force: true });
  } catch {
    host.report("usage_store_failed");
  }
}

/** Recovery owns this directory before any new turns can write into it. A lost acknowledgement can be retried. */
export async function recoverUsage(host: UsageHost) {
  const folder = pending(host.root);
  try {
    await privateParent(join(host.root, "usage"));
    await privateParent(folder);
    for (const name of await readdir(folder)) {
      if (!/^journal-[a-f0-9]{64}\.json$/.test(name)) continue;
      const file = join(folder, name);
      let used: unknown;
      try {
        used = JSON.parse((await read(file)) ?? "null");
        if (used === null) await rm(file, { force: true });
      } catch {
        host.report("usage_record_invalid");
        continue;
      }
      if (isUsage(used)) await send(host, file, used);
      else if (used !== null) host.report("usage_record_invalid");
    }
  } catch {
    host.report("usage_recovery_failed");
  }
}

/** Checkpoint the numbers before reading the next event. Publish only once the stream is done or the host restarts. */
export function attemptUsage(host: UsageHost, { fence, logicalTurn }: TurnExecution, journalId: string) {
  const file = join(pending(host.root), `${journalId}.json`);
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
      // If a later report is partial, invalidate any checkpoint that would make the attempt look complete.
      if (reported || total) {
        await replace(file, JSON.stringify(total ?? null)).catch(() => host.report("usage_checkpoint_failed"));
      }
      reported = true;
    },
    publish() {
      if (reported && total) void send(host, file, total);
    },
  };
}
