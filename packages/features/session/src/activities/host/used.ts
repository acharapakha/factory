import { addAbortListener } from "node:events";
import fs, { readdir } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { TurnExecution } from "@acharapakha/factory-contracts";
import type { SessionHandle, TokenCounts, WorkerRuntime } from "@acharapakha/factory-ports/worker-runtime";
import { isUsage, type TurnUsed } from "../../questions.ts";
import type { SessionHostOptions, Values } from "./bindings.ts";
import { privateParent, Refusal, read, replace } from "./private.ts";

type UsageHost = Pick<SessionHostOptions, "root" | "hostId" | "used" | "report">;
interface Source {
  readonly profileId: string;
  readonly checkpoint: string;
  readonly before: TurnUsed;
}
type Reread = (profileId: string, checkpoint: string) => Promise<TokenCounts | undefined>;

function add(
  { cacheWriteTokens: previousWrites, ...used }: TurnUsed,
  { inputTokens, cachedTokens, cacheWriteTokens, outputTokens }: TokenCounts,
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

function newer(known: TurnUsed | undefined, measured: TurnUsed | undefined) {
  return measured &&
    (!known ||
      (measured.newInputTokens >= known.newInputTokens &&
        measured.cachedInputTokens >= known.cachedInputTokens &&
        measured.outputTokens >= known.outputTokens))
    ? measured
    : undefined;
}

function isSource(value: unknown): value is Source {
  return (
    !!value &&
    typeof value === "object" &&
    "before" in value &&
    isUsage(value.before) &&
    "profileId" in value &&
    typeof value.profileId === "string" &&
    "checkpoint" in value &&
    typeof value.checkpoint === "string"
  );
}

async function fromSource(host: UsageHost, source: Source, reread: Reread) {
  try {
    const counts = await reread(source.profileId, source.checkpoint);
    return counts && add(source.before, counts);
  } catch {
    report(host, "usage_read_failed");
  }
}

async function recoverRecord(host: UsageHost, file: string, reread: Reread): Promise<TurnUsed | undefined> {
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
  if (
    used &&
    typeof used === "object" &&
    "source" in used &&
    isSource(used.source) &&
    "total" in used &&
    (used.total === null || isUsage(used.total))
  ) {
    const previous = used.total ?? undefined;
    const final = newer(previous, await fromSource(host, used.source, reread)) ?? previous;
    if (final) {
      // Retrying delivery should resend the same total without reading the session again.
      await replace(file, JSON.stringify(final)).catch(() => report(host, "usage_checkpoint_failed"));
      return final;
    }
    await remove(host, file);
    return;
  }
  if (used !== null) report(host, "usage_record_invalid");
  await remove(host, file);
}

/** Start with old checkpoints. Only finished streams can add files to this pass. */
export async function recoverUsage(host: UsageHost, reread: Reread) {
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
      const used = await recoverRecord(host, file, reread);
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

  async function save(source?: Source) {
    try {
      await replace(file, JSON.stringify(source ? { source, total: reported ? total : null } : total));
      checkpointed = true;
    } catch {
      checkpointed = false;
      report(host, "usage_checkpoint_failed");
      await remove(host, file, "usage_checkpoint_remove_failed");
    }
  }

  return {
    /** Each invocation replaces its own snapshot. A writer's second go adds only its own counts. */
    invocation(profileId: string) {
      const before = total;
      let source: Source | undefined;
      async function snapshot(counts: TokenCounts, final = false) {
        const measured = before && add(before, counts);
        if (!measured || (!final && reported && isDeepStrictEqual(measured, total))) return;
        if (final) source = undefined;
        reported = true;
        total = measured;
        await save(source);
      }
      return {
        async start(handle: SessionHandle<Values>) {
          try {
            const checkpoint = await handle.measureUsage?.(snapshot);
            if (checkpoint !== undefined && before) {
              source = { profileId, checkpoint, before };
              await save(source);
            }
          } catch {
            report(host, "usage_read_failed");
          }
        },
        final: (counts: TokenCounts) => snapshot(counts, true),
        async finish(runtime: WorkerRuntime<Values>) {
          if (!source) return;
          const measured = await fromSource(host, source, async (_, checkpoint) => runtime.readUsage?.(checkpoint));
          const latest = newer(reported ? total : undefined, measured);
          if (latest) {
            total = latest;
            reported = true;
          }
          if (reported) await save();
          else if (checkpointed) await remove(host, file);
        },
      };
    },
    async observe(event: TokenCounts) {
      if (!total) return;
      total = add(total, event);
      if (total) await save();
      else if (reported) await remove(host, file, "usage_checkpoint_remove_failed");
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
